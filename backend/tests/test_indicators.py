import pytest

from app.indicators import (
    STRATEGIES,
    best_signal,
    bollinger,
    ema,
    evaluate_strategy,
    macd,
    rsi,
)

from .conftest import make_candles, uptrend_candles


def test_ema_simple():
    vals = [1, 2, 3, 4, 5]
    out = ema(vals, 2)
    assert len(out) == 5
    assert out[0] == 1
    assert out[-1] > out[-2]


def test_rsi_bounds():
    closes = [100 + (i % 7) - 3 for i in range(100)]
    r = rsi(closes)
    assert all(0 <= x <= 100 for x in r)
    assert rsi([100 + i for i in range(40)])[-1] > 90


def test_macd_and_bollinger():
    closes = [100 + i * 0.1 for i in range(60)]
    m = macd(closes)
    assert len(m["macd"]) == len(m["signal"]) == len(closes)
    bb = bollinger(closes)
    assert bb["upper"][-1] > bb["mid"][-1] > bb["lower"][-1]


def test_insufficient_candles():
    with pytest.raises(ValueError):
        evaluate_strategy("ema_rsi", make_candles([100] * 10))


def test_uptrend_buy_signal():
    res = evaluate_strategy("ema_rsi", uptrend_candles())
    assert res["signal"] == "buy"
    assert res["confidence"] >= 0.6
    assert res["reasons"]
    assert "rsi" in res["indicators"]


def test_downtrend_sell_or_hold():
    prices = [120 - i * 0.2 for i in range(120)]
    res = evaluate_strategy("ema_rsi", make_candles(prices))
    assert res["signal"] in ("sell", "hold")


def test_best_signal_all_strategies():
    res = best_signal(uptrend_candles())
    assert res["signal"] in ("buy", "sell", "hold")
    assert len(res["all"]) == len(STRATEGIES)
    assert res["strategy"] in {s["id"] for s in STRATEGIES}
