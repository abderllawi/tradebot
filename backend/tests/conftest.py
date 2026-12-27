import os
import tempfile

_tmp = tempfile.mkdtemp(prefix="tradebot-test-")
os.environ["DB_PATH"] = os.path.join(_tmp, "test.db")
os.environ["APP_PASSWORD"] = "testpass123"
os.environ["MASTER_KEY"] = ""
os.environ["TOKEN_TTL_SECONDS"] = "3600"

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app import db  # noqa: E402
from app.main import app  # noqa: E402


@pytest.fixture()
def client():
    db.init_db()
    # fresh state each test
    with db._lock, db.connect() as conn:
        conn.execute("DELETE FROM api_keys")
        conn.execute("DELETE FROM trades")
        conn.execute("DELETE FROM positions")
        conn.execute("DELETE FROM agent_config")
    with TestClient(app) as c:
        yield c


@pytest.fixture()
def auth_headers(client):
    r = client.post("/auth/login", json={"password": "testpass123"})
    assert r.status_code == 200, r.text
    token = r.json()["token"]
    return {"Authorization": f"Bearer {token}"}


def make_candles(prices: list[float], start_ts: int = 1_700_000_000_000, step: int = 3600_000) -> list[dict]:
    candles = []
    prev = prices[0]
    for i, p in enumerate(prices):
        candles.append(
            {
                "t": start_ts + i * step,
                "o": prev,
                "h": max(prev, p) * 1.002,
                "l": min(prev, p) * 0.998,
                "c": p,
                "v": 1000 + i,
            }
        )
        prev = p
    return candles


def uptrend_candles(n: int = 120) -> list[dict]:
    """Mild uptrend with pullbacks -> ema_rsi buy signal, RSI ~59."""
    import math

    prices = [100 + 0.04 * i + 1.5 * math.sin(i / 4 + 4.5) for i in range(n)]
    return make_candles(prices)
