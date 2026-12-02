from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    DATABASE_URL: str = "postgresql+psycopg2://manolo:manolo@manolo-postgres:5432/manolo"
    JWT_SECRET: str = "dev-secret-change-me"
    JWT_EXPIRE_MIN: int = 60 * 24 * 7  # 7 días
    GEMINI_API_KEY: str = ""
    GEMINI_MODEL: str = "gemini-flash-lite-latest"
    GEMINI_FALLBACK_MODELS: str = "gemini-flash-latest,gemini-3-flash-preview"
    # Vacío por defecto = fecha real (Europe/Madrid). Fijar YYYY-MM-DD solo para demos.
    DEMO_TODAY: str = ""

    # WebRTC ICE servers (STUN público por defecto; TURN opcional vía env).
    WEBRTC_STUN_URLS: str = "stun:stun.l.google.com:19302,stun:stun1.l.google.com:19302"
    WEBRTC_TURN_URL: str = ""
    WEBRTC_TURN_USER: str = ""
    WEBRTC_TURN_PASS: str = ""
    WEBRTC_TURN_SECRET: str = ""

    # Telegram dedicado (bot propio de Aula Francés — nunca compartir @LyAipa_bot).
    TG_BOT_TOKEN: str = ""
    TG_BOT_TOKEN_FILE: str = ""
    TG_MANOLO_CHAT_ID: str = ""
    TG_IGNACIO_CHAT_ID: str = ""
    TG_WEBHOOK_SECRET: str = ""


settings = Settings()
