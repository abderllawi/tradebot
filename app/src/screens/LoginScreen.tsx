import React, { useEffect, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  api,
  ApiError,
  configureApi,
  DEFAULT_SERVER,
  STORAGE_SERVER,
  STORAGE_TOKEN,
} from '../api';
import { Btn, Card, ErrorBox, Input, styles } from '../components';
import { colors } from '../theme';

export default function LoginScreen({
  onLogin,
  initialServer,
}: {
  onLogin: (token: string, serverUrl: string) => void;
  initialServer?: string;
}) {
  const [serverUrl, setServerUrl] = useState(initialServer || DEFAULT_SERVER);
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [authRequired, setAuthRequired] = useState(true);
  const [checking, setChecking] = useState(false);

  // Ask the server whether a password is needed (empty APP_PASSWORD = open mode).
  useEffect(() => {
    let active = true;
    const t = setTimeout(async () => {
      const url = serverUrl.trim().replace(/\/+$/, '') || DEFAULT_SERVER;
      setChecking(true);
      try {
        configureApi(url, null);
        const h = await api.health();
        if (active) setAuthRequired(h.auth_required !== false);
      } catch {
        if (active) setAuthRequired(true);
      } finally {
        if (active) setChecking(false);
      }
    }, 500);
    return () => {
      active = false;
      clearTimeout(t);
    };
  }, [serverUrl]);

  const submit = async () => {
    if (loading) return;
    const url = serverUrl.trim().replace(/\/+$/, '') || DEFAULT_SERVER;
    if (authRequired && !password) {
      setError('أدخل كلمة المرور');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      configureApi(url, null);
      const res = await api.login(authRequired ? password : '');
      if (!res || !res.token) throw new ApiError('استجابة غير صالحة من الخادم');
      configureApi(url, res.token);
      await AsyncStorage.multiSet([
        [STORAGE_TOKEN, res.token],
        [STORAGE_SERVER, url],
      ]);
      onLogin(res.token, url);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  };

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={{ padding: 20, flexGrow: 1, justifyContent: 'center' }}
      keyboardShouldPersistTaps="handled"
    >
      <View style={{ alignItems: 'center', marginBottom: 24 }}>
        <Text style={{ color: colors.accent, fontSize: 32, fontWeight: '800' }}>TradeBot</Text>
        <Text style={{ color: colors.muted, fontSize: 14, marginTop: 4 }}>
          روبوت التداول الذكي
        </Text>
      </View>

      <Card>
        <Input
          label="عنوان الخادم (Server URL)"
          value={serverUrl}
          onChangeText={setServerUrl}
          placeholder={DEFAULT_SERVER}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
        />
        {authRequired ? (
          <Input
            label="كلمة المرور"
            value={password}
            onChangeText={setPassword}
            placeholder="Password"
            secureTextEntry
            autoCapitalize="none"
            onSubmitEditing={submit}
          />
        ) : (
          <Text style={{ color: colors.green, fontSize: 12, marginBottom: 10 }}>
            {checking ? 'جاري فحص الخادم...' : 'الخادم يعمل بدون كلمة مرور — اضغط دخول'}
          </Text>
        )}
        <ErrorBox message={error} />
        <Btn title={authRequired ? 'تسجيل الدخول' : 'دخول'} onPress={submit} loading={loading} />
      </Card>

      <Text style={{ color: colors.muted, fontSize: 11, textAlign: 'center', marginTop: 10 }}>
        يتم تخزين الرمز وعنوان الخادم على جهازك فقط.
      </Text>
    </ScrollView>
  );
}
