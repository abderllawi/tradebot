import json
import sqlite3
import threading
import time
from pathlib import Path

from . import config

_lock = threading.RLock()


def connect() -> sqlite3.Connection:
    Path(config.DB_PATH).parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(config.DB_PATH, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    return conn


def init_db() -> None:
    with _lock, connect() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS api_keys (
                exchange TEXT PRIMARY KEY,
                api_key TEXT NOT NULL,
                secret_enc TEXT NOT NULL,
                passphrase_enc TEXT NOT NULL DEFAULT '',
                testnet INTEGER NOT NULL DEFAULT 0,
                created_at REAL NOT NULL
            );
            CREATE TABLE IF NOT EXISTS agent_config (
                id INTEGER PRIMARY KEY CHECK (id = 1),
                data TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS trades (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                ts REAL NOT NULL,
                exchange TEXT NOT NULL,
                symbol TEXT NOT NULL,
                side TEXT NOT NULL,
                qty REAL NOT NULL,
                price REAL NOT NULL,
                value_usdt REAL NOT NULL,
                mode TEXT NOT NULL,
                strategy TEXT NOT NULL,
                reason TEXT NOT NULL DEFAULT '',
                status TEXT NOT NULL DEFAULT 'filled',
                pnl REAL NOT NULL DEFAULT 0
            );
            CREATE TABLE IF NOT EXISTS positions (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                mode TEXT NOT NULL,
                exchange TEXT NOT NULL,
                symbol TEXT NOT NULL,
                qty REAL NOT NULL,
                entry_price REAL NOT NULL,
                strategy TEXT NOT NULL,
                opened_at REAL NOT NULL,
                UNIQUE(mode, exchange, symbol)
            );
            """
        )


def default_agent_config() -> dict:
    return {
        "enabled": False,
        "paper": True,
        "exchange": "bybit",
        "symbols": [],  # empty = use auto_screener top symbols
        "auto_screen_top": 15,
        "timeframe": "1h",
        "strategy": "auto",
        "max_trade_usdt": 20.0,
        "max_daily_loss_usdt": 50.0,
        "max_open_positions": 3,
        "take_profit_pct": 2.0,
        "stop_loss_pct": 1.5,
        "min_confidence": 0.6,
        "interval_sec": 60,
    }


def get_agent_config() -> dict:
    with _lock, connect() as conn:
        row = conn.execute("SELECT data FROM agent_config WHERE id = 1").fetchone()
    if not row:
        return default_agent_config()
    cfg = default_agent_config()
    cfg.update(json.loads(row["data"]))
    return cfg


def set_agent_config(cfg: dict) -> dict:
    with _lock, connect() as conn:
        conn.execute(
            "INSERT INTO agent_config (id, data) VALUES (1, ?) "
            "ON CONFLICT(id) DO UPDATE SET data = excluded.data",
            (json.dumps(cfg),),
        )
    return cfg


def now() -> float:
    return time.time()
