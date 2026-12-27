import React, { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { api, BalanceResponse, errMsg, Trade } from '../api';
import { Badge, Btn, Card, ErrorBox, InfoText, Loading, styles as ui } from '../components';
import { colors, exchanges, fmt, fmtPrice, fmtTime } from '../theme';

function pnlColor(pnl: number | null | undefined): string {
  if (pnl === null || pnl === undefined || Number(pnl) === 0) return colors.muted;
  return Number(pnl) > 0 ? colors.green : colors.red;
}

export default function PortfolioScreen() {
  const [balances, setBalances] = useState<Record<string, BalanceResponse | null>>({});
  const [balErrors, setBalErrors] = useState<Record<string, string>>({});
  const [trades, setTrades] = useState<Trade[]>([]);
  const [tradesError, setTradesError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const reqId = useRef(0);

  const load = useCallback(async (isRefresh = false) => {
    const id = ++reqId.current;
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    const results = await Promise.all(
      exchanges.map(async (ex) => {
        try {
          const b = await api.getBalance(ex);
          return { ex, ok: true as const, data: b };
        } catch (e) {
          return { ex, ok: false as const, error: errMsg(e) };
        }
      }),
    );
    let tradesRes: { trades: Trade[] } | null = null;
    let tradesErr: string | null = null;
    try {
      tradesRes = await api.getTrades(100);
    } catch (e) {
      tradesErr = errMsg(e);
    }
    if (id !== reqId.current) return;
    const nextBal: Record<string, BalanceResponse | null> = {};
    const nextErr: Record<string, string> = {};
    for (const r of results) {
      if (r.ok) {
        nextBal[r.ex] = r.data;
        nextErr[r.ex] = '';
      } else {
        nextBal[r.ex] = null;
        nextErr[r.ex] = r.error;
      }
    }
    setBalances(nextBal);
    setBalErrors(nextErr);
    setTrades(tradesRes?.trades || []);
    setTradesError(tradesErr);
    setLoading(false);
    setRefreshing(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <ScrollView
      style={ui.container}
      contentContainerStyle={{ padding: 12, paddingBottom: 40 }}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => load(true)}
          tintColor={colors.accent}
        />
      }
    >
      <View style={ui.rowBetween}>
        <Text style={ui.sectionTitle}>المحفظة Portfolio</Text>
        <Btn title="تحديث" small variant="secondary" onPress={() => load(true)} />
      </View>

      {loading && Object.keys(balances).length === 0 ? (
        <Loading text="جاري تحميل الأرصدة..." />
      ) : null}

      {exchanges.map((ex) => {
        const b = balances[ex];
        const error = balErrors[ex];
        return (
          <Card key={ex}>
            <View style={ui.rowBetween}>
              <Text style={{ color: colors.text, fontWeight: '700', fontSize: 15 }}>
                {ex.toUpperCase()}
              </Text>
              {b ? (
                <Badge
                  text={`${fmt(b.total_usdt)} USDT`}
                  color={b.total_usdt > 0 ? colors.green : colors.muted}
                />
              ) : null}
            </View>
            {b ? (
              <>
                <View style={[ui.row, { marginTop: 8, flexWrap: 'wrap' }]}>
                  <Text style={styles.stat}>الإجمالي: {fmt(b.total_usdt)} USDT</Text>
                  <Text style={styles.stat}>المتاح: {fmt(b.free_usdt)} USDT</Text>
                </View>
                {b.assets && b.assets.length ? (
                  b.assets
                    .filter((a) => Number(a.total) > 0)
                    .slice(0, 15)
                    .map((a) => (
                      <View key={a.asset} style={styles.assetRow}>
                        <Text style={{ color: colors.text, fontWeight: '600', fontSize: 13, flex: 1 }}>
                          {a.asset}
                        </Text>
                        <Text style={{ color: colors.muted, fontSize: 12, flex: 1.2, textAlign: 'right' }}>
                          {fmt(a.free, 6)} / {fmt(a.total, 6)}
                        </Text>
                        <Text style={{ color: colors.accent, fontSize: 12, flex: 1, textAlign: 'right' }}>
                          {fmt(a.usdt_value)} $
                        </Text>
                      </View>
                    ))
                ) : (
                  <InfoText>لا توجد أصول</InfoText>
                )}
              </>
            ) : error ? (
              <View style={{ marginTop: 8 }}>
                <ErrorBox message={error} />
                <InfoText>أضف مفاتيح API لهذه المنصة من تبويب المفاتيح.</InfoText>
              </View>
            ) : (
              <Loading />
            )}
          </Card>
        );
      })}

      <Text style={ui.sectionTitle}>سجل الصفقات ({trades.length})</Text>
      <ErrorBox message={tradesError} />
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
                    {t.pnl !== null && t.pnl !== undefined ? fmt(t.pnl) : '-'}
                  </Text>
                </View>
              </View>
              <Text style={{ color: colors.muted, fontSize: 12, marginTop: 4 }}>
                {fmt(t.qty, 6)} @ {fmtPrice(t.price)} • {fmt(t.value_usdt)} USDT • {t.exchange}
              </Text>
              <Text style={{ color: colors.muted, fontSize: 11, marginTop: 2 }}>
                {t.strategy} • {t.status} • {fmtTime(t.ts)}
              </Text>
            </View>
          ))
        )}
      </Card>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  stat: { color: colors.muted, fontSize: 12, marginRight: 14, marginBottom: 4 },
  assetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 5,
    borderTopWidth: 1,
    borderTopColor: '#1B2129',
  },
  itemBox: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: 8,
    marginTop: 8,
  },
});
