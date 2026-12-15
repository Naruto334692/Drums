import { useIsFocused } from 'expo-router';
import { createElement, useEffect, useRef } from 'react';
import { useTheme } from '../lib/theme';
import { TRACK_HTML } from './trackHtml';

/** Веб-версия: та же страница в iframe. Обычный источник у srcDoc нужен, чтобы работали выбор файла и фоновый поток. */
export function TrackView() {
  const c = useTheme();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const ref = useRef<any>(null);

  // Ушли с вкладки: пауза, чтобы метроном не щёлкал за скрытым экраном
  const focused = useIsFocused();
  const focusedRef = useRef(focused);
  focusedRef.current = focused;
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
    onLoad: () => {
      // An iframe may finish loading after its tab has already lost focus.
      if (!focusedRef.current) {
        try { ref.current?.contentWindow?.TrackApp?.pause?.(); } catch { /* страница ещё не готова */ }
      }
    },
    allow: 'autoplay',
    style: { border: 0, width: '100%', height: '100%', display: 'block', backgroundColor: c.bg, flex: 1 },
  });
}
