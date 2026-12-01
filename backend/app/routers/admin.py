import json
import re
import secrets
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, Body
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import Booking, ClassScript, User, Lesson, LessonProgress, ClassReport, TeacherSchedule
from ..auth import get_current_user, hash_password, is_effective_teacher
from ..schemas import UserOut, StudentCreate, StudentCreated, FinalizeIn
from ..gemini import generate_json
from .catalog import ref_today, get_week_slots
from .scripts import script_image_url

router = APIRouter(tags=["admin"])

HHMM_RE = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")


def require_admin(user: User = Depends(get_current_user)) -> User:
    if not is_effective_teacher(user):
        raise HTTPException(status_code=403, detail="Solo el profesor puede acceder")
    return user


# --- Confirmación de reservas (Manolo · panel + Telegram dedicado) -----------

def _booking_row(b: Booking) -> dict:
    return {
        "id": b.id,
        "student": b.user.name if b.user else "—",
        "type": f"{b.class_type.name} {b.level or ''}".strip() if b.class_type else (b.level or ""),
        "when": b.when_label or f"{b.date} · {b.time}",
        "date": b.date,
        "time": b.time,
        "status": b.status,
    }


@router.get("/admin/bookings/pending")
def pending_bookings(admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    rows = (
        db.query(Booking)
        .filter(Booking.status == "pending")
        .order_by(Booking.date, Booking.time)
        .all()
    )
    return [_booking_row(b) for b in rows]


def _set_status(db: Session, booking_id: int, new_status: str) -> dict:
    b = db.get(Booking, booking_id)
    if not b:
        raise HTTPException(status_code=404, detail="Reserva no encontrada")
    b.status = new_status
    db.commit()
    db.refresh(b)
    return _booking_row(b)


@router.post("/admin/bookings/{booking_id}/confirm")
def confirm_booking(booking_id: int, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    return _set_status(db, booking_id, "confirmed")


@router.post("/admin/bookings/{booking_id}/reject")
def reject_booking(booking_id: int, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    return _set_status(db, booking_id, "rejected")


@router.post("/admin/classes/finalize")
def finalize_class(data: FinalizeIn, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    stu = db.get(User, data.student_id)
    if not stu or stu.role != "student":
        raise HTTPException(status_code=404, detail="Alumno no encontrado")
    prompt = (
        f"Eres el asistente de Manolo, profesor de francés. Acaba de dar una clase particular a "
        f"{stu.name} (nivel {stu.level or 'A1'}). Notas del profesor sobre la clase de hoy:\n"
        f"{data.notes[:4000]}\n\n"
        "Genera material de seguimiento para el alumno. Devuelve SOLO un JSON con esta forma exacta: "
        '{"resumen": "2-3 frases resumiendo la clase", '
        '"ejercicios": ["3 a 5 ejercicios cortos"], '
        '"flashcards": [{"fr": "palabra o frase en francés", "es": "traducción"}], '
        '"deberes": "1-2 frases con la tarea para la próxima clase"}. '
        "Incluye 5-8 flashcards. Instrucciones en español; ejemplos, vocabulario y flashcards en francés. "
        "Adáptalo al nivel del alumno."
    )
    try:
        material = generate_json(prompt)
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"La IA no pudo generar el material: {str(e)[:120]}")
    rep = ClassReport(
        student_id=stu.id,
        teacher_notes=data.notes,
        material=json.dumps(material, ensure_ascii=False),
        created_at=datetime.utcnow().isoformat(),
    )
    db.add(rep)
    db.commit()
    db.refresh(rep)
    return {"id": rep.id, "student": stu.name, "material": material}


@router.get("/admin/today")
def today(admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    today_str = ref_today().isoformat()
    rows = (
        db.query(Booking)
        .filter(
            Booking.date == today_str,
            Booking.status.in_(["pending", "confirmed", "completed"]),
        )
        .order_by(Booking.time)
        .all()
    )
    out = []
    for b in rows:
        sc = (
            db.query(ClassScript)
            .filter(ClassScript.booking_id == b.id)
            .order_by(ClassScript.id.desc())
            .first()
        )
        out.append({
            "id": b.id,
            "student_id": b.user_id,
            "time": b.time,
            "student": b.user.name if b.user else None,
            "type": f"{b.class_type.name} {b.level or ''}".strip() if b.class_type else (b.level or ""),
            "status": b.status,
            "date": b.date,
            "script_id": sc.id if sc else None,
            "script_title": sc.title if sc else None,
            "image_url": script_image_url(sc) if sc else None,
        })
    return out


@router.get("/admin/schedule")
def get_schedule(admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    """Devuelve el horario semanal de Manolo (0=lunes .. 6=domingo)."""
    week = get_week_slots(db)
    return {"days": [{"dow": d, "slots": week[d]} for d in range(7)]}


@router.put("/admin/schedule")
def update_schedule(
    payload: dict = Body(...),
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    """Guarda el horario semanal editable de Manolo."""
    days = payload.get("days")
    if not isinstance(days, list):
        raise HTTPException(status_code=400, detail="Formato inválido: se espera days[]")
    for item in days:
        dow = item.get("dow")
        slots = item.get("slots", [])
        if not isinstance(dow, int) or not (0 <= dow <= 6) or not isinstance(slots, list):
            raise HTTPException(status_code=400, detail="Día o franjas inválidas")
        clean = sorted({str(s).strip() for s in slots if HHMM_RE.match(str(s).strip())})
        row = db.query(TeacherSchedule).filter_by(dow=dow).first()
        if not row:
            row = TeacherSchedule(dow=dow, slots_json=json.dumps(clean))
            db.add(row)
        else:
            row.slots_json = json.dumps(clean)
    db.commit()
    week = get_week_slots(db)
    return {"ok": True, "days": [{"dow": d, "slots": week[d]} for d in range(7)]}


@router.get("/admin/stats")
def stats(admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    return {
        "students": db.query(User).filter(User.role == "student").count(),
        "classesWeek": db.query(Booking).filter(Booking.status.in_(["pending", "confirmed", "completed"])).count(),
        "materials": db.query(Lesson).count(),
    }


@router.get("/admin/students", response_model=list[UserOut])
def list_students(admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    return db.query(User).filter(User.role == "student").order_by(User.name).all()


@router.get("/admin/students/{student_id}/progress")
def student_progress(student_id: int, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    stu = db.get(User, student_id)
    if not stu or stu.role != "student":
        raise HTTPException(status_code=404, detail="Alumno no encontrado")
    done_ids = {p.lesson_id for p in db.query(LessonProgress).filter_by(user_id=student_id).all()}
    lessons = db.query(Lesson).filter(Lesson.id.in_(done_ids)).all() if done_ids else []
    return {
        "student": {"id": stu.id, "name": stu.name, "level": stu.level},
        "completed": [{"id": lo.id, "title": lo.title, "level": lo.level} for lo in lessons],
        "count": len(done_ids),
    }


@router.post("/admin/students", response_model=StudentCreated)
def create_student(
    data: StudentCreate,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    email = data.email.strip().lower()
    if not email or not data.name.strip():
        raise HTTPException(status_code=400, detail="Nombre y email son obligatorios")
    if db.query(User).filter(User.email == email).first():
        raise HTTPException(status_code=409, detail="Ya existe una cuenta con ese email")

    temp_password = (data.password or "").strip() or secrets.token_urlsafe(6)
    student = User(
        email=email,
        name=data.name.strip(),
        role="student",
        level=(data.level or "A1"),
        hashed_password=hash_password(temp_password),
        created_at=datetime.utcnow().isoformat(),
    )
    db.add(student)
    db.commit()
    db.refresh(student)
    return {"student": student, "temp_password": temp_password}
