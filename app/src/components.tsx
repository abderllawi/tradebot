import React from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TextInputProps,
  View,
  ViewStyle,
} from 'react-native';
import { colors } from './theme';

export function Card({ children, style }: { children: React.ReactNode; style?: ViewStyle }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function SectionTitle({ children }: { children: React.ReactNode }) {
  return <Text style={styles.sectionTitle}>{children}</Text>;
}

type BtnVariant = 'primary' | 'secondary' | 'green' | 'red';

export function Btn({
  title,
  onPress,
  variant = 'primary',
  disabled,
  small,
  loading,
  style,
}: {
  title: string;
  onPress: () => void;
  variant?: BtnVariant;
  disabled?: boolean;
  small?: boolean;
  loading?: boolean;
  style?: ViewStyle;
}) {
  const bg =
    variant === 'primary'
      ? colors.accent
      : variant === 'green'
        ? colors.green
        : variant === 'red'
          ? colors.red
          : colors.cardAlt;
  const fg = variant === 'secondary' ? colors.text : '#0B0E11';
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [
        styles.btn,
        small && styles.btnSmall,
        { backgroundColor: bg, opacity: disabled || loading ? 0.45 : pressed ? 0.75 : 1 },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={fg} />
      ) : (
        <Text style={[styles.btnText, small && { fontSize: 12 }, { color: fg }]}>{title}</Text>
      )}
    </Pressable>
  );
}

export function Badge({
  text,
  color = colors.muted,
  filled,
}: {
  text: string;
  color?: string;
  filled?: boolean;
}) {
  return (
    <View
      style={[
        styles.badge,
        { borderColor: color, backgroundColor: filled ? color : 'transparent' },
      ]}
    >
      <Text style={[styles.badgeText, { color: filled ? '#0B0E11' : color }]}>{text}</Text>
    </View>
  );
}

export function Input(props: TextInputProps & { label?: string }) {
  const { label, style, ...rest } = props;
  return (
    <View style={{ marginBottom: 10 }}>
      {label ? <Text style={styles.label}>{label}</Text> : null}
      <TextInput
        placeholderTextColor={colors.muted}
        {...rest}
        style={[styles.input, style]}
      />
    </View>
  );
}

export function ToggleRow({
  label,
  value,
  onValueChange,
  danger,
}: {
  label: string;
  value: boolean;
  onValueChange: (v: boolean) => void;
  danger?: boolean;
}) {
  return (
    <View style={styles.toggleRow}>
      <Text style={{ color: danger ? colors.red : colors.text, flex: 1, fontSize: 14 }}>
        {label}
      </Text>
      <Switch
        value={value}
        onValueChange={onValueChange}
        trackColor={{ false: colors.border, true: danger ? colors.red : colors.green }}
        thumbColor={colors.text}
      />
    </View>
  );
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
}: {
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <View style={styles.segment}>
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <Pressable
            key={opt.value}
            onPress={() => onChange(opt.value)}
            style={[styles.segmentItem, active && styles.segmentItemActive]}
          >
            <Text style={[styles.segmentText, active && { color: '#0B0E11' }]}>{opt.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function ErrorBox({ message }: { message?: string | null }) {
  if (!message) return null;
  return (
    <View style={styles.errorBox}>
      <Text style={styles.errorText}>{message}</Text>
    </View>
  );
}

export function InfoText({ children, color }: { children: React.ReactNode; color?: string }) {
  return <Text style={{ color: color || colors.muted, fontSize: 12, marginVertical: 4 }}>{children}</Text>;
}

export function Loading({ text }: { text?: string }) {
  return (
    <View style={styles.loading}>
      <ActivityIndicator color={colors.accent} />
      {text ? <Text style={{ color: colors.muted, marginTop: 6, fontSize: 12 }}>{text}</Text> : null}
    </View>
  );
}

export const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  card: {
    backgroundColor: colors.card,
    borderRadius: 10,
    padding: 12,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: colors.border,
  },
  sectionTitle: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '700',
    marginBottom: 8,
    marginTop: 6,
  },
  btn: {
    paddingVertical: 11,
    paddingHorizontal: 14,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 6,
    marginBottom: 6,
  },
  btnSmall: { paddingVertical: 6, paddingHorizontal: 10, borderRadius: 6 },
  btnText: { fontWeight: '700', fontSize: 14 },
  badge: {
    borderWidth: 1,
    borderRadius: 4,
    paddingHorizontal: 6,
    paddingVertical: 1,
    marginRight: 6,
    marginTop: 2,
  },
  badgeText: { fontSize: 10, fontWeight: '700' },
  label: { color: colors.muted, fontSize: 12, marginBottom: 4 },
  input: {
    backgroundColor: colors.inputBg,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    color: colors.text,
    fontSize: 14,
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 6,
  },
  segment: {
    flexDirection: 'row',
    backgroundColor: colors.inputBg,
    borderRadius: 8,
    padding: 3,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 8,
  },
  segmentItem: {
    flex: 1,
    paddingVertical: 7,
    alignItems: 'center',
    borderRadius: 6,
  },
  segmentItemActive: { backgroundColor: colors.accent },
  segmentText: { color: colors.muted, fontSize: 13, fontWeight: '600' },
  errorBox: {
    backgroundColor: 'rgba(234,57,67,0.15)',
    borderColor: colors.red,
    borderWidth: 1,
    borderRadius: 8,
    padding: 8,
    marginBottom: 8,
  },
  errorText: { color: colors.red, fontSize: 12 },
  loading: { padding: 16, alignItems: 'center' },
  row: { flexDirection: 'row', alignItems: 'center' },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  actionsRow: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 4 },
});
