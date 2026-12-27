import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import {
  AgentConfig,
  AgentStatus,
  api,
  errMsg,
  Position,
  Signal,
  StrategyInfo,
  Trade,
} from '../api';
import {
  Badge,
  Btn,
  Card,
  ErrorBox,
  InfoText,
  Input,
  Loading,
  Segmented,
  ToggleRow,
  styles as ui,
} from '../components';
import { colors, exchanges, fmt, fmtPct, fmtPrice, fmtTime, timeframes } from '../theme';

const exchangeOptions = exchanges.map((e) => ({ value: e, label: e.toUpperCase() }));

interface FormState {
  paper: boolean;
  exchange: string;
  strategy: string;
  timeframe: string;
  symbols: string;
  auto_screen_top: string;
  max_trade_usdt: string;
  max_daily_loss_usdt: string;
  max_open_positions: string;
  take_profit_pct: string;
  stop_loss_pct: string;
  min_confidence: string;
  interval_sec: string;
}

function configToForm(cfg: AgentConfig): FormState {
  return {
    paper: cfg.paper !== false,
    exchange: cfg.exchange || 'bybit',
    strategy: cfg.strategy || 'auto',
    timeframe: cfg.timeframe || '1h',
    symbols: Array.isArray(cfg.symbols) ? cfg.symbols.join(', ') : '',
    auto_screen_top: String(cfg.auto_screen_top ?? 15),
    max_trade_usdt: String(cfg.max_trade_usdt ?? 10),
    max_daily_loss_usdt: String(cfg.max_daily_loss_usdt ?? 20),
    max_open_positions: String(cfg.max_open_positions ?? 3),
    take_profit_pct: String(cfg.take_profit_pct ?? 2),
    stop_loss_pct: String(cfg.stop_loss_pct ?? 1),
    min_confidence: String(cfg.min_confidence ?? 0.6),
    interval_sec: String(cfg.interval_sec ?? 60),
  };
}

function signalColor(signal: string): string {
  const s = signal.toLowerCase();
  if (s === 'buy') return colors.green;
  if (s === 'sell') return colors.red;
  return colors.accent;
}

function pnlColor(pnl: number | null | undefined): string {
  if (pnl === null || pnl === undefined || Number(pnl) === 0) return colors.muted;
  return Number(pnl) > 0 ? colors.green : colors.red;
}

export default function AgentScreen() {
  const [status, setStatus] = useState<AgentStatus | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [form, setForm] = useState<FormState | null>(null);
  const [baseConfig, setBaseConfig] = useState<AgentConfig | null>(null);
  const [strategies, setStrategies] = useState<StrategyInfo[]>([]);
  const [positions, setPositions] = useState<Position[]>([]);
  const [trades, setTrades] = useState<Trade[]>([]);
  const [signals, setSignals] = useState<Signal[] | null>(null);
  const [signalsLoading, setSignalsLoading] = useState(false);
  const [signalsError, setSignalsError] = useState<string | null>(null);
  const [configLoading, setConfigLoading] = useState(true);
  const [configError, setConfigError] = useState<string | null>(null);
  const [saveMsg, setSaveMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [actionBusy, setActionBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [killConfirm, setKillConfirm] = useState(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const loadStatus = useCallback(async () => {
    try {
      const res = await api.getAgentStatus();
      if (!mounted.current) return;
      setStatus(res);
      setStatusError(null);
    } catch (e) {
      if (!mounted.current) return;
      setStatusError(errMsg(e));
    }
  }, []);

  const loadPositionsTrades = useCallback(async () => {
    try {
      const [p, t] = await Promise.all([
        api.getPositions().catch(() => ({ positions: [] as Position[] })),
        api.getTrades(50).catch(() => ({ trades: [] as Trade[] })),
      ]);
      if (!mounted.current) return;
      setPositions(p.positions || []);
      setTrades(t.trades || []);
    } catch {
      /* handled per request above */
    }
  }, []);

  const loadConfig = useCallback(async () => {
    setConfigLoading(true);
    setConfigError(null);
    try {
      const cfg = await api.getAgentConfig();
      if (!mounted.current) return;
      setBaseConfig(cfg);
      setForm(configToForm(cfg));
    } catch (e) {
      if (!mounted.current) return;
      setConfigError(errMsg(e));
    } finally {
      if (mounted.current) setConfigLoading(false);
    }
  }, []);

  const loadStrategies = useCallback(async () => {
    try {
      const res = await api.getStrategies();
      if (!mounted.current) return;
      setStrategies(res.strategies || []);
    } catch {
      if (mounted.current) setStrategies([]);
    }
  }, []);

  useEffect(() => {
    loadConfig();
    loadStrategies();
    loadStatus();
    loadPositionsTrades();
    const interval = setInterval(() => {
      loadStatus();
    }, 5000);
    return () => clearInterval(interval);
  }, [loadConfig, loadStrategies, loadStatus, loadPositionsTrades]);

  const updateForm = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((f) => (f ? { ...f, [key]: value } : f));
    setSaveMsg(null);
  };

  const saveConfig = async () => {
    if (!form || saving || !baseConfig) return;
    setSaveMsg(null);
    setConfigError(null);
    const numFields: (keyof FormState)[] = [
      'auto_screen_top',
      'max_trade_usdt',
      'max_daily_loss_usdt',
      'max_open_positions',
      'take_profit_pct',
      'stop_loss_pct',
      'min_confidence',
      'interval_sec',
    ];
    const parsed: Record<string, number> = {};
    for (const k of numFields) {
      const raw = String(form[k]).trim();
      const n = Number(raw);
      if (raw === '' || Number.isNaN(n) || !Number.isFinite(n)) {
        setConfigError(`قيمة رقمية غير صالحة في الحقل: ${k}`);
        return;
      }
      parsed[k] = n;
    }
    const symbols = form.symbols
      .split(',')
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean);

    const desired: Partial<AgentConfig> = {
      paper: form.paper,
      exchange: form.exchange,
      strategy: form.strategy,
      timeframe: form.timeframe,
      symbols,
      auto_screen_top: parsed.auto_screen_top,
      max_trade_usdt: parsed.max_trade_usdt,
      max_daily_loss_usdt: parsed.max_daily_loss_usdt,
      max_open_positions: parsed.max_open_positions,
      take_profit_pct: parsed.take_profit_pct,
      stop_loss_pct: parsed.stop_loss_pct,
      min_confidence: parsed.min_confidence,
      interval_sec: parsed.interval_sec,
    };

    const patch: Partial<AgentConfig> = {};
    (Object.keys(desired) as (keyof AgentConfig)[]).forEach((k) => {
      const next = desired[k];
      const prev = baseConfig[k];
      if (k === 'symbols') {
        const prevArr = Array.isArray(prev) ? prev.join(',') : '';
        if ((next as string[]).join(',') !== prevArr) {
          patch.symbols = next as string[];
        }
      } else if (next !== prev) {
        (patch as Record<string, unknown>)[k] = next;
      }
    });

    if (Object.keys(patch).length === 0) {
      setSaveMsg('لا توجد تغييرات');
      return;
    }

    setSaving(true);
    try {
      const updated = await api.updateAgentConfig(patch);
      if (!mounted.current) return;
      setBaseConfig(updated);
      setForm(configToForm(updated));
      setSaveMsg('تم حفظ الإعدادات');
      loadStatus();
    } catch (e) {
      if (mounted.current) setConfigError(errMsg(e));
    } finally {
      if (mounted.current) setSaving(false);
    }
  };

  const doAction = async (kind: 'start' | 'stop' | 'kill') => {
    if (actionBusy) return;
    setActionBusy(kind);
    setActionError(null);
    setActionMsg(null);
    try {
      if (kind === 'start') await api.startAgent();
      else if (kind === 'stop') await api.stopAgent();
      else await api.killAgent();
      if (!mounted.current) return;
      setActionMsg(
        kind === 'start' ? 'تم تشغيل الوكيل' : kind === 'stop' ? 'تم إيقاف الوكيل' : 'تم الإيقاف الطارئ',
      );
      setKillConfirm(false);
      await Promise.all([loadStatus(), loadPositionsTrades()]);
    } catch (e) {
      if (mounted.current) setActionError(errMsg(e));
    } finally {
      if (mounted.current) setActionBusy(null);
    }
  };

  const scanSignals = async () => {
    if (!form || signalsLoading) return;
    setSignalsLoading(true);
    setSignalsError(null);
    try {
      const res = await api.getSignals(form.exchange, form.timeframe, 10);
      if (!mounted.current) return;
      setSignals(res.signals || []);
    } catch (e) {
      if (!mounted.current) return;
      setSignalsError(errMsg(e));
      setSignals([]);
    } finally {
      if (mounted.current) setSignalsLoading(false);
    }
  };

  const selectedStrategy = strategies.find((s) => s.id === form?.strategy);

  const running = status?.running ?? false;
  const statusConfig = status?.config;
  const liveMode = statusConfig ? statusConfig.paper === false : form ? !form.paper : false;

  return (
    <ScrollView
      style={ui.container}
      contentContainerStyle={{ padding: 12, paddingBottom: 40 }}
      keyboardShouldPersistTaps="handled"
    >
      <Text style={ui.sectionTitle}>الوكيل Agent</Text>

      {/* Status card */}
      <Card>
        <View style={ui.rowBetween}>
          <Text style={{ color: colors.text, fontWeight: '700', fontSize: 15 }}>حالة الوكيل</Text>
          <Badge
            text={running ? 'يعمل RUNNING' : 'متوقف STOPPED'}
            color={running ? colors.green : colors.muted}
            filled={running}
          />
        </View>
        {status ? (
          <>
            <View style={[ui.row, { marginTop: 8, flexWrap: 'wrap' }]}>
              <Badge
                text={statusConfig?.paper === false ? 'حقيقي LIVE' : 'تجريبي PAPER'}
                color={statusConfig?.paper === false ? colors.red : colors.green}
                filled
              />
              {statusConfig ? <Badge text={String(statusConfig.exchange || '')} color={colors.muted} /> : null}
              {statusConfig ? <Badge text={String(statusConfig.strategy || '')} color={colors.muted} /> : null}
            </View>
            {statusConfig?.paper === false ? (
              <View style={styles.liveWarn}>
                <Text style={{ color: colors.red, fontWeight: '700', fontSize: 13 }}>
                  ⚠ تداول حقيقي بأموال حقيقية
                </Text>
              </View>
            ) : null}
            <View style={{ marginTop: 8 }}>
              <Text style={{ color: colors.muted, fontSize: 12 }}>
                الربح اليومي (daily_pnl):{' '}
                <Text style={{ color: pnlColor(status.daily_pnl), fontWeight: '700' }}>
                  {fmt(status.daily_pnl)} USDT
                </Text>
              </Text>
              <Text style={{ color: colors.muted, fontSize: 12, marginTop: 2 }}>
                آخر تشغيل: {fmtTime(status.last_run)}
              </Text>
              {status.last_error ? (
                <Text style={{ color: colors.red, fontSize: 12, marginTop: 4 }}>
                  آخر خطأ: {status.last_error}
                </Text>
              ) : null}
            </View>
          </>
        ) : statusError ? (
          <View style={{ marginTop: 8 }}>
            <ErrorBox message={statusError} />
          </View>
        ) : (
          <Loading />
        )}
      </Card>

      {/* Controls */}
      <Card>
        <View style={ui.actionsRow}>
          <Btn
            title="تشغيل"
            variant="green"
            onPress={() => doAction('start')}
            loading={actionBusy === 'start'}
            disabled={!!actionBusy}
            small
          />
          <Btn
            title="إيقاف"
            variant="secondary"
            onPress={() => doAction('stop')}
            loading={actionBusy === 'stop'}
            disabled={!!actionBusy}
            small
          />
          <Btn
            title="إيقاف طارئ"
            variant="red"
            onPress={() => {
              setActionError(null);
              setKillConfirm(true);
            }}
            disabled={!!actionBusy}
            small
          />
        </View>
        {killConfirm ? (
          <View style={styles.confirmBox}>
            <Text style={{ color: colors.red, fontSize: 13, fontWeight: '700', marginBottom: 8 }}>
              هل أنت متأكد من الإيقاف الطارئ؟ سيتم إغلاق التداول فوراً.
            </Text>
            <View style={ui.actionsRow}>
              <Btn
                title="تأكيد الإيقاف الطارئ"
                variant="red"
                onPress={() => doAction('kill')}
                loading={actionBusy === 'kill'}
                disabled={!!actionBusy}
                small
              />
              <Btn
                title="إلغاء"
                variant="secondary"
                onPress={() => setKillConfirm(false)}
                disabled={!!actionBusy}
                small
              />
            </View>
          </View>
        ) : null}
        <ErrorBox message={actionError} />
        {actionMsg ? <InfoText color={colors.green}>{actionMsg}</InfoText> : null}
      </Card>

      {/* Config */}
      <Text style={ui.sectionTitle}>الإعدادات</Text>
      <Card>
        {configLoading && !form ? (
          <Loading text="جاري تحميل الإعدادات..." />
        ) : !form ? (
          <>
            <ErrorBox message={configError} />
            <Btn title="إعادة المحاولة" onPress={loadConfig} small variant="secondary" />
          </>
        ) : (
          <>
            <ToggleRow
              label="وضع تجريبي (Paper Trading)"
              value={form.paper}
              onValueChange={(v) => updateForm('paper', v)}
            />
            {!form.paper ? (
              <View style={styles.liveWarn}>
                <Text style={{ color: colors.red, fontWeight: '700', fontSize: 13 }}>
                  ⚠ تداول حقيقي بأموال حقيقية
                </Text>
              </View>
            ) : null}

            <Text style={ui.label}>المنصة (Exchange)</Text>
            <Segmented options={exchangeOptions} value={form.exchange} onChange={(v) => updateForm('exchange', v)} />

            <Text style={ui.label}>الإستراتيجية (Strategy)</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginBottom: 4 }}>
              <StrategyChip
                label="auto"
                active={form.strategy === 'auto'}
                onPress={() => updateForm('strategy', 'auto')}
              />
              {strategies.map((s) => (
                <StrategyChip
                  key={s.id}
                  label={s.name || s.id}
                  active={form.strategy === s.id}
                  onPress={() => updateForm('strategy', s.id)}
                />
              ))}
            </View>
            {selectedStrategy ? (
              <InfoText>
                {selectedStrategy.name}: {selectedStrategy.description}
                {selectedStrategy.timeframes?.length
                  ? ` (${selectedStrategy.timeframes.join(', ')})`
                  : ''}
              </InfoText>
            ) : (
              <InfoText>auto: يختار الوكيل أفضل إستراتيجية تلقائياً حسب السوق.</InfoText>
            )}

            <Text style={[ui.label, { marginTop: 8 }]}>الإطار الزمني (Timeframe)</Text>
            <Segmented
              options={timeframes.map((t) => ({ value: t, label: t }))}
              value={(timeframes.includes(form.timeframe as (typeof timeframes)[number])
                ? form.timeframe
                : '1h') as (typeof timeframes)[number]}
              onChange={(v) => updateForm('timeframe', v)}
            />

            <Input
              label="العملات (مفصولة بفاصلة، فارغ = أفضل العملات تلقائياً)"
              value={form.symbols}
              onChangeText={(t) => updateForm('symbols', t)}
              placeholder="BTC/USDT, ETH/USDT"
              autoCapitalize="characters"
              autoCorrect={false}
            />

            <Input
              label="auto_screen_top (عدد أفضل العملات للفحص)"
              value={form.auto_screen_top}
              onChangeText={(t) => updateForm('auto_screen_top', t)}
              keyboardType="numeric"
            />
            <Input
              label="max_trade_usdt (أقصى قيمة صفقة)"
              value={form.max_trade_usdt}
              onChangeText={(t) => updateForm('max_trade_usdt', t)}
              keyboardType="decimal-pad"
            />
            <Input
              label="max_daily_loss_usdt (أقصى خسارة يومية)"
              value={form.max_daily_loss_usdt}
              onChangeText={(t) => updateForm('max_daily_loss_usdt', t)}
              keyboardType="decimal-pad"
            />
            <Input
              label="max_open_positions (أقصى صفقات مفتوحة)"
              value={form.max_open_positions}
              onChangeText={(t) => updateForm('max_open_positions', t)}
              keyboardType="numeric"
            />
            <Input
              label="take_profit_pct (نسبة جني الربح %)"
              value={form.take_profit_pct}
              onChangeText={(t) => updateForm('take_profit_pct', t)}
              keyboardType="decimal-pad"
            />
            <Input
              label="stop_loss_pct (نسبة وقف الخسارة %)"
              value={form.stop_loss_pct}
              onChangeText={(t) => updateForm('stop_loss_pct', t)}
              keyboardType="decimal-pad"
            />
            <Input
              label="min_confidence (أدنى ثقة 0-1)"
              value={form.min_confidence}
              onChangeText={(t) => updateForm('min_confidence', t)}
              keyboardType="decimal-pad"
            />
            <Input
              label="interval_sec (فاصل الفحص بالثواني)"
              value={form.interval_sec}
              onChangeText={(t) => updateForm('interval_sec', t)}
              keyboardType="numeric"
            />

            <ErrorBox message={configError} />
            {saveMsg ? <InfoText color={colors.green}>{saveMsg}</InfoText> : null}
            <View style={ui.actionsRow}>
              <Btn title="حفظ الإعدادات" onPress={saveConfig} loading={saving} />
              <Btn title="إعادة التحميل" variant="secondary" onPress={loadConfig} />
            </View>
          </>
        )}
      </Card>

      {/* Signals */}
      <Text style={ui.sectionTitle}>الفرص Signals</Text>
      <Card>
        <View style={ui.actionsRow}>
          <Btn title="فحص الفرص" onPress={scanSignals} loading={signalsLoading} />
        </View>
        <ErrorBox message={signalsError} />
        {signals === null ? (
          <InfoText>اضغط «فحص الفرص» لفحص أفضل الفرص الحالية.</InfoText>
        ) : signals.length === 0 ? (
          <InfoText>لا توجد إشارات حالياً.</InfoText>
        ) : (
          signals.map((s, i) => (
            <View key={`${s.symbol}-${i}`} style={styles.itemBox}>
              <View style={ui.rowBetween}>
                <Text style={{ color: colors.text, fontWeight: '700', fontSize: 14 }}>{s.symbol}</Text>
                <View style={[ui.row, { flexWrap: 'wrap', justifyContent: 'flex-end' }]}>
                  <Badge text={s.signal.toUpperCase()} color={signalColor(s.signal)} filled />
                  <Badge text={`${Math.round(Number(s.confidence) * 100)}%`} color={colors.accent} />
                </View>
              </View>
              <Text style={{ color: colors.muted, fontSize: 12, marginTop: 4 }}>
                {fmtPrice(s.price)} • {fmtPct(s.change24h)} • RSI {fmt(s.rsi)} • {s.trend}
              </Text>
              <Text style={{ color: colors.muted, fontSize: 11, marginTop: 2 }}>
                {s.strategy}
              </Text>
              {s.reasons?.length ? (
                <Text style={{ color: colors.text, fontSize: 12, marginTop: 4 }}>
                  {s.reasons.join(' • ')}
                </Text>
              ) : null}
            </View>
          ))
        )}
      </Card>

      {/* Positions */}
      <View style={ui.rowBetween}>
        <Text style={ui.sectionTitle}>المراكز المفتوحة ({positions.length})</Text>
        <Btn title="تحديث" small variant="secondary" onPress={loadPositionsTrades} />
      </View>
      <Card>
        {positions.length === 0 ? (
          <InfoText>لا توجد مراكز مفتوحة.</InfoText>
        ) : (
          positions.map((p) => (
            <View key={String(p.id)} style={styles.itemBox}>
              <View style={ui.rowBetween}>
                <Text style={{ color: colors.text, fontWeight: '700', fontSize: 14 }}>
                  {p.symbol}
                </Text>
                <Badge
                  text={p.mode === 'live' ? 'LIVE' : 'PAPER'}
                  color={p.mode === 'live' ? colors.red : colors.green}
                />
              </View>
              <Text style={{ color: colors.muted, fontSize: 12, marginTop: 4 }}>
                {p.exchange} • كمية {fmt(p.qty, 6)} • دخول {fmtPrice(p.entry_price)}
              </Text>
              <Text style={{ color: colors.muted, fontSize: 11, marginTop: 2 }}>
                {p.strategy} • {fmtTime(p.opened_at)}
              </Text>
            </View>
          ))
        )}
      </Card>

      {/* Trades */}
      <Text style={ui.sectionTitle}>سجل الصفقات ({trades.length})</Text>
      <Card>
        {trades.length === 0 ? (
          <InfoText>لا توجد صفقات.</InfoText>
        ) : (
          trades.map((t) => (
            <View key={String(t.id)} style={styles.itemBox}>
              <View style={ui.rowBetween}>
                <View style={ui.row}>
                  <Text style={{ color: t.side === 'buy' ? colors.green : colors.red, fontWeight: '700', fontSize: 13 }}>
                    {t.side.toUpperCase()}
                  </Text>
                  <Text style={{ color: colors.text, fontWeight: '700', fontSize: 14, marginLeft: 6 }}>
                    {t.symbol}
                  </Text>
                </View>
                <View style={ui.row}>
                  <Badge
                    text={t.mode === 'live' ? 'LIVE' : 'PAPER'}
                    color={t.mode === 'live' ? colors.red : colors.green}
                  />
                  <Text style={{ color: pnlColor(t.pnl), fontWeight: '700', fontSize: 13 }}>
                    {t.pnl !== null && t.pnl !== undefined ? `${fmt(t.pnl)}` : '-'}
                  </Text>
                </View>
              </View>
              <Text style={{ color: colors.muted, fontSize: 12, marginTop: 4 }}>
                {fmt(t.qty, 6)} @ {fmtPrice(t.price)} • {fmt(t.value_usdt)} USDT • {t.status}
              </Text>
              <Text style={{ color: colors.muted, fontSize: 11, marginTop: 2 }}>
                {t.strategy} • {fmtTime(t.ts)}
              </Text>
              {t.reason ? (
                <Text style={{ color: colors.muted, fontSize: 11, marginTop: 2 }}>{t.reason}</Text>
              ) : null}
            </View>
          ))
        )}
      </Card>
    </ScrollView>
  );
}

function StrategyChip({
  label,
  active,
  onPress,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={[styles.chip, active && { backgroundColor: colors.accent, borderColor: colors.accent }]}
    >
      <Text style={{ color: active ? '#0B0E11' : colors.text, fontSize: 12, fontWeight: '600' }}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  liveWarn: {
    backgroundColor: 'rgba(234,57,67,0.15)',
    borderColor: colors.red,
    borderWidth: 1,
    borderRadius: 8,
    padding: 8,
    marginTop: 6,
    marginBottom: 8,
  },
  confirmBox: {
    backgroundColor: 'rgba(234,57,67,0.1)',
    borderColor: colors.red,
    borderWidth: 1,
    borderRadius: 8,
    padding: 10,
    marginTop: 6,
  },
  chip: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 16,
    paddingHorizontal: 10,
    paddingVertical: 5,
    marginRight: 6,
    marginBottom: 6,
    backgroundColor: colors.cardAlt,
  },
  itemBox: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: 8,
    marginTop: 8,
  },
});
