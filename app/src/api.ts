import AsyncStorage from '@react-native-async-storage/async-storage';

export const STORAGE_TOKEN = 'tradebot_token';
export const STORAGE_SERVER = 'tradebot_server_url';
export const DEFAULT_SERVER = 'http://localhost:8000';

export class ApiError extends Error {
  status: number;
  constructor(message: string, status = 0) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

let baseUrl = DEFAULT_SERVER;
let token: string | null = null;

export function configureApi(url: string, tok: string | null) {
  baseUrl = (url || DEFAULT_SERVER).replace(/\/+$/, '');
  token = tok;
}

export function getBaseUrl() {
  return baseUrl;
}

export function setToken(tok: string | null) {
  token = tok;
}

/* ---------- Types ---------- */

export interface LoginResponse {
  token: string;
}

export interface KeyInfo {
  exchange: string;
  api_key_masked: string;
  testnet: boolean;
  has_passphrase: boolean;
  created_at?: string;
}

export interface MarketSymbol {
  symbol: string;
  base: string;
  quote: string;
  price: number;
  change24h: number;
  volume24h: number;
  high24h: number;
  low24h: number;
}

export interface MarketsResponse {
  exchange: string;
  quote: string;
  count: number;
  symbols: MarketSymbol[];
}

export interface Candle {
  t: number;
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
}

export interface Indicators {
  rsi: number;
  ema_fast: number;
  ema_slow: number;
  ema_long: number;
  macd: number;
  macd_signal: number;
  macd_hist: number;
  atr: number;
  boll_upper: number;
  boll_lower: number;
  boll_mid: number;
  volume: number;
  change_pct: number;
  trend: string;
}

export interface StrategyInfo {
  id: string;
  name: string;
  description: string;
  timeframes: string[];
}

export interface AnalysisResponse {
  exchange: string;
  symbol: string;
  timeframe: string;
  price: number;
  strategy: string;
  signal: 'buy' | 'sell' | 'hold' | string;
  confidence: number;
  reasons: string[];
  indicators: Indicators;
  candles: Candle[];
  strategies?: StrategyInfo[];
}

export interface Signal {
  symbol: string;
  price: number;
  change24h: number;
  volume24h: number;
  signal: string;
  confidence: number;
  strategy: string;
  reasons: string[];
  rsi: number;
  trend: string;
}

export interface SignalsResponse {
  exchange: string;
  timeframe: string;
  signals: Signal[];
}

export interface AgentConfig {
  enabled?: boolean;
  paper: boolean;
  exchange: string;
  symbols: string[];
  auto_screen_top: number | boolean;
  timeframe: string;
  strategy: string;
  max_trade_usdt: number;
  max_daily_loss_usdt: number;
  max_open_positions: number;
  take_profit_pct: number;
  stop_loss_pct: number;
  min_confidence: number;
  interval_sec: number;
}

export interface Position {
  id: number | string;
  mode: string;
  exchange: string;
  symbol: string;
  qty: number;
  entry_price: number;
  strategy: string;
  opened_at: string | number;
}

export interface Trade {
  id: number | string;
  ts: string | number;
  exchange: string;
  symbol: string;
  side: string;
  qty: number;
  price: number;
  value_usdt: number;
  mode: string;
  strategy: string;
  reason: string;
  status: string;
  pnl: number | null;
}

export interface AgentStatus {
  running: boolean;
  config: AgentConfig;
  last_run?: string | number | null;
  last_error?: string | null;
  last_actions?: unknown[];
  daily_pnl: number;
  positions?: Position[];
}

export interface BalanceAsset {
  asset: string;
  free: number;
  used: number;
  total: number;
  usdt_value: number;
}

export interface BalanceResponse {
  exchange: string;
  total_usdt: number;
  free_usdt: number;
  assets: BalanceAsset[];
}

/* ---------- Request helper ---------- */

interface RequestOptions {
  method?: string;
  body?: unknown;
  timeoutMs?: number;
  noAuth?: boolean;
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, timeoutMs = 20000, noAuth = false } = options;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (!noAuth && token) headers['Authorization'] = `Bearer ${token}`;

  try {
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
    const text = await res.text();
    let data: unknown = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = text;
      }
    }
    if (!res.ok) {
      let detail = `HTTP ${res.status}`;
      if (data && typeof data === 'object' && 'detail' in data) {
        const d = (data as { detail: unknown }).detail;
        if (typeof d === 'string') detail = d;
        else if (Array.isArray(d)) {
          detail = d
            .map((x: unknown) => {
              if (x && typeof x === 'object' && 'msg' in x) {
                return String((x as { msg: unknown }).msg);
              }
              return JSON.stringify(x);
            })
            .join('; ');
        } else detail = JSON.stringify(d);
      } else if (typeof data === 'string' && data) {
        detail = data;
      }
      throw new ApiError(detail, res.status);
    }
    return data as T;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if (err instanceof Error && err.name === 'AbortError') {
      throw new ApiError('انتهت مهلة الاتصال بالخادم', 0);
    }
    const msg = err instanceof Error ? err.message : String(err);
    throw new ApiError(`تعذر الاتصال بالخادم (${baseUrl}): ${msg}`, 0);
  } finally {
    clearTimeout(timer);
  }
}

function errMsg(e: unknown): string {
  if (e instanceof ApiError) return e.message;
  if (e instanceof Error) return e.message;
  return String(e);
}

export { errMsg };

/* ---------- API endpoints ---------- */

export const api = {
  health: () =>
    request<{ ok: boolean; auth_required: boolean; exchanges: string[] }>('/health', {
      noAuth: true,
      timeoutMs: 15000,
    }),

  login: (password: string) =>
    request<LoginResponse>('/auth/login', {
      method: 'POST',
      body: { password },
      noAuth: true,
    }),

  getKeys: () => request<{ keys: KeyInfo[] }>('/keys'),

  saveKey: (payload: {
    exchange: string;
    api_key: string;
    secret: string;
    passphrase?: string;
    testnet: boolean;
    verify: boolean;
  }) =>
    request<{
      ok: boolean;
      exchange: string;
      verified?: boolean;
      testnet?: boolean;
      total_usdt?: number;
    }>('/keys', { method: 'POST', body: payload }),

  deleteKey: (exchange: string) =>
    request<{ ok: boolean }>(`/keys/${exchange}`, { method: 'DELETE' }),

  getMarkets: (exchange: string, quote: string, search: string) =>
    request<MarketsResponse>(
      `/markets?exchange=${encodeURIComponent(exchange)}&quote=${encodeURIComponent(
        quote,
      )}&search=${encodeURIComponent(search)}`,
      { timeoutMs: 60000 },
    ),

  getAnalysis: (exchange: string, symbol: string, timeframe: string, strategy = 'auto') =>
    request<AnalysisResponse>(
      `/agent/analysis?exchange=${encodeURIComponent(exchange)}&symbol=${encodeURIComponent(
        symbol,
      )}&timeframe=${encodeURIComponent(timeframe)}&strategy=${encodeURIComponent(strategy)}`,
      { timeoutMs: 60000 },
    ),

  getBalance: (exchange: string) =>
    request<BalanceResponse>(`/balance?exchange=${encodeURIComponent(exchange)}`),

  getAgentConfig: () => request<AgentConfig>('/agent/config'),

  updateAgentConfig: (patch: Partial<AgentConfig>) =>
    request<AgentConfig>('/agent/config', { method: 'PUT', body: patch }),

  startAgent: () => request<AgentStatus>('/agent/start', { method: 'POST' }),
  stopAgent: () => request<AgentStatus>('/agent/stop', { method: 'POST' }),
  killAgent: () => request<AgentStatus & { killed?: boolean }>('/agent/kill', { method: 'POST' }),

  getAgentStatus: () => request<AgentStatus>('/agent/status'),

  getStrategies: () => request<{ strategies: StrategyInfo[] }>('/agent/strategies'),

  getSignals: (exchange: string, timeframe: string, limit = 10) =>
    request<SignalsResponse>(
      `/agent/signals?exchange=${encodeURIComponent(exchange)}&timeframe=${encodeURIComponent(
        timeframe,
      )}&limit=${limit}`,
      { timeoutMs: 120000 },
    ),

  getTrades: (limit = 50, mode?: string) =>
    request<{ trades: Trade[] }>(
      `/agent/trades?limit=${limit}${mode ? `&mode=${encodeURIComponent(mode)}` : ''}`,
    ),

  getPositions: (mode?: string) =>
    request<{ positions: Position[] }>(
      `/agent/positions${mode ? `?mode=${encodeURIComponent(mode)}` : ''}`,
    ),
};
