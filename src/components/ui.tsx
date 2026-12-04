import { type ReactNode } from 'react';
import { Pressable, ScrollView, Text, View, type StyleProp, type TextProps, type TextStyle, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MAX_TEMPO, MIN_TEMPO } from '../lib/store';
import { MONO, SANS, useTheme } from '../lib/theme';

/** Прокручиваемый экран с читаемой шириной на телефоне и планшете. */
export function Screen({ children }: { children: ReactNode }) {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: c.bg }}
      contentContainerStyle={{ paddingHorizontal: 18, paddingTop: 20, paddingBottom: 40 + insets.bottom }}
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
    >
      <View style={{ width: '100%', maxWidth: 720, alignSelf: 'center', gap: 16 }}>{children}</View>
    </ScrollView>
  );
}

type Variant = 'eyebrow' | 'h1' | 'h2' | 'h3' | 'body' | 'small' | 'mono';

const VARIANT: Record<Variant, TextStyle> = {
  eyebrow: { fontFamily: SANS, fontSize: 11.5, lineHeight: 16, letterSpacing: 1.3, textTransform: 'uppercase', fontWeight: '800' },
  h1: { fontFamily: SANS, fontSize: 36, lineHeight: 42, fontWeight: '800', letterSpacing: -0.5 },
  h2: { fontFamily: SANS, fontSize: 25, lineHeight: 31, fontWeight: '800', letterSpacing: -0.25 },
  h3: { fontFamily: SANS, fontSize: 18, lineHeight: 25, fontWeight: '700', letterSpacing: 0 },
  body: { fontFamily: SANS, fontSize: 16, lineHeight: 24, fontWeight: '400', letterSpacing: 0.05 },
  small: { fontFamily: SANS, fontSize: 14, lineHeight: 21, fontWeight: '400', letterSpacing: 0.05 },
  mono: { fontFamily: MONO, fontSize: 12.5, lineHeight: 18, fontVariant: ['tabular-nums'] },
};

interface TProps extends TextProps {
  v?: Variant;
  muted?: boolean;
  style?: StyleProp<TextStyle>;
}

export function T({ v = 'body', muted, style, children, ...rest }: TProps) {
  const c = useTheme();
  return (
    <Text
      {...rest}
      style={[
        {
          color: v === 'h1' ? c.ink : muted ? c.muted : v === 'eyebrow' ? c.accent : c.fg,
          includeFontPadding: false,
        },
        VARIANT[v],
        style,
      ]}
    >
      {children}
    </Text>
  );
}

interface CardProps {
  children: ReactNode;
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
  highlight?: boolean;
}

export function Card({ children, onPress, style, accessibilityLabel, highlight }: CardProps) {
  const c = useTheme();
  const base: ViewStyle = {
    backgroundColor: highlight ? '#141D11' : c.surface,
    borderColor: highlight ? c.accent : c.line,
    borderWidth: 1,
    borderLeftWidth: highlight ? 3 : 1,
    borderLeftColor: highlight ? c.accent : c.line,
    borderRadius: 18,
    padding: 18,
    shadowColor: '#000000',
    shadowOpacity: 0.14,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 2,
  };
  if (!onPress) return <View style={[base, style]}>{children}</View>;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      style={({ pressed }) => [base, pressed && { opacity: 0.78, transform: [{ scale: 0.995 }] }, style]}
    >
      {children}
    </Pressable>
  );
}

interface BtnProps {
  label: string;
  onPress: () => void;
  kind?: 'ink' | 'plain';
  small?: boolean;
  disabled?: boolean;
  icon?: ReactNode;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}

export function Btn({ label, onPress, kind = 'plain', small, disabled, icon, accessibilityLabel, style }: BtnProps) {
  const c = useTheme();
  const ink = kind === 'ink';
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: !!disabled }}
      style={({ pressed }) => [
        {
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 8,
          minHeight: small ? 42 : 50,
          paddingHorizontal: small ? 15 : 20,
          borderRadius: 14,
          borderWidth: 1,
          borderColor: ink ? c.ink : pressed ? c.accent : c.line,
          backgroundColor: ink ? c.ink : c.band,
          opacity: disabled ? 0.42 : pressed ? 0.82 : 1,
        },
        style,
      ]}
    >
      {icon}
      <Text
        style={{
          color: ink ? c.onInk : c.fg,
          fontFamily: SANS,
          fontSize: small ? 13.5 : 15,
          lineHeight: small ? 19 : 21,
          fontWeight: '700',
          letterSpacing: 0.15,
          includeFontPadding: false,
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}

export function ProgressBar({ value, total }: { value: number; total: number }) {
  const c = useTheme();
  const pct = total > 0 ? Math.round((value / total) * 100) : 0;
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 0, max: total, now: value }}
      style={{ height: 7, borderRadius: 8, backgroundColor: c.band, overflow: 'hidden' }}
    >
      <View style={{ width: `${pct}%`, height: '100%', backgroundColor: c.accent }} />
    </View>
  );
}

/** Выбор темпа кнопками: −5, −1, +1, +5 */
export function Stepper({ value, onChange }: { value: number; onChange: (bpm: number) => void }) {
  const c = useTheme();
  const step = (d: number) => () => onChange(value + d);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <Btn small label="−5" onPress={step(-5)} disabled={value <= MIN_TEMPO} accessibilityLabel="Медленнее на 5" style={{ flex: 1 }} />
      <Btn small label="−1" onPress={step(-1)} disabled={value <= MIN_TEMPO} accessibilityLabel="Медленнее на 1" style={{ flex: 1 }} />
      <View style={{ flex: 1.6, alignItems: 'center' }} accessible accessibilityLabel={`Темп ${value} ударов в минуту`}>
        <Text style={{ color: c.fg, fontFamily: MONO, fontSize: 24, fontWeight: '700', fontVariant: ['tabular-nums'] }}>{value}</Text>
        <Text style={{ color: c.muted, fontFamily: SANS, fontSize: 12, lineHeight: 16 }}>BPM</Text>
      </View>
      <Btn small label="+1" onPress={step(1)} disabled={value >= MAX_TEMPO} accessibilityLabel="Быстрее на 1" style={{ flex: 1 }} />
      <Btn small label="+5" onPress={step(5)} disabled={value >= MAX_TEMPO} accessibilityLabel="Быстрее на 5" style={{ flex: 1 }} />
    </View>
  );
}

/** Кнопка-фильтр: включена или выключена */
export function Chip({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  const c = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      style={({ pressed }) => ({
        minHeight: 40,
        paddingHorizontal: 14,
        justifyContent: 'center',
        borderRadius: 20,
        borderWidth: 1,
        borderColor: on ? c.accent : c.line,
        backgroundColor: on ? c.accent : c.band,
        opacity: pressed ? 0.82 : 1,
      })}
    >
      <Text style={{ color: on ? c.onInk : c.fg, fontSize: 13.5, lineHeight: 18, fontWeight: '700', fontFamily: SANS, letterSpacing: 0.1, includeFontPadding: false }}>{label}</Text>
    </Pressable>
  );
}

/** Переключатель с понятным контрастным активным состоянием. */
export function Toggle({
  value,
  onValueChange,
  disabled,
  accessibilityLabel,
}: {
  value: boolean;
  onValueChange: (v: boolean) => void;
  disabled?: boolean;
  accessibilityLabel: string;
}) {
  const c = useTheme();
  return (
    <Pressable
      onPress={() => onValueChange(!value)}
      disabled={disabled}
      accessibilityRole="switch"
      accessibilityState={{ checked: value, disabled: !!disabled }}
      accessibilityLabel={accessibilityLabel}
      hitSlop={8}
      style={{
        width: 56,
        height: 32,
        borderRadius: 18,
        borderWidth: 1,
        borderColor: value ? c.accent : c.line,
        backgroundColor: value ? c.accent : c.band,
        justifyContent: 'center',
        opacity: disabled ? 0.4 : 1,
      }}
    >
      <View style={{ width: 24, height: 24, borderRadius: 12, marginHorizontal: 3, backgroundColor: value ? c.onInk : c.muted, alignSelf: value ? 'flex-end' : 'flex-start' }} />
    </Pressable>
  );
}
