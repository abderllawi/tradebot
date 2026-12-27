"""Technical indicators (pure Python, no numpy)."""
from __future__ import annotations


def ema(values: list[float], period: int) -> list[float]:
    if not values:
        return []
    k = 2.0 / (period + 1)
    out = [values[0]]
    for v in values[1:]:
        out.append(v * k + out[-1] * (1 - k))
    return out


def sma(values: list[float], period: int) -> list[float]:
    out: list[float] = []
    s = 0.0
    for i, v in enumerate(values):
        s += v
        if i >= period:
            s -= values[i - period]
        out.append(s / min(i + 1, period))
    return out


def rsi(closes: list[float], period: int = 14) -> list[float]:
    if len(closes) < 2:
        return [50.0] * len(closes)
    gains: list[float] = [0.0]
    losses: list[float] = [0.0]
    for i in range(1, len(closes)):
        d = closes[i] - closes[i - 1]
        gains.append(max(d, 0.0))
        losses.append(max(-d, 0.0))
    avg_g = sum(gains[1 : period + 1]) / period if len(gains) > period else gains[-1]
    avg_l = sum(losses[1 : period + 1]) / period if len(losses) > period else losses[-1]
    out = [50.0]
    for i in range(1, len(closes)):
        if i > 1:
            avg_g = (avg_g * (period - 1) + gains[i]) / period
            avg_l = (avg_l * (period - 1) + losses[i]) / period
        if avg_l == 0:
            out.append(100.0 if avg_g > 0 else 50.0)
        else:
            rs = avg_g / avg_l
            out.append(100.0 - 100.0 / (1.0 + rs))
    return out


def macd(closes: list[float], fast: int = 12, slow: int = 26, signal: int = 9) -> dict[str, list[float]]:
    if not closes:
        return {"macd": [], "signal": [], "hist": []}
    ef = ema(closes, fast)
    es = ema(closes, slow)
    line = [a - b for a, b in zip(ef, es)]
    sig = ema(line, signal)
    hist = [a - b for a, b in zip(line, sig)]
    return {"macd": line, "signal": sig, "hist": hist}


def atr(highs: list[float], lows: list[float], closes: list[float], period: int = 14) -> float:
    if not closes:
        return 0.0
    trs = []
    for i in range(len(closes)):
        if i == 0:
            trs.append(highs[i] - lows[i])
        else:
            trs.append(
                max(
                    highs[i] - lows[i],
                    abs(highs[i] - closes[i - 1]),
                    abs(lows[i] - closes[i - 1]),
                )
            )
    return sma(trs, period)[-1] if trs else 0.0


def bollinger(closes: list[float], period: int = 20, mult: float = 2.0) -> dict[str, list[float]]:
    mid = sma(closes, period)
    upper: list[float] = []
    lower: list[float] = []
    for i in range(len(closes)):
        start = max(0, i - period + 1)
        window = closes[start : i + 1]
        m = sum(window) / len(window)
        var = sum((x - m) ** 2 for x in window) / len(window)
        sd = var ** 0.5
        upper.append(mid[i] + mult * sd)
        lower.append(mid[i] - mult * sd)
    return {"mid": mid, "upper": upper, "lower": lower}


def compute_indicators(candles: list[dict]) -> dict:
    """candles: [{t,o,h,l,c,v}] oldest first."""
    closes = [float(c["c"]) for c in candles]
    highs = [float(c["h"]) for c in candles]
    lows = [float(c["l"]) for c in candles]
    vols = [float(c.get("v", 0)) for c in candles]
    if len(closes) < 30:
        raise ValueError("Not enough candles for analysis (need 30+)")
    r = rsi(closes)
    ema_fast = ema(closes, 9)
    ema_slow = ema(closes, 21)
    ema_long = ema(closes, 50)
    m = macd(closes)
    bb = bollinger(closes)
    price = closes[-1]
    return {
        "price": price,
        "rsi": round(r[-1], 2),
        "ema_fast": round(ema_fast[-1], 8),
        "ema_slow": round(ema_slow[-1], 8),
        "ema_long": round(ema_long[-1], 8),
        "macd": round(m["macd"][-1], 8),
        "macd_signal": round(m["signal"][-1], 8),
        "macd_hist": round(m["hist"][-1], 8),
        "atr": round(atr(highs, lows, closes), 8),
        "boll_upper": round(bb["upper"][-1], 8),
        "boll_lower": round(bb["lower"][-1], 8),
        "boll_mid": round(bb["mid"][-1], 8),
        "volume": round(vols[-1], 2),
        "change_pct": round((price / closes[-2] - 1) * 100, 2) if len(closes) > 1 else 0.0,
        "trend": "up" if ema_fast[-1] > ema_slow[-1] > ema_long[-1] else ("down" if ema_fast[-1] < ema_slow[-1] < ema_long[-1] else "sideways"),
        "_series": {"ema_fast": ema_fast, "ema_slow": ema_slow, "rsi": r},
    }


STRATEGIES = [
    {
        "id": "ema_rsi",
        "name": "EMA Cross + RSI",
        "description": "Buy when fast EMA crosses above slow EMA with healthy RSI; sell on cross down or overbought reversal.",
        "timeframes": ["15m", "1h", "4h"],
    },
    {
        "id": "momentum",
        "name": "Momentum Breakout",
        "description": "Buy on strong momentum above upper Bollinger band with expanding volume; sell on momentum loss.",
        "timeframes": ["15m", "1h", "4h"],
    },
    {
        "id": "mean_reversion",
        "name": "Mean Reversion",
        "description": "Buy oversold dips near lower Bollinger band in an uptrend; sell at midline/overbought.",
        "timeframes": ["15m", "1h"],
    },
]


def evaluate_strategy(strategy: str, candles: list[dict]) -> dict:
    """Return {signal: buy|sell|hold, confidence: 0..1, reasons: [str], indicators: {...}}."""
    ind = compute_indicators(candles)
    series = ind.pop("_series")
    ef, es, r = series["ema_fast"], series["ema_slow"], series["rsi"]
    price = ind["price"]
    reasons: list[str] = []
    signal = "hold"
    confidence = 0.0

    if strategy == "ema_rsi":
        crossed_up = ef[-2] <= es[-2] and ef[-1] > es[-1]
        crossed_down = ef[-2] >= es[-2] and ef[-1] < es[-1]
        if crossed_up and 45 <= r[-1] <= 68:
            signal, confidence = "buy", 0.75
            reasons.append("EMA(9) crossed above EMA(21)")
            reasons.append(f"RSI {r[-1]:.0f} in healthy zone")
        elif crossed_down or (r[-1] > 78 and ef[-1] < es[-1]):
            signal, confidence = "sell", 0.75
            reasons.append("EMA(9) crossed below EMA(21)" if crossed_down else "Overbought reversal")
        elif ef[-1] > es[-1] and 40 <= r[-1] <= 65:
            signal, confidence = "buy", 0.6
            reasons.append("Uptrend: EMA(9) above EMA(21)")
            reasons.append(f"RSI {r[-1]:.0f}")
        else:
            reasons.append(f"No signal (RSI {r[-1]:.0f}, trend {ind['trend']})")

    elif strategy == "momentum":
        prev_close = float(candles[-2]["c"])
        vol_avg = sum(float(c.get("v", 0)) for c in candles[-20:]) / 20
        breakout = price > ind["boll_upper"] or (price > prev_close * 1.02)
        vol_ok = ind["volume"] > vol_avg * 1.1 if vol_avg else True
        if breakout and vol_ok and ind["macd_hist"] > 0:
            signal, confidence = "buy", 0.7
            reasons.append("Breakout above resistance" if price > ind["boll_upper"] else "Strong price momentum")
            reasons.append("MACD histogram positive")
            reasons.append("Volume expanding")
        elif ind["macd_hist"] < 0 and ef[-1] < es[-1]:
            signal, confidence = "sell", 0.65
            reasons.append("Momentum lost: MACD negative and EMA(9) below EMA(21)")
        else:
            reasons.append("Momentum neutral")

    elif strategy == "mean_reversion":
        uptrend = price > ind["ema_long"] * 0.99
        oversold = r[-1] < 32 or price <= ind["boll_lower"] * 1.01
        if oversold and uptrend:
            signal, confidence = "buy", 0.68
            reasons.append(f"Oversold (RSI {r[-1]:.0f}) near lower Bollinger band")
            reasons.append("Long-term trend still up")
        elif (r[-1] > 70 or price >= ind["boll_upper"]) and ef[-1] < es[-1]:
            signal, confidence = "sell", 0.63
            reasons.append("Overbought with short-term downtrend")
        else:
            reasons.append("Price near fair value")

    else:
        raise ValueError(f"Unknown strategy: {strategy}")

    return {
        "strategy": strategy,
        "signal": signal,
        "confidence": round(confidence, 2),
        "reasons": reasons,
        "indicators": ind,
    }


def best_signal(candles: list[dict]) -> dict:
    """Evaluate all strategies and pick highest-confidence actionable signal."""
    results = [evaluate_strategy(s["id"], candles) for s in STRATEGIES]
    best = max(results, key=lambda x: (x["signal"] != "hold", x["confidence"]))
    best = dict(best)
    best["all"] = [
        {"strategy": r["strategy"], "signal": r["signal"], "confidence": r["confidence"]}
        for r in results
    ]
    return best
