import datetime

import bcrypt
import jwt
from fastapi import Depends, HTTPException
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from sqlalchemy.orm import Session

from .config import settings
from .database import get_db
from .models import User

bearer = HTTPBearer(auto_error=True)
ADMIN_ROLES = ("admin", "teacher")


def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode(), bcrypt.gensalt()).decode()


def verify_password(password: str, hashed: str) -> bool:
    try:
        return bcrypt.checkpw(password.encode(), hashed.encode())
    except Exception:
        return False


def is_real_teacher(user: User) -> bool:
    return user.role in ADMIN_ROLES


def effective_role(user: User) -> str:
    if is_real_teacher(user) and getattr(user, "_view_role", None) == "student":
        return "student"
    return user.role


def is_effective_teacher(user: User) -> bool:
    return effective_role(user) in ADMIN_ROLES


def serialize_user(user: User) -> dict:
    return {
        "id": user.id,
        "email": user.email,
        "username": user.username,
        "name": user.name,
        "role": effective_role(user),
        "real_role": user.role,
        "can_switch_role": is_real_teacher(user),
        "level": user.level,
        "streak": user.streak or 0,
        "lessons_done": user.lessons_done or 0,
        "hours": user.hours or 0,
        "lang": user.lang or "es",
    }


def create_token(sub: int, view_role: str | None = None) -> str:
    exp = datetime.datetime.utcnow() + datetime.timedelta(minutes=settings.JWT_EXPIRE_MIN)
    payload: dict = {"sub": str(sub), "exp": exp}
    if view_role == "student":
        payload["view_role"] = "student"
    return jwt.encode(payload, settings.JWT_SECRET, algorithm="HS256")


def get_current_user(
    cred: HTTPAuthorizationCredentials = Depends(bearer),
    db: Session = Depends(get_db),
) -> User:
    try:
        payload = jwt.decode(cred.credentials, settings.JWT_SECRET, algorithms=["HS256"])
        uid = int(payload["sub"])
    except Exception:
        raise HTTPException(status_code=401, detail="Token inválido")
    user = db.get(User, uid)
    if not user:
        raise HTTPException(status_code=401, detail="Usuario no existe")
    # Atributo transitorio (no columna SQLAlchemy): nunca persiste a BD en db.commit().
    user._view_role = payload.get("view_role") if is_real_teacher(user) else None
    return user
