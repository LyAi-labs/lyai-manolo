from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import User
from ..schemas import LoginIn, TokenOut, UserOut, LangIn, SwitchRoleIn
from ..auth import (
    verify_password, create_token, get_current_user, is_real_teacher, serialize_user,
)

router = APIRouter(tags=["auth"])


@router.post("/auth/login", response_model=TokenOut)
def login(data: LoginIn, db: Session = Depends(get_db)):
    ident = data.identifier.strip()
    user = (
        db.query(User)
        .filter((User.email == ident.lower()) | (User.username == ident))
        .first()
    )
    if not user or not verify_password(data.password, user.hashed_password):
        raise HTTPException(status_code=401, detail="Credenciales inválidas")

    view_role = "student" if (is_real_teacher(user) and data.as_role == "student") else None
    user._view_role = view_role
    return {
        "access_token": create_token(user.id, view_role=view_role),
        "token_type": "bearer",
        "user": serialize_user(user),
    }


@router.get("/auth/me", response_model=UserOut)
def me(user: User = Depends(get_current_user)):
    return serialize_user(user)


@router.post("/auth/switch-role", response_model=TokenOut)
def switch_role(data: SwitchRoleIn, user: User = Depends(get_current_user)):
    """Permite a Manolo e Ignacio alternar entre Profesor y Alumno sin mutar users.role."""
    if not is_real_teacher(user):
        raise HTTPException(status_code=403, detail="Solo profesor puede cambiar de rol")
    view_role = "student" if data.as_role == "student" else None
    user._view_role = view_role
    return {
        "access_token": create_token(user.id, view_role=view_role),
        "token_type": "bearer",
        "user": serialize_user(user),
    }


@router.patch("/me/lang", response_model=UserOut)
def set_lang(data: LangIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if data.lang not in ("es", "fr"):
        raise HTTPException(status_code=400, detail="Idioma no soportado")
    vr = getattr(user, "_view_role", None)
    user.lang = data.lang
    db.commit()
    db.refresh(user)
    user._view_role = vr
    return serialize_user(user)
