import { View } from 'react-native';
import Svg, { Circle, Rect, Text as SvgText } from 'react-native-svg';
import type { RowKey } from '../data/types';
import { MONO, useTheme } from '../lib/theme';
import { Mark } from './Chart';
import { T } from './ui';

const LEGEND: { k: RowKey; ch: string; name: string; hint: string }[] = [
  { k: 'HH', ch: 'x', name: 'Хай-хэт', hint: 'крестик, правая рука' },
  { k: 'HH', ch: 'o', name: 'Открытый хай-хэт', hint: 'кружок' },
  { k: 'SD', ch: 'x', name: 'Малый барабан', hint: 'большая точка, левая рука' },
  { k: 'SD', ch: 'g', name: 'Тихий удар по малому', hint: 'маленький кружок' },
  { k: 'BD', ch: 'x', name: 'Бочка', hint: 'квадрат, правая нога' },
  { k: 'TM', ch: 'x', name: 'Том и напольный том', hint: 'точка, правая рука' },
  { k: 'CR', ch: 'x', name: 'Крэш', hint: 'закрашенный ромб' },
  { k: 'RD', ch: 'x', name: 'Райд', hint: 'ромб-контур' },
];

/** Расшифровка значков схемы */
export function Legend() {
  const colors = useTheme();
  return (
    <View style={{ gap: 10 }}>
      {LEGEND.map((it) => (
        <View key={`${it.k}${it.ch}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Svg width={28} height={28} viewBox="0 0 28 28" accessibilityElementsHidden importantForAccessibility="no">
            <Mark k={it.k} ch={it.ch} cx={14} cy={14} colors={colors} />
          </Svg>
          <View style={{ flex: 1 }}>
            <T style={{ fontWeight: '600' }}>{it.name}</T>
            <T v="small" muted>
              {it.hint}
            </T>
          </View>
        </View>
      ))}
    </View>
  );
}

const KIT: { k: RowKey; tag: string; name: string; x: number; y: number; r: number }[] = [
  { k: 'CR', tag: 'CR', name: 'Крэш', x: 130, y: 105, r: 38 },
  { k: 'RD', tag: 'RD', name: 'Райд', x: 410, y: 85, r: 42 },
  { k: 'TM', tag: 'T1', name: 'Том', x: 262, y: 52, r: 26 },
  { k: 'BD', tag: 'BD', name: 'Бочка', x: 280, y: 132, r: 46 },
  { k: 'FT', tag: 'FT', name: 'Напольный', x: 400, y: 195, r: 36 },
  { k: 'HH', tag: 'HH', name: 'Хай-хэт', x: 130, y: 218, r: 34 },
  { k: 'SD', tag: 'SD', name: 'Малый', x: 250, y: 225, r: 32 },
];

/** Установка сверху: где что стоит относительно барабанщика */
export function Kit() {
  const colors = useTheme();
  return (
    <Svg
      viewBox="0 0 560 330"
      style={{ width: '100%', aspectRatio: 560 / 330 }}
      accessible
      accessibilityRole="image"
      accessibilityLabel="Схема ударной установки сверху: бочка в центре, перед сиденьем малый, слева хай-хэт и крэш, справа напольный том и райд"
    >
      {KIT.map((it) => (
        <Circle key={it.k} cx={it.x} cy={it.y} r={it.r} fill={colors[it.k]} fillOpacity={0.14} stroke={colors[it.k]} strokeWidth={2.5} />
      ))}
      <Rect x={206} y={284} width={108} height={30} rx={10} fill={colors.band} stroke={colors.line} strokeWidth={1.5} />
      <SvgText x={260} y={304} textAnchor="middle" fontSize={11} fill={colors.muted}>
        сиденье: ты здесь
      </SvgText>
      {KIT.map((it) => (
        <SvgText key={`t${it.k}`} x={it.x} y={it.y - 2} textAnchor="middle" fontFamily={MONO} fontSize={14} fontWeight="500" fill={colors.fg}>
          {it.tag}
        </SvgText>
      ))}
      {KIT.map((it) => (
        <SvgText key={`n${it.k}`} x={it.x} y={it.y + 14} textAnchor="middle" fontSize={11} fill={colors.muted}>
          {it.name}
        </SvgText>
      ))}
    </Svg>
  );
}
