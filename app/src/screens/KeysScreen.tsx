import React, { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { api, errMsg, KeyInfo } from '../api';
import {
  Badge,
  Btn,
  Card,
  ErrorBox,
  InfoText,
  Input,
  Loading,
  ToggleRow,
  styles as ui,
} from '../components';
import { colors, exchanges, fmt } from '../theme';

export default function KeysScreen({
  serverUrl,
  onLogout,
}: {
  serverUrl: string;
  onLogout: () => void;
}) {
  const [keys, setKeys] = useState<Record<string, KeyInfo>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadKeys = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getKeys();
      const map: Record<string, KeyInfo> = {};
      (res.keys || []).forEach((k) => {
        map[k.exchange] = k;
      });
      setKeys(map);
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadKeys();
  }, [loadKeys]);

  return (
    <ScrollView
      style={ui.container}
      contentContainerStyle={{ padding: 12, paddingBottom: 40 }}
      keyboardShouldPersistTaps="handled"
    >
      <Text style={ui.sectionTitle}>المفاتيح Keys</Text>

      <Card>
        <View style={ui.rowBetween}>
          <Text style={{ color: colors.muted, fontSize: 12 }}>الخادم (Server)</Text>
          <Btn title="تسجيل الخروج" variant="red" small onPress={onLogout} />
        </View>
        <Text style={{ color: colors.text, fontSize: 13, marginTop: 4 }}>{serverUrl}</Text>
      </Card>

      <View style={styles.warnBox}>
        <Text style={{ color: colors.red, fontWeight: '700', fontSize: 13, marginBottom: 4 }}>
          ⚠ تحذير أمني مهم
        </Text>
        <Text style={{ color: colors.text, fontSize: 12, lineHeight: 18 }}>
          استخدم مفاتيح API بصلاحية التداول (TRADING) فقط، وعطّل السحب (WITHDRAWALS) تماماً.
          لا تستخدم أبداً مفاتيح تمتلك صلاحية السحب. المفاتيح مشفّرة على خادمك الخاص فقط.
        </Text>
      </View>

      <ErrorBox message={error} />

      {loading && Object.keys(keys).length === 0 ? <Loading text="جاري تحميل المفاتيح..." /> : null}

      {exchanges.map((ex) => (
        <ExchangeKeyCard
          key={ex}
          exchange={ex}
          saved={keys[ex]}
          defaultTestnet={keys[ex]?.testnet ?? true}
          onChanged={loadKeys}
        />
      ))}
    </ScrollView>
  );
}

function ExchangeKeyCard({
  exchange,
  saved,
  defaultTestnet,
  onChanged,
}: {
  exchange: string;
  saved?: KeyInfo;
  defaultTestnet: boolean;
  onChanged: () => Promise<void>;
}) {
  const [apiKey, setApiKey] = useState('');
  const [secret, setSecret] = useState('');
  const [passphrase, setPassphrase] = useState('');
  const [testnet, setTestnet] = useState(defaultTestnet);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    setTestnet(defaultTestnet);
  }, [defaultTestnet]);

  const needsPassphrase = exchange === 'okx';

  const save = async () => {
    if (saving) return;
    setError(null);
    setMsg(null);
    if (!apiKey.trim()) {
      setError('أدخل API Key');
      return;
    }
    if (!secret.trim()) {
      setError('أدخل Secret');
      return;
    }
    if (needsPassphrase && !passphrase.trim()) {
      setError('Passphrase مطلوب لمنصة OKX');
      return;
    }
    setSaving(true);
    try {
      const res = await api.saveKey({
        exchange,
        api_key: apiKey.trim(),
        secret: secret.trim(),
        passphrase: needsPassphrase ? passphrase.trim() : passphrase.trim() || undefined,
        testnet,
        verify: true,
      });
      setApiKey('');
      setSecret('');
      setPassphrase('');
      setMsg(
        `تم الحفظ والتحقق بنجاح${res.total_usdt !== undefined ? ` • الرصيد: ${fmt(res.total_usdt)} USDT` : ''}`,
      );
      await onChanged();
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (deleting) return;
    setError(null);
    setMsg(null);
    setDeleting(true);
    try {
      await api.deleteKey(exchange);
      setMsg('تم حذف المفتاح');
      setConfirmDelete(false);
      await onChanged();
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Card>
      <View style={ui.rowBetween}>
        <Text style={{ color: colors.text, fontWeight: '700', fontSize: 15 }}>
          {exchange.toUpperCase()}
        </Text>
        <View style={[ui.row, { flexWrap: 'wrap' }]}>
          {saved ? (
            <Badge
              text={saved.testnet ? 'TESTNET' : 'MAINNET'}
              color={saved.testnet ? colors.accent : colors.red}
              filled={!saved.testnet}
            />
          ) : (
            <Badge text="غير مضاف" color={colors.muted} />
          )}
          {saved?.has_passphrase ? <Badge text="PASSPHRASE" color={colors.muted} /> : null}
        </View>
      </View>

      {saved ? (
        <InfoText>
          المفتاح المحفوظ: {saved.api_key_masked} • {saved.testnet ? 'Testnet' : 'Live'}
        </InfoText>
      ) : null}

      <Input
        label="API Key"
        value={apiKey}
        onChangeText={setApiKey}
        placeholder="API Key"
        autoCapitalize="none"
        autoCorrect={false}
      />
      <Input
        label="Secret"
        value={secret}
        onChangeText={setSecret}
        placeholder="Secret Key"
        autoCapitalize="none"
        autoCorrect={false}
        secureTextEntry
      />
      <Input
        label={needsPassphrase ? 'Passphrase (مطلوب لـ OKX)' : 'Passphrase (اختياري)'}
        value={passphrase}
        onChangeText={setPassphrase}
        placeholder="Passphrase"
        autoCapitalize="none"
        autoCorrect={false}
        secureTextEntry
      />
      <ToggleRow
        label="Testnet (شبكة تجريبية)"
        value={testnet}
        onValueChange={setTestnet}
        danger={!testnet}
      />
      {!testnet ? (
        <Text style={{ color: colors.red, fontSize: 12, marginBottom: 6 }}>
          ⚠ هذه المفاتيح على الشبكة الحقيقية (Mainnet)
        </Text>
      ) : null}

      <ErrorBox message={error} />
      {msg ? <InfoText color={colors.green}>{msg}</InfoText> : null}

      <View style={ui.actionsRow}>
        <Btn title="حفظ والتحقق" onPress={save} loading={saving} small />
        {saved ? (
          <Btn
            title="حذف"
            variant="red"
            onPress={() => {
              setError(null);
              setConfirmDelete(true);
            }}
            disabled={deleting}
            small
          />
        ) : null}
      </View>

      {confirmDelete ? (
        <View style={styles.confirmBox}>
          <Text style={{ color: colors.red, fontSize: 12, marginBottom: 6 }}>
            حذف مفتاح {exchange.toUpperCase()} نهائياً؟
          </Text>
          <View style={ui.actionsRow}>
            <Btn title="تأكيد الحذف" variant="red" onPress={remove} loading={deleting} small />
            <Btn
              title="إلغاء"
              variant="secondary"
              onPress={() => setConfirmDelete(false)}
              disabled={deleting}
              small
            />
          </View>
        </View>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  warnBox: {
    backgroundColor: 'rgba(234,57,67,0.12)',
    borderColor: colors.red,
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
    marginBottom: 10,
  },
  confirmBox: {
    backgroundColor: 'rgba(234,57,67,0.1)',
    borderColor: colors.red,
    borderWidth: 1,
    borderRadius: 8,
    padding: 10,
    marginTop: 6,
  },
});
