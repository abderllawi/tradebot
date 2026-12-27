"""Autonomous trading agent: analysis -> signals -> risk checks -> execution (paper or live)."""
from __future__ import annotations

import asyncio
import logging
import time

from . import db, exchanges
from .indicators import STRATEGIES, best_signal, evaluate_strategy

log = logging.getLogger("agent")

_VALID_TIMEFRAMES = {"1m", "5m", "15m", "30m", "1h", "2h", "4h", "1d"}


class TradingAgent:
    def __init__(self) -> None:
        self._task: asyncio.Task | None = None
        self._run_lock = asyncio.Lock()
        self.last_run: float | None = None
        self.last_error: str | None = None
        self.last_actions: list[dict] = []

    # ---------- lifecycle ----------

    @property
    def running(self) -> bool:
        return self._task is not None and not self._task.done()

    async def start(self) -> dict:
        cfg = db.get_agent_config()
        if not cfg.get("paper"):
            key = exchanges.get_key(cfg["exchange"])
            if not key:
                raise ValueError(f"Live mode needs an API key for {cfg['exchange']}")
            if key.get("testnet"):
                raise ValueError("Saved key is a testnet key. Switch testnet off in Keys or enable paper mode.")
        if self.running:
            return self.status()
        cfg["enabled"] = True
        db.set_agent_config(cfg)
        self.last_error = None
        self._task = asyncio.create_task(self._loop())
        return self.status()

    async def stop(self, kill: bool = False) -> dict:
        cfg = db.get_agent_config()
        cfg["enabled"] = False
        db.set_agent_config(cfg)
        task = self._task
        self._task = None
        if task and not task.done():
            task.cancel()
            try:
                await task
            except (asyncio.CancelledError, Exception):
                pass
        if kill:
            self.last_actions = []
        return self.status()

    async def _loop(self) -> None:
        try:
            while True:
                cfg = db.get_agent_config()
                if not cfg.get("enabled"):
                    break
                try:
                    await self.run_once()
                    self.last_error = None
                except asyncio.CancelledError:
                    raise
                except Exception as exc:  # keep loop alive on transient errors
                    self.last_error = str(exc)[:300]
                    log.exception("agent loop error")
                interval = max(15, int(cfg.get("interval_sec", 60)))
                await asyncio.sleep(interval)
        finally:
            cfg = db.get_agent_config()
            if cfg.get("enabled"):
                cfg["enabled"] = False
                db.set_agent_config(cfg)

    # ---------- state ----------

    def status(self) -> dict:
        cfg = db.get_agent_config()
        return {
            "running": self.running,
            "config": cfg,
            "last_run": self.last_run,
            "last_error": self.last_error,
            "last_actions": self.last_actions[-10:],
            "daily_pnl": daily_pnl(cfg["exchange"], "paper" if cfg["paper"] else "live"),
            "positions": get_positions(),
        }

    # ---------- one cycle ----------

    async def run_once(self) -> list[dict]:
        async with self._run_lock:
            cfg = db.get_agent_config()
            mode = "paper" if cfg.get("paper") else "live"
            exchange = cfg["exchange"]
            timeframe = cfg.get("timeframe", "1h")
            if timeframe not in _VALID_TIMEFRAMES:
                raise ValueError(f"Invalid timeframe: {timeframe}")
            self.last_run = time.time()
            actions: list[dict] = []

            loss = daily_pnl(exchange, mode)
            if loss <= -abs(float(cfg.get("max_daily_loss_usdt", 50))):
                cfg["enabled"] = False
                db.set_agent_config(cfg)
                self.last_error = f"Daily loss limit hit ({loss:.2f} USDT). Agent stopped."
                return actions

            symbols = list(cfg.get("symbols") or [])
            if not symbols:
                markets = await exchanges.list_markets(exchange, quote="USDT")
                symbols = [m["symbol"] for m in markets[: int(cfg.get("auto_screen_top", 15))]]

            positions = {(p["exchange"], p["symbol"]): p for p in get_positions(mode)}
            max_positions = int(cfg.get("max_open_positions", 3))
            tp = float(cfg.get("take_profit_pct", 2.0)) / 100
            sl = float(cfg.get("stop_loss_pct", 1.5)) / 100

            for symbol in symbols:
                try:
                    candles = await exchanges.fetch_ohlcv(exchange, symbol, timeframe=timeframe, limit=120)
                    if len(candles) < 30:
                        continue
                    price = float(candles[-1]["c"])
                    pos = positions.get((exchange, symbol))

                    # --- manage open position ---
                    if pos is not None:
                        entry = float(pos["entry_price"])
                        exit_reason = None
                        if price >= entry * (1 + tp):
                            exit_reason = f"take profit +{cfg.get('take_profit_pct')}%"
                        elif price <= entry * (1 - sl):
                            exit_reason = f"stop loss -{cfg.get('stop_loss_pct')}%"
                        else:
                            sig = evaluate_strategy(cfg.get("strategy", "auto"), candles) if cfg.get("strategy") != "auto" else best_signal(candles)
                            if sig["signal"] == "sell" and sig["confidence"] >= float(cfg.get("min_confidence", 0.6)):
                                exit_reason = f"{sig['strategy']} sell signal: {'; '.join(sig['reasons'])}"
                        if exit_reason:
                            act = await self._close_position(cfg, mode, pos, price, exit_reason)
                            actions.append(act)
                            positions.pop((exchange, symbol), None)
                        continue

                    # --- look for entry ---
                    if len(positions) >= max_positions:
                        continue
                    strategy = cfg.get("strategy", "auto")
                    sig = best_signal(candles) if strategy == "auto" else evaluate_strategy(strategy, candles)
                    if sig["signal"] != "buy" or sig["confidence"] < float(cfg.get("min_confidence", 0.6)):
                        continue
                    act = await self._open_position(cfg, mode, exchange, symbol, price, sig)
                    if act:
                        actions.append(act)
                        positions[(exchange, symbol)] = {
                            "exchange": exchange,
                            "symbol": symbol,
                            "qty": act["qty"],
                            "entry_price": price,
                        }
                except asyncio.CancelledError:
                    raise
                except Exception as exc:
                    log.warning("agent %s %s: %s", exchange, symbol, exc)

            self.last_actions = (self.last_actions + actions)[-50:]
            return actions

    async def _open_position(self, cfg: dict, mode: str, exchange: str, symbol: str, price: float, sig: dict) -> dict | None:
        value = float(cfg.get("max_trade_usdt", 20))
        if value <= 0 or price <= 0:
            return None
        qty = value / price
        if mode == "live":
            bal = await exchanges.fetch_balance(exchange)
            if bal["free_usdt"] < value * 1.005:
                raise ValueError("Insufficient free USDT balance for live trade")
            order = await exchanges.create_market_order(exchange, symbol, "buy", qty)
            fill_price = float(order.get("price") or price)
            qty = float(order.get("amount") or qty)
            value = qty * fill_price
            price = fill_price
        else:
            qty = round(qty, 8)

        reason = f"{sig['strategy']} buy {sig['confidence']:.2f}: {'; '.join(sig['reasons'])}"
        ts = db.now()
        with db._lock, db.connect() as conn:
            conn.execute(
                "INSERT INTO positions (mode, exchange, symbol, qty, entry_price, strategy, opened_at) "
                "VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(mode, exchange, symbol) DO NOTHING",
                (mode, exchange, symbol, qty, price, sig["strategy"], ts),
            )
            conn.execute(
                "INSERT INTO trades (ts, exchange, symbol, side, qty, price, value_usdt, mode, strategy, reason, status, pnl) "
                "VALUES (?, ?, ?, 'buy', ?, ?, ?, ?, ?, ?, 'filled', 0)",
                (ts, exchange, symbol, qty, price, round(value, 4), mode, sig["strategy"], reason),
            )
        return {
            "action": "buy",
            "mode": mode,
            "exchange": exchange,
            "symbol": symbol,
            "qty": qty,
            "price": price,
            "value_usdt": round(value, 4),
            "strategy": sig["strategy"],
            "confidence": sig["confidence"],
        }

    async def _close_position(self, cfg: dict, mode: str, pos: dict, price: float, reason: str) -> dict:
        exchange, symbol = pos["exchange"], pos["symbol"]
        qty = float(pos["qty"])
        entry = float(pos["entry_price"])
        if mode == "live":
            order = await exchanges.create_market_order(exchange, symbol, "sell", qty)
            fill_price = float(order.get("price") or price)
            qty = float(order.get("amount") or qty)
            price = fill_price
        pnl = (price - entry) * qty
        ts = db.now()
        with db._lock, db.connect() as conn:
            conn.execute("DELETE FROM positions WHERE id = ?", (pos["id"],))
            conn.execute(
                "INSERT INTO trades (ts, exchange, symbol, side, qty, price, value_usdt, mode, strategy, reason, status, pnl) "
                "VALUES (?, ?, ?, 'sell', ?, ?, ?, ?, ?, ?, 'filled', ?)",
                (ts, exchange, symbol, qty, price, round(qty * price, 4), mode, pos["strategy"], reason, round(pnl, 4)),
            )
        return {
            "action": "sell",
            "mode": mode,
            "exchange": exchange,
            "symbol": symbol,
            "qty": qty,
            "price": price,
            "pnl": round(pnl, 4),
            "reason": reason,
        }


def daily_pnl(exchange: str, mode: str) -> float:
    start = time.time() - 24 * 3600
    with db._lock, db.connect() as conn:
        row = conn.execute(
            "SELECT COALESCE(SUM(pnl), 0) AS s FROM trades WHERE exchange = ? AND mode = ? AND ts >= ?",
            (exchange, mode, start),
        ).fetchone()
    return round(float(row["s"] or 0), 4)


def get_positions(mode: str | None = None) -> list[dict]:
    with db._lock, db.connect() as conn:
        if mode:
            rows = conn.execute("SELECT * FROM positions WHERE mode = ? ORDER BY opened_at DESC", (mode,)).fetchall()
        else:
            rows = conn.execute("SELECT * FROM positions ORDER BY opened_at DESC").fetchall()
    return [dict(r) for r in rows]


def get_trades(limit: int = 50, mode: str | None = None) -> list[dict]:
    with db._lock, db.connect() as conn:
        if mode:
            rows = conn.execute("SELECT * FROM trades WHERE mode = ? ORDER BY ts DESC LIMIT ?", (mode, limit)).fetchall()
        else:
            rows = conn.execute("SELECT * FROM trades ORDER BY ts DESC LIMIT ?", (limit,)).fetchall()
    return [dict(r) for r in rows]


# ---------- stateless analysis helpers ----------

async def analyze(exchange: str, symbol: str, timeframe: str = "1h", strategy: str = "auto", limit: int = 200) -> dict:
    if timeframe not in _VALID_TIMEFRAMES:
        raise ValueError(f"Invalid timeframe: {timeframe}")
    candles = await exchanges.fetch_ohlcv(exchange, symbol, timeframe=timeframe, limit=max(limit, 60))
    res = best_signal(candles) if strategy == "auto" else evaluate_strategy(strategy, candles)
    candles_out = candles[-60:]
    return {
        "exchange": exchange,
        "symbol": symbol,
        "timeframe": timeframe,
        "price": res["indicators"]["price"],
        **res,
        "candles": candles_out,
        "strategies": STRATEGIES,
    }


async def scan_signals(exchange: str, timeframe: str = "1h", limit: int = 10, top: int = 20) -> list[dict]:
    if timeframe not in _VALID_TIMEFRAMES:
        raise ValueError(f"Invalid timeframe: {timeframe}")
    markets = await exchanges.list_markets(exchange, quote="USDT")
    out = []
    for m in markets[: max(1, min(top, 30))]:
        symbol = m["symbol"]
        try:
            candles = await exchanges.fetch_ohlcv(exchange, symbol, timeframe=timeframe, limit=100)
            if len(candles) < 30:
                continue
            res = best_signal(candles)
            out.append(
                {
                    "symbol": symbol,
                    "price": res["indicators"]["price"],
                    "change24h": m.get("change24h"),
                    "volume24h": m.get("volume24h"),
                    "signal": res["signal"],
                    "confidence": res["confidence"],
                    "strategy": res["strategy"],
                    "reasons": res["reasons"],
                    "rsi": res["indicators"]["rsi"],
                    "trend": res["indicators"]["trend"],
                }
            )
        except Exception as exc:
            log.warning("scan %s %s: %s", exchange, symbol, exc)
    out.sort(key=lambda r: (r["signal"] != "hold", r["confidence"], r["volume24h"] or 0), reverse=True)
    return out[:limit]


agent = TradingAgent()
