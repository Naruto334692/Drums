import { type ReactNode, useId } from 'react';
import { Pressable, ScrollView, Text, View, type StyleProp, type TextProps, type TextStyle, type ViewStyle } from 'react-native';
import { LightningBackdrop } from './LightningBackdrop';
import Svg, { Circle, Defs, LinearGradient, Path, Polygon, Rect, Stop } from 'react-native-svg';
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


/** Объёмный неоновый знак и многослойный заголовок главного экрана. */
export function BrandTitle({ description }: { description: string }) {
  const c = useTheme();
  const titleStyle: TextStyle = {
    fontFamily: UI_FONT,
    fontSize: 27,
    lineHeight: 34,
    fontWeight: '900',
    letterSpacing: 1.05,
  };

  return (
    <View style={{ gap: 6 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 11 }}>
        <View
          style={{
            width: 50,
            height: 50,
            alignItems: 'center',
            justifyContent: 'center',
            borderRadius: 13,
            borderWidth: 1,
            borderColor: c.BD,
            backgroundColor: c.band,
            shadowColor: c.BD,
            shadowOpacity: c.darkMode ? 0.42 : 0.12,
            shadowRadius: 12,
            shadowOffset: { width: 0, height: 3 },
            elevation: 4,
          }}
        >
          <Svg width={44} height={44} viewBox="0 0 48 48">
            <Polygon points="24,3 42,13 42,35 24,45 6,35 6,13" fill={c.BD} fillOpacity={0.08} stroke={c.BD} strokeWidth={1.4} />
            <Path d="M24 3V24L42 13 M24 24L6 13 M24 24V45 M6 35L24 24L42 35" fill="none" stroke={c.BD} strokeWidth={1.35} strokeLinejoin="round" />
            <Path d="M15 17L24 12L33 17V29L24 34L15 29Z" fill={c.accent} fillOpacity={0.1} stroke={c.accent} strokeWidth={1.3} />
            <Circle cx={24} cy={23} r={3.2} fill={c.accent} />
          </Svg>
        </View>
        <View style={{ flex: 1, gap: 1 }}>
          <T v="eyebrow" style={{ color: c.BD, letterSpacing: 1.45 }}>
            NEON MUSIC SYSTEM // 01
          </T>
          <View style={{ minHeight: 36, justifyContent: 'center' }}>
            <Text
              accessible={false}
              style={[titleStyle, { position: 'absolute', left: 2, top: 2, color: c.BD, opacity: 0.72 }]}
            >
              MUSIC MASTER
            </Text>
            <Text
              accessible={false}
              style={[titleStyle, { position: 'absolute', left: -1, top: -1, color: c.SD, opacity: 0.42 }]}
            >
              MUSIC MASTER
            </Text>
            <Text
              accessibilityRole="header"
              style={[
                titleStyle,
                {
                  color: c.ink,
                  textShadowColor: c.accent,
                  textShadowOffset: { width: 0, height: 2 },
                  textShadowRadius: c.darkMode ? 10 : 0,
                },
              ]}
            >
              MUSIC MASTER
            </Text>
          </View>
        </View>
      </View>
      <T v="eyebrow" style={{ color: c.accent, letterSpacing: 1.7 }}>
        МИКСУЙ · УЧИСЬ · СОЗДАВАЙ
      </T>
      <T v="small" muted>
        {description}
      </T>
    </View>
  );
}

/** Неоновая геометрия рисуется одним лёгким SVG-слоем без циклической анимации. */
function CyberCardArtwork() {
  const c = useTheme();
  const gradientId = `cyber-card-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;

  return (
    <View
      pointerEvents="none"
      style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, borderRadius: 18, overflow: 'hidden' }}
    >
      <Svg width="100%" height="100%" viewBox="0 0 320 180" preserveAspectRatio="none">
        <Defs>
          <LinearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={c.BD} stopOpacity={c.darkMode ? 0.11 : 0.045} />
            <Stop offset="0.52" stopColor={c.surface} stopOpacity={0} />
            <Stop offset="1" stopColor={c.accent} stopOpacity={c.darkMode ? 0.1 : 0.035} />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="320" height="180" fill={`url(#${gradientId})`} />
        <Polygon points="258,0 320,0 320,66 286,42" fill={c.BD} fillOpacity={c.darkMode ? 0.075 : 0.035} />
        <Path d="M0 20H56L73 5H134 M320 25H286L270 41H224" fill="none" stroke={c.BD} strokeWidth="1.2" strokeOpacity={0.42} />
        <Path d="M0 158H64L82 140H120 M320 144H278L260 162H220" fill="none" stroke={c.accent} strokeWidth="1.25" strokeOpacity={0.42} />
        <Path d="M255 0L236 19L255 38L274 19Z M286 42L268 60L286 78" fill="none" stroke={c.BD} strokeWidth="1" strokeOpacity={0.22} />
        <Circle cx="286" cy="129" r="29" fill="none" stroke={c.BD} strokeWidth="1" strokeOpacity={0.2} />
        <Circle cx="286" cy="129" r="19" fill="none" stroke={c.accent} strokeWidth="1" strokeOpacity={0.18} />
        <Path d="M266 129H306 M286 109V149" fill="none" stroke={c.BD} strokeWidth="0.8" strokeOpacity={0.18} />
      </Svg>
      <View
        style={{
          position: 'absolute',
          left: 0,
          top: 12,
          bottom: 12,
          width: 2,
          backgroundColor: c.BD,
          opacity: c.darkMode ? 0.72 : 0.35,
        }}
      />
      <View
        style={{
          position: 'absolute',
          left: 5,
          right: 5,
          top: 5,
          bottom: 5,
          borderWidth: 1,
          borderRadius: 14,
          borderColor: c.darkMode ? 'rgba(255,255,255,0.055)' : 'rgba(25,60,38,0.06)',
        }}
      />
    </View>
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
    borderColor: highlight ? c.accent : c.line,
    borderWidth: 1,
    borderLeftWidth: highlight ? 3 : 1,
    borderLeftColor: highlight ? c.accent : c.BD,
    borderRadius: 18,
    padding: 14,
    shadowColor: c.BD,
    shadowOpacity: c.darkMode ? 0.13 : 0.055,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  };
  const content = (
    <>
      <CyberCardArtwork />
      <View style={{ position: 'relative' }}>{children}</View>
    </>
  );
  if (!onPress) return <View style={[base, style]}>{content}</View>;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      style={({ pressed }) => [base, pressed && { opacity: 0.92, transform: [{ scale: 0.992 }] }, style]}
    >
      {content}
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
          borderRadius: 12,
          borderWidth: 1,
          borderColor: ink ? c.accent : pressed ? c.accent : c.line,
          backgroundColor: ink ? c.ink : 'transparent',
          shadowColor: ink ? c.accent : c.BD,
          shadowOpacity: ink ? (c.darkMode ? 0.22 : 0.08) : 0,
          shadowRadius: ink ? 8 : 0,
          shadowOffset: { width: 0, height: 2 },
          elevation: ink ? 3 : 0,
          opacity: disabled ? 0.4 : pressed ? 0.82 : 1,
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
