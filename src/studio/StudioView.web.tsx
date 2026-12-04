import { useIsFocused } from 'expo-router';
import { createElement, useEffect, useRef } from 'react';
import { useTheme } from '../lib/theme';
import { STUDIO_HTML } from './studioHtml';

/** Веб-версия: та же страница в iframe. Файл со страницы скачивается обычной ссылкой (в приложении — через «Поделиться»). */
export function StudioView() {
  const c = useTheme();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const ref = useRef<any>(null);
  const focused = useIsFocused();
  useEffect(() => {
    if (focused) return;
    try {
      ref.current?.contentWindow?.StudioApp?.pause?.();
    } catch {
      // страница ещё не загружена
    }
  }, [focused]);

  return createElement('iframe', {
    ref,
    title: 'Студия',
    srcDoc: STUDIO_HTML,
    allow: 'autoplay; microphone',
    style: { border: 0, width: '100%', height: '100%', display: 'block', backgroundColor: c.bg, flex: 1 },
  });
}
