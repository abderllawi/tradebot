"""Secret encryption + token signing."""
import base64
import hashlib
import hmac
import os
import time
from pathlib import Path

from cryptography.fernet import Fernet, InvalidToken

from . import config


def _master_key() -> bytes:
    if config.MASTER_KEY:
        return config.MASTER_KEY.encode()
    path = Path(config.DB_PATH).resolve().parent / ".master_key"
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.exists():
        return path.read_bytes().strip()
    key = Fernet.generate_key()
    path.write_bytes(key)
    try:
        os.chmod(path, 0o600)
    except OSError:
        pass
    return key


def _fernet() -> Fernet:
    return Fernet(_master_key())


def encrypt_secret(plain: str) -> str:
    if not plain:
        return ""
    return _fernet().encrypt(plain.encode()).decode()


def decrypt_secret(token: str) -> str:
    if not token:
        return ""
    try:
        return _fernet().decrypt(token.encode()).decode()
    except InvalidToken as exc:
        raise ValueError("Cannot decrypt secret (wrong MASTER_KEY?)") from exc


def _token_secret() -> bytes:
    return hashlib.sha256(_master_key() + b":auth-token").digest()


def create_token(subject: str = "user", ttl: int | None = None) -> str:
    exp = int(time.time()) + (ttl if ttl is not None else config.TOKEN_TTL_SECONDS)
    payload = f"{subject}:{exp}"
    sig = hmac.new(_token_secret(), payload.encode(), hashlib.sha256).hexdigest()
    return base64.urlsafe_b64encode(f"{payload}:{sig}".encode()).decode()


def verify_token(token: str) -> bool:
    try:
        decoded = base64.urlsafe_b64decode(token.encode())
        if base64.urlsafe_b64encode(decoded).decode() != token:
            return False
        raw = decoded.decode()
        subject, exp_s, sig = raw.rsplit(":", 2)
        exp = int(exp_s)
    except Exception:
        return False
    if exp < time.time():
        return False
    payload = f"{subject}:{exp}"
    expected = hmac.new(_token_secret(), payload.encode(), hashlib.sha256).hexdigest()
    return hmac.compare_digest(sig, expected)
