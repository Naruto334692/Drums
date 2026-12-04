import { useState } from 'react';
import { View } from 'react-native';
import Svg, { Circle, Line, Path, Polygon, Rect, Text as SvgText, TSpan } from 'react-native-svg';
import { ROW_ORDER, ROW_TAG } from '../data/course';
import type { Pattern, RowKey } from '../data/types';
import { MONO, useTheme, type Palette } from '../lib/theme';

interface MarkProps {
  k: RowKey;
  /** x = удар, o = открытый хай-хэт, g = тихий удар */
  ch: string;
  cx: number;
  cy: number;
  colors: Palette;
}

/** Условный знак одного удара: у каждого инструмента своя форма, чтобы схему можно было читать без цвета */
export function Mark({ k, ch, cx, cy, colors }: MarkProps) {
  const c = colors[k];
  switch (k) {
    case 'HH':
      return ch === 'o' ? (
        <Circle cx={cx} cy={cy} r={6.5} fill="none" stroke={c} strokeWidth={2.4} />
      ) : (
        <Path
          d={`M${cx - 6} ${cy - 6}L${cx + 6} ${cy + 6}M${cx + 6} ${cy - 6}L${cx - 6} ${cy + 6}`}
          stroke={c}
          strokeWidth={2.8}
          strokeLinecap="round"
          fill="none"
        />
      );
    case 'SD':
      return ch === 'g' ? (
        <Circle cx={cx} cy={cy} r={4} fill="none" stroke={c} strokeWidth={1.8} />
      ) : (
        <Circle cx={cx} cy={cy} r={7.5} fill={c} />
      );
    case 'BD':
      return <Rect x={cx - 7} y={cy - 7} width={14} height={14} rx={3} fill={c} />;
    case 'TM':
    case 'FT':
      return <Circle cx={cx} cy={cy} r={7.5} fill={c} />;
    case 'CR':
      return <Polygon points={`${cx},${cy - 9} ${cx + 9},${cy} ${cx},${cy + 9} ${cx - 9},${cy}`} fill={c} />;
    case 'RD':
      return (
        <Polygon
          points={`${cx},${cy - 8} ${cx + 8},${cy} ${cx},${cy + 8} ${cx - 8},${cy}`}
          fill="none"
          stroke={c}
          strokeWidth={2.4}
          strokeLinejoin="round"
        />
      );
  }
}

/** Подпись доли над колонкой: 1, и, е, а */
export function countLabel(n: number, i: number): string {
  const per = n / 4;
  const k = i % per;
  if (k === 0) return String(Math.floor(i / per) + 1);
  if (n === 8) return 'и';
  if (n === 16) return ['', 'е', 'и', 'а'][k];
  if (n === 12) return ['', 'и', 'а'][k];
  return '';
}

interface ChartProps {
  pattern: Pattern;
  /** Подсвеченная нота во время игры */
  step: number | null;
}

export function Chart({ pattern, step }: ChartProps) {
  const colors = useTheme();
  const [width, setWidth] = useState(0);

  const n = pattern.n;
  const per = n / 4;
  const rows: (RowKey | 'ST')[] = ROW_ORDER.filter((k) => pattern.rows[k]);
  if (pattern.st) rows.push('ST');

  const cw = Math.min(46, Math.floor(330 / n));
  const labW = 34;
  const cntW = 40;
  const rh = 30;
  const topH = 26;
  const pad = 4;
  const W = pad * 2 + labW + n * cw + cntW;
  const H = topH + rows.length * rh + pad;
  const x0 = pad + labW;
  const gh = rows.length * rh;
  const scale = width > 0 ? Math.min(width / W, 1.5) : 0;
  const info = new Map(pattern.info.map((r) => [r.k, r]));

  const label =
    `${pattern.title}. ` +
    pattern.info
      .map((r) => `${r.name}: ${r.total} ударов${r.ghost ? ` и ${r.ghost} тихих` : ''}`)
      .join('; ');

  return (
    <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} accessible accessibilityRole="image" accessibilityLabel={label}>
      {scale > 0 && (
        <Svg width={W * scale} height={H * scale} viewBox={`0 0 ${W} ${H}`}>
          {[0, 2].map((b) => (
            <Rect key={`band${b}`} x={x0 + b * per * cw} y={topH} width={per * cw} height={gh} fill={colors.band} />
          ))}
          {step !== null && <Rect x={x0 + step * cw} y={topH} width={cw} height={gh} fill={colors.hl} />}
          {rows.map((k, r) => (
            <Line key={`row${k}`} x1={pad} x2={W - pad} y1={topH + (r + 1) * rh} y2={topH + (r + 1) * rh} stroke={colors.line} strokeWidth={1} />
          ))}
          {[0, 1, 2, 3, 4].map((b) => (
            <Line key={`beat${b}`} x1={x0 + b * per * cw} x2={x0 + b * per * cw} y1={topH - 6} y2={topH + gh} stroke={colors.line} strokeWidth={1.5} />
          ))}
          {Array.from({ length: n }, (_, i) => {
            const beat = i % per === 0;
            return (
              <SvgText
                key={`cnt${i}`}
                x={x0 + i * cw + cw / 2}
                y={topH - 9}
                textAnchor="middle"
                fontFamily={MONO}
                fontSize={beat ? 13 : 10}
                fontWeight={beat ? '500' : '400'}
                fill={beat ? colors.fg : colors.muted}
              >
                {countLabel(n, i)}
              </SvgText>
            );
          })}
          {rows.map((k, r) => {
            const cy = topH + r * rh + rh / 2;
            const tag = (
              <SvgText key={`tag${k}`} x={pad} y={cy + 4} fontFamily={MONO} fontSize={12} fontWeight="500" fill={colors.fg}>
                {ROW_TAG[k]}
              </SvgText>
            );
            if (k === 'ST') {
              return [
                tag,
                ...Array.from({ length: n }, (_, i) => (
                  <SvgText
                    key={`st${i}`}
                    x={x0 + i * cw + cw / 2}
                    y={cy + 5}
                    textAnchor="middle"
                    fontFamily={MONO}
                    fontSize={14}
                    fontWeight="500"
                    fill={colors.fg}
                  >
                    {pattern.st?.[i] ?? ''}
                  </SvgText>
                )),
              ];
            }
            const s = pattern.rows[k] ?? '';
            const inf = info.get(k);
            return [
              tag,
              ...Array.from({ length: n }, (_, i) =>
                s[i] && s[i] !== '-' ? <Mark key={`m${k}${i}`} k={k} ch={s[i]} cx={x0 + i * cw + cw / 2} cy={cy} colors={colors} /> : null,
              ),
              inf ? (
                <SvgText key={`tot${k}`} x={W - pad} y={cy + 5} textAnchor="end" fontFamily={MONO} fontSize={13} fontWeight="500" fill={colors.fg}>
                  ×{inf.total}
                  {inf.ghost > 0 && (
                    <TSpan fill={colors.muted} fontSize={11}>
                      +{inf.ghost}
                    </TSpan>
                  )}
                </SvgText>
              ) : null,
            ];
          })}
        </Svg>
      )}
    </View>
  );
}
