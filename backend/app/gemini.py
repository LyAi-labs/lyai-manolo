"""Generación de JSON estructurado e imágenes con Gemini (resiliente: reintentos + fallback)."""
import base64
import json
import re
import time
import urllib.error
import urllib.request

from .config import settings

RETRYABLE_HTTP = {429, 500, 502, 503, 504}
IMAGE_MODEL_CHAIN = (
    "gemini-3.1-flash-lite-image",
    "gemini-2.5-flash-image",
    "gemini-3.1-flash-image",
)


def _model_chain() -> list[str]:
    chain = [settings.GEMINI_MODEL.strip()] if settings.GEMINI_MODEL else []
    for raw in (settings.GEMINI_FALLBACK_MODELS or "").split(","):
        m = raw.strip()
        if m and m not in chain:
            chain.append(m)
    return chain or ["gemini-flash-lite-latest", "gemini-flash-latest"]


def _extract_json(text: str) -> dict:
    s = (text or "").strip()
    if s.startswith("```"):
        s = re.sub(r"^```(?:json)?\s*", "", s)
        s = re.sub(r"\s*```$", "", s)
    return json.loads(s)


def generate_json(prompt: str, timeout: int = 20) -> dict:
    key = settings.GEMINI_API_KEY
    if not key:
        raise RuntimeError("GEMINI_API_KEY no configurada")

    body = {
        "contents": [{"parts": [{"text": prompt}]}],
        "generationConfig": {"responseMimeType": "application/json"},
    }
    data = json.dumps(body).encode("utf-8")
    last_err: Exception | None = None

    for model in _model_chain():
        url = (
            f"https://generativelanguage.googleapis.com/v1beta/models/"
            f"{model}:generateContent?key={key}"
        )
        for attempt in range(2):
            req = urllib.request.Request(
                url, data=data, headers={"Content-Type": "application/json"}
            )
            try:
                with urllib.request.urlopen(req, timeout=timeout) as r:
                    d = json.loads(r.read().decode("utf-8"))
                raw_text = d["candidates"][0]["content"]["parts"][0]["text"]
                return _extract_json(raw_text)
            except urllib.error.HTTPError as e:
                last_err = e
                if e.code in RETRYABLE_HTTP and attempt == 0:
                    time.sleep(0.7)
                    continue
                break
            except Exception as e:
                last_err = e
                if attempt == 0:
                    time.sleep(0.5)
                    continue
                break

    raise RuntimeError(f"Gemini no disponible tras fallback: {last_err}")


def generate_image(prompt: str, timeout: int = 35) -> tuple[bytes, str] | None:
    """Genera una imagen portada vía Gemini REST; devuelve (bytes, mime) o None si falla."""
    key = settings.GEMINI_API_KEY
    if not key or not (prompt or "").strip():
        return None

    body = {
        "contents": [{"parts": [{"text": prompt.strip()}]}],
        "generationConfig": {"responseModalities": ["IMAGE"]},
    }
    data = json.dumps(body).encode("utf-8")

    for model in IMAGE_MODEL_CHAIN:
        url = (
            f"https://generativelanguage.googleapis.com/v1beta/models/"
            f"{model}:generateContent?key={key}"
        )
        for attempt in range(2):
            req = urllib.request.Request(
                url, data=data, headers={"Content-Type": "application/json"}
            )
            try:
                with urllib.request.urlopen(req, timeout=timeout) as r:
                    d = json.loads(r.read().decode("utf-8"))
                parts = d.get("candidates", [{}])[0].get("content", {}).get("parts", [])
                for part in parts:
                    inline = part.get("inlineData") or part.get("inline_data")
                    if inline and inline.get("data"):
                        raw = base64.b64decode(inline["data"])
                        mime = inline.get("mimeType") or inline.get("mime_type") or "image/png"
                        if raw:
                            return raw, mime
                break
            except urllib.error.HTTPError as e:
                err_body = ""
                try:
                    err_body = e.read().decode("utf-8", errors="ignore").lower()
                except Exception:
                    pass
                # Si la cuota de imágenes de la clave es 0, caer directo al fallback SVG sin esperar reintentos.
                if e.code == 429 and ("quota" in err_body or "billing" in err_body):
                    return None
                if e.code in RETRYABLE_HTTP and attempt == 0:
                    time.sleep(0.7)
                    continue
                break
            except Exception:
                if attempt == 0:
                    time.sleep(0.5)
                    continue
                break
    return None
