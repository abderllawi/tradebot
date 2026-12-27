export const colors = {
  bg: '#0B0E11',
  card: '#151A21',
  cardAlt: '#1E242D',
  border: '#2B3139',
  text: '#FFFFFF',
  muted: '#848E9C',
  green: '#16C784',
  red: '#EA3943',
  accent: '#F0B90B',
  inputBg: '#0F141A',
};

export const exchanges = ['bybit', 'okx', 'binance'] as const;
export type Exchange = (typeof exchanges)[number];

export const timeframes = ['15m', '1h', '4h'] as const;
export type Timeframe = (typeof timeframes)[number];

export function fmt(n: number | null | undefined, digits = 2): string {
  if (n === null || n === undefined || Number.isNaN(Number(n))) return '-';
  const v = Number(n);
  const abs = Math.abs(v);
  if (abs >= 1000) return v.toLocaleString('en-US', { maximumFractionDigits: digits });
  if (abs >= 1) return v.toFixed(Math.min(digits, 4));
  if (abs === 0) return '0';
  return v.toFixed(Math.max(digits, 6));
}

export function fmtPrice(n: number | null | undefined): string {
  if (n === null || n === undefined || Number.isNaN(Number(n))) return '-';
  const v = Number(n);
  if (Math.abs(v) >= 1000) return v.toLocaleString('en-US', { maximumFractionDigits: 2 });
  if (Math.abs(v) >= 1) return v.toFixed(4);
  return v.toPrecision(4);
}

export function fmtPct(n: number | null | undefined): string {
  if (n === null || n === undefined || Number.isNaN(Number(n))) return '-';
  const v = Number(n);
  return `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`;
}

export function fmtTime(ts: string | number | null | undefined): string {
  if (ts === null || ts === undefined) return '-';
  const d = typeof ts === 'number' ? new Date(ts < 1e12 ? ts * 1000 : ts) : new Date(ts);
  if (Number.isNaN(d.getTime())) return String(ts);
  return d.toLocaleString();
}
