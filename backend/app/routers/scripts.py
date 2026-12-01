"""Guiones de clase (profesor privado + hoja alumno compartible) e imagen identificativa."""
import hashlib
import html
import json
import secrets
from datetime import datetime
from typing import Any, Optional

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field
from sqlalchemy import or_
from sqlalchemy.orm import Session, defer

from ..auth import get_current_user, is_effective_teacher
from ..database import get_db
from ..gemini import generate_image, generate_json
from ..models import Booking, ClassScript, StudyNote, User
from .catalog import ref_today

router = APIRouter(tags=["scripts"])

LEVELS = ("A1", "A2", "B1", "B2", "C1")

PALETTES = (
    ("#011D45", "#0366AC", "#03B6E3", "#DDF4FF"),
    ("#312E81", "#4F46E5", "#F43F5E", "#EEF2FF"),
    ("#064E3B", "#059669", "#F59E0B", "#ECFDF5"),
    ("#7C2D12", "#EA580C", "#38BDF8", "#FFF7ED"),
    ("#1E293B", "#334155", "#6366F1", "#F8FAFC"),
)


def _require_teacher(user: User = Depends(get_current_user)) -> User:
    if not is_effective_teacher(user):
        raise HTTPException(status_code=403, detail="Solo el profesor puede gestionar guiones")
    return user


def _can_student_read(s: ClassScript, user: User, db: Session) -> bool:
    if not s.share_with_student:
        return False
    if s.student_id == user.id:
        return True
    if s.booking_id:
        b = db.get(Booking, s.booking_id)
        if b and b.user_id == user.id:
            return True
    return False


def _editorial_svg(title: str, level: str, topic: str) -> bytes:
    """Portada vectorial editorial única y sin texto superpuesto por clase."""
    digest = hashlib.sha256(f"{title}|{level}|{topic}".encode("utf-8")).digest()
    bg, primary, accent, soft = PALETTES[digest[0] % len(PALETTES)]
    cx1 = 280 + (digest[1] % 220)
    cy1 = 180 + (digest[2] % 160)
    cx2 = 820 + (digest[3] % 220)
    cy2 = 340 + (digest[4] % 140)
    rot = -7 + (digest[5] % 14)

    # Motivo temático ligero en SVG (panadería/café, diálogo, viaje o cuaderno)
    low = f"{title} {topic}".lower()
    if any(k in low for k in ("boulanger", "café", "cafe", "pan", "restaur", "comida")):
        motif = f'''
  <g transform="translate(520 190)">
    <rect x="-150" y="95" width="300" height="22" rx="11" fill="{soft}" fill-opacity="0.26"/>
    <ellipse cx="0" cy="40" rx="118" ry="64" fill="{accent}" fill-opacity="0.92"/>
    <ellipse cx="-68" cy="48" rx="44" ry="34" fill="#FDE68A" fill-opacity="0.88" transform="rotate(-18 -68 48)"/>
    <ellipse cx="68" cy="48" rx="44" ry="34" fill="#FDE68A" fill-opacity="0.88" transform="rotate(18 68 48)"/>
    <ellipse cx="0" cy="34" rx="54" ry="44" fill="#FEF3C7" fill-opacity="0.95"/>
    <path d="M-30 -24 Q-15 -56 -32 -84 M10 -28 Q26 -60 8 -88 M48 -20 Q62 -52 46 -78" stroke="{soft}" stroke-width="6" stroke-linecap="round" fill="none" stroke-opacity="0.7"/>
  </g>'''
    elif any(k in low for k in ("viaj", "tren", "aeropuerto", "hotel", "ciudad", "rue")):
        motif = f'''
  <g transform="translate(560 155)">
    <path d="M40 30 L85 330 M40 30 L-5 330 M12 180 H68 M22 105 H58" stroke="{soft}" stroke-width="10" stroke-linecap="round" stroke-opacity="0.9"/>
    <circle cx="40" cy="22" r="14" fill="{accent}"/>
    <rect x="-130" y="330" width="340" height="14" rx="7" fill="{soft}" fill-opacity="0.3"/>
  </g>'''
    else:
        motif = f'''
  <g transform="translate(500 180)">
    <rect x="-110" y="20" width="210" height="130" rx="34" fill="{soft}" fill-opacity="0.92"/>
    <path d="M-40 150 L-62 192 L-2 150" fill="{soft}" fill-opacity="0.92"/>
    <rect x="-74" y="60" width="136" height="16" rx="8" fill="{primary}" fill-opacity="0.75"/>
    <rect x="-74" y="92" width="96" height="14" rx="7" fill="{primary}" fill-opacity="0.4"/>
    <rect x="65" y="135" width="190" height="115" rx="30" fill="{accent}" fill-opacity="0.95"/>
    <path d="M196 250 L216 286 L158 250" fill="{accent}" fill-opacity="0.95"/>
    <rect x="98" y="175" width="120" height="14" rx="7" fill="#FFFFFF" fill-opacity="0.88"/>
    <rect x="98" y="203" width="84" height="12" rx="6" fill="#FFFFFF" fill-opacity="0.55"/>
  </g>'''

    svg = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 675" width="1200" height="675">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="{bg}"/>
      <stop offset="100%" stop-color="{primary}"/>
    </linearGradient>
    <radialGradient id="glow1" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="{accent}" stop-opacity="0.48"/>
      <stop offset="100%" stop-color="{accent}" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="glow2" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="{soft}" stop-opacity="0.28"/>
      <stop offset="100%" stop-color="{soft}" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="1200" height="675" fill="url(#bg)"/>
  <circle cx="{cx1}" cy="{cy1}" r="290" fill="url(#glow2)"/>
  <circle cx="{cx2}" cy="{cy2}" r="310" fill="url(#glow1)"/>
  <g transform="translate(885 110) rotate({rot} 90 120)">
    <rect x="0" y="0" width="210" height="270" rx="28" fill="{soft}" fill-opacity="0.12" stroke="{soft}" stroke-opacity="0.32" stroke-width="3"/>
    <rect x="28" y="42" width="154" height="18" rx="9" fill="{soft}" fill-opacity="0.45"/>
    <rect x="28" y="78" width="112" height="14" rx="7" fill="{soft}" fill-opacity="0.3"/>
  </g>
  <rect x="78" y="510" width="52" height="12" rx="6" fill="#3B82F6"/>
  <rect x="138" y="510" width="52" height="12" rx="6" fill="#FFFFFF" fill-opacity="0.95"/>
  <rect x="198" y="510" width="52" height="12" rx="6" fill="#EF4444"/>{motif}
</svg>'''
    return svg.encode("utf-8")


def _generate_cover(image_prompt: str, title: str, level: str, topic: str, use_ai: bool = True) -> tuple[bytes, str, str]:
    if use_ai and image_prompt:
        res = generate_image(
            f"{image_prompt}. Style: warm editorial modern illustration for a French language class card, "
            "clean composition, rich natural lighting, NO text or words or letters rendered inside the image."
        )
        if res:
            return res[0], res[1], "gemini"
    return _editorial_svg(title, level, topic), "image/svg+xml", "svg"


def _safe_json_loads(raw: Optional[str], default: Any) -> Any:
    try:
        return json.loads(raw or "")
    except Exception:
        return default


def script_image_url(s: ClassScript) -> Optional[str]:
    if not s or not s.image_token:
        return None
    ver = hashlib.md5((s.updated_at or s.created_at or "").encode("utf-8")).hexdigest()[:8]
    return f"/api/scripts/{s.id}/image?t={s.image_token}&v={ver}"


def _serialize_script(s: ClassScript, for_teacher: bool, db: Session) -> dict:
    stu_name = s.student.name if s.student else None
    booking_when = None
    if s.booking:
        booking_when = s.booking.when_label or f"{s.booking.date} · {s.booking.time}"
    out = {
        "id": s.id,
        "title": s.title,
        "topic": s.topic,
        "level": s.level,
        "duration_min": s.duration_min,
        "student_id": s.student_id,
        "student_name": stu_name,
        "booking_id": s.booking_id,
        "booking_when": booking_when,
        "share_with_student": bool(s.share_with_student),
        "image_url": script_image_url(s),
        "image_source": s.image_source,
        "student_script": _safe_json_loads(s.student_script_json, {}),
        "created_at": s.created_at,
        "updated_at": s.updated_at,
    }
    if for_teacher:
        out["teacher_script"] = _safe_json_loads(s.teacher_script_json, {})
        out["image_prompt"] = s.image_prompt or ""
    return out


class ScriptGenerateIn(BaseModel):
    topic: str = Field(..., min_length=3, max_length=600)
    title: Optional[str] = Field(default=None, max_length=140)
    level: str = Field(default="A1", max_length=10)
    duration_min: int = Field(default=50, ge=15, le=120)
    student_id: Optional[int] = None
    booking_id: Optional[int] = None
    extra_notes: Optional[str] = Field(default="", max_length=1200)
    share_with_student: bool = True
    generate_ai_image: bool = True


class ScriptPatchIn(BaseModel):
    title: Optional[str] = Field(default=None, max_length=140)
    topic: Optional[str] = Field(default=None, max_length=600)
    level: Optional[str] = Field(default=None, max_length=10)
    duration_min: Optional[int] = Field(default=None, ge=15, le=120)
    student_id: Optional[int] = None
    booking_id: Optional[int] = None
    share_with_student: Optional[bool] = None
    teacher_script: Optional[dict] = None
    student_script: Optional[dict] = None


class RegenerateImageIn(BaseModel):
    prompt: Optional[str] = Field(default=None, max_length=500)
    use_ai: bool = True


@router.get("/scripts/bookings")
def list_script_bookings(
    admin: User = Depends(_require_teacher),
    db: Session = Depends(get_db),
):
    """Reservas recientes y próximas para vincular rápidamente un guion a una clase concreta."""
    today_s = ref_today().isoformat()
    rows = (
        db.query(Booking)
        .filter(Booking.status.in_(["pending", "confirmed", "completed"]))
        .order_by(Booking.date.desc(), Booking.time.desc())
        .limit(40)
        .all()
    )
    return [
        {
            "id": b.id,
            "student_id": b.user_id,
            "student_name": b.user.name if b.user else "—",
            "level": b.level or (b.user.level if b.user else "A1") or "A1",
            "type": b.class_type.name if b.class_type else "Clase",
            "date": b.date,
            "time": b.time,
            "when": b.when_label or f"{b.date} · {b.time}",
            "is_upcoming": (b.date or "") >= today_s,
            "status": b.status,
        }
        for b in rows
    ]


@router.get("/scripts")
def list_scripts(
    student_id: Optional[int] = None,
    booking_id: Optional[int] = None,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    q = db.query(ClassScript).options(defer(ClassScript.image_bytes))
    is_teacher = is_effective_teacher(user)
    if is_teacher:
        if student_id:
            q = q.filter(ClassScript.student_id == student_id)
        if booking_id:
            q = q.filter(ClassScript.booking_id == booking_id)
    else:
        my_booking_ids = [
            b.id for b in db.query(Booking.id).filter(Booking.user_id == user.id).all()
        ]
        conds = [ClassScript.student_id == user.id]
        if my_booking_ids:
            conds.append(ClassScript.booking_id.in_(my_booking_ids))
        q = q.filter(ClassScript.share_with_student.is_(True), or_(*conds))
        if booking_id:
            q = q.filter(ClassScript.booking_id == booking_id)

    rows = q.order_by(ClassScript.id.desc()).limit(60).all()
    return [_serialize_script(s, for_teacher=is_teacher, db=db) for s in rows]


@router.get("/scripts/{script_id}")
def get_script(
    script_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    s = db.query(ClassScript).options(defer(ClassScript.image_bytes)).filter_by(id=script_id).first()
    if not s:
        raise HTTPException(status_code=404, detail="Guion no encontrado")
    is_teacher = is_effective_teacher(user)
    if not is_teacher and not _can_student_read(s, user, db):
        raise HTTPException(status_code=403, detail="Sin acceso a este guion")
    return _serialize_script(s, for_teacher=is_teacher, db=db)


@router.post("/scripts/generate")
def generate_script(
    data: ScriptGenerateIn,
    admin: User = Depends(_require_teacher),
    db: Session = Depends(get_db),
):
    booking: Optional[Booking] = None
    if data.booking_id:
        booking = db.get(Booking, data.booking_id)
        if not booking:
            raise HTTPException(status_code=404, detail="Reserva no encontrada")

    target_sid = data.student_id or (booking.user_id if booking else None)
    student: Optional[User] = None
    if target_sid:
        student = db.get(User, target_sid)
        if not student or student.role != "student":
            raise HTTPException(status_code=404, detail="Alumno no encontrado")

    level = (data.level or (booking.level if booking else None) or (student.level if student else None) or "A1").upper()
    if level not in LEVELS:
        level = "A1"

    student_ctx = f"{student.name} (nivel {student.level or level})" if student else f"Alumno nivel {level}"
    booking_ctx = f"Reserva: {booking.date} {booking.time} ({booking.class_type.name if booking.class_type else 'Clase'})" if booking else "Clase sin reserva fija"

    prompt = (
        "Eres el director pedagógico asistente de Manolo, profesor nativo de francés que enseña en español.\n"
        f"Prepara una clase concreta para: {student_ctx}. {booking_ctx}. Duración total: {data.duration_min} minutos.\n"
        f"Tema concreto de esta sesión: {data.topic.strip()}\n"
        + (f"Notas del profesor: {data.extra_notes.strip()}\n" if data.extra_notes else "")
        + "\nDevuelve ÚNICAMENTE un JSON válido con esta estructura exacta (sin markdown):\n"
        "{\n"
        '  "title": "Título corto y evocador de la clase (máx 60 caracteres)",\n'
        '  "teacher_script": {\n'
        '    "objective": "Objetivo pedagógico concreto para Manolo en 1-2 frases",\n'
        '    "prep_notes": "Qué tener preparado antes de abrir el aula",\n'
        '    "blocks": [\n'
        '      {"time_range": "0-8 min", "phase": "Rompehielos", "teacher_says": "Qué dice o pregunta Manolo", "student_does": "Qué responde o hace el alumno", "tips": "Clave didáctica"},\n'
        '      {"time_range": "8-22 min", "phase": "Presentación", "teacher_says": "...", "student_does": "...", "tips": "..."},\n'
        '      {"time_range": "22-40 min", "phase": "Práctica guiada", "teacher_says": "...", "student_does": "...", "tips": "..."},\n'
        '      {"time_range": "40-50 min", "phase": "Cierre y reto", "teacher_says": "...", "student_does": "...", "tips": "..."}\n'
        "    ],\n"
        '    "common_traps": ["3 errores o falsos amigos típicos de hispanohablantes en este tema"],\n'
        '    "whiteboard_items": ["4-5 elementos cortos para escribir o pegar en la pizarra Excalidraw"],\n'
        '    "plan_b": "Alternativa rápida si el alumno termina pronto o se bloquea"\n'
        "  },\n"
        '  "student_script": {\n'
        '    "headline": "Título amigable de la ficha del alumno",\n'
        '    "objective": "Qué vas a dominar al acabar esta clase (en 2ª persona)",\n'
        '    "warm_up": "Pregunta o mini-reto de calentamiento antes de entrar",\n'
        '    "key_phrases": [{"fr": "Frase útil en francés", "es": "Traducción clara al español"}],\n'
        '    "mini_activity": "Descripción clara de la actividad/role-play de hoy",\n'
        '    "homework_hint": "Pequeña pista de repaso para después de la clase"\n'
        "  },\n"
        '  "image_prompt": "Detailed visual scene prompt in English for an identifying cover artwork representing this exact class topic (warm editorial illustration, French atmosphere, vibrant yet balanced palette, no text or words)"\n'
        "}\n"
        f"Ajusta exactamente los time_range a {data.duration_min} minutos totales. Incluye 6 key_phrases útiles. "
        "El teacher_script es PRIVADO para Manolo; el student_script es la hoja limpia que verá el alumno."
    )

    try:
        generated = generate_json(prompt, timeout=30)
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"No se pudo generar el guion con IA: {str(e)[:140]}")

    title = (data.title or generated.get("title") or data.topic[:60]).strip()[:140]
    teacher_script = generated.get("teacher_script") if isinstance(generated.get("teacher_script"), dict) else {}
    student_script = generated.get("student_script") if isinstance(generated.get("student_script"), dict) else {}
    image_prompt = str(generated.get("image_prompt") or f"Editorial French lesson scene about {data.topic}").strip()[:500]

    img_bytes, img_mime, img_source = _generate_cover(
        image_prompt, title=title, level=level, topic=data.topic, use_ai=data.generate_ai_image
    )

    now_iso = datetime.utcnow().isoformat()
    row = ClassScript(
        student_id=student.id if student else None,
        booking_id=booking.id if booking else None,
        author_id=admin.id,
        title=title,
        topic=data.topic.strip(),
        level=level,
        duration_min=data.duration_min,
        teacher_script_json=json.dumps(teacher_script, ensure_ascii=False),
        student_script_json=json.dumps(student_script, ensure_ascii=False),
        image_prompt=image_prompt,
        image_bytes=img_bytes,
        image_mime=img_mime,
        image_source=img_source,
        image_token=secrets.token_urlsafe(16),
        share_with_student=bool(data.share_with_student),
        created_at=now_iso,
        updated_at=now_iso,
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return _serialize_script(row, for_teacher=True, db=db)


@router.patch("/scripts/{script_id}")
def update_script(
    script_id: int,
    data: ScriptPatchIn,
    admin: User = Depends(_require_teacher),
    db: Session = Depends(get_db),
):
    s = db.query(ClassScript).options(defer(ClassScript.image_bytes)).filter_by(id=script_id).first()
    if not s:
        raise HTTPException(status_code=404, detail="Guion no encontrado")
    if data.title is not None:
        s.title = data.title.strip()[:140] or s.title
    if data.topic is not None:
        s.topic = data.topic.strip()[:600] or s.topic
    if data.level is not None and data.level.upper() in LEVELS:
        s.level = data.level.upper()
    if data.duration_min is not None:
        s.duration_min = data.duration_min
    if data.student_id is not None:
        if data.student_id == 0:
            s.student_id = None
        else:
            stu = db.get(User, data.student_id)
            if not stu or stu.role != "student":
                raise HTTPException(status_code=404, detail="Alumno no encontrado")
            s.student_id = stu.id
    if data.booking_id is not None:
        if data.booking_id == 0:
            s.booking_id = None
        else:
            b = db.get(Booking, data.booking_id)
            if not b:
                raise HTTPException(status_code=404, detail="Reserva no encontrada")
            s.booking_id = b.id
    if data.share_with_student is not None:
        s.share_with_student = bool(data.share_with_student)
    if data.teacher_script is not None:
        s.teacher_script_json = json.dumps(data.teacher_script, ensure_ascii=False)
    if data.student_script is not None:
        s.student_script_json = json.dumps(data.student_script, ensure_ascii=False)
    s.updated_at = datetime.utcnow().isoformat()
    db.commit()
    db.refresh(s)
    return _serialize_script(s, for_teacher=True, db=db)


@router.post("/scripts/{script_id}/regenerate-image")
def regenerate_script_image(
    script_id: int,
    data: RegenerateImageIn,
    admin: User = Depends(_require_teacher),
    db: Session = Depends(get_db),
):
    s = db.get(ClassScript, script_id)
    if not s:
        raise HTTPException(status_code=404, detail="Guion no encontrado")
    prompt = (data.prompt or s.image_prompt or f"French class cover illustration about {s.topic}").strip()[:500]
    img_bytes, img_mime, img_source = _generate_cover(
        prompt, title=s.title, level=s.level, topic=s.topic, use_ai=data.use_ai
    )
    s.image_prompt = prompt
    s.image_bytes = img_bytes
    s.image_mime = img_mime
    s.image_source = img_source
    s.updated_at = datetime.utcnow().isoformat()
    db.commit()
    db.refresh(s)
    return _serialize_script(s, for_teacher=True, db=db)


@router.post("/scripts/{script_id}/send-to-memory")
def send_script_to_memory(
    script_id: int,
    admin: User = Depends(_require_teacher),
    db: Session = Depends(get_db),
):
    """Guarda SOLO la hoja compartida del alumno (nunca el guion privado) en StudyNote."""
    s = db.query(ClassScript).options(defer(ClassScript.image_bytes)).filter_by(id=script_id).first()
    if not s:
        raise HTTPException(status_code=404, detail="Guion no encontrado")
    st = _safe_json_loads(s.student_script_json, {})
    lines = [
        f"Objetivo: {st.get('objective') or s.topic}",
    ]
    if st.get("warm_up"):
        lines.append(f"Calentamiento: {st['warm_up']}")
    phrases = st.get("key_phrases") or []
    if phrases:
        lines.append("Frases clave: " + ", ".join(f"{p.get('fr','')} ({p.get('es','')})" for p in phrases[:12]))
    if st.get("mini_activity"):
        lines.append(f"Actividad: {st['mini_activity']}")
    if st.get("homework_hint"):
        lines.append(f"Repaso: {st['homework_hint']}")

    note = StudyNote(
        student_id=s.student_id,
        author_id=admin.id,
        title=f"Guion · {s.title}",
        category="lectura",
        level=s.level,
        content="\n".join(lines),
        created_at=datetime.utcnow().isoformat(),
    )
    db.add(note)
    db.commit()
    db.refresh(note)
    return {"ok": True, "note_id": note.id, "title": note.title}


@router.delete("/scripts/{script_id}")
def delete_script(
    script_id: int,
    admin: User = Depends(_require_teacher),
    db: Session = Depends(get_db),
):
    s = db.get(ClassScript, script_id)
    if not s:
        raise HTTPException(status_code=404, detail="Guion no encontrado")
    db.delete(s)
    db.commit()
    return {"ok": True}


@router.get("/scripts/{script_id}/image")
def get_script_image(
    script_id: int,
    t: str = "",
    db: Session = Depends(get_db),
):
    """Sirve la portada única mediante token opaco aleatorio (sin exponer JWT en <img src>)."""
    s = db.get(ClassScript, script_id)
    if not s or not s.image_bytes or not s.image_token:
        raise HTTPException(status_code=404, detail="Imagen no disponible")
    if not t or not secrets.compare_digest(t, s.image_token):
        raise HTTPException(status_code=403, detail="Token de imagen inválido")
    return Response(
        content=s.image_bytes,
        media_type=s.image_mime or "image/svg+xml",
        headers={"Cache-Control": "private, max-age=3600"},
    )
