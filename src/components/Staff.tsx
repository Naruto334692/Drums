import { useMemo, useState } from 'react';
import { Platform, View } from 'react-native';
import Svg, { Circle, Ellipse, Line, Path, Rect, Text as SvgText } from 'react-native-svg';
import type { Pattern } from '../data/types';
import { layoutKey, layoutStaff, S, type Ink, type Prim } from '../lib/notation';
import { MONO, useTheme, type Palette } from '../lib/theme';

const SANS: string | undefined = Platform.select({ web: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif', default: undefined });

function ink(c: Ink, colors: Palette): string {
  return colors[c];
}

/** Нотная головка: крестик для тарелок и хай-хэта, овал для барабанов; тихий удар в скобках, открытый хай-хэт с кружком */
function Head({ prim, colors }: { prim: Extract<Prim, { t: 'head' }>; colors: Palette }) {
  const { k, ch, x, y } = prim;
  const color = colors[k];
  const cross = k === 'HH' || k === 'RD' || k === 'CR';
  const ghost = ch === 'g';
  return (
    <>
      {cross ? (
        <Path d={`M${x - 4.6} ${y - 4.6}L${x + 4.6} ${y + 4.6}M${x + 4.6} ${y - 4.6}L${x - 4.6} ${y + 4.6}`} stroke={color} strokeWidth={2.1} strokeLinecap="round" fill="none" />
      ) : (
        <Ellipse cx={x} cy={y} rx={ghost ? 4.4 : 5.3} ry={ghost ? 3.3 : 3.9} fill={color} transform={`rotate(-20 ${x} ${y})`} />
      )}
      {ch === 'o' && k === 'HH' && <Circle cx={x} cy={y - 1.55 * S} r={2.8} stroke={colors.fg} strokeWidth={1.4} fill="none" />}
      {ghost && (
        <>
          <Path d={`M${x - 6.2} ${y - 5}Q${x - 9.4} ${y} ${x - 6.2} ${y + 5}`} stroke={colors.fg} strokeWidth={1.3} fill="none" strokeLinecap="round" />
          <Path d={`M${x + 6.2} ${y - 5}Q${x + 9.4} ${y} ${x + 6.2} ${y + 5}`} stroke={colors.fg} strokeWidth={1.3} fill="none" strokeLinecap="round" />
        </>
      )}
    </>
  );
}

function Prims({ prims, colors }: { prims: Prim[]; colors: Palette }) {
  return (
    <>
      {prims.map((p, i) => {
        switch (p.t) {
          case 'line':
            return <Line key={i} x1={p.x1} y1={p.y1} x2={p.x2} y2={p.y2} stroke={ink(p.c, colors)} strokeWidth={p.w} />;
          case 'rect':
            return <Rect key={i} x={p.x} y={p.y} width={p.w} height={p.h} fill={ink(p.c, colors)} />;
          case 'path':
            return <Path key={i} d={p.d} stroke={ink(p.c, colors)} strokeWidth={p.w} strokeLinecap="round" strokeLinejoin="round" fill="none" />;
          case 'dot':
            return <Circle key={i} cx={p.x} cy={p.y} r={p.r} fill={ink(p.c, colors)} />;
          case 'text':
            return (
              <SvgText
                key={i}
                x={p.x}
                y={p.y}
                textAnchor={p.anchor ?? 'start'}
                fontFamily={p.mono ? MONO : p.sans ? SANS : undefined}
                fontSize={p.size}
                fontWeight={p.bold ? '700' : '400'}
                fill={ink(p.c, colors)}
              >
                {p.s}
              </SvgText>
            );
          case 'head':
            return <Head key={i} prim={p} colors={colors} />;
        }
      })}
    </>
  );
}

interface StaffProps {
  pattern: Pattern;
  /** Подсвеченная нота во время игры */
  step?: number | null;
}

/** Ритм на нотном стане барабанщика */
export function Staff({ pattern, step = null }: StaffProps) {
  const colors = useTheme();
  const [width, setWidth] = useState(0);
  const lay = useMemo(() => layoutStaff(pattern), [pattern]);
  const scale = width > 0 ? Math.min(width / lay.W, 1.5) : 0;
  const label =
    `${pattern.title}, запись на нотном стане. ` +
    pattern.info.map((r) => `${r.name}: ${r.total} ударов${r.ghost ? ` и ${r.ghost} тихих` : ''}`).join('; ');

  return (
    <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} accessible accessibilityRole="image" accessibilityLabel={label}>
      {scale > 0 && (
        <Svg width={lay.W * scale} height={lay.H * scale} viewBox={`0 0 ${lay.W} ${lay.H}`}>
          {step !== null && <Rect x={lay.x0 + step * lay.cw} y={lay.hlTop} width={lay.cw} height={lay.hlBottom - lay.hlTop} fill={colors.hl} />}
          <Prims prims={lay.prims} colors={colors} />
        </Svg>
      )}
    </View>
  );
}

/** Ключ нот: где на стане записывается каждый инструмент */
export function StaffKey() {
  const colors = useTheme();
  const [width, setWidth] = useState(0);
  const lay = useMemo(() => layoutKey(), []);
  const scale = width > 0 ? Math.min(width / lay.W, 1.5) : 0;
  return (
    <View
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      accessible
      accessibilityRole="image"
      accessibilityLabel="Где на нотном стане записывается каждый инструмент: снизу вверх бочка, напольный том, малый барабан, малый том, райд, хай-хэт над станом, крэш на добавочной линейке"
    >
      {scale > 0 && (
        <Svg width={lay.W * scale} height={lay.H * scale} viewBox={`0 0 ${lay.W} ${lay.H}`}>
          <Prims prims={lay.prims} colors={colors} />
        </Svg>
      )}
    </View>
  );
}
