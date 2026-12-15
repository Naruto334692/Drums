import { memo, useMemo, useState } from 'react';
import { Platform, View, type LayoutChangeEvent } from 'react-native';
import Svg, { Path, Rect, Text as SvgText } from 'react-native-svg';
import { compilePrims, type Draw } from '../music/compile';
import type { Score, Shape } from '../music/core';
import { layoutScore } from '../music/engrave';
import { MONO, useTheme, type Palette } from '../lib/theme';

const SANS: string | undefined = Platform.select({ web: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif', default: undefined });

const Drawn = memo(function Drawn({ draws, colors }: { draws: Draw[]; colors: Palette }) {
  return (
    <>
      {draws.map((d, i) =>
        d.k === 'path' ? (
          <Path
            key={i}
            d={d.d}
            transform={d.tf}
            fill={d.fill ? colors[d.c] : 'none'}
            stroke={d.w > 0 ? colors[d.c] : 'none'}
            strokeWidth={d.w}
            strokeLinecap={d.round ? 'round' : 'butt'}
            strokeLinejoin="round"
          />
        ) : (
          <SvgText
            key={i}
            x={d.x}
            y={d.y}
            fontSize={d.size}
            fill={colors[d.c]}
            textAnchor={d.anchor}
            fontWeight={d.bold ? '700' : '400'}
            fontFamily={d.mono ? MONO : SANS}
          >
            {d.s}
          </SvgText>
        ),
      )}
    </>
  );
});

interface Props {
  score: Score;
  /** Номер звучащей ноты (по порядку начал нот) или null */
  active?: number | null;
}

/** Нотный стан и табулатура упражнения. Ширина подстраивается под экран, нота под курсором подсвечивается. */
export function ScoreView({ score, active }: Props) {
  const c = useTheme();
  const [width, setWidth] = useState(0);
  const layout = useMemo(() => layoutScore(score), [score]);
  const draws = useMemo(() => compilePrims(layout.prims), [layout]);
  const onLayout = (e: LayoutChangeEvent) => setWidth(Math.floor(e.nativeEvent.layout.width));
  const scale = width > 0 ? Math.min(2.2, width / layout.W) : 1;
  const col = active != null ? layout.cols[active] : undefined;
  const sys = col ? layout.sys[col.sys] : undefined;
  return (
    <View onLayout={onLayout} style={{ width: '100%' }} accessible accessibilityLabel="Ноты и табулатура упражнения" accessibilityRole="image">
      {width > 0 && (
        <View style={{ alignItems: 'center' }}>
          <Svg width={layout.W * scale} height={layout.H * scale} viewBox={`0 0 ${layout.W} ${layout.H}`}>
            {col && sys && <Rect x={col.x} y={sys.y0} width={col.w} height={sys.y1 - sys.y0} fill={c.hl} />}
            <Drawn draws={draws} colors={c} />
          </Svg>
        </View>
      )}
    </View>
  );
}

/** Схема одного аккорда: струны слева направо от низкой к высокой */
function ChordBox({ shape }: { shape: Shape }) {
  const c = useTheme();
  const n = shape.frets.length;
  const gap = 10;
  const top = 26;
  const left = 14;
  const maxF = Math.max(0, ...shape.frets);
  const rows = Math.min(5, Math.max(4, maxF - shape.base + 1));
  const W = left + (n - 1) * gap + 12;
  const H = top + rows * 11 + 8;
  const x = (s: number) => left + s * gap;
  const y = (f: number) => top + (f - shape.base + 0.5) * 11;
  return (
    <View accessible accessibilityLabel={`Аккорд ${shape.name}`} style={{ alignItems: 'center' }}>
      <Svg width={W} height={H}>
        <SvgText x={W / 2} y={10} fontSize={11} fontWeight="700" fill={c.fg} textAnchor="middle">
          {shape.name}
        </SvgText>
        {/* лады и струны */}
        {Array.from({ length: rows + 1 }, (_, i) => (
          <Path key={`f${i}`} d={`M${x(0)} ${top + i * 11}H${x(n - 1)}`} stroke={i === 0 && shape.base === 1 ? c.fg : c.muted} strokeWidth={i === 0 && shape.base === 1 ? 2.6 : 1} />
        ))}
        {shape.frets.map((_, s) => (
          <Path key={`s${s}`} d={`M${x(s)} ${top}V${top + rows * 11}`} stroke={c.muted} strokeWidth={1} />
        ))}
        {shape.base > 1 && (
          <SvgText x={x(n - 1) + 4} y={top + 8} fontSize={8} fill={c.muted}>
            {`${shape.base}`}
          </SvgText>
        )}
        {shape.barre && (
          <Path
            d={`M${x(shape.barre.from)} ${y(shape.barre.fret)}H${x(shape.barre.to)}`}
            stroke={c.fg}
            strokeWidth={7}
            strokeLinecap="round"
          />
        )}
        {shape.frets.map((f, s) =>
          f < 0 ? (
            <SvgText key={`m${s}`} x={x(s)} y={top - 4} fontSize={9} fill={c.muted} textAnchor="middle">
              ×
            </SvgText>
          ) : f === 0 ? (
            <Path key={`m${s}`} d={`M${x(s) - 2.6} ${top - 6}a2.6 2.6 0 1 0 5.2 0a2.6 2.6 0 1 0 -5.2 0`} stroke={c.muted} strokeWidth={1} fill="none" />
          ) : (
            <Path key={`m${s}`} d={`M${x(s) - 3.6} ${y(f)}a3.6 3.6 0 1 0 7.2 0a3.6 3.6 0 1 0 -7.2 0z`} fill={c.fg} />
          ),
        )}
      </Svg>
    </View>
  );
}

/** Схемы аккордов упражнения: нужно их показывать, когда в записи есть аккорды */
export function ChordBoxes({ shapes }: { shapes?: Shape[] }) {
  if (!shapes || !shapes.length) return null;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, paddingHorizontal: 4 }}>
      {shapes.map((s, i) => (
        <ChordBox key={`${s.name}${i}`} shape={s} />
      ))}
    </View>
  );
}
