import fs from 'node:fs';
import {
  describeLessonMediaDiagnostic,
  LESSON_MEDIA_DIAGNOSTICS_SCRIPT,
  parseLessonMediaDiagnostic,
} from '../src/lib/webMediaDiagnostics';

const lessonResourceSource = fs.readFileSync('src/app/lesson-resource.tsx', 'utf8');

let failures = 0;
function check(name: string, value: boolean): void {
  console.log((value ? 'OK   ' : 'FAIL ') + name);
  if (!value) failures += 1;
}
const playing = parseLessonMediaDiagnostic(JSON.stringify({
  kind: 'lesson-media', event: 'playing', media: 'audio',
  readyState: 4, networkState: 1, errorCode: 0, currentTime: 0, duration: 0,
  sourceOrigin: 'https://cdn.example.test/path/file.mp3?token=hidden',
}));
check('accepts a valid audio playback event', !!playing && playing.event === 'playing');
check('normalizes media URL to its origin only', !!playing && playing.sourceOrigin === 'https://cdn.example.test');
check('formats successful playback status in Russian',
  !!playing && describeLessonMediaDiagnostic(playing).includes('воспроизведение началось'));

const progress = parseLessonMediaDiagnostic(JSON.stringify({
  kind: 'lesson-media', event: 'timeupdate', media: 'audio',
  readyState: 4, networkState: 1, errorCode: 0,
  currentTime: 65.8, duration: 125.1, sourceOrigin: 'https://cdn.example.test',
}));
check('accepts a bounded HTML5 playback-progress event',
  !!progress && progress.event === 'timeupdate' && progress.currentTime === 65.8 && progress.duration === 125.1);
check('formats HTML5 playback position as mm:ss',
  !!progress && describeLessonMediaDiagnostic(progress).includes('01:05 / 02:05'));
const invalidTimes = parseLessonMediaDiagnostic(JSON.stringify({
  kind: 'lesson-media', event: 'timeupdate', media: 'video',
  readyState: 4, networkState: 1, errorCode: 0,
  currentTime: Number.POSITIVE_INFINITY, duration: -1,
}));
check('invalid playback times are clamped to safe zero values',
  !!invalidTimes && invalidTimes.currentTime === 0 && invalidTimes.duration === 0);

const decodeError = parseLessonMediaDiagnostic(JSON.stringify({
  kind: 'lesson-media', event: 'error', media: 'video',
  readyState: 0, networkState: 3, errorCode: 3, sourceOrigin: '',
}));
check('explains media decoder errors', !!decodeError &&
  describeLessonMediaDiagnostic(decodeError).includes('декодировать файл'));

const unsupported = parseLessonMediaDiagnostic(JSON.stringify({
  kind: 'lesson-media', event: 'error', media: 'audio',
  readyState: 0, networkState: 3, errorCode: 4, sourceOrigin: '',
}));
check('explains unsupported media formats', !!unsupported &&
  describeLessonMediaDiagnostic(unsupported).includes('не поддерживается'));

const waiting = parseLessonMediaDiagnostic(JSON.stringify({
  kind: 'lesson-media', event: 'waiting', media: 'audio',
  readyState: 2, networkState: 2, errorCode: 0, sourceOrigin: '',
}));
check('explains buffering or stalled media', !!waiting &&
  describeLessonMediaDiagnostic(waiting).includes('ожидание данных'));

const noMedia = parseLessonMediaDiagnostic(JSON.stringify({
  kind: 'lesson-media', event: 'no-media', media: 'page',
  readyState: 0, networkState: 0, errorCode: 0,
  currentTime: 0, duration: 0, sourceOrigin: 'https://lessons.example.test',
}));
check('accepts a page diagnostic when no HTML5 media player appears',
  !!noMedia && noMedia.media === 'page' && noMedia.event === 'no-media');
check('explains pages without an accessible media player',
  !!noMedia && describeLessonMediaDiagnostic(noMedia).includes('не найден HTML5-аудио/видеоплеер'));

const iframeOnly = parseLessonMediaDiagnostic(JSON.stringify({
  kind: 'lesson-media', event: 'iframe-only', media: 'page',
  readyState: 0, networkState: 0, errorCode: 0,
  currentTime: 0, duration: 0, sourceOrigin: 'https://lessons.example.test',
}));
check('identifies lessons hosted in an iframe',
  !!iframeOnly && describeLessonMediaDiagnostic(iframeOnly).includes('встроенное окно (iframe)'));
check('rejects page-only events incorrectly labelled as audio',
  parseLessonMediaDiagnostic(JSON.stringify({
    kind: 'lesson-media', event: 'iframe-only', media: 'audio',
    readyState: 0, networkState: 0, errorCode: 0,
  })) === null);

check('rejects malformed JSON', parseLessonMediaDiagnostic('{broken') === null);
check('rejects messages from unrelated page scripts',
  parseLessonMediaDiagnostic(JSON.stringify({ kind: 'arbitrary', event: 'playing' })) === null);
const unknownEvent = (event: string) => parseLessonMediaDiagnostic(JSON.stringify({
  kind: 'lesson-media', event, media: 'audio',
  readyState: 4, networkState: 1, errorCode: 0,
  currentTime: 0, duration: 10, sourceOrigin: 'https://cdn.example.test',
}));
check('rejects unknown event names with otherwise valid media state',
  unknownEvent('ended') === null && unknownEvent('made-up-event') === null);
check('rejects out-of-range media state values', parseLessonMediaDiagnostic(JSON.stringify({
  kind: 'lesson-media', event: 'error', media: 'audio',
  readyState: 8, networkState: 1, errorCode: 3,
})) === null);
check('rejects oversized page messages', parseLessonMediaDiagnostic('x'.repeat(1201)) === null);
check('injected script listens for media events in capture phase',
  LESSON_MEDIA_DIAGNOSTICS_SCRIPT.includes('document.addEventListener(eventName') &&
  LESSON_MEDIA_DIAGNOSTICS_SCRIPT.includes('}, true);'));
check('injected script throttles progress telemetry to one update per second',
  LESSON_MEDIA_DIAGNOSTICS_SCRIPT.includes("eventName === 'timeupdate'") &&
  LESSON_MEDIA_DIAGNOSTICS_SCRIPT.includes('now - last < 1000'));
check('injected script reports media timeline and duration',
  LESSON_MEDIA_DIAGNOSTICS_SCRIPT.includes('currentTime:') &&
  LESSON_MEDIA_DIAGNOSTICS_SCRIPT.includes('duration:'));
check('injected script sends structured media diagnostics',
  LESSON_MEDIA_DIAGNOSTICS_SCRIPT.includes('window.ReactNativeWebView.postMessage') &&
  LESSON_MEDIA_DIAGNOSTICS_SCRIPT.includes('sourceOrigin'));
check('injected script watches for late-created media elements',
  LESSON_MEDIA_DIAGNOSTICS_SCRIPT.includes('new MutationObserver') &&
  LESSON_MEDIA_DIAGNOSTICS_SCRIPT.includes('function scanAddedNode') &&
  LESSON_MEDIA_DIAGNOSTICS_SCRIPT.includes('function reportMedia'));
const timeoutBlock = LESSON_MEDIA_DIAGNOSTICS_SCRIPT.split('window.setTimeout(function () {')[1]?.split('}, 5000);')[0] ?? '';
check('initial no-media timeout does not disable observation of late players',
  timeoutBlock.includes('sendPageState(') && !timeoutBlock.includes('observer.disconnect'));
let injectedScriptParses = true;
try { new Function(LESSON_MEDIA_DIAGNOSTICS_SCRIPT); } catch { injectedScriptParses = false; }
check('injected WebView diagnostics script is valid JavaScript', injectedScriptParses);
check('observer remains active for replacement players and playlist changes',
  LESSON_MEDIA_DIAGNOSTICS_SCRIPT.includes('observer.observe(document.documentElement') &&
  LESSON_MEDIA_DIAGNOSTICS_SCRIPT.includes('Keep observing for playlist changes') &&
  !LESSON_MEDIA_DIAGNOSTICS_SCRIPT.includes('observer.disconnect'));
check('injected script distinguishes iframe-only pages from pages without media',
  LESSON_MEDIA_DIAGNOSTICS_SCRIPT.includes("document.querySelector('iframe') ? 'iframe-only' : 'no-media'"));
check('WebView lesson screen switches to shared audio mode on focus',
  lessonResourceSource.includes("ensureAudioMode('mixWithOthers')") &&
  lessonResourceSource.includes('useFocusEffect('));
check('WebView lesson screen unmounts its native media surface on navigation blur',
  lessonResourceSource.includes('setWebViewFocused(false)') &&
  lessonResourceSource.includes('{webViewFocused ? <WebView') &&
  lessonResourceSource.includes('setWebViewFocused(true)'));

console.log(failures === 0
  ? 'All lesson WebView media diagnostics checks passed.'
  : 'Lesson WebView media diagnostics failed: ' + failures);
if (failures > 0) process.exitCode = 1;
