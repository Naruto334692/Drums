import { Platform } from 'react-native';

export interface Palette {
  bg: string;
  surface: string;
  fg: string;
  muted: string;
  line: string;
  band: string;
  ink: string;
  onInk: string;
  hl: string;
  accent: string;
  danger: string;
  ok: string;
  HH: string;
  SD: string;
  BD: string;
  TM: string;
  FT: string;
  CR: string;
  RD: string;
}

/**
 * Единая тема Music Master: глубокий чёрный, тёплый жёлтый и лаймово-зелёные
 * элементы навигации и состояния. Контрастный светлый текст остаётся спокойным
 * и не использует моноширинный шрифт для длинных описаний.
 */
export const cyber: Palette = {
  bg: '#080A08',
  surface: '#111711',
  fg: '#F3F6EE',
  muted: '#A6B29F',
  line: '#2D3A2A',
  band: '#182216',
  ink: '#F4E928',
  onInk: '#111300',
  hl: 'rgba(184, 243, 74, 0.18)',
  accent: '#B8F34A',
  danger: '#FF6D7A',
  ok: '#A8EA66',
  HH: '#F4E928',
  SD: '#FF7180',
  BD: '#86D3B0',
  TM: '#B8F34A',
  FT: '#C6A0FF',
  CR: '#FFB454',
  RD: '#B8C0AE',
};

/** Единый API темы для всех экранов и встроенных компонентов. */
export function useTheme(): Palette {
  return cyber;
}

/** Нативный системный шрифт: SF на iOS, Roboto/Sans на Android, system-ui в web. */
export const SANS: string = Platform.select({
  ios: 'System',
  android: 'sans-serif',
  default: 'system-ui',
});

/** Моноширинный шрифт оставлен только для BPM, таймкодов и технических значений. */
export const MONO: string = Platform.select({
  ios: 'Menlo',
  android: 'monospace',
  default: 'ui-monospace, Menlo, Consolas, monospace',
});
