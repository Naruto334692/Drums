import { useIsFocused } from 'expo-router';
import { createElement, useEffect, useRef } from 'react';
import { useTheme } from '../lib/theme';
import { TRIM_HTML } from './trimHtml';

export function TrimView() {
  const c = useTheme();
  const focused = useIsFocused();
  const focusedRef = useRef(focused);
  focusedRef.current = focused;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const ref = useRef<any>(null);
  useEffect(() => {
    if (!focused) {
      try { ref.current?.contentWindow?.TrimApp?.pause?.(); } catch { /* страница ещё не готова */ }
    }
  }, [focused]);
  return createElement('iframe', {
    ref,
    title: 'Аудиотриммер',
    srcDoc: TRIM_HTML,
    onLoad: () => {
      if (!focusedRef.current) {
        try { ref.current?.contentWindow?.TrimApp?.pause?.(); } catch { /* страница ещё не готова */ }
      }
    },
    allow: 'autoplay',
    style: { border: 0, width: '100%', height: '100%', display: 'block', backgroundColor: c.bg, flex: 1 },
  });
}
