import jwt
from datetime import datetime, timedelta, timezone

from myapp.config import settings

ALGORITHM = "HS256"


def create_access_token(
    data: dict,
) -> str:
    """Создать JWT-токен с истечением по времени"""
    to_encode = data.copy()
    expire = datetime.now(timezone.utc) + timedelta(
        minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES
    )
    to_encode.update({"exp": expire})
    encoded_jwt = jwt.encode(
        to_encode,
        settings.SECRET_KEY,
        algorithm=ALGORITHM,
    )
    return encoded_jwt


def decode_token(token: str) -> dict | None:
    """Декодирует JWT токен и возвращает payload или None при ошибках"""
    try:
        payload = jwt.decode(
            token,
            settings.SECRET_KEY,
            algorithms=[ALGORITHM],
        )
        return payload
    except jwt.ExpiredSignatureError:
        return None
    except jwt.InvalidAlgorithmError:
        return None
    except jwt.PyJWTError:
        return None


def case_avatar_claims(viewer, case_id: int, owner_id: int) -> dict:
    """Связывает разрешение на фото с сеансом, случаем и ответственным"""
    return {
        "purpose": "case-owner-avatar",
        "viewer_id": viewer.id,
        "viewer_ver": viewer.auth_version,
        "case_id": case_id,
        "owner_id": owner_id,
    }


def case_avatar_grant(viewer, case_id: int, owner_id: int) -> str:
    """Подписывает разрешение для уже доступной строки списка или карточки"""
    return create_access_token(case_avatar_claims(viewer, case_id, owner_id))
