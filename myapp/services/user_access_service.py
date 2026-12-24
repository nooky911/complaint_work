from sqlalchemy import and_, false, or_, select, true
from sqlalchemy.orm import aliased

from myapp.models.repair_case_equipment import RepairCaseEquipment
from myapp.models.user import User, UserEditPartner, team_member_condition


class UserAccessService:
    @staticmethod
    def partner_ids(user_id):
        """Выбирает других редакторов команды или напарников в поездах"""
        actor = aliased(User)
        train_pair = select(UserEditPartner.user_a_id).where(
            or_(
                and_(UserEditPartner.user_a_id == actor.id, UserEditPartner.user_b_id == User.id),
                and_(UserEditPartner.user_b_id == actor.id, UserEditPartner.user_a_id == User.id),
            )
        ).correlate(actor, User)
        return (
            select(User.id)
            .select_from(User)
            .join(actor, actor.id == user_id)
            .where(
                User.id != actor.id,
                actor.role == "editor",
                User.role == "editor",
                or_(
                    and_(
                        team_member_condition(actor),
                        team_member_condition(),
                        User.edit_team_id == actor.edit_team_id,
                    ),
                    and_(actor.direction == "train", User.direction == "train", train_pair.exists()),
                ),
            )
            .correlate(None)
            .order_by(User.id)
        )

    @staticmethod
    def direction_allowed(user, direction: str) -> bool:
        """Проверяет границы направления независимо от принадлежности случая"""
        return user.role == "superadmin" or user.direction in (direction, "both")

    @staticmethod
    async def can_edit_scoped_case(session, user, case) -> bool:
        """Выбирает правила команды локомотивов или владельца и напарника поездов"""
        if case.direction == "loco":
            return UserAccessService.can_edit_case(user, case)
        return await UserAccessService.can_edit_owner(
            session, user, case.user_id, direction=case.direction
        )

    @staticmethod
    def can_edit_case(user, case):
        """Проверяет локомотивный случай по его команде, а не последнему редактору"""
        if not user.is_active:
            return False
        if user.role == "superadmin":
            return True
        if (
            user.role != "editor"
            or user.restricted_access
            or not UserAccessService.direction_allowed(user, case.direction)
        ):
            return False
        if case.edit_team_id is not None:
            return user.edit_team_id == case.edit_team_id
        return case.user_id == user.id

    @staticmethod
    def editable_case_condition(user):
        """Тот же доступ в SQL для массовой выборки локомотивных случаев"""
        if not user.is_active:
            return false()
        if user.role == "superadmin":
            return true()
        if user.role != "editor" or user.restricted_access:
            return false()
        case = RepairCaseEquipment
        personal = and_(case.edit_team_id.is_(None), case.user_id == user.id)
        scope = personal if user.edit_team_id is None else or_(personal, case.edit_team_id == user.edit_team_id)
        return and_(case.direction.in_(("loco", "train") if user.direction == "both" else (user.direction,)), scope)

    @staticmethod
    async def can_edit_owner(session, user, owner_id, *, direction: str | None = None):
        """Проверяет право редактирования случаев владельца"""
        if direction is not None and not UserAccessService.direction_allowed(user, direction):
            return False
        if user.role == "superadmin":
            return True
        if user.role != "editor":
            return False
        if owner_id == user.id:
            return True
        return (
            await session.scalar(
                select(User.id).where(
                    User.id == owner_id,
                    User.id.in_(UserAccessService.partner_ids(user.id)),
                )
            )
            is not None
        )

    @staticmethod
    async def editable_owner_ids(session, user, direction: str) -> set[int] | None:
        """Возвращает владельцев одним запросом, None означает доступ администратора"""
        if user.role == "superadmin":
            return None
        if user.role != "editor" or not UserAccessService.direction_allowed(user, direction):
            return set()
        return {
            user.id,
            *(await session.scalars(UserAccessService.partner_ids(user.id))).all(),
        }

    @staticmethod
    async def validate_case_owner(session, owner_id, direction, *, lock=False):
        """Проверяет владельца; при создании защищает выбор его текущей команды"""
        owner = await session.get(User, owner_id, populate_existing=True, with_for_update=lock)
        if (
            not owner
            or not owner.is_active
            or owner.role not in ("editor", "superadmin")
            or (owner.role != "superadmin" and owner.direction not in (direction, "both"))
        ):
            raise ValueError(
                "Выберите действующего ответственного с правом редактирования из своего раздела"
            )
        return owner
