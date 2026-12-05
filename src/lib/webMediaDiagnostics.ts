export type LessonMediaEvent =
  | 'loadstart' | 'loadedmetadata' | 'canplay' | 'play' | 'playing'
  | 'pause' | 'waiting' | 'stalled' | 'suspend' | 'emptied' | 'error';

export interface LessonMediaDiagnostic {
  event: LessonMediaEvent;
  media: 'audio' | 'video';
  readyState: number;
  networkState: number;
  errorCode: number;
  sourceOrigin: string;
}

const MEDIA_EVENTS: readonly LessonMediaEvent[] = [
  'loadstart', 'loadedmetadata', 'canplay', 'play', 'playing',
  'pause', 'waiting', 'stalled', 'suspend', 'emptied', 'error',
];

function boundedInteger(value: unknown, min: number, max: number): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max
    ? value
    : null;
}

/** Accept only small, known media-event messages. Never display arbitrary page content. */
export function parseLessonMediaDiagnostic(raw: string): LessonMediaDiagnostic | null {
  if (typeof raw !== 'string' || raw.length > 1200) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!value || typeof value !== 'object') return null;

  const item = value as Record<string, unknown>;
  if (item.kind !== 'lesson-media') return null;
  if (typeof item.event !== 'string' || !MEDIA_EVENTS.includes(item.event as LessonMediaEvent)) return null;
  if (item.media !== 'audio' && item.media !== 'video') return null;

  const readyState = boundedInteger(item.readyState, 0, 4);
  const networkState = boundedInteger(item.networkState, 0, 3);
  const errorCode = boundedInteger(item.errorCode, 0, 4);
  if (readyState === null || networkState === null || errorCode === null) return null;

  let sourceOrigin = '';
  if (typeof item.sourceOrigin === 'string' && item.sourceOrigin.length <= 512) {
    try {
      const parsed = new URL(item.sourceOrigin);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') sourceOrigin = parsed.origin;
    } catch {
      // Ignore invalid or opaque media origins.
    }
  }

  return {
    event: item.event as LessonMediaEvent,
    media: item.media,
    readyState,
    networkState,
    errorCode,
    sourceOrigin,
  };
}

export function describeLessonMediaDiagnostic(diagnostic: LessonMediaDiagnostic): string {
  const name = diagnostic.media === 'audio' ? 'Аудио' : 'Видео';
  const origin = diagnostic.sourceOrigin
    ? ' Источник: ' + new URL(diagnostic.sourceOrigin).hostname + '.'
    : '';

  if (diagnostic.event === 'error') {
    const reason: Record<number, string> = {
      1: 'загрузка была прервана источником',
      2: 'произошла сетевая ошибка при загрузке',
      3: 'браузер не смог декодировать файл',
      4: 'формат файла не поддерживается встроенным браузером',
    };
    return name + ': ' + (reason[diagnostic.errorCode] ?? 'источник сообщил об ошибке воспроизведения') + '.' + origin;
  }
  if (diagnostic.event === 'playing') return name + ': воспроизведение началось.' + origin;
  if (diagnostic.event === 'waiting' || diagnostic.event === 'stalled') {
    return name + ': ожидание данных от источника. Проверь интернет или открой материал в браузере.' + origin;
  }
  if (diagnostic.event === 'pause') return name + ': воспроизведение приостановлено.' + origin;
  if (diagnostic.event === 'canplay') return name + ': материал готов к воспроизведению.' + origin;
  if (diagnostic.event === 'loadedmetadata') return name + ': данные файла загружены.' + origin;
  if (diagnostic.event === 'play') return name + ': запрошен запуск воспроизведения…' + origin;
  if (diagnostic.event === 'loadstart') return name + ': началась загрузка…' + origin;
  return name + ': состояние источника обновлено.' + origin;
}

/** Capture media events from page controls, including dynamically added audio/video elements. */
export const LESSON_MEDIA_DIAGNOSTICS_SCRIPT = [
  '(function () {',
  '  try {',
  '    if (window.__musicMasterLessonMediaDiagnostics) return true;',
  '    window.__musicMasterLessonMediaDiagnostics = true;',
  "    var eventNames = ['loadstart','loadedmetadata','canplay','play','playing','pause','waiting','stalled','suspend','emptied','error'];",
  '    function sendMediaState(element, eventName) {',
  "      var sourceOrigin = '';",
  '      try {',
  "        var source = element.currentSrc || element.src || '';",
  "        if (source) sourceOrigin = new URL(source, window.location.href).origin;",
  '      } catch (_) {}',
  "      var media = String(element.tagName || '').toLowerCase();",
  '      var payload = {',
  "        kind: 'lesson-media', event: eventName, media: media,",
  '        readyState: Number(element.readyState) || 0,',
  '        networkState: Number(element.networkState) || 0,',
  '        errorCode: element.error ? (Number(element.error.code) || 0) : 0,',
  '        sourceOrigin: sourceOrigin',
  '      };',
  '      if (window.ReactNativeWebView && typeof window.ReactNativeWebView.postMessage === "function") {',
  '        window.ReactNativeWebView.postMessage(JSON.stringify(payload));',
  '      }',
  '    }',
  '    eventNames.forEach(function (eventName) {',
  '      document.addEventListener(eventName, function (event) {',
  '        var element = event.target;',
  "        var tag = element && String(element.tagName || '').toLowerCase();",
  "        if (tag === 'audio' || tag === 'video') sendMediaState(element, eventName);",
  '      }, true);',
  '    });',
  "    Array.prototype.forEach.call(document.querySelectorAll('audio,video'), function (element) {",
  "      sendMediaState(element, element.readyState > 0 ? 'loadedmetadata' : 'loadstart');",
  "      if (element.error) sendMediaState(element, 'error');",
  '    });',
  '  } catch (_) {}',
  '  return true;',
  '})();',
  'true;',
].join('\n');


/** Pause in-page media when the lesson screen loses navigation focus. */
export const LESSON_MEDIA_PAUSE_SCRIPT = [
  '(function () {',
  '  try {',
  "    Array.prototype.forEach.call(document.querySelectorAll('audio,video'), function (element) {",
  '      try { element.pause(); } catch (_) {}',
  '    });',
  '  } catch (_) {}',
  '  return true;',
  '})();',
  'true;',
].join('\\n');
