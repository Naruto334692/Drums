import fs from 'node:fs';
import {
  describeLessonMediaDiagnostic,
  LESSON_MEDIA_DIAGNOSTICS_SCRIPT,
  LESSON_MEDIA_PAUSE_SCRIPT,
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
  readyState: 4, networkState: 1, errorCode: 0,
  sourceOrigin: 'https://cdn.example.test/path/file.mp3?token=hidden',
}));
check('accepts a valid audio playback event', !!playing && playing.event === 'playing');
check('normalizes media URL to its origin only', !!playing && playing.sourceOrigin === 'https://cdn.example.test');
check('formats successful playback status in Russian',
  !!playing && describeLessonMediaDiagnostic(playing).includes('воспроизведение началось'));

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

check('rejects malformed JSON', parseLessonMediaDiagnostic('{broken') === null);
check('rejects messages from unrelated page scripts',
  parseLessonMediaDiagnostic(JSON.stringify({ kind: 'arbitrary', event: 'playing' })) === null);
check('rejects unknown event names', parseLessonMediaDiagnostic(JSON.stringify({
  kind: 'lesson-media', event: 'timeupdate', media: 'audio',
  readyState: 4, networkState: 1, errorCode: 0,
})) === null);
check('rejects out-of-range media state values', parseLessonMediaDiagnostic(JSON.stringify({
  kind: 'lesson-media', event: 'error', media: 'audio',
  readyState: 8, networkState: 1, errorCode: 3,
})) === null);
check('rejects oversized page messages', parseLessonMediaDiagnostic('x'.repeat(1201)) === null);
check('injected script listens for media events in capture phase',
  LESSON_MEDIA_DIAGNOSTICS_SCRIPT.includes('document.addEventListener(eventName') &&
  LESSON_MEDIA_DIAGNOSTICS_SCRIPT.includes('}, true);'));
check('injected script sends structured media diagnostics',
  LESSON_MEDIA_DIAGNOSTICS_SCRIPT.includes('window.ReactNativeWebView.postMessage') &&
  LESSON_MEDIA_DIAGNOSTICS_SCRIPT.includes('sourceOrigin'));
check('pause script stops both audio and video elements on screen blur',
  LESSON_MEDIA_PAUSE_SCRIPT.includes("querySelectorAll('audio,video')") &&
  LESSON_MEDIA_PAUSE_SCRIPT.includes('element.pause()') &&
  !LESSON_MEDIA_PAUSE_SCRIPT.includes('\\n'));
check('WebView lesson screen switches to shared audio mode on focus',
  lessonResourceSource.includes("ensureAudioMode('mixWithOthers')") &&
  lessonResourceSource.includes('useFocusEffect('));
check('WebView lesson screen pauses page media when navigation focus is lost',
  lessonResourceSource.includes('webViewRef.current?.injectJavaScript(LESSON_MEDIA_PAUSE_SCRIPT)') &&
  lessonResourceSource.includes('ref={webViewRef}'));

console.log(failures === 0
  ? 'All lesson WebView media diagnostics checks passed.'
  : 'Lesson WebView media diagnostics failed: ' + failures);
if (failures > 0) process.exitCode = 1;
