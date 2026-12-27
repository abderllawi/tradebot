# TradeBot API contract

Backend: FastAPI, default `http://localhost:8000`.
All endpoints except `/health` and `/auth/login` need header `Authorization: Bearer <token>`.
JSON in/out. Errors: HTTP 4xx/5xx with `{"detail": "message"}`.

## Auth
- `POST /auth/login` body `{"password": "..."}` -> `{"token": "..."}`

## Keys (3 exchanges: binance, okx, bybit)
- `GET /keys` -> `{"keys": [{"exchange","api_key_masked","testnet","has_passphrase","created_at"}]}`
- `POST /keys` body `{"exchange","api_key","secret","passphrase","testnet":bool,"verify":true}` -> `{"ok":true,"exchange","verified","testnet","total_usdt"}`
  - okx requires `passphrase`. On failure returns 400 with `detail`.
- `DELETE /keys/{exchange}` -> `{"ok": true}`

## Markets (public data, no key needed)
- `GET /markets?exchange=bybit&quote=USDT&search=` -> `{"exchange","quote","count","symbols":[{"symbol","base","quote","price","change24h","volume24h","high24h","low24h"}]}` sorted by volume desc. Includes ALL spot coins of that quote.
- `GET /ticker?exchange=&symbol=BTC/USDT` -> `{"symbol","price","change24h","high24h","low24h","volume24h"}`
- `GET /market/history?exchange=&symbol=&timeframe=1h&limit=200` -> `{"exchange","symbol","timeframe","candles":[{"t","o","h","l","c","v"}]}`
- `GET /balance?exchange=` -> `{"exchange","total_usdt","free_usdt","assets":[{"asset","free","used","total","usdt_value"}]}`

## Agent
- `GET /agent/config` -> config object:
  `{enabled, paper, exchange, symbols: string[], auto_screen_top, timeframe, strategy, max_trade_usdt, max_daily_loss_usdt, max_open_positions, take_profit_pct, stop_loss_pct, min_confidence, interval_sec}`
- `PUT /agent/config` body: any subset of config (not `enabled`) -> updated config
- `POST /agent/start` -> status. May return 400 if live key missing/testnet mismatch.
- `POST /agent/stop` -> status
- `POST /agent/kill` -> status + `killed: true` (emergency stop)
- `POST /agent/run-once` -> `{"actions": [...], "status": {...}}`
- `GET /agent/status` -> `{"running", "config", "last_run", "last_error", "last_actions", "daily_pnl", "positions"}`
- `GET /agent/strategies` -> `{"strategies":[{"id","name","description","timeframes"}]}`
- `GET /agent/analysis?exchange=&symbol=&timeframe=1h&strategy=auto` ->
  `{"exchange","symbol","timeframe","price","strategy","signal":"buy|sell|hold","confidence":0..1,"reasons":[str],"indicators":{"rsi","ema_fast","ema_slow","ema_long","macd","macd_signal","macd_hist","atr","boll_upper","boll_lower","boll_mid","volume","change_pct","trend"},"candles":[...],"strategies":[...]}`
- `GET /agent/signals?exchange=&timeframe=1h&limit=10&top=20` -> `{"exchange","timeframe","signals":[{"symbol","price","change24h","volume24h","signal","confidence","strategy","reasons","rsi","trend"}]}`
- `GET /agent/trades?limit=50&mode=` -> `{"trades":[{"id","ts","exchange","symbol","side","qty","price","value_usdt","mode":"paper|live","strategy","reason","status","pnl"}]}`
- `GET /agent/positions?mode=` -> `{"positions":[{"id","mode","exchange","symbol","qty","entry_price","strategy","opened_at"}]}`
- `POST /orders` body `{"exchange","symbol","side":"buy|sell","amount":0.01}` (manual LIVE market order) -> order object
