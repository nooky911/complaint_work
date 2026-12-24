from collections import defaultdict
from sqlalchemy import delete, or_, select, update

from myapp.auth.security import get_password_hash
from myapp.config import settings
from myapp.database.transactional import transactional
from myapp.models.repair_case_equipment import RepairCaseEquipment
from myapp.models.user import CaseEditTeam, Department, User, UserEditPartner
from myapp.services.case_events import notify_case_change


PROFILE_FIELDS = {"position", "department", "organization_sector", "work_phone", "email"}


class AdminUserService:
    @staticmethod
    async def list_departments(session):
        """Возвращает подразделения с родителями и руководителями"""
        return list((await session.scalars(select(Department).order_by(Department.name))).all())

    @classmethod
    @transactional
    async def update_department_structure(cls, session, actor_id, data):
        """Сохраняет структуру без циклов и назначает руководителя из сотрудников подразделения"""
        users = await cls._locked_users(session, actor_id)
        departments = {
            department.name: department
            for department in (await session.scalars(
                select(Department).order_by(Department.name).with_for_update()
            )).all()
        }
        department = departments.get(data.name)
        if department is None:
            raise LookupError("Подразделение не найдено")
        parent = data.parent_name
        visited = {data.name}
        while parent is not None:
            if parent in visited:
                raise ValueError("Подразделение не может входить само в себя")
            visited.add(parent)
            if parent not in departments:
                raise ValueError("Вышестоящее подразделение не найдено")
            parent = departments[parent].parent_name
        if data.head_id is not None and not any(
            user.id == data.head_id and user.department == data.name and user.is_active
            for user in users
        ):
            raise ValueError("Выберите активного сотрудника этого подразделения")
        department.parent_name = data.parent_name
        department.head_id = data.head_id
        await session.flush()
        return department

    @staticmethod
    async def _prepare_department(session, department, create_department):
        """Проверяет подразделение или добавляет его в транзакции пользователя"""
        if department is None:
            if create_department:
                raise ValueError("Укажите название нового подразделения")
            return
        if await session.get(Department, department) is not None:
            return
        if not create_department:
            raise ValueError("Выберите подразделение из справочника")
        session.add(Department(name=department))
        await session.flush()

    @staticmethod
    async def _validate_organization_sector(session, data, user_id=None):
        """Проверяет сектор внутри выбранного подразделения"""
        if data.organization_sector is None:
            return
        department = await session.get(Department, data.department) if data.department else None
        if department is None or not department.sector_names or (
            data.organization_sector != "none" and data.organization_sector not in department.sector_names
        ):
            raise ValueError("У выбранного подразделения нет такого сектора")
        if user_id is not None and data.organization_sector != "none" and department.head_id == user_id:
            raise ValueError("Руководитель отображается на уровне подразделения")

    @classmethod
    @transactional
    async def rename_organization_node(cls, session, actor_id, data):
        """Переименовывает подразделение или сектор с сохранением связей"""
        await cls._locked_users(session, actor_id)
        department = await session.get(Department, data.department, with_for_update=True)
        if department is None:
            raise LookupError("Подразделение не найдено")
        if data.sector is not None:
            names = department.sector_names or {}
            if data.sector not in names:
                raise LookupError("Сектор не найден")
            if any(name == data.name for key, name in names.items() if key != data.sector):
                raise ValueError("Название другого сектора уже используется")
            department.sector_names = {**names, data.sector: data.name}
        elif data.name != department.name:
            if await session.get(Department, data.name) is not None:
                raise ValueError("Подразделение с таким названием уже существует")
            department.name = data.name
        await session.flush()
        return department

    @classmethod
    @transactional
    async def move_organization_employee(cls, session, actor_id, employee_id, data):
        """Перемещает сотрудника и снимает прежнее руководство при переводе"""
        users = await cls._locked_users(session, actor_id)
        employee = next((user for user in users if user.id == employee_id), None)
        if employee is None:
            raise LookupError("Сотрудник не найден")
        await cls._prepare_department(session, data.department, False)
        await cls._validate_organization_sector(session, data, employee_id)
        if employee.department != data.department:
            await session.execute(update(Department).where(Department.head_id == employee_id).values(head_id=None))
        employee.department = data.department
        employee.organization_sector = data.organization_sector
        await session.flush()
        return {"id": employee.id}

    @staticmethod
    async def list_users(session):
        """Возвращает состав команды или существующие поездные пары для админки"""
        users = list(
            (
                await session.scalars(select(User).order_by(User.full_name, User.id))
            ).all()
        )
        pairs = (await session.execute(select(UserEditPartner))).scalars().all()
        by_id = {user.id: user for user in users}
        partners = defaultdict(list)
        members = defaultdict(list)
        for user in users:
            if user.edit_team_id is not None:
                members[user.edit_team_id].append(user.id)
        for pair in pairs:
            a = by_id[pair.user_a_id]
            b = by_id[pair.user_b_id]
            if a.direction == b.direction == "train":
                partners[a.id].append(b.id)
                partners[b.id].append(a.id)
        return [
            dict(
                id=u.id,
                login=u.login,
                full_name=u.full_name,
                **{field: getattr(u, field) for field in PROFILE_FIELDS},
                role=u.role,
                direction=u.direction,
                can_manage_equipment=u.can_manage_equipment,
                is_active=u.is_active,
                created_at=u.created_at,
                edit_team_id=u.edit_team_id,
                partner_ids=sorted(
                    partner_id
                    for partner_id in (members[u.edit_team_id] if u.edit_team_id is not None else partners[u.id])
                    if partner_id != u.id
                ),
                restricted_access=u.restricted_access,
                allowed_rc_names=u.allowed_rc_names,
            )
            for u in users
        ]

    @staticmethod
    async def _locked_users(session, actor_id):
        # Единый порядок блокировок предотвращает одновременное отключение последних администраторов
        """Блокирует пользователей для согласованного изменения прав"""
        users = list(
            (
                await session.scalars(
                    select(User)
                    .order_by(User.id)
                    .with_for_update()
                    .execution_options(populate_existing=True)
                )
            ).all()
        )
        actor = next((u for u in users if u.id == actor_id), None)
        if not actor or not actor.is_active or actor.role != "superadmin":
            raise PermissionError("Требуется действующая учётная запись администратора")
        return users

    @staticmethod
    def validate_change(users, data, target_id):
        """Проверяет логин, напарников и наличие активного администратора"""
        if data.role == "superadmin":
            data.direction = "both"
        if data.direction == "both" and (data.role not in ("editor", "superadmin", "manager") or data.restricted_access):
            raise ValueError("Оба направления доступны редактору, руководителю или администратору")
        if data.role != "editor":
            data.can_manage_equipment = False
        if data.restricted_access and (
            data.role != "viewer" or not data.allowed_rc_names
        ):
            raise ValueError(
                "Ограниченный доступ требует роли «Просмотр» и хотя бы одного РЦ"
            )
        if any(
            not name.strip().isdigit() or not 1 <= int(name.strip()) <= 999
            for name in data.allowed_rc_names
        ):
            raise ValueError("Проверьте наименования РЦ")
        data.allowed_rc_names = (
            sorted(set(str(int(name.strip())) for name in data.allowed_rc_names))
            if data.restricted_access
            else []
        )
        if target_id in data.partner_ids:
            raise ValueError("Нельзя назначить пользователя напарником самому себе")
        partner_ids = set(data.partner_ids)
        peers = [user for user in users if user.id in partner_ids]
        if len(peers) != len(partner_ids):
            raise ValueError("Один из выбранных пользователей не найден")
        if data.expected_partner_team_ids is not None and data.expected_partner_team_ids != {
            peer.id: peer.edit_team_id for peer in peers
        }:
            raise ValueError("Состав команды изменился. Обновите список пользователей")
        if data.partner_ids and (
            data.role != "editor"
            or any(peer.role != "editor" or peer.direction != data.direction for peer in peers)
        ):
            raise ValueError(
                "Взаимный доступ назначается только между редакторами одного направления"
            )
        if any(
            u.id != target_id and u.login.lower() == data.login.lower() for u in users
        ):
            raise ValueError("Такой логин уже используется")
        if target_id and not (data.role == "superadmin" and data.is_active):
            if not any(
                u.id != target_id and u.is_active and u.role == "superadmin"
                for u in users
            ):
                raise ValueError(
                    "Нельзя отключить или понизить роль последнего активного администратора"
                )

    @staticmethod
    def _plan_team_change(users, user, data):
        """Проверяет членство под блокировкой до любых изменений пользователя"""
        current = user.edit_team_id if user is not None else None
        if "expected_edit_team_id" in data.model_fields_set and data.expected_edit_team_id != current:
            raise ValueError("Команда пользователя изменилась. Обновите список пользователей")
        if data.leave_edit_team:
            if current is None or data.partner_ids:
                raise ValueError("Сначала отдельно отвяжите пользователя от текущей команды")
            return None, []
        if current is not None and (data.direction != "loco" or data.role != "editor"):
            raise ValueError("Сначала отвяжите пользователя от команды")
        if data.direction != "loco" or not data.partner_ids:
            return current, []

        partner_ids = set(data.partner_ids)
        peers = [peer for peer in users if peer.id in partner_ids]
        team_ids = {peer.edit_team_id for peer in peers if peer.edit_team_id is not None}
        if current is not None:
            team_ids.add(current)
        if len(team_ids) > 1:
            raise ValueError("Нельзя объединять разные команды. Сначала отвяжите сотрудника от его команды")
        new_peers = [peer for peer in peers if peer.edit_team_id is None]
        if (current is None or new_peers) and (
            not data.is_active or any(not peer.is_active for peer in new_peers)
        ):
            raise ValueError("Добавить в команду можно только действующих сотрудников")
        return next(iter(team_ids), None), new_peers

    @staticmethod
    async def _apply_team_change(session, user, data, plan) -> bool:
        """Назначает команду и принимает личные случаи её новых участников"""
        team_id, new_peers = plan
        if data.leave_edit_team:
            user.edit_team_id = None
            return True
        if data.direction != "loco" or not data.partner_ids:
            return False
        new_members = [*new_peers, *([user] if user.edit_team_id is None else [])]
        if not new_members:
            return False
        if team_id is None:
            team = CaseEditTeam(direction="loco")
            session.add(team)
            await session.flush()
            team_id = team.id
        for member in new_members:
            member.edit_team_id = team_id
        case = RepairCaseEquipment
        await session.execute(
            update(case)
            .where(
                case.direction == "loco",
                case.edit_team_id.is_(None),
                case.user_id.in_([member.id for member in new_members]),
            )
            .values(edit_team_id=team_id)
        )
        return True

    @staticmethod
    async def _release_team_leases(session, user_id, team_id):
        """Снимает аренду только этого редактора в случаях его прежней команды"""
        case = RepairCaseEquipment
        await session.execute(
            update(case)
            .where(
                case.direction == "loco",
                case.edit_team_id == team_id,
                case.locked_by_id == user_id,
            )
            .values(locked_by_id=None, locked_at=None, lock_token=None)
        )

    @staticmethod
    async def _set_train_partners(session, user_id, partner_ids):
        """Сохраняет прежние взаимные пары поездного раздела"""
        await session.execute(
            delete(UserEditPartner).where(
                or_(
                    UserEditPartner.user_a_id == user_id,
                    UserEditPartner.user_b_id == user_id,
                )
            )
        )
        for peer in sorted(set(partner_ids)):
            a, b = sorted((user_id, peer))
            session.add(UserEditPartner(user_a_id=a, user_b_id=b))

    @classmethod
    @transactional
    async def create_user(cls, session, actor_id, data):
        """Создаёт пользователя с начальным паролем из настроек"""
        users = await cls._locked_users(session, actor_id)
        cls.validate_change(users, data, None)
        await cls._prepare_department(session, data.department, data.create_department)
        await cls._validate_organization_sector(session, data)
        plan = cls._plan_team_change(users, None, data)
        user = User(
            login=data.login,
            full_name=data.full_name,
            **data.model_dump(include=PROFILE_FIELDS),
            role=data.role,
            direction=data.direction,
            can_manage_equipment=(
                data.can_manage_equipment if data.role == "editor" else False
            ),
            is_active=data.is_active,
            hashed_password=get_password_hash(
                settings.ADMIN_DEFAULT_PASSWORD.get_secret_value()
            ),
            auth_version=0,
            restricted_access=data.restricted_access,
            allowed_rc_names=data.allowed_rc_names,
        )
        session.add(user)
        await session.flush()
        if await cls._apply_team_change(session, user, data, plan):
            await notify_case_change(session, "loco")
        if data.direction == "train" and data.partner_ids:
            await cls._set_train_partners(session, user.id, data.partner_ids)
        return {
            "id": user.id,
            "password": settings.ADMIN_DEFAULT_PASSWORD.get_secret_value(),
        }

    @classmethod
    @transactional
    async def update_user(cls, session, actor_id, user_id, data):
        """Изменяет данные пользователя и взаимный доступ"""
        users = await cls._locked_users(session, actor_id)
        user = next((u for u in users if u.id == user_id), None)
        if user is None:
            raise LookupError("Пользователь не найден")
        cls.validate_change(users, data, user_id)
        await cls._prepare_department(session, data.department, data.create_department)
        await cls._validate_organization_sector(session, data, user_id)
        plan = cls._plan_team_change(users, user, data)
        previous_direction = user.direction
        previous_team = user.edit_team_id
        changed_team_activity = previous_team is not None and data.is_active != user.is_active
        if previous_team is not None and (data.leave_edit_team or (changed_team_activity and not data.is_active)):
            await cls._release_team_leases(session, user_id, previous_team)
        if (
            user.can_manage_equipment != data.can_manage_equipment
            or user.direction != data.direction
            or user.restricted_access != data.restricted_access
            or user.allowed_rc_names != data.allowed_rc_names
            or user.role != data.role
            or user.is_active != data.is_active
            or user.login != data.login
        ):
            user.auth_version += 1
        for field in (
            "can_manage_equipment",
            "direction",
            "login",
            "full_name",
            "role",
            "is_active",
            "restricted_access",
            "allowed_rc_names",
        ):
            setattr(user, field, getattr(data, field))
        previous_department = user.department
        for field in PROFILE_FIELDS & data.model_fields_set:
            setattr(user, field, getattr(data, field))
        if previous_department != user.department and "organization_sector" not in data.model_fields_set:
            user.organization_sector = None
        if previous_department != user.department or not user.is_active:
            await session.execute(update(Department).where(Department.head_id == user_id).values(head_id=None))
        changed_team = await cls._apply_team_change(session, user, data, plan)
        if previous_direction == "train" or data.direction == "train":
            await cls._set_train_partners(
                session, user_id, data.partner_ids if data.direction == "train" else []
            )
        if changed_team or changed_team_activity:
            await notify_case_change(session, "loco")
        await session.flush()
        return {"id": user.id}

    @classmethod
    @transactional
    async def reset_password(cls, session, actor_id, user_id):
        """Сбрасывает пароль и завершает действующие сессии"""
        users = await cls._locked_users(session, actor_id)
        user = next((u for u in users if u.id == user_id), None)
        if user is None:
            raise LookupError("Пользователь не найден")
        user.hashed_password = get_password_hash(
            settings.ADMIN_DEFAULT_PASSWORD.get_secret_value()
        )
        user.auth_version += 1
        await session.flush()
        return {
            "id": user.id,
            "password": settings.ADMIN_DEFAULT_PASSWORD.get_secret_value(),
        }
