import { useIsFocused } from 'expo-router';
import { createElement, useCallback, useEffect, useRef } from 'react';
import { useColorScheme } from 'react-native';
import { useTheme } from '../lib/theme';
import { TRACK_HTML } from './trackHtml';

/** Веб-версия: та же страница в iframe. Обычный источник у srcDoc нужен, чтобы работали выбор файла и фоновый поток. */
export function TrackView() {
  const c = useTheme();
  const scheme = useColorScheme();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const ref = useRef<any>(null);

  const pushTheme = useCallback(() => {
    try {
      ref.current?.contentWindow?.__setTheme?.(scheme === 'dark' ? 'dark' : 'light');
    } catch {
      // страница ещё не загрузилась: тему применит onLoad
    }
  }, [scheme]);

  useEffect(pushTheme, [pushTheme]);

  // Ушли с вкладки: пауза, чтобы метроном не щёлкал за скрытым экраном
  const focused = useIsFocused();
  useEffect(() => {
    if (focused) return;
    try {
      ref.current?.contentWindow?.TrackApp?.pause?.();
    } catch {
      // страница ещё не загружена
    }
  }, [focused]);

  return createElement('iframe', {
    ref,
    title: 'Трек с метрономом',
    srcDoc: TRACK_HTML,
    onLoad: pushTheme,
    allow: 'autoplay',
    style: { border: 0, width: '100%', height: '100%', display: 'block', backgroundColor: c.bg, flex: 1 },
  });
}
