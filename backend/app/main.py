from __future__ import annotations

import logging
from contextlib import asynccontextmanager
from typing import Any

import ccxt
from fastapi import APIRouter, Depends, FastAPI, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from . import agent as agent_mod
from . import auth, config, db, exchanges
from .indicators import STRATEGIES

logging.basicConfig(level=logging.INFO)

@asynccontextmanager
async def lifespan(_app: FastAPI):
    db.init_db()
    yield


app = FastAPI(title="TradeBot API", version="0.1.0", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=config.CORS_ORIGINS,
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(ccxt.BaseError)
async def _ccxt_error(request: Request, exc: ccxt.BaseError):
    from fastapi.responses import JSONResponse

    return JSONResponse(status_code=502, content={"detail": f"Exchange error: {str(exc)[:300]}"})


# ---------- public ----------

@app.get("/health")
async def health() -> dict:
    return {
        "ok": True,
        "auth_required": bool(config.APP_PASSWORD),
        "exchanges": list(config.SUPPORTED_EXCHANGES),
    }


class LoginIn(BaseModel):
    password: str


@app.post("/auth/login")
async def login(body: LoginIn) -> dict:
    return {"token": auth.login(body.password)}


# ---------- protected ----------

api = APIRouter(dependencies=[Depends(auth.require_auth)])


class KeyIn(BaseModel):
    exchange: str
    api_key: str = Field(min_length=4)
    secret: str = Field(min_length=4)
    passphrase: str = ""
    testnet: bool = False
    verify: bool = True


@api.get("/keys")
async def keys_list() -> dict:
    return {"keys": exchanges.list_keys()}


@api.post("/keys")
async def keys_save(body: KeyIn) -> dict:
    exchange = body.exchange.lower()
    if exchange not in config.SUPPORTED_EXCHANGES:
        raise HTTPException(400, f"Unsupported exchange: {exchange}")
    key = {
        "exchange": exchange,
        "api_key": body.api_key,
        "secret": body.secret,
        "passphrase": body.passphrase,
        "testnet": body.testnet,
    }
    verified = False
    balance = None
    if body.verify:
        try:
            balance = await exchanges.fetch_balance(exchange, key)
            verified = True
        except Exception as exc:
            raise HTTPException(400, f"Key verification failed: {str(exc)[:250]}")
    exchanges.save_key(exchange, body.api_key, body.secret, body.passphrase, body.testnet)
    return {
        "ok": True,
        "exchange": exchange,
        "verified": verified,
        "testnet": body.testnet,
        "total_usdt": balance["total_usdt"] if balance else None,
    }


@api.delete("/keys/{exchange}")
async def keys_delete(exchange: str) -> dict:
    exchanges.delete_key(exchange.lower())
    return {"ok": True}


@api.get("/markets")
async def markets(
    exchange: str = Query("bybit"),
    quote: str = Query("USDT"),
    search: str = Query(""),
) -> dict:
    exchange = exchange.lower()
    if exchange not in config.SUPPORTED_EXCHANGES:
        raise HTTPException(400, "Unsupported exchange")
    rows = await exchanges.list_markets(exchange, quote=quote, search=search)
    return {"exchange": exchange, "quote": quote.upper(), "count": len(rows), "symbols": rows}


@api.get("/ticker")
async def ticker(exchange: str = Query("bybit"), symbol: str = Query(...)) -> dict:
    return await exchanges.fetch_ticker(exchange.lower(), symbol.upper())


@api.get("/market/history")
async def history(
    exchange: str = Query("bybit"),
    symbol: str = Query(...),
    timeframe: str = Query("1h"),
    limit: int = Query(200, ge=10, le=1000),
) -> dict:
    candles = await exchanges.fetch_ohlcv(exchange.lower(), symbol.upper(), timeframe=timeframe, limit=limit)
    return {"exchange": exchange.lower(), "symbol": symbol.upper(), "timeframe": timeframe, "candles": candles}


@api.get("/balance")
async def balance(exchange: str = Query("bybit")) -> dict:
    return await exchanges.fetch_balance(exchange.lower())


# ---------- agent ----------

class AgentConfigIn(BaseModel):
    paper: bool | None = None
    exchange: str | None = None
    symbols: list[str] | None = None
    auto_screen_top: int | None = Field(default=None, ge=1, le=30)
    timeframe: str | None = None
    strategy: str | None = None
    max_trade_usdt: float | None = Field(default=None, gt=0, le=100000)
    max_daily_loss_usdt: float | None = Field(default=None, gt=0, le=1000000)
    max_open_positions: int | None = Field(default=None, ge=1, le=50)
    take_profit_pct: float | None = Field(default=None, gt=0, le=100)
    stop_loss_pct: float | None = Field(default=None, gt=0, le=100)
    min_confidence: float | None = Field(default=None, ge=0, le=1)
    interval_sec: int | None = Field(default=None, ge=15, le=3600)


@api.get("/agent/config")
async def agent_config() -> dict:
    return db.get_agent_config()


@api.put("/agent/config")
async def agent_config_set(body: AgentConfigIn) -> dict:
    patch = {k: v for k, v in body.model_dump().items() if v is not None}
    if "exchange" in patch:
        patch["exchange"] = patch["exchange"].lower()
        if patch["exchange"] not in config.SUPPORTED_EXCHANGES:
            raise HTTPException(400, "Unsupported exchange")
    if "timeframe" in patch and patch["timeframe"] not in {"1m", "5m", "15m", "30m", "1h", "2h", "4h", "1d"}:
        raise HTTPException(400, "Invalid timeframe")
    if "strategy" in patch and patch["strategy"] != "auto" and patch["strategy"] not in {s["id"] for s in STRATEGIES}:
        raise HTTPException(400, "Invalid strategy")
    if "symbols" in patch:
        patch["symbols"] = [s.upper().strip() for s in patch["symbols"] if s.strip()]
    cfg = db.get_agent_config()
    cfg.update(patch)
    return db.set_agent_config(cfg)


@api.post("/agent/start")
async def agent_start() -> dict:
    try:
        return await agent_mod.agent.start()
    except ValueError as exc:
        raise HTTPException(400, str(exc))


@api.post("/agent/stop")
async def agent_stop() -> dict:
    return await agent_mod.agent.stop()


@api.post("/agent/kill")
async def agent_kill() -> dict:
    res = await agent_mod.agent.stop(kill=True)
    res["killed"] = True
    return res


@api.post("/agent/run-once")
async def agent_run_once() -> dict:
    actions = await agent_mod.agent.run_once()
    return {"actions": actions, "status": agent_mod.agent.status()}


@api.get("/agent/status")
async def agent_status() -> dict:
    return agent_mod.agent.status()


@api.get("/agent/strategies")
async def agent_strategies() -> dict:
    return {"strategies": STRATEGIES}


@api.get("/agent/analysis")
async def agent_analysis(
    exchange: str = Query("bybit"),
    symbol: str = Query(...),
    timeframe: str = Query("1h"),
    strategy: str = Query("auto"),
) -> dict:
    try:
        return await agent_mod.analyze(exchange.lower(), symbol.upper(), timeframe, strategy)
    except ValueError as exc:
        raise HTTPException(400, str(exc))


@api.get("/agent/signals")
async def agent_signals(
    exchange: str = Query("bybit"),
    timeframe: str = Query("1h"),
    limit: int = Query(10, ge=1, le=30),
    top: int = Query(20, ge=1, le=30),
) -> dict:
    try:
        signals = await agent_mod.scan_signals(exchange.lower(), timeframe, limit, top)
    except ValueError as exc:
        raise HTTPException(400, str(exc))
    return {"exchange": exchange.lower(), "timeframe": timeframe, "signals": signals}


@api.get("/agent/trades")
async def agent_trades(limit: int = Query(50, ge=1, le=500), mode: str | None = Query(None)) -> dict:
    if mode not in (None, "paper", "live"):
        raise HTTPException(400, "mode must be paper or live")
    return {"trades": agent_mod.get_trades(limit, mode)}


@api.get("/agent/positions")
async def agent_positions(mode: str | None = Query(None)) -> dict:
    if mode not in (None, "paper", "live"):
        raise HTTPException(400, "mode must be paper or live")
    return {"positions": agent_mod.get_positions(mode)}


class OrderIn(BaseModel):
    exchange: str
    symbol: str
    side: str
    amount: float = Field(gt=0)


@api.post("/orders")
async def place_order(body: OrderIn) -> dict:
    if body.side not in ("buy", "sell"):
        raise HTTPException(400, "side must be buy or sell")
    return await exchanges.create_market_order(body.exchange.lower(), body.symbol.upper(), body.side, body.amount)


app.include_router(api)
