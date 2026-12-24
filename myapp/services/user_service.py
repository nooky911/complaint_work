from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from myapp.auth.security import verify_password, get_password_hash
from myapp.database.transactional import transactional
from myapp.database.query_builders.profile_case_queries import CASE_STATUS_RULES
from myapp.models.user import User
from myapp.schemas.users import CurrentUserProfile, UserPasswordChange, UserProfileResponse
from myapp.services.user_access_service import UserAccessService


class UserService:
    @staticmethod
    async def get_profile(session: AsyncSession, current_user: User) -> CurrentUserProfile:
        """Собирает профиль, напарников и правила отображения статусов"""
        user_data = UserProfileResponse.model_validate(current_user)
        partners = (
            await session.execute(
                UserAccessService.partner_ids(current_user.id).add_columns(User.full_name, User.login)
            )
        ).all()
        user_data.partner_ids = [partner.id for partner in partners]
        user_data.partner_names = [
            partner.full_name or partner.login for partner in partners
        ]
        return CurrentUserProfile(
            **user_data.model_dump(),
            case_status_rules=await session.scalar(CASE_STATUS_RULES),
        )

    @staticmethod
    async def get_by_login(
        session: AsyncSession,
        login: str,
    ) -> User | None:
        stmt = select(User).where(User.login == login)
        result = await session.execute(stmt)
        return result.scalar_one_or_none()

    @staticmethod
    @transactional
    async def change_password(
        session: AsyncSession, user: User, data: UserPasswordChange
    ) -> User:
        """Меняет пароль и отзывает ранее выданные сеансы"""
        user = await session.get(User, user.id, populate_existing=True, with_for_update=True)
        if user is None or not user.is_active or not verify_password(data.old_password, user.hashed_password):
            raise ValueError("Старый пароль указан неверно")

        if data.old_password == data.new_password:
            raise ValueError("Новый пароль не может совпадать со старым")

        user.hashed_password = get_password_hash(data.new_password)
        user.auth_version += 1
        return user

    @staticmethod
    async def get_all_active_users(session: AsyncSession) -> list[User]:
        """Возвращает список всех активных пользователей"""
        stmt = select(User).where(User.is_active == True).order_by(User.full_name)
        result = await session.execute(stmt)
        return list(result.scalars().all())
