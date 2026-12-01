import { type ReactNode } from 'react';
import { Pressable, ScrollView, Text, View, type StyleProp, type TextProps, type TextStyle, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MAX_TEMPO, MIN_TEMPO } from '../lib/store';
import { MONO, useTheme } from '../lib/theme';

/** Прокручиваемый экран с одним столбцом, который на планшете не растягивается на всю ширину */
export function Screen({ children }: { children: ReactNode }) {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: c.bg }}
      contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 16, paddingBottom: 32 + insets.bottom }}
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
    >
      <View style={{ width: '100%', maxWidth: 720, alignSelf: 'center', gap: 14 }}>{children}</View>
    </ScrollView>
  );
}

type Variant = 'eyebrow' | 'h1' | 'h2' | 'h3' | 'body' | 'small' | 'mono';

const VARIANT: Record<Variant, TextStyle> = {
  eyebrow: { fontSize: 12, letterSpacing: 1.4, textTransform: 'uppercase', fontFamily: MONO },
  h1: { fontSize: 42, lineHeight: 44, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.5 },
  h2: { fontSize: 28, lineHeight: 32, fontWeight: '700' },
  h3: { fontSize: 18, lineHeight: 23, fontWeight: '700' },
  body: { fontSize: 15, lineHeight: 22 },
  small: { fontSize: 13, lineHeight: 19 },
  mono: { fontSize: 12.5, lineHeight: 18, fontFamily: MONO },
};

interface TProps extends TextProps {
  v?: Variant;
  muted?: boolean;
  style?: StyleProp<TextStyle>;
}

export function T({ v = 'body', muted, style, children, ...rest }: TProps) {
  const c = useTheme();
  return (
    <Text {...rest} style={[{ color: muted || v === 'eyebrow' ? c.muted : c.fg }, VARIANT[v], style]}>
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
    backgroundColor: c.surface,
    borderColor: highlight ? c.fg : c.line,
    borderWidth: 1,
    borderRadius: 14,
    padding: 14,
  };
  if (!onPress) return <View style={[base, style]}>{children}</View>;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      style={({ pressed }) => [base, pressed && { opacity: 0.7 }, style]}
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
          minHeight: small ? 40 : 52,
          paddingHorizontal: small ? 12 : 18,
          borderRadius: small ? 10 : 14,
          borderWidth: 1,
          borderColor: ink ? c.ink : c.line,
          backgroundColor: ink ? c.ink : c.surface,
          opacity: disabled ? 0.4 : pressed ? 0.75 : 1,
        },
        style,
      ]}
    >
      {icon}
      <Text style={{ color: ink ? c.onInk : c.fg, fontSize: small ? 14 : 16, fontWeight: '700' }}>{label}</Text>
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
      style={{ height: 8, borderRadius: 4, backgroundColor: c.line, overflow: 'hidden' }}
    >
      <View style={{ width: `${pct}%`, height: '100%', backgroundColor: c.fg }} />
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
        <Text style={{ color: c.muted, fontSize: 11, letterSpacing: 1 }}>BPM</Text>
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
      style={{
        minHeight: 38,
        paddingHorizontal: 12,
        justifyContent: 'center',
        borderRadius: 19,
        borderWidth: 1,
        borderColor: on ? c.ink : c.line,
        backgroundColor: on ? c.ink : c.surface,
      }}
    >
      <Text style={{ color: on ? c.onInk : c.fg, fontSize: 14, fontWeight: '600' }}>{label}</Text>
    </Pressable>
  );
}
