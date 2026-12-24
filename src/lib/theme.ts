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
 * Единая тема «киберпанк»: почти чёрный фон, жёлтый акцент (#fcee0a), тёплый светлый текст.
 * Остальные цвета нужны только для различия данных (строки барабанной партитуры, ошибки, успех).
 */
export const cyber: Palette = {
  bg: '#070706',
  surface: '#100f09',
  fg: '#f3f0dc',
  muted: '#a8a37f',
  line: '#3d3a12',
  band: '#1a1808',
  ink: '#fcee0a',
  onInk: '#0a0a00',
  hl: 'rgba(252, 238, 10, 0.28)',
  accent: '#fcee0a',
  danger: '#ff4d6d',
  ok: '#7dff6b',
  HH: '#fcee0a',
  SD: '#ff4d6d',
  BD: '#19e3ff',
  TM: '#7dff6b',
  FT: '#c18bff',
  CR: '#ffa63d',
  RD: '#b8b49a',
};

/** Тема одна: приложение всегда в чёрно-жёлтом оформлении, независимо от настройки телефона */
export function useTheme(): Palette {
  return cyber;
}

/** Modern native UI typography: Avenir Next on iOS and Android's clean sans family. */
export const UI_FONT: string = Platform.select({
  ios: 'Avenir Next',
  android: 'sans-serif',
  default: 'system-ui',
});

export const MONO: string = Platform.select({
  ios: 'Menlo',
  android: 'monospace',
  default: 'ui-monospace, Menlo, Consolas, monospace',
});
