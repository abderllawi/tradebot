import time

from app import agent as agent_mod
from app import db, exchanges

from .conftest import make_candles, uptrend_candles


# ---------- keys ----------

def test_keys_crud_and_masking(client, auth_headers):
    r = client.post(
        "/keys",
        headers=auth_headers,
        json={"exchange": "bybit", "api_key": "abcd1234567890zzzz", "secret": "s3cr3tvalue", "verify": False},
    )
    assert r.status_code == 200, r.text
    assert r.json()["verified"] is False

    keys = client.get("/keys", headers=auth_headers).json()["keys"]
    assert len(keys) == 1
    assert keys[0]["exchange"] == "bybit"
    assert "abcd" in keys[0]["api_key_masked"] and "secret" not in str(keys)
    assert "s3cr3tvalue" not in str(keys)

    # secret is encrypted at rest
    raw = db.connect().execute("SELECT secret_enc FROM api_keys WHERE exchange='bybit'").fetchone()["secret_enc"]
    assert "s3cr3tvalue" not in raw

    stored = exchanges.get_key("bybit")
    assert stored["secret"] == "s3cr3tvalue"

    assert client.delete("/keys/bybit", headers=auth_headers).status_code == 200
    assert client.get("/keys", headers=auth_headers).json()["keys"] == []


def test_keys_reject_unsupported_and_bad_verify(client, auth_headers, monkeypatch):
    r = client.post(
        "/keys",
        headers=auth_headers,
        json={"exchange": "kraken", "api_key": "abcd1234", "secret": "s3cr3tvalue", "verify": False},
    )
    assert r.status_code == 400

    async def boom(*a, **k):
        raise Exception("Invalid API key")

    monkeypatch.setattr(exchanges, "fetch_balance", boom)
    r = client.post(
        "/keys",
        headers=auth_headers,
        json={"exchange": "okx", "api_key": "abcd1234", "secret": "s3cr3tvalue", "passphrase": "p", "verify": True},
    )
    assert r.status_code == 400
    assert "verification failed" in r.json()["detail"].lower()
    assert exchanges.get_key("okx") is None

    # save without verify works, passphrase persisted
    r = client.post(
        "/keys",
        headers=auth_headers,
        json={"exchange": "okx", "api_key": "abcd1234", "secret": "s3cr3tvalue", "passphrase": "pass1", "verify": False},
    )
    assert r.status_code == 200
    k = exchanges.get_key("okx")
    assert k["passphrase"] == "pass1"
    assert client.get("/keys", headers=auth_headers).json()["keys"][0]["has_passphrase"] is True


def test_key_verify_success(client, auth_headers, monkeypatch):
    async def fake_balance(exchange, key=None):
        assert key["api_key"] == "abcd1234"
        assert key["exchange"] == "binance"
        return {"exchange": "binance", "total_usdt": 123.45, "free_usdt": 100.0, "assets": []}

    monkeypatch.setattr(exchanges, "fetch_balance", fake_balance)
    r = client.post(
        "/keys",
        headers=auth_headers,
        json={"exchange": "binance", "api_key": "abcd1234", "secret": "s3cr3tvalue", "verify": True},
    )
    assert r.status_code == 200
    assert r.json()["verified"] is True
    assert r.json()["total_usdt"] == 123.45


# ---------- markets ----------

def test_markets_endpoint(client, auth_headers, monkeypatch):
    async def fake_markets(exchange, quote="USDT", search=""):
        assert exchange == "bybit"
        return [{"symbol": "BTC/USDT", "base": "BTC", "quote": "USDT", "price": 50000.0, "change24h": 1.2,
                 "volume24h": 1000.0, "high24h": 51000.0, "low24h": 49000.0}]

    monkeypatch.setattr(exchanges, "list_markets", fake_markets)
    r = client.get("/markets?exchange=bybit&quote=USDT", headers=auth_headers)
    assert r.status_code == 200
    body = r.json()
    assert body["count"] == 1
    assert body["symbols"][0]["symbol"] == "BTC/USDT"

    assert client.get("/markets?exchange=kraken", headers=auth_headers).status_code == 400


# ---------- agent config ----------

def test_agent_config_defaults_and_update(client, auth_headers):
    cfg = client.get("/agent/config", headers=auth_headers).json()
    assert cfg["paper"] is True
    assert cfg["exchange"] == "bybit"

    r = client.put(
        "/agent/config",
        headers=auth_headers,
        json={"paper": False, "exchange": "okx", "max_trade_usdt": 50, "strategy": "momentum", "symbols": ["btc/usdt"]},
    )
    assert r.status_code == 200
    updated = r.json()
    assert updated["paper"] is False
    assert updated["exchange"] == "okx"
    assert updated["max_trade_usdt"] == 50
    assert updated["symbols"] == ["BTC/USDT"]
    # untouched defaults kept
    assert updated["max_open_positions"] == 3

    assert client.put("/agent/config", headers=auth_headers, json={"exchange": "kraken"}).status_code == 400
    assert client.put("/agent/config", headers=auth_headers, json={"timeframe": "7h"}).status_code == 400
    assert client.put("/agent/config", headers=auth_headers, json={"strategy": "yolo"}).status_code == 400
    assert client.put("/agent/config", headers=auth_headers, json={"max_trade_usdt": -5}).status_code == 422
    assert client.put("/agent/config", headers=auth_headers, json={"min_confidence": 2}).status_code == 422


# ---------- agent execution (paper) ----------

def _paper_cfg(client, auth_headers, **overrides):
    cfg = {
        "paper": True,
        "exchange": "bybit",
        "symbols": ["BTC/USDT"],
        "strategy": "auto",
        "timeframe": "1h",
        "max_trade_usdt": 20,
        "max_daily_loss_usdt": 50,
        "max_open_positions": 3,
        "take_profit_pct": 2.0,
        "stop_loss_pct": 1.5,
        "min_confidence": 0.6,
        "interval_sec": 60,
    }
    cfg.update(overrides)
    r = client.put("/agent/config", headers=auth_headers, json=cfg)
    assert r.status_code == 200, r.text
    return r.json()


def test_paper_trade_open_tp_close(client, auth_headers, monkeypatch):
    _paper_cfg(client, auth_headers)
    candles = uptrend_candles()
    assert agent_mod.best_signal(candles)["signal"] == "buy"

    async def fake_ohlcv(exchange, symbol, timeframe="1h", limit=120):
        return candles

    monkeypatch.setattr(exchanges, "fetch_ohlcv", fake_ohlcv)

    r = client.post("/agent/run-once", headers=auth_headers)
    assert r.status_code == 200, r.text
    body = r.json()
    assert len(body["actions"]) == 1
    assert body["actions"][0]["action"] == "buy"
    assert body["actions"][0]["mode"] == "paper"

    positions = client.get("/agent/positions?mode=paper", headers=auth_headers).json()["positions"]
    assert len(positions) == 1
    entry = positions[0]["entry_price"]

    # no new buy while position open
    r = client.post("/agent/run-once", headers=auth_headers)
    assert r.json()["actions"] == []

    # price jumps +5% -> take profit close
    entry_price = candles[-1]["c"]
    tp_candles = candles + make_candles([entry_price * 1.05])[:1]
    tp_candles = tp_candles[-len(candles):]

    async def fake_ohlcv_tp(exchange, symbol, timeframe="1h", limit=120):
        return tp_candles

    monkeypatch.setattr(exchanges, "fetch_ohlcv", fake_ohlcv_tp)
    r = client.post("/agent/run-once", headers=auth_headers)
    actions = r.json()["actions"]
    assert len(actions) == 1 and actions[0]["action"] == "sell"
    assert actions[0]["pnl"] > 0

    assert client.get("/agent/positions", headers=auth_headers).json()["positions"] == []
    trades = client.get("/agent/trades?limit=10", headers=auth_headers).json()["trades"]
    assert len(trades) == 2
    assert trades[0]["side"] == "sell" and trades[0]["pnl"] > 0
    assert trades[1]["side"] == "buy"
    assert abs(entry - entry_price) < 1e-9


def test_paper_stop_loss(client, auth_headers, monkeypatch):
    _paper_cfg(client, auth_headers, stop_loss_pct=1.0)
    candles = uptrend_candles()
    monkeypatch.setattr(exchanges, "fetch_ohlcv", lambda *a, **k: _async(candles))
    client.post("/agent/run-once", headers=auth_headers)
    assert len(client.get("/agent/positions", headers=auth_headers).json()["positions"]) == 1

    last = candles[-1]["c"]
    sl_candles = candles[:-1] + make_candles([last * 0.98])[:1]
    monkeypatch.setattr(exchanges, "fetch_ohlcv", lambda *a, **k: _async(sl_candles))
    r = client.post("/agent/run-once", headers=auth_headers)
    actions = r.json()["actions"]
    assert len(actions) == 1 and actions[0]["action"] == "sell"
    assert actions[0]["pnl"] < 0
    assert "stop loss" in actions[0]["reason"]


def test_max_open_positions(client, auth_headers, monkeypatch):
    _paper_cfg(
        client,
        auth_headers,
        symbols=["BTC/USDT", "ETH/USDT", "SOL/USDT"],
        max_open_positions=1,
    )
    candles = uptrend_candles()

    async def fake_ohlcv(exchange, symbol, timeframe="1h", limit=120):
        return candles

    monkeypatch.setattr(exchanges, "fetch_ohlcv", fake_ohlcv)
    r = client.post("/agent/run-once", headers=auth_headers)
    assert len(r.json()["actions"]) == 1
    assert len(client.get("/agent/positions", headers=auth_headers).json()["positions"]) == 1


def test_auto_screen_symbols(client, auth_headers, monkeypatch):
    _paper_cfg(client, auth_headers, symbols=[], auto_screen_top=2)
    candles = uptrend_candles()

    async def fake_markets(exchange, quote="USDT", search=""):
        return [{"symbol": "AAA/USDT"}, {"symbol": "BBB/USDT"}, {"symbol": "CCC/USDT"}]

    async def fake_ohlcv(exchange, symbol, timeframe="1h", limit=120):
        assert symbol in ("AAA/USDT", "BBB/USDT")
        return candles

    monkeypatch.setattr(exchanges, "list_markets", fake_markets)
    monkeypatch.setattr(exchanges, "fetch_ohlcv", fake_ohlcv)
    r = client.post("/agent/run-once", headers=auth_headers)
    assert len(r.json()["actions"]) == 2
    syms = {p["symbol"] for p in client.get("/agent/positions", headers=auth_headers).json()["positions"]}
    assert syms == {"AAA/USDT", "BBB/USDT"}


def test_daily_loss_limit_stops_agent(client, auth_headers, monkeypatch):
    _paper_cfg(client, auth_headers, max_daily_loss_usdt=10)
    with db._lock, db.connect() as conn:
        conn.execute(
            "INSERT INTO trades (ts, exchange, symbol, side, qty, price, value_usdt, mode, strategy, reason, status, pnl) "
            "VALUES (?, 'bybit', 'BTC/USDT', 'sell', 1, 100, 100, 'paper', 'ema_rsi', 'loss', 'filled', -15)",
            (time.time(),),
        )
    cfg = db.get_agent_config()
    cfg["enabled"] = True
    db.set_agent_config(cfg)

    async def should_not_call(*a, **k):
        raise AssertionError("should not fetch data after daily loss limit")

    monkeypatch.setattr(exchanges, "fetch_ohlcv", should_not_call)
    r = client.post("/agent/run-once", headers=auth_headers)
    assert r.status_code == 200
    assert r.json()["actions"] == []
    status = r.json()["status"]
    assert status["config"]["enabled"] is False
    assert "daily loss limit" in status["last_error"].lower()
    assert status["daily_pnl"] == -15


def test_start_live_mode_guards(client, auth_headers):
    # live mode, no key
    _paper_cfg(client, auth_headers, paper=False, exchange="bybit")
    r = client.post("/agent/start", headers=auth_headers)
    assert r.status_code == 400
    assert "api key" in r.json()["detail"].lower()

    # testnet key rejected for live trading
    client.post(
        "/keys",
        headers=auth_headers,
        json={"exchange": "bybit", "api_key": "abcd1234", "secret": "s3cr3tvalue", "testnet": True, "verify": False},
    )
    r = client.post("/agent/start", headers=auth_headers)
    assert r.status_code == 400
    assert "testnet" in r.json()["detail"].lower()


def test_start_and_stop_paper(client, auth_headers, monkeypatch):
    _paper_cfg(client, auth_headers)

    async def fake_run_once(self):
        return []

    monkeypatch.setattr(agent_mod.TradingAgent, "run_once", fake_run_once)
    r = client.post("/agent/start", headers=auth_headers)
    assert r.status_code == 200
    assert r.json()["running"] is True

    r2 = client.post("/agent/stop", headers=auth_headers)
    assert r2.status_code == 200
    assert r2.json()["running"] is False
    assert r2.json()["config"]["enabled"] is False

    r3 = client.post("/agent/kill", headers=auth_headers)
    assert r3.status_code == 200 and r3.json()["killed"] is True


def test_analysis_and_strategies_and_trades_endpoints(client, auth_headers, monkeypatch):
    candles = uptrend_candles()

    async def fake_ohlcv(exchange, symbol, timeframe="1h", limit=200):
        return candles

    monkeypatch.setattr(exchanges, "fetch_ohlcv", fake_ohlcv)
    r = client.get("/agent/analysis?exchange=bybit&symbol=BTC/USDT&timeframe=1h&strategy=ema_rsi", headers=auth_headers)
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["symbol"] == "BTC/USDT"
    assert body["signal"] == "buy"
    assert "indicators" in body and body["candles"]
    assert len(body["strategies"]) >= 3

    r = client.get("/agent/strategies", headers=auth_headers)
    assert len(r.json()["strategies"]) >= 3

    r = client.get("/agent/analysis?exchange=bybit&symbol=BTC/USDT&timeframe=bad", headers=auth_headers)
    assert r.status_code == 400

    assert client.get("/agent/trades?mode=bad", headers=auth_headers).status_code == 400
    assert client.get("/agent/positions?mode=bad", headers=auth_headers).status_code == 400


def test_balance_endpoint(client, auth_headers, monkeypatch):
    async def fake_balance(exchange):
        return {"exchange": exchange, "total_usdt": 10.0, "free_usdt": 10.0, "assets": []}

    monkeypatch.setattr(exchanges, "fetch_balance", fake_balance)
    r = client.get("/balance?exchange=binance", headers=auth_headers)
    assert r.status_code == 200
    assert r.json()["total_usdt"] == 10.0


def test_place_order_validation(client, auth_headers):
    r = client.post("/orders", headers=auth_headers, json={"exchange": "bybit", "symbol": "BTC/USDT", "side": "hold", "amount": 1})
    assert r.status_code == 400
    r = client.post("/orders", headers=auth_headers, json={"exchange": "bybit", "symbol": "BTC/USDT", "side": "buy", "amount": 0})
    assert r.status_code == 422


async def _async(value):
    return value
