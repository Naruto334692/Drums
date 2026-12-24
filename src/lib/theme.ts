import { useMemo } from 'react';
import { Platform } from 'react-native';
import { useStore } from './store';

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
  darkMode: boolean;
  limeGlow: boolean;
}

/** Тёмная тема сохраняет фирменные жёлтые акценты и получает более яркий основной текст. */
export const cyber: Palette = {
  bg: '#070908',
  surface: '#111611',
  fg: '#F5F8EF',
  muted: '#C4D0C2',
  line: '#3A493B',
  band: '#1A251B',
  ink: '#FCEE0A',
  onInk: '#101300',
  hl: 'rgba(252, 238, 10, 0.24)',
  accent: '#FCEE0A',
  danger: '#FF6680',
  ok: '#A6FF73',
  HH: '#FCEE0A',
  SD: '#FF6680',
  BD: '#35DDF5',
  TM: '#A6FF73',
  FT: '#D0A2FF',
  CR: '#FFB35C',
  RD: '#C8D4C7',
  darkMode: true,
  limeGlow: true,
};

/** Светлая тема: белые поверхности, тёмный текст и контрастный зелёно-жёлтый акцент. */
export const daylight: Palette = {
  bg: '#F3F7F3',
  surface: '#FFFFFF',
  fg: '#17231A',
  muted: '#536458',
  line: '#CCD8CF',
  band: '#E7EFE8',
  ink: '#3D5D12',
  onInk: '#FFFFFF',
  hl: 'rgba(75, 112, 27, 0.14)',
  accent: '#4B701B',
  danger: '#B42340',
  ok: '#287A3D',
  HH: '#655700',
  SD: '#B42340',
  BD: '#087A92',
  TM: '#347A25',
  FT: '#7545A8',
  CR: '#94500B',
  RD: '#58675E',
  darkMode: false,
  limeGlow: true,
};

/** Тема сохраняется на устройстве и применяется ко всем экранам приложения. */
export function useTheme(): Palette {
  const { appearance, limeGlow } = useStore();
  const base = appearance === 'light' ? daylight : cyber;
  return useMemo(() => ({ ...base, limeGlow }), [base, limeGlow]);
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
