from datetime import datetime, timedelta, timezone

import jwt
from pwdlib import PasswordHash

from .config import settings

ALGORITHM = "HS256"
password_hash = PasswordHash.recommended()


def hash_password(password: str) -> str:
    return password_hash.hash(password)


def verify_password(password: str, hashed: str) -> bool:
    try:
        return password_hash.verify(password, hashed)
    except (ValueError, TypeError):
        return False


def issue_token(user_id: str) -> tuple[str, int]:
    seconds = settings.access_token_minutes * 60
    now = datetime.now(timezone.utc)
    token = jwt.encode({"sub": user_id, "iat": now, "exp": now + timedelta(seconds=seconds)}, settings.app_secret_key, algorithm=ALGORITHM)
    return token, seconds


def decode_token(token: str) -> str | None:
    try:
        payload = jwt.decode(token, settings.app_secret_key, algorithms=[ALGORITHM], options={"require": ["sub", "exp"]})
        return payload.get("sub")
    except jwt.InvalidTokenError:
        return None
