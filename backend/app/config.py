import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent


def _env(name: str, default: str = "") -> str:
    return os.environ.get(name, default).strip()


APP_PASSWORD = _env("APP_PASSWORD", "")  # empty = no password required
MASTER_KEY = _env("MASTER_KEY")
DB_PATH = _env("DB_PATH", str(BASE_DIR / "data" / "tradebot.db"))
CORS_ORIGINS = [o.strip() for o in _env("CORS_ORIGINS", "*").split(",") if o.strip()]
TOKEN_TTL_SECONDS = int(_env("TOKEN_TTL_SECONDS", str(7 * 24 * 3600)))

SUPPORTED_EXCHANGES = ("binance", "okx", "bybit")
