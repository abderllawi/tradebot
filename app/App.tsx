import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  SafeAreaView,
  StatusBar as RNStatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  api,
  ApiError,
  configureApi,
  DEFAULT_SERVER,
  setToken,
  STORAGE_SERVER,
  STORAGE_TOKEN,
} from './src/api';
import { colors } from './src/theme';
import LoginScreen from './src/screens/LoginScreen';
import MarketsScreen from './src/screens/MarketsScreen';
import AgentScreen from './src/screens/AgentScreen';
import PortfolioScreen from './src/screens/PortfolioScreen';
import KeysScreen from './src/screens/KeysScreen';

type Tab = 'markets' | 'agent' | 'portfolio' | 'keys';

const TABS: { key: Tab; label: string; icon: string }[] = [
  { key: 'markets', label: 'السوق', icon: '📈' },
  { key: 'agent', label: 'الوكيل', icon: '🤖' },
  { key: 'portfolio', label: 'المحفظة', icon: '💼' },
  { key: 'keys', label: 'المفاتيح', icon: '🔑' },
];

export default function App() {
  const [booting, setBooting] = useState(true);
  const [token, setTokenState] = useState<string | null>(null);
  const [serverUrl, setServerUrl] = useState<string>(DEFAULT_SERVER);
  const [tab, setTab] = useState<Tab>('markets');

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const pairs = await AsyncStorage.multiGet([STORAGE_TOKEN, STORAGE_SERVER]);
        const stored: Record<string, string | null> = {};
        pairs.forEach(([k, v]) => {
          stored[k] = v;
        });
        const url = stored[STORAGE_SERVER] || DEFAULT_SERVER;
        let tok = stored[STORAGE_TOKEN] || null;
        if (!active) return;
        configureApi(url, tok);
        // Validate a stored token against the server; fall back to login if invalid.
        if (tok) {
          try {
            await api.getAgentConfig();
          } catch (e) {
            if (e instanceof ApiError && e.status === 401) {
              tok = null;
              try {
                await AsyncStorage.removeItem(STORAGE_TOKEN);
              } catch {
                /* ignore */
              }
            }
          }
        }
        if (!active) return;
        configureApi(url, tok);
        setServerUrl(url);
        setTokenState(tok);
      } catch {
        if (!active) return;
        configureApi(DEFAULT_SERVER, null);
      } finally {
        if (active) setBooting(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const handleLogin = (tok: string, url: string) => {
    configureApi(url, tok);
    setServerUrl(url);
    setTokenState(tok);
    setTab('markets');
  };

  const handleLogout = async () => {
    try {
      await AsyncStorage.removeItem(STORAGE_TOKEN);
    } catch {
      /* ignore storage errors on logout */
    }
    setToken(null);
    configureApi(serverUrl, null);
    setTokenState(null);
  };

  if (booting) {
    return (
      <SafeAreaView style={styles.root}>
        <StatusBar style="light" />
        <View style={styles.center}>
          <Text style={{ color: colors.accent, fontSize: 28, fontWeight: '800' }}>TradeBot</Text>
          <ActivityIndicator color={colors.accent} style={{ marginTop: 16 }} />
        </View>
      </SafeAreaView>
    );
  }

  if (!token) {
    return (
      <SafeAreaView style={styles.root}>
        <StatusBar style="light" />
        <LoginScreen onLogin={handleLogin} initialServer={serverUrl} />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.root}>
      <StatusBar style="light" />
      <View style={styles.content}>
        {tab === 'markets' ? <MarketsScreen /> : null}
        {tab === 'agent' ? <AgentScreen /> : null}
        {tab === 'portfolio' ? <PortfolioScreen /> : null}
        {tab === 'keys' ? <KeysScreen serverUrl={serverUrl} onLogout={handleLogout} /> : null}
      </View>
      <View style={styles.tabBar}>
        {TABS.map((t) => {
          const active = tab === t.key;
          return (
            <Pressable
              key={t.key}
              onPress={() => setTab(t.key)}
              style={styles.tabItem}
            >
              <Text style={{ fontSize: 18, opacity: active ? 1 : 0.55 }}>{t.icon}</Text>
              <Text style={[styles.tabLabel, active && { color: colors.accent }]}>{t.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.bg,
    paddingTop: Platform.OS === 'android' ? RNStatusBar.currentHeight || 0 : 0,
  },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  content: { flex: 1 },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: colors.card,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingVertical: 8,
  },
  tabItem: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  tabLabel: { color: colors.muted, fontSize: 11, fontWeight: '600', marginTop: 2 },
});
