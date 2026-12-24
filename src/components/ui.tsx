import { type ReactNode } from 'react';
import { Pressable, ScrollView, Text, View, type StyleProp, type TextProps, type TextStyle, type ViewStyle } from 'react-native';
import { LightningBackdrop } from './LightningBackdrop';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MAX_TEMPO, MIN_TEMPO } from '../lib/store';
import { MONO, UI_FONT, useTheme } from '../lib/theme';

/** Прокручиваемый экран с одним столбцом, который на планшете не растягивается на всю ширину. */
export function Screen({ children, lightningBackground = false }: { children: ReactNode; lightningBackground?: boolean }) {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      {lightningBackground ? <LightningBackdrop color={c.accent} /> : null}
      {lightningBackground ? (
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            top: 0,
            right: 0,
            bottom: 0,
            left: 0,
            backgroundColor: c.darkMode ? 'rgba(0, 0, 0, 0.16)' : 'rgba(255, 255, 255, 0.18)',
          }}
        />
      ) : null}
      {c.limeGlow ? (
        <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 148 }}>
          <Svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none">
            <Defs>
              <LinearGradient id="screenLimeGlow" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor="#A8FF00" stopOpacity="0" />
                <Stop offset="0.58" stopColor="#A8FF00" stopOpacity="0.05" />
                <Stop offset="1" stopColor="#A8FF00" stopOpacity="0.2" />
              </LinearGradient>
            </Defs>
            <Rect x="0" y="0" width="100" height="100" fill="url(#screenLimeGlow)" />
          </Svg>
        </View>
      ) : null}
      <ScrollView
        style={{ flex: 1, backgroundColor: 'transparent' }}
        contentContainerStyle={{ paddingHorizontal: 14, paddingTop: 12, paddingBottom: 24 + insets.bottom }}
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
      >
        <View style={{ width: '100%', maxWidth: 720, alignSelf: 'center', gap: 10 }}>{children}</View>
      </ScrollView>
    </View>
  );
}

type Variant = 'eyebrow' | 'h1' | 'h2' | 'h3' | 'body' | 'small' | 'mono';

const VARIANT: Record<Variant, TextStyle> = {
  eyebrow: { fontSize: 11, letterSpacing: 1.35, textTransform: 'uppercase', fontFamily: UI_FONT, fontWeight: '700' },
  h1: { fontSize: 34, lineHeight: 38, fontWeight: '800', letterSpacing: 0.2 },
  h2: { fontSize: 24, lineHeight: 28, fontWeight: '800', letterSpacing: 0.25 },
  h3: { fontSize: 16, lineHeight: 20, fontWeight: '700', letterSpacing: 0.15 },
  body: { fontSize: 15, lineHeight: 21 },
  small: { fontSize: 13, lineHeight: 18 },
  mono: { fontSize: 12, lineHeight: 17, fontFamily: MONO },
};

interface TProps extends TextProps {
  v?: Variant;
  muted?: boolean;
  style?: StyleProp<TextStyle>;
}

export function T({ v = 'body', muted, style, children, ...rest }: TProps) {
  const c = useTheme();
  return (
    <Text {...rest} style={[{ color: v === 'h1' ? c.ink : muted ? c.muted : v === 'eyebrow' ? c.accent : c.fg, fontFamily: UI_FONT }, VARIANT[v], style]}>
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
    borderColor: highlight ? c.ink : c.line,
    borderWidth: 1,
    borderLeftWidth: highlight ? 3 : 1,
    borderLeftColor: highlight ? c.ink : c.line,
    borderRadius: 14,
    padding: 13,
    shadowColor: '#000000',
    shadowOpacity: 0.12,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 1,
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
          gap: 7,
          minHeight: small ? 36 : 44,
          paddingHorizontal: small ? 12 : 16,
          borderRadius: 11,
          borderWidth: 1,
          borderColor: ink ? c.ink : pressed ? c.ink : c.line,
          backgroundColor: ink ? c.ink : 'transparent',
          opacity: disabled ? 0.4 : pressed ? 0.75 : 1,
        },
        style,
      ]}
    >
      {icon}
      <Text
        style={{
          color: ink ? c.onInk : c.fg,
          fontSize: small ? 12.5 : 14,
          fontWeight: '700',
          fontFamily: UI_FONT,
          letterSpacing: 0.15,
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
      style={{ height: 5, borderRadius: 3, backgroundColor: c.band, overflow: 'hidden' }}
    >
      <View style={{ width: `${pct}%`, height: '100%', backgroundColor: c.ink }} />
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
        minHeight: 34,
        paddingHorizontal: 10,
        justifyContent: 'center',
        borderRadius: 20,
        borderWidth: 1,
        borderColor: on ? c.ink : c.line,
        backgroundColor: on ? c.ink : 'transparent',
      }}
    >
      <Text style={{ color: on ? c.onInk : c.fg, fontSize: 12.5, fontWeight: '700', fontFamily: UI_FONT, letterSpacing: 0.1 }}>{label}</Text>
    </Pressable>
  );
}

/** Переключатель в стиле приложения: прямоугольный, жёлтый, когда включён */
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
        width: 52,
        height: 28,
        borderRadius: 16,
        borderWidth: 1,
        borderColor: value ? c.ink : c.line,
        backgroundColor: value ? c.ink : 'transparent',
        justifyContent: 'center',
        opacity: disabled ? 0.4 : 1,
      }}
    >
      <View style={{ width: 20, height: 20, borderRadius: 10, marginHorizontal: 3, backgroundColor: value ? c.onInk : c.muted, alignSelf: value ? 'flex-end' : 'flex-start' }} />
    </Pressable>
  );
}
