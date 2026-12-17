import base64
import hashlib
import re
from cryptography.fernet import Fernet, InvalidToken

from app.core.config import settings


def _get_fernet() -> Fernet:
    raw = settings.KYC_ENCRYPTION_KEY.strip()
    if raw:
        try:
            return Fernet(raw.encode("utf-8"))
        except Exception:
            derived = base64.urlsafe_b64encode(hashlib.sha256(raw.encode("utf-8")).digest())
            return Fernet(derived)
    # Dev fallback derived from JWT secret (blocked in production by validate_production_settings)
    derived = base64.urlsafe_b64encode(hashlib.sha256(settings.JWT_SECRET_KEY.encode("utf-8")).digest())
    return Fernet(derived)


def encrypt_pii(value: str | None) -> tuple[str, str]:
    """Encrypts sensitive KYC IDs (Aadhaar/PAN/Voter ID) and returns (ciphertext, last4)."""
    cleaned = (value or "").strip()
    if not cleaned:
        return "", ""
    alnum = re.sub(r"[^A-Za-z0-9]", "", cleaned)
    last4 = alnum[-4:] if len(alnum) >= 4 else alnum
    token = _get_fernet().encrypt(cleaned.encode("utf-8")).decode("utf-8")
    return token, last4


def decrypt_pii(ciphertext: str | None) -> str:
    if not ciphertext:
        return ""
    try:
        return _get_fernet().decrypt(ciphertext.encode("utf-8")).decode("utf-8")
    except InvalidToken:
        return ""


def mask_aadhaar(last4: str | None) -> str:
    return f"XXXX XXXX {last4}" if last4 else ""


def mask_pan(last4: str | None) -> str:
    return f"XXXXXX{last4}" if last4 else ""


def mask_voter_id(last4: str | None) -> str:
    return f"ID-XXXX-{last4}" if last4 else ""
