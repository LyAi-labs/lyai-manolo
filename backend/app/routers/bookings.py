from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import Booking, ClassScript, ClassType, User
from ..schemas import BookingOut, BookingIn
from ..auth import get_current_user
from .. import tg
from .catalog import ref_today, get_week_slots
from .scripts import script_image_url

router = APIRouter(tags=["bookings"])


def _serialize(b: Booking, db: Session | None = None) -> dict:
    script = None
    if db is not None:
        script = (
            db.query(ClassScript)
            .filter(ClassScript.booking_id == b.id, ClassScript.share_with_student.is_(True))
            .order_by(ClassScript.id.desc())
            .first()
        )
    return {
        "id": b.id,
        "type": b.class_type.name if b.class_type else "",
        "level": b.level or "",
        "when": b.when_label or f"{b.date} · {b.time}",
        "date": b.date or "",
        "time": b.time or "",
        "payment": b.payment_status,
        "status": b.status,
        "room": b.room,
        "script_id": script.id if script else None,
        "script_title": script.title if script else None,
        "image_url": script_image_url(script) if script else None,
    }


@router.get("/bookings", response_model=list[BookingOut])
def my_bookings(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.query(Booking).filter(Booking.user_id == user.id).all()
    return [_serialize(b, db) for b in rows]


@router.post("/bookings", response_model=BookingOut)
def create_booking(
    data: BookingIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ct = db.get(ClassType, data.class_type_id)
    if not ct:
        raise HTTPException(status_code=404, detail="Tipo de clase no existe")

    try:
        target_day = datetime.strptime(data.date, "%Y-%m-%d").date()
    except ValueError:
        raise HTTPException(status_code=400, detail="Fecha inválida (YYYY-MM-DD)")

    if target_day < ref_today():
        raise HTTPException(status_code=400, detail="No puedes reservar en una fecha pasada")

    week_slots = get_week_slots(db)
    allowed = week_slots.get(target_day.weekday(), [])
    if data.time not in allowed:
        raise HTTPException(status_code=400, detail="Hora fuera del horario disponible de Manolo")

    clash = (
        db.query(Booking)
        .filter(
            Booking.date == data.date,
            Booking.time == data.time,
            Booking.status.in_(["pending", "confirmed"]),
        )
        .first()
    )
    if clash:
        raise HTTPException(status_code=409, detail="Esa franja ya está reservada")

    b = Booking(
        user_id=user.id,
        class_type_id=ct.id,
        date=data.date,
        time=data.time,
        level=user.level,
        status="pending",  # nace pendiente → la confirma Manolo (panel o Telegram dedicado)
        payment_status="pending",
        room=f"AulaFrancesManolo-{user.id}-{data.date}-{data.time}",
        when_label=f"{data.date} · {data.time}",
    )
    db.add(b)
    db.commit()
    db.refresh(b)
    try:
        tg.notify_new_booking(b, user.name)
    except Exception:
        pass
    return _serialize(b)
