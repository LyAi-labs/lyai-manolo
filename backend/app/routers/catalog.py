import json
import calendar as _cal
from datetime import datetime, timedelta, date as date_cls, timezone
from typing import Optional
from zoneinfo import ZoneInfo

import jwt
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import (
    ClassType, Lesson, Vocab, LessonProgress, User, ClassReport, Booking, TeacherSchedule
)
from ..schemas import ClassTypeOut, LessonOut
from ..curriculum import audio_slug
from ..auth import get_current_user, effective_role, is_effective_teacher, is_real_teacher
from ..config import settings

router = APIRouter(tags=["catalog"])

MADRID_TZ = ZoneInfo("Europe/Madrid")

# Horario semanal por defecto de Manolo (hora Madrid). weekday(): 0=lunes … 6=domingo.
DEFAULT_WEEK_SLOTS: dict[int, list[str]] = {
    0: ["09:00", "10:00", "11:00", "12:00", "15:00", "16:00", "17:00", "18:00", "19:00", "20:00"],
    1: ["09:00", "10:00", "11:00", "12:00", "15:00", "16:00", "17:00", "18:00", "19:00", "20:00"],
    2: ["09:00", "10:00", "11:00", "12:00", "15:00", "16:00", "17:00", "18:00", "19:00", "20:00"],
    3: ["09:00", "10:00", "11:00", "12:00", "15:00", "16:00", "17:00", "18:00", "19:00", "20:00"],
    4: ["09:00", "10:00", "11:00", "12:00", "15:00", "16:00", "17:00", "18:00", "19:00"],
    5: ["10:00", "11:00", "12:00"],
    6: [],
}


def ref_today() -> date_cls:
    raw = (settings.DEMO_TODAY or "").strip()
    if raw:
        try:
            return datetime.strptime(raw, "%Y-%m-%d").date()
        except ValueError:
            pass
    return datetime.now(MADRID_TZ).date()


def get_week_slots(db: Session) -> dict[int, list[str]]:
    out = {k: list(v) for k, v in DEFAULT_WEEK_SLOTS.items()}
    rows = db.query(TeacherSchedule).all()
    for r in rows:
        if 0 <= r.dow <= 6:
            try:
                parsed = json.loads(r.slots_json or "[]")
                if isinstance(parsed, list):
                    out[r.dow] = sorted(str(x) for x in parsed)
            except Exception:
                pass
    return out


def ice_servers_config() -> list[dict]:
    servers: list[dict] = []
    stuns = [u.strip() for u in (settings.WEBRTC_STUN_URLS or "").split(",") if u.strip()]
    if stuns:
        servers.append({"urls": stuns})
    if settings.WEBRTC_TURN_URL:
        entry: dict = {"urls": [u.strip() for u in settings.WEBRTC_TURN_URL.split(",") if u.strip()]}
        if settings.WEBRTC_TURN_SECRET:
            # coturn use-auth-secret (TURN REST API): credencial efímera HMAC-SHA1, caduca en 12 h.
            import base64, hashlib, hmac, time
            username = f"{int(time.time()) + 12 * 3600}:aula"
            digest = hmac.new(settings.WEBRTC_TURN_SECRET.encode(), username.encode(), hashlib.sha1).digest()
            entry["username"] = username
            entry["credential"] = base64.b64encode(digest).decode()
        elif settings.WEBRTC_TURN_USER:
            entry["username"] = settings.WEBRTC_TURN_USER
        if settings.WEBRTC_TURN_PASS and not settings.WEBRTC_TURN_SECRET:
            entry["credential"] = settings.WEBRTC_TURN_PASS
        servers.append(entry)
    return servers


def _authorize_aula(aula_id: str, user: User, db: Session) -> tuple[Booking | None, User | None]:
    """Comprueba acceso al aula (evita IDOR). Si aula_id es numérico, exige ser dueño o profesor real."""
    is_teacher = is_real_teacher(user)
    if aula_id.isdigit():
        booking = db.get(Booking, int(aula_id))
        if not booking:
            raise HTTPException(status_code=404, detail="Clase no encontrada")
        if not is_teacher and booking.user_id != user.id:
            raise HTTPException(status_code=403, detail="No tienes acceso a esta clase")
        student = db.get(User, booking.user_id) if booking.user_id else None
        if student and student.role != "student":
            student = None
        return booking, student
    # Sala no numérica (ej. demo o práctica): permitida a usuarios autenticados
    return None, (None if is_effective_teacher(user) else user)


@router.post("/lessons/{lesson_id}/complete")
def complete_lesson(lesson_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if not db.get(Lesson, lesson_id):
        raise HTTPException(status_code=404, detail="Lección no encontrada")
    exists = db.query(LessonProgress).filter_by(user_id=user.id, lesson_id=lesson_id).first()
    if not exists:
        db.add(LessonProgress(user_id=user.id, lesson_id=lesson_id, completed_at=datetime.utcnow().isoformat()))
        db.commit()
    return {"ok": True}


@router.get("/me/progress")
def my_progress(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    ids = [p.lesson_id for p in db.query(LessonProgress).filter_by(user_id=user.id).all()]
    return {"completed": ids, "count": len(ids)}


@router.get("/me/progress/weekly")
def weekly_progress(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Lecciones completadas por día en los últimos 7 días (desde completed_at)."""
    today = ref_today()
    days = [today - timedelta(days=i) for i in range(6, -1, -1)]
    counts = {d.isoformat(): 0 for d in days}
    for p in db.query(LessonProgress).filter_by(user_id=user.id).all():
        if p.completed_at and p.completed_at[:10] in counts:
            counts[p.completed_at[:10]] += 1
    # dow al estilo JS getDay(): domingo=0 … sábado=6
    return {"days": [{"date": d.isoformat(), "dow": (d.weekday() + 1) % 7, "count": counts[d.isoformat()]} for d in days]}


@router.get("/me/homework")
def my_homework(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rep = (
        db.query(ClassReport)
        .filter_by(student_id=user.id)
        .order_by(ClassReport.id.desc())
        .first()
    )
    if not rep:
        return {"has": False}
    return {"has": True, "created_at": rep.created_at, "material": json.loads(rep.material)}


@router.get("/class-types", response_model=list[ClassTypeOut])
def class_types(db: Session = Depends(get_db)):
    return db.query(ClassType).all()


def _booked_for(db: Session, date_str: str) -> set:
    rows = (
        db.query(Booking)
        .filter(Booking.date == date_str, Booking.status.in_(["pending", "confirmed"]))
        .all()
    )
    return {b.time for b in rows}


@router.get("/availability")
def availability(date: Optional[str] = None, db: Session = Depends(get_db)):
    """Horas de un día = horario de Manolo menos lo ya reservado (pending/confirmed)."""
    target = (date or "").strip() or ref_today().isoformat()
    try:
        d = datetime.strptime(target, "%Y-%m-%d").date()
    except ValueError:
        return {"date": target, "slots": []}
    if d < ref_today():
        return {"date": target, "slots": []}
    week_slots = get_week_slots(db)
    booked = _booked_for(db, target)
    slots = [{"time": t, "is_booked": t in booked} for t in week_slots.get(d.weekday(), [])]
    return {"date": target, "slots": slots}


@router.get("/availability/month")
def availability_month(ym: str, db: Session = Depends(get_db)):
    """Estado de cada día del mes (para los puntos del calendario)."""
    try:
        year, month = int(ym[:4]), int(ym[5:7])
        ndays = _cal.monthrange(year, month)[1]
    except (ValueError, _cal.IllegalMonthError):
        return {"month": ym, "days": []}
    today = ref_today()
    week_slots = get_week_slots(db)
    booked_by_date: dict[str, set] = {}
    rows = (
        db.query(Booking)
        .filter(Booking.date.like(f"{ym}-%"), Booking.status.in_(["pending", "confirmed"]))
        .all()
    )
    for b in rows:
        booked_by_date.setdefault(b.date, set()).add(b.time)
    days = []
    for dnum in range(1, ndays + 1):
        d = date_cls(year, month, dnum)
        ds = d.isoformat()
        total = week_slots.get(d.weekday(), [])
        free = [t for t in total if t not in booked_by_date.get(ds, set())]
        if d < today or not total:
            state = "none"
        elif len(free) == 0:
            state = "full"
        elif len(free) <= 2:
            state = "few"
        else:
            state = "available"
        days.append({"date": ds, "day": dnum, "dow": (d.weekday() + 1) % 7, "state": state, "free": len(free)})
    return {"month": ym, "days": days}


@router.get("/catalog/stats")
def catalog_stats(db: Session = Depends(get_db)):
    """Conteos reales del catálogo para las tarjetas de Biblioteca."""
    return {
        "lessons": db.query(Lesson).count(),
        "exercises": db.query(Lesson).filter(Lesson.type == "ejercicio").count(),
        "videos": db.query(Lesson).filter(Lesson.type == "video").count(),
        "audios": db.query(Vocab).count(),
    }


@router.get("/lessons", response_model=list[LessonOut])
def lessons(level: Optional[str] = None, db: Session = Depends(get_db)):
    q = db.query(Lesson)
    if level and level != "Todos":
        q = q.filter(Lesson.level == level)
    return q.all()


@router.get("/lessons/{lesson_id}", response_model=LessonOut)
def lesson_detail(lesson_id: int, db: Session = Depends(get_db)):
    lesson = db.get(Lesson, lesson_id)
    if not lesson:
        raise HTTPException(status_code=404, detail="Lección no encontrada")
    return lesson


@router.get("/lessons/{lesson_id}/vocab")
def lesson_vocab(lesson_id: int, db: Session = Depends(get_db)):
    rows = db.query(Vocab).filter(Vocab.lesson_id == lesson_id).order_by(Vocab.idx).all()
    return [
        {"fr": v.fr, "es": v.es, "audio": f"/audio/vocab/{audio_slug(v.fr)}.ogg"}
        for v in rows
    ]


@router.get("/aula/{aula_id}")
def aula(aula_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    booking, student = _authorize_aula(aula_id, user, db)
    title = "Clase 1-a-1"
    if booking:
        ct = booking.class_type.name if booking.class_type else "Clase"
        lvl = f" {booking.level}" if booking.level else ""
        stu_name = f" · {student.name}" if student else ""
        title = f"{ct}{lvl}{stu_name}"
    return {
        "room": f"AulaFrancesManolo-{aula_id}",
        "room_key": str(aula_id),
        "title": title,
        "booking_id": booking.id if booking else None,
        "student_id": student.id if student else None,
        "student_name": student.name if student else None,
        "ice_servers": ice_servers_config(),
    }


@router.post("/aula/{aula_id}/ws-ticket")
def aula_ws_ticket(aula_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Emite un ticket efímero HS256 (60 s) ligado a sala+usuario+rol para Yjs y WebRTC."""
    _authorize_aula(aula_id, user, db)
    exp = datetime.now(timezone.utc) + timedelta(seconds=60)
    payload = {
        "kind": "ws_ticket",
        "sub": str(user.id),
        "name": user.name,
        "role": effective_role(user),
        "room": str(aula_id),
        "exp": int(exp.timestamp()),
    }
    ticket = jwt.encode(payload, settings.JWT_SECRET, algorithm="HS256")
    return {
        "ticket": ticket,
        "expires_in": 60,
        "room": str(aula_id),
        "ice_servers": ice_servers_config(),
    }
