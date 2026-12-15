export type LessonMediaEvent =
  | 'loadstart' | 'loadedmetadata' | 'canplay' | 'play' | 'playing' | 'timeupdate'
  | 'pause' | 'waiting' | 'stalled' | 'suspend' | 'emptied' | 'error'
  | 'no-media' | 'iframe-only';

export interface LessonMediaDiagnostic {
  event: LessonMediaEvent;
  media: 'audio' | 'video' | 'page';
  readyState: number;
  networkState: number;
  errorCode: number;
  currentTime: number;
  duration: number;
  sourceOrigin: string;
}

const MEDIA_EVENTS: readonly LessonMediaEvent[] = [
  'loadstart', 'loadedmetadata', 'canplay', 'play', 'playing', 'timeupdate',
  'pause', 'waiting', 'stalled', 'suspend', 'emptied', 'error',
  'no-media', 'iframe-only',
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
  if (item.media !== 'audio' && item.media !== 'video' && item.media !== 'page') return null;

  const pageEvent = item.event === 'no-media' || item.event === 'iframe-only';
  if (pageEvent !== (item.media === 'page')) return null;

  const readyState = boundedInteger(item.readyState, 0, 4);
  const networkState = boundedInteger(item.networkState, 0, 3);
  const errorCode = boundedInteger(item.errorCode, 0, 4);
  if (readyState === null || networkState === null || errorCode === null) return null;

  const boundedSeconds = (input: unknown): number =>
    typeof input === 'number' && Number.isFinite(input) && input >= 0 && input <= 86_400
      ? input
      : 0;
  const currentTime = boundedSeconds(item.currentTime);
  const duration = boundedSeconds(item.duration);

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
    currentTime,
    duration,
    sourceOrigin,
  };
}

export function describeLessonMediaDiagnostic(diagnostic: LessonMediaDiagnostic): string {
  if (diagnostic.media === 'page') {
    const origin = diagnostic.sourceOrigin
      ? ' Источник: ' + new URL(diagnostic.sourceOrigin).hostname + '.'
      : '';
    if (diagnostic.event === 'iframe-only') {
      return 'На странице не найден собственный HTML5-плеер: обнаружено встроенное окно (iframe). Его звук может быть недоступен для диагностики здесь. Нажми «Открыть в браузере».' + origin;
    }
    return 'На странице пока не найден HTML5-аудио/видеоплеер. Источник может загружать его позже или блокировать встроенное воспроизведение. Попробуй открыть материал в браузере.' + origin;
  }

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
  if (diagnostic.event === 'timeupdate') {
    const clock = (seconds: number) => {
      const total = Math.floor(seconds);
      const hours = Math.floor(total / 3600);
      const minutes = Math.floor((total % 3600) / 60);
      const secs = total % 60;
      const mm = String(minutes).padStart(2, '0');
      const ss = String(secs).padStart(2, '0');
      return hours > 0 ? hours + ':' + mm + ':' + ss : mm + ':' + ss;
    };
    const total = diagnostic.duration > 0 ? clock(diagnostic.duration) : '—';
    return name + ': воспроизведение идёт ' + clock(diagnostic.currentTime) + ' / ' + total + '.' + origin;
  }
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

/** Continue watching after the initial diagnosis so media inserted late is still detected. */
export const LESSON_MEDIA_DIAGNOSTICS_SCRIPT = [
  '(function () {',
  '  try {',
  '    if (window.__musicMasterLessonMediaDiagnostics) return true;',
  '    window.__musicMasterLessonMediaDiagnostics = true;',
  "    var eventNames = ['loadstart','loadedmetadata','canplay','play','playing','timeupdate','pause','waiting','stalled','suspend','emptied','error'];",
  '    var lastProgressSent = new WeakMap();',
  '    function sendMediaState(element, eventName) {',
  "      if (eventName === 'timeupdate') {",
  "        var now = Date.now();",
  "        var last = lastProgressSent.get(element) || 0;",
  "        if (now - last < 1000) return;",
  "        lastProgressSent.set(element, now);",
  '      }',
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
  '        currentTime: Number.isFinite(element.currentTime) && element.currentTime >= 0 ? Math.min(86400, element.currentTime) : 0,',
  '        duration: Number.isFinite(element.duration) && element.duration > 0 ? Math.min(86400, element.duration) : 0,',
  '        sourceOrigin: sourceOrigin',
  '      };',
  '      if (window.ReactNativeWebView && typeof window.ReactNativeWebView.postMessage === "function") {',
  '        window.ReactNativeWebView.postMessage(JSON.stringify(payload));',
  '      }',
  '    }',
  '    function sendPageState(eventName) {',
  '      var payload = {',
  "        kind: 'lesson-media', event: eventName, media: 'page',",
  '        readyState: 0, networkState: 0, errorCode: 0,',
  '        currentTime: 0, duration: 0,',
  "        sourceOrigin: window.location.origin || ''",
  '      };',
  '      if (window.ReactNativeWebView && typeof window.ReactNativeWebView.postMessage === "function") {',
  '        window.ReactNativeWebView.postMessage(JSON.stringify(payload));',
  '      }',
  '    }',
  '    function findMedia(node) {',
  '      if (!node || node.nodeType !== 1) return null;',
  "      var tag = String(node.tagName || '').toLowerCase();",
  "      if (tag === 'audio' || tag === 'video') return node;",
  "      return typeof node.querySelector === 'function' ? node.querySelector('audio,video') : null;",
  '    }',
  '    eventNames.forEach(function (eventName) {',
  '      document.addEventListener(eventName, function (event) {',
  '        var element = event.target;',
  "        var tag = element && String(element.tagName || '').toLowerCase();",
  "        if (tag === 'audio' || tag === 'video') sendMediaState(element, eventName);",
  '      }, true);',
  '    });',
  "    var seenMedia = new WeakSet();",
  "    function reportMedia(element) {",
  "      if (!element || seenMedia.has(element)) return;",
  "      var tag = String(element.tagName || '').toLowerCase();",
  "      if (tag !== 'audio' && tag !== 'video') return;",
  "      seenMedia.add(element);",
  "      sendMediaState(element, element.readyState > 0 ? 'loadedmetadata' : 'loadstart');",
  "      if (element.error) sendMediaState(element, 'error');",
  "    }",
  "    function scanAddedNode(node) {",
  "      if (!node || node.nodeType !== 1) return;",
  "      var tag = String(node.tagName || '').toLowerCase();",
  "      if (tag === 'audio' || tag === 'video') reportMedia(node);",
  "      if (typeof node.querySelectorAll === 'function') {",
  "        var nested = node.querySelectorAll('audio,video');",
  "        for (var i = 0; i < nested.length; i++) reportMedia(nested[i]);",
  "      }",
  "    }",
  "    var existingMedia = document.querySelectorAll('audio,video');",
  "    for (var existingIndex = 0; existingIndex < existingMedia.length; existingIndex++) {",
  "      reportMedia(existingMedia[existingIndex]);",
  "    }",
  "    var pageDiagnosticSent = false;",
  "    var observer = null;",
  "    if (typeof MutationObserver === 'function' && document.documentElement) {",
  "      observer = new MutationObserver(function (mutations) {",
  "        for (var i = 0; i < mutations.length; i++) {",
  "          var nodes = mutations[i].addedNodes;",
  "          for (var j = 0; j < nodes.length; j++) scanAddedNode(nodes[j]);",
  "        }",
  "      });",
  "      // Keep observing for playlist changes and players mounted after SPA navigation.",
  "      observer.observe(document.documentElement, { childList: true, subtree: true });",
  "    }",
  "    if (existingMedia.length === 0) {",
  "      window.setTimeout(function () {",
  "        if (document.querySelector('audio,video') || pageDiagnosticSent) return;",
  "        pageDiagnosticSent = true;",
  "        sendPageState(document.querySelector('iframe') ? 'iframe-only' : 'no-media');",
  "      }, 5000);",
  "    }",
  '  } catch (_) {}',
  '  return true;',
  '})();',
  'true;',
].join('\n');
