"""Exchange access via ccxt (binance / okx / bybit), spot only."""
from __future__ import annotations

import asyncio
import logging
import time
from typing import Any

import ccxt.async_support as ccxt

from . import config, db
from .crypto import decrypt_secret, encrypt_secret

_cache: dict[str, tuple[float, Any]] = {}
_cache_lock = asyncio.Lock()
_CACHE_TTL = 8.0


# ---------- keys ----------

def save_key(exchange: str, api_key: str, secret: str, passphrase: str, testnet: bool) -> None:
    if exchange not in config.SUPPORTED_EXCHANGES:
        raise ValueError(f"Unsupported exchange: {exchange}")
    with db._lock, db.connect() as conn:
        conn.execute(
            "INSERT INTO api_keys (exchange, api_key, secret_enc, passphrase_enc, testnet, created_at) "
            "VALUES (?, ?, ?, ?, ?, ?) "
            "ON CONFLICT(exchange) DO UPDATE SET api_key=excluded.api_key, secret_enc=excluded.secret_enc, "
            "passphrase_enc=excluded.passphrase_enc, testnet=excluded.testnet, created_at=excluded.created_at",
            (exchange, api_key, encrypt_secret(secret), encrypt_secret(passphrase), 1 if testnet else 0, db.now()),
        )


def get_key(exchange: str) -> dict | None:
    with db._lock, db.connect() as conn:
        row = conn.execute("SELECT * FROM api_keys WHERE exchange = ?", (exchange,)).fetchone()
    if not row:
        return None
    return {
        "exchange": row["exchange"],
        "api_key": row["api_key"],
        "secret": decrypt_secret(row["secret_enc"]),
        "passphrase": decrypt_secret(row["passphrase_enc"]),
        "testnet": bool(row["testnet"]),
        "created_at": row["created_at"],
    }


def list_keys() -> list[dict]:
    with db._lock, db.connect() as conn:
        rows = conn.execute("SELECT * FROM api_keys ORDER BY exchange").fetchall()
    out = []
    for r in rows:
        k = r["api_key"]
        masked = (k[:4] + "…" + k[-4:]) if len(k) > 10 else "••••"
        out.append(
            {
                "exchange": r["exchange"],
                "api_key_masked": masked,
                "testnet": bool(r["testnet"]),
                "has_passphrase": bool(r["passphrase_enc"]),
                "created_at": r["created_at"],
            }
        )
    return out


def delete_key(exchange: str) -> None:
    with db._lock, db.connect() as conn:
        conn.execute("DELETE FROM api_keys WHERE exchange = ?", (exchange,))


def _make_client(exchange: str, key: dict | None) -> ccxt.Exchange:
    if exchange not in config.SUPPORTED_EXCHANGES:
        raise ValueError(f"Unsupported exchange: {exchange}")
    cls = getattr(ccxt, exchange)
    opts: dict[str, Any] = {"enableRateLimit": True, "timeout": 20000, "options": {"defaultType": "spot"}}
    if key:
        opts["apiKey"] = key["api_key"]
        opts["secret"] = key["secret"]
        if key.get("passphrase"):
            opts["password"] = key["passphrase"]
    client = cls(opts)
    if key and key.get("testnet"):
        client.set_sandbox_mode(True)
    return client


async def _with_client(exchange: str, key: dict | None, fn):
    client = _make_client(exchange, key)
    try:
        return await fn(client)
    finally:
        try:
            await client.close()
        except Exception:
            pass


# ---------- public market data (cached) ----------

async def fetch_markets_and_tickers(exchange: str) -> dict[str, Any]:
    now = time.time()
    async with _cache_lock:
        hit = _cache.get(exchange)
        if hit and now - hit[0] < _CACHE_TTL:
            return hit[1]

    async def work(c: ccxt.Exchange):
        await c.load_markets()
        try:
            tickers = await c.fetch_tickers()
        except Exception as exc:
            # Still show the coin list even if tickers fail (geo-block, timeout, etc.)
            logging.getLogger("exchanges").warning("tickers %s failed: %s", exchange, exc)
            tickers = {}
        return c, tickers

    client, tickers = await _with_client(exchange, None, work)
    result = {"markets": client.markets, "tickers": tickers}
    async with _cache_lock:
        _cache[exchange] = (time.time(), result)
    return result


async def list_markets(exchange: str, quote: str = "USDT", search: str = "") -> list[dict]:
    data = await fetch_markets_and_tickers(exchange)
    tickers: dict[str, dict] = data["tickers"]
    quote = quote.upper()
    search = search.strip().upper()
    rows = []
    for symbol, m in data["markets"].items():
        if not m.get("active", True) or not m.get("spot", True):
            continue
        if (m.get("quote") or "").upper() != quote:
            continue
        base = (m.get("base") or "").upper()
        if search and search not in symbol.upper() and search not in base:
            continue
        t = tickers.get(symbol) or {}
        rows.append(
            {
                "symbol": symbol,
                "base": base,
                "quote": quote,
                "price": t.get("last"),
                "change24h": t.get("percentage"),
                "volume24h": t.get("quoteVolume") or t.get("baseVolume"),
                "high24h": t.get("high"),
                "low24h": t.get("low"),
            }
        )
    rows.sort(key=lambda r: r["volume24h"] or 0, reverse=True)
    return rows


async def fetch_ticker(exchange: str, symbol: str) -> dict:
    async def work(c: ccxt.Exchange):
        await c.load_markets()
        return await c.fetch_ticker(symbol)

    t = await _with_client(exchange, None, work)
    return {
        "symbol": symbol,
        "price": t.get("last"),
        "change24h": t.get("percentage"),
        "high24h": t.get("high"),
        "low24h": t.get("low"),
        "volume24h": t.get("quoteVolume") or t.get("baseVolume"),
    }


async def fetch_ohlcv(exchange: str, symbol: str, timeframe: str = "1h", limit: int = 200) -> list[dict]:
    async def work(c: ccxt.Exchange):
        await c.load_markets()
        raw = await c.fetch_ohlcv(symbol, timeframe=timeframe, limit=limit)
        return [{"t": r[0], "o": r[1], "h": r[2], "l": r[3], "c": r[4], "v": r[5]} for r in raw]

    return await _with_client(exchange, None, work)


# ---------- private (requires saved key) ----------

async def fetch_balance(exchange: str, key: dict | None = None) -> dict:
    key = key or get_key(exchange)
    if not key:
        raise ValueError(f"No API key saved for {exchange}")

    async def work(c: ccxt.Exchange):
        await c.load_markets()
        return await c.fetch_balance()

    bal = await _with_client(exchange, key, work)
    assets = []
    total_usdt = 0.0
    free_usdt = 0.0
    data = await fetch_markets_and_tickers(exchange)
    tickers = data["tickers"]
    for asset, amounts in (bal.get("total") or {}).items():
        total = float(amounts or 0)
        if total <= 0:
            continue
        free = float((bal.get("free") or {}).get(asset) or 0)
        used = float((bal.get("used") or {}).get(asset) or 0)
        usdt_value = total if asset in ("USDT", "USD", "USDC") else 0.0
        if asset not in ("USDT", "USD", "USDC"):
            for q in ("USDT", "USDC", "BTC"):
                t = tickers.get(f"{asset}/{q}")
                if t and t.get("last"):
                    usdt_value = total * float(t["last"]) if q == "USDT" else 0.0
                    if q == "USDC":
                        usdt_value = total * float(t["last"]) * 0.999
                    break
        total_usdt += usdt_value
        free_usdt += free * (usdt_value / total if total else 0)
        assets.append({"asset": asset, "free": free, "used": used, "total": total, "usdt_value": round(usdt_value, 2)})
    assets.sort(key=lambda a: a["usdt_value"] or 0, reverse=True)
    return {"exchange": exchange, "total_usdt": round(total_usdt, 2), "free_usdt": round(free_usdt, 2), "assets": assets}


async def create_market_order(exchange: str, symbol: str, side: str, amount: float, key: dict | None = None) -> dict:
    """amount is base asset quantity. side: buy|sell."""
    key = key or get_key(exchange)
    if not key:
        raise ValueError(f"No API key saved for {exchange}")

    async def work(c: ccxt.Exchange):
        await c.load_markets()
        return await c.create_order(symbol, "market", side, amount)

    order = await _with_client(exchange, key, work)
    return {
        "id": order.get("id"),
        "symbol": order.get("symbol", symbol),
        "side": order.get("side", side),
        "amount": order.get("amount", amount),
        "price": order.get("average") or order.get("price"),
        "status": order.get("status", "submitted"),
    }
