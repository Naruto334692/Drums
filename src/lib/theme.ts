import { Platform, useColorScheme } from 'react-native';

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
  HH: string;
  SD: string;
  BD: string;
  TM: string;
  FT: string;
  CR: string;
  RD: string;
}

export const light: Palette = {
  bg: '#eef1f4',
  surface: '#ffffff',
  fg: '#141a22',
  muted: '#566170',
  line: '#d3d9e0',
  band: '#eef2f7',
  ink: '#141a22',
  onInk: '#ffffff',
  hl: 'rgba(255, 184, 28, 0.42)',
  accent: '#a86a00',
  HH: '#a86a00',
  SD: '#c8332b',
  BD: '#1f5fbf',
  TM: '#1c8559',
  FT: '#7a46c9',
  CR: '#0b8387',
  RD: '#566170',
};

export const dark: Palette = {
  bg: '#0e1217',
  surface: '#171c23',
  fg: '#e8ecf1',
  muted: '#9aa6b3',
  line: '#2a323c',
  band: '#1d242d',
  ink: '#f1f4f8',
  onInk: '#0e1217',
  hl: 'rgba(255, 196, 64, 0.26)',
  accent: '#e8ac34',
  HH: '#e8ac34',
  SD: '#ff7066',
  BD: '#6ca3ff',
  TM: '#4cc38a',
  FT: '#b794ff',
  CR: '#3cc7cc',
  RD: '#9fb0c0',
};

export function useTheme(): Palette {
  return useColorScheme() === 'dark' ? dark : light;
}

export const MONO: string = Platform.select({
  ios: 'Menlo',
  android: 'monospace',
  default: 'ui-monospace, Menlo, Consolas, monospace',
});
