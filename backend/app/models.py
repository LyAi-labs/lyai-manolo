from sqlalchemy import Column, Integer, String, Boolean, ForeignKey, Text, LargeBinary
from sqlalchemy.orm import relationship

from .database import Base


class User(Base):
    __tablename__ = "users"
    id = Column(Integer, primary_key=True)
    email = Column(String, unique=True, index=True, nullable=False)
    username = Column(String, unique=True, index=True, nullable=True)
    name = Column(String, nullable=False)
    role = Column(String, default="student")  # student | teacher | admin
    level = Column(String, nullable=True)     # A1..C1 (alumnos)
    hashed_password = Column(String, nullable=False)
    streak = Column(Integer, default=0)
    lessons_done = Column(Integer, default=0)
    hours = Column(Integer, default=0)
    lang = Column(String, default="es")       # es | fr (idioma de la interfaz)
    created_at = Column(String, nullable=True)  # ISO · alta de la cuenta ("miembro desde")


class ClassType(Base):
    __tablename__ = "class_types"
    id = Column(Integer, primary_key=True)
    code = Column(String, unique=True)
    name = Column(String)
    description = Column(String)
    duration_min = Column(Integer)


class Availability(Base):
    __tablename__ = "availability"
    id = Column(Integer, primary_key=True)
    date = Column(String)   # YYYY-MM-DD
    dow = Column(String)    # MIÉ, JUE...
    day = Column(Integer)
    time = Column(String)   # HH:MM
    is_booked = Column(Boolean, default=False)


class TeacherSchedule(Base):
    """Horario semanal editable de Manolo (dow: 0=lunes .. 6=domingo)."""
    __tablename__ = "teacher_schedule"
    id = Column(Integer, primary_key=True)
    dow = Column(Integer, unique=True, index=True, nullable=False)
    slots_json = Column(Text, nullable=False, default="[]")  # JSON list["HH:MM"]


class Lesson(Base):
    __tablename__ = "lessons"
    id = Column(Integer, primary_key=True)
    title = Column(String)
    level = Column(String)
    type = Column(String)   # video | ejercicio | pdf
    meta = Column(String)
    progress = Column(Integer, default=0)
    locked = Column(Boolean, default=False)


class Booking(Base):
    __tablename__ = "bookings"
    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id"))
    class_type_id = Column(Integer, ForeignKey("class_types.id"))
    date = Column(String)
    time = Column(String)
    level = Column(String)
    status = Column(String, default="pending")            # pending | confirmed | rejected | completed
    payment_status = Column(String, default="pending")    # paid | pending
    room = Column(String)
    when_label = Column(String)

    user = relationship("User")
    class_type = relationship("ClassType")


class Vocab(Base):
    __tablename__ = "vocab"
    id = Column(Integer, primary_key=True)
    lesson_id = Column(Integer, ForeignKey("lessons.id"))
    fr = Column(String)   # palabra/expresión en francés
    es = Column(String)   # traducción en español
    idx = Column(Integer, default=0)


class LessonProgress(Base):
    __tablename__ = "lesson_progress"
    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id"), index=True)
    lesson_id = Column(Integer, ForeignKey("lessons.id"), index=True)
    completed_at = Column(String)


class ClassReport(Base):
    __tablename__ = "class_reports"
    id = Column(Integer, primary_key=True)
    student_id = Column(Integer, ForeignKey("users.id"), index=True)
    teacher_notes = Column(Text)
    material = Column(Text)   # JSON: {resumen, ejercicios[], flashcards[], deberes}
    created_at = Column(String)


class DailyStudy(Base):
    """Minutos de estudio en vivo acumulados por día (heartbeat desde lección/aula)."""
    __tablename__ = "daily_study"
    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id"), index=True)
    day = Column(String, index=True)   # YYYY-MM-DD
    minutes = Column(Integer, default=0)


class SkillRating(Base):
    """Dominio por habilidades (0–100) que evalúa Manolo. NULL = sin evaluar."""
    __tablename__ = "skill_ratings"
    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id"), unique=True, index=True)
    oral_comp = Column(Integer, nullable=True)
    oral_exp = Column(Integer, nullable=True)
    written_comp = Column(Integer, nullable=True)
    written_exp = Column(Integer, nullable=True)
    updated_at = Column(String)


class ClassNote(Base):
    """Notas persistentes del Aula en vivo (compartidas vs privadas del profesor)."""
    __tablename__ = "class_notes"
    id = Column(Integer, primary_key=True)
    room_key = Column(String, unique=True, index=True, nullable=False)
    booking_id = Column(Integer, nullable=True)
    student_id = Column(Integer, ForeignKey("users.id"), index=True, nullable=True)
    title = Column(String, nullable=True)
    shared_notes = Column(Text, nullable=False, default="")
    teacher_private_notes = Column(Text, nullable=False, default="")
    updated_at = Column(String, nullable=True)
    updated_by = Column(Integer, nullable=True)


class StudyNote(Base):
    """Fuentes y apuntes de la Memoria de estudio (NotebookLM). student_id=NULL -> global."""
    __tablename__ = "study_notes"
    id = Column(Integer, primary_key=True)
    student_id = Column(Integer, ForeignKey("users.id"), index=True, nullable=True)
    author_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    title = Column(String, nullable=False)
    category = Column(String, nullable=False, default="nota")  # nota|gramatica|vocabulario|lectura
    level = Column(String, nullable=True)
    content = Column(Text, nullable=False)
    created_at = Column(String, nullable=False)


class StudyQuiz(Base):
    """Cuestionario interactivo generado estilo NotebookLM a partir de fuentes reales."""
    __tablename__ = "study_quizzes"
    id = Column(Integer, primary_key=True)
    student_id = Column(Integer, ForeignKey("users.id"), index=True, nullable=False)
    created_by = Column(Integer, ForeignKey("users.id"), nullable=False)
    title = Column(String, nullable=False)
    level = Column(String, nullable=True)
    difficulty = Column(String, nullable=False, default="nivel")
    source_labels = Column(Text, nullable=False, default="[]")   # JSON list[str]
    questions_json = Column(Text, nullable=False, default="[]")  # JSON list[dict]
    created_at = Column(String, nullable=False)


class StudyQuizAttempt(Base):
    """Intentos completados de un cuestionario (acredita tiempo una vez en DailyStudy)."""
    __tablename__ = "study_quiz_attempts"
    id = Column(Integer, primary_key=True)
    quiz_id = Column(Integer, ForeignKey("study_quizzes.id"), index=True, nullable=False)
    user_id = Column(Integer, ForeignKey("users.id"), index=True, nullable=False)
    score = Column(Integer, nullable=False)
    total = Column(Integer, nullable=False)
    answers_json = Column(Text, nullable=False, default="[]")
    completed_at = Column(String, nullable=False)


class ClassScript(Base):
    """Guion estructurado por clase (profesor privado + alumno compartible) e imagen única."""
    __tablename__ = "class_scripts"
    id = Column(Integer, primary_key=True)
    student_id = Column(Integer, ForeignKey("users.id"), index=True, nullable=True)
    booking_id = Column(Integer, ForeignKey("bookings.id"), index=True, nullable=True)
    author_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    title = Column(String, nullable=False)
    topic = Column(Text, nullable=False)
    level = Column(String, nullable=False, default="A1")
    duration_min = Column(Integer, nullable=False, default=50)
    teacher_script_json = Column(Text, nullable=False, default="{}")
    student_script_json = Column(Text, nullable=False, default="{}")
    image_prompt = Column(Text, nullable=True)
    image_bytes = Column(LargeBinary, nullable=True)
    image_mime = Column(String, nullable=True)
    image_source = Column(String, nullable=False, default="svg")  # gemini | svg
    image_token = Column(String, unique=True, index=True, nullable=False)
    share_with_student = Column(Boolean, nullable=False, default=False)
    created_at = Column(String, nullable=False)
    updated_at = Column(String, nullable=False)

    student = relationship("User", foreign_keys=[student_id])
    booking = relationship("Booking", foreign_keys=[booking_id])
