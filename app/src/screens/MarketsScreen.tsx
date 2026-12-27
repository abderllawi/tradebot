import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { AnalysisResponse, api, errMsg, MarketSymbol, Candle } from '../api';
import {
  Badge,
  Btn,
  Card,
  ErrorBox,
  Input,
  Loading,
  Segmented,
  styles as ui,
} from '../components';
import { colors, exchanges, fmt, fmtPct, fmtPrice, timeframes } from '../theme';

const exchangeOptions = exchanges.map((e) => ({ value: e, label: e.toUpperCase() }));

export default function MarketsScreen() {
  const [exchange, setExchange] = useState<string>('bybit');
  const [quote, setQuote] = useState('USDT');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [symbols, setSymbols] = useState<MarketSymbol[]>([]);
  const [count, setCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<MarketSymbol | null>(null);
  const reqId = useRef(0);

  // debounce search
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search.trim()), 500);
    return () => clearTimeout(t);
  }, [search]);

  const load = useCallback(
    async (isRefresh = false) => {
      const id = ++reqId.current;
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const res = await api.getMarkets(exchange, quote.trim() || 'USDT', debouncedSearch);
        if (id !== reqId.current) return;
        setSymbols(res.symbols || []);
        setCount(res.count ?? (res.symbols ? res.symbols.length : 0));
      } catch (e) {
        if (id !== reqId.current) return;
        setError(errMsg(e));
      } finally {
        if (id === reqId.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [exchange, quote, debouncedSearch],
  );

  useEffect(() => {
    if (!selected) load();
  }, [load, selected]);

  if (selected) {
    return (
      <CoinDetail
        exchange={exchange}
        market={selected}
        onBack={() => setSelected(null)}
      />
    );
  }

  return (
    <View style={ui.container}>
      <FlatList
        data={symbols}
        keyExtractor={(item) => item.symbol}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: 12, paddingBottom: 24 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => load(true)}
            tintColor={colors.accent}
          />
        }
        ListHeaderComponent={
          <View>
            <View style={ui.rowBetween}>
              <Text style={ui.sectionTitle}>السوق Markets</Text>
              <Text style={{ color: colors.muted, fontSize: 12 }}>
                {count} عملة
              </Text>
            </View>
            <Segmented options={exchangeOptions} value={exchange} onChange={setExchange} />
            <View style={{ flexDirection: 'row', alignItems: 'flex-end' }}>
              <View style={{ flex: 1 }}>
                <Input
                  label="بحث (Search)"
                  value={search}
                  onChangeText={setSearch}
                  placeholder="BTC, ETH ..."
                  autoCapitalize="characters"
                  autoCorrect={false}
                />
              </View>
              <View style={{ width: 90, marginLeft: 8 }}>
                <Input
                  label="Quote"
                  value={quote}
                  onChangeText={(t) => setQuote(t.toUpperCase())}
                  placeholder="USDT"
                  autoCapitalize="characters"
                  autoCorrect={false}
                />
              </View>
            </View>
            <View style={[ui.actionsRow, { marginBottom: 6 }]}>
              <Btn title="تحديث" onPress={() => load(true)} small variant="secondary" />
            </View>
            <ErrorBox message={error} />
            {loading && !refreshing ? <Loading text="جاري تحميل الأسواق..." /> : null}
            <View style={[styles.rowHeader]}>
              <Text style={[styles.th, { flex: 1.4 }]}>العملة</Text>
              <Text style={[styles.th, { flex: 1, textAlign: 'right' }]}>السعر</Text>
              <Text style={[styles.th, { flex: 0.9, textAlign: 'right' }]}>24h %</Text>
              <Text style={[styles.th, { flex: 1.1, textAlign: 'right' }]}>الحجم</Text>
            </View>
          </View>
        }
        ListEmptyComponent={
          loading ? undefined : (
            <Text style={{ color: colors.muted, textAlign: 'center', padding: 20 }}>
              لا توجد نتائج
            </Text>
          )
        }
        renderItem={({ item }) => {
          const up = Number(item.change24h) >= 0;
          return (
            <Pressable
              onPress={() => setSelected(item)}
              style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.card }]}
            >
              <View style={{ flex: 1.4 }}>
                <Text style={styles.symbol}>{item.symbol}</Text>
                <Text style={styles.sub}>{item.base}</Text>
              </View>
              <Text style={[styles.price, { flex: 1 }]}>{fmtPrice(item.price)}</Text>
              <Text
                style={[
                  styles.change,
                  { flex: 0.9, color: up ? colors.green : colors.red },
                ]}
              >
                {fmtPct(item.change24h)}
              </Text>
              <Text style={[styles.vol, { flex: 1.1 }]}>{fmt(item.volume24h, 0)}</Text>
            </Pressable>
          );
        }}
      />
    </View>
  );
}

/* ---------- Coin detail ---------- */

function Chart({ candles }: { candles: Candle[] }) {
  const last = candles.slice(-60);
  if (!last.length) {
    return <Text style={{ color: colors.muted, fontSize: 12 }}>لا توجد بيانات شموع</Text>;
  }
  const closes = last.map((c) => Number(c.c));
  const min = Math.min(...closes);
  const max = Math.max(...closes);
  const range = max - min || 1;
  return (
    <View>
      <View style={chartStyles.wrap}>
        {last.map((c, i) => {
          const close = Number(c.c);
          const open = Number(c.o);
          const h = Math.max(4, ((close - min) / range) * 110);
          const up = close >= open;
          return (
            <View key={`${c.t}-${i}`} style={chartStyles.barSlot}>
              <View
                style={[
                  chartStyles.bar,
                  { height: h, backgroundColor: up ? colors.green : colors.red },
                ]}
              />
            </View>
          );
        })}
      </View>
      <View style={chartStyles.axis}>
        <Text style={chartStyles.axisText}>{fmtPrice(min)}</Text>
        <Text style={chartStyles.axisText}>{fmtPrice(max)}</Text>
      </View>
    </View>
  );
}

const chartStyles = StyleSheet.create({
  wrap: {
    height: 120,
    flexDirection: 'row',
    alignItems: 'flex-end',
    backgroundColor: colors.inputBg,
    borderRadius: 8,
    paddingHorizontal: 4,
    paddingBottom: 2,
    overflow: 'hidden',
  },
  barSlot: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'flex-end',
    height: '100%',
  },
  bar: { width: '70%', borderRadius: 1 },
  axis: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 4,
  },
  axisText: { color: colors.muted, fontSize: 10 },
});

function signalColor(signal: string): string {
  const s = signal.toLowerCase();
  if (s === 'buy') return colors.green;
  if (s === 'sell') return colors.red;
  return colors.accent;
}

function signalLabel(signal: string): string {
  const s = signal.toLowerCase();
  if (s === 'buy') return 'شراء BUY';
  if (s === 'sell') return 'بيع SELL';
  return 'انتظار HOLD';
}

function CoinDetail({
  exchange,
  market,
  onBack,
}: {
  exchange: string;
  market: MarketSymbol;
  onBack: () => void;
}) {
  const symbol = market.symbol;
  const [timeframe, setTimeframe] = useState<string>('1h');
  const [data, setData] = useState<AnalysisResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const reqId = useRef(0);

  const load = useCallback(
    async (tf: string) => {
      const id = ++reqId.current;
      setLoading(true);
      setError(null);
      try {
        const res = await api.getAnalysis(exchange, symbol, tf, 'auto');
        if (id !== reqId.current) return;
        setData(res);
      } catch (e) {
        if (id !== reqId.current) return;
        setError(errMsg(e));
      } finally {
        if (id === reqId.current) setLoading(false);
      }
    },
    [exchange, symbol],
  );

  useEffect(() => {
    load(timeframe);
  }, [load, timeframe]);

  const ind = data?.indicators;
  const indicators: { label: string; value: string }[] = ind
    ? [
        { label: 'RSI', value: fmt(ind.rsi) },
        { label: 'EMA Fast', value: fmtPrice(ind.ema_fast) },
        { label: 'EMA Slow', value: fmtPrice(ind.ema_slow) },
        { label: 'EMA Long', value: fmtPrice(ind.ema_long) },
        { label: 'MACD', value: fmt(ind.macd, 4) },
        { label: 'MACD Signal', value: fmt(ind.macd_signal, 4) },
        { label: 'MACD Hist', value: fmt(ind.macd_hist, 4) },
        { label: 'ATR', value: fmt(ind.atr, 4) },
        { label: 'Boll Upper', value: fmtPrice(ind.boll_upper) },
        { label: 'Boll Mid', value: fmtPrice(ind.boll_mid) },
        { label: 'Boll Lower', value: fmtPrice(ind.boll_lower) },
        { label: 'Trend', value: String(ind.trend ?? '-') },
        { label: 'Volume', value: fmt(ind.volume, 0) },
        { label: 'Change %', value: fmtPct(ind.change_pct) },
      ]
    : [];

  return (
    <ScrollView
      style={ui.container}
      contentContainerStyle={{ padding: 12, paddingBottom: 30 }}
      keyboardShouldPersistTaps="handled"
    >
      <View style={[ui.rowBetween, { marginBottom: 8 }]}>
        <Pressable onPress={onBack} style={styles.backBtn}>
          <Text style={{ color: colors.accent, fontWeight: '700', fontSize: 14 }}>‹ رجوع</Text>
        </Pressable>
        <Text style={{ color: colors.text, fontWeight: '700', fontSize: 16 }}>{symbol}</Text>
        <Badge text={exchange.toUpperCase()} color={colors.muted} />
      </View>

      <Segmented
        options={timeframes.map((t) => ({ value: t, label: t }))}
        value={timeframe as (typeof timeframes)[number]}
        onChange={(v) => setTimeframe(v)}
      />

      <View style={ui.actionsRow}>
        <Btn title="تحليل" onPress={() => load(timeframe)} small loading={loading} />
        <Text style={{ color: colors.muted, fontSize: 12, marginTop: 6, marginLeft: 4 }}>
          {data ? `السعر: ${fmtPrice(data.price)}` : ''}
        </Text>
      </View>

      <ErrorBox message={error} />
      {loading && !data ? <Loading text="جاري تحليل السوق..." /> : null}

      {data ? (
        <>
          <Card>
            <Text style={{ color: colors.muted, fontSize: 12 }}>السعر الحالي</Text>
            <Text style={{ color: colors.text, fontSize: 26, fontWeight: '800', marginVertical: 4 }}>
              {fmtPrice(data.price)}
            </Text>
            <View style={[ui.row, { flexWrap: 'wrap', alignItems: 'center' }]}>
              <Badge text={signalLabel(data.signal)} color={signalColor(data.signal)} filled />
              <Badge text={`ثقة ${Math.round(Number(data.confidence) * 100)}%`} color={colors.accent} />
              <Badge text={`استراتيجية: ${data.strategy}`} color={colors.muted} />
            </View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: 6 }}>
              <Text style={[styles.statChip, { color: Number(market.change24h) >= 0 ? colors.green : colors.red }]}>
                24h: {fmtPct(market.change24h)}
              </Text>
              <Text style={styles.statChip}>أعلى: {fmtPrice(market.high24h)}</Text>
              <Text style={styles.statChip}>أدنى: {fmtPrice(market.low24h)}</Text>
              <Text style={styles.statChip}>حجم: {fmt(market.volume24h, 0)}</Text>
            </View>
            {ind ? (
              <Text style={{ color: ind.change_pct >= 0 ? colors.green : colors.red, fontSize: 13, marginTop: 6 }}>
                تغير {timeframe}: {fmtPct(ind.change_pct)}
              </Text>
            ) : null}
          </Card>

          <Card>
            <Text style={ui.sectionTitle}>الرسم البياني ({data.timeframe})</Text>
            <Chart candles={data.candles || []} />
          </Card>

          <Card>
            <Text style={ui.sectionTitle}>الأسباب Reasons</Text>
            {data.reasons && data.reasons.length ? (
              data.reasons.map((r, i) => (
                <Text key={i} style={{ color: colors.text, fontSize: 13, marginBottom: 4 }}>
                  • {r}
                </Text>
              ))
            ) : (
              <Text style={{ color: colors.muted, fontSize: 12 }}>لا توجد أسباب</Text>
            )}
          </Card>

          <Card>
            <Text style={ui.sectionTitle}>المؤشرات Indicators</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -4 }}>
              {indicators.map((it) => (
                <View key={it.label} style={styles.indBox}>
                  <Text style={{ color: colors.muted, fontSize: 11 }}>{it.label}</Text>
                  <Text style={{ color: colors.text, fontSize: 13, fontWeight: '600' }} numberOfLines={1}>
                    {it.value}
                  </Text>
                </View>
              ))}
            </View>
          </Card>
        </>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  rowHeader: {
    flexDirection: 'row',
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  th: { color: colors.muted, fontSize: 11, fontWeight: '600' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#1B2129',
  },
  symbol: { color: colors.text, fontSize: 14, fontWeight: '700' },
  sub: { color: colors.muted, fontSize: 11 },
  price: { color: colors.text, fontSize: 13, textAlign: 'right' },
  change: { fontSize: 13, fontWeight: '600', textAlign: 'right' },
  vol: { color: colors.muted, fontSize: 12, textAlign: 'right' },
  backBtn: {
    paddingVertical: 6,
    paddingHorizontal: 10,
    backgroundColor: colors.card,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
  },
  indBox: {
    width: '50%',
    padding: 4,
  },
  statChip: { color: colors.muted, fontSize: 12, marginRight: 12, marginBottom: 2 },
});
