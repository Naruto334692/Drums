import {
  AUDIO_PLAYBACK_ERROR_DETAIL_LIMIT,
  configureAudibleOutput,
  describeAudioPlaybackFailure,
  shouldTreatPlaybackStopAsInterruption,
} from '../src/music/audioOutput';

function check(name: string, value: boolean): void {
  console.log(`\u001b[0m${value ? 'OK   ' : 'FAIL '}${name}`);
  if (!value) throw new Error(name);
}

function output(muted = true, volume = 0): { muted: boolean; volume: number } {
  return { muted, volume };
}

const defaults = output();
configureAudibleOutput(defaults);
check('default output is explicitly unmuted at full player volume', !defaults.muted && defaults.volume === 1);

const savedHalf = output();
configureAudibleOutput(savedHalf, 0.5);
check('user-selected lesson volume is preserved', !savedHalf.muted && savedHalf.volume === 0.5);

const legacyMuted = output();
configureAudibleOutput(legacyMuted, 0);
check('legacy zero-volume setting migrates to audible 25 percent', !legacyMuted.muted && legacyMuted.volume === 0.25);

const invalid = output();
configureAudibleOutput(invalid, Number.NaN);
check('invalid volume receives the safe 80 percent fallback', !invalid.muted && invalid.volume === 0.8);

const tooLoud = output();
configureAudibleOutput(tooLoud, 2);
check('volume is capped at 100 percent', !tooLoud.muted && tooLoud.volume === 1);

const tooQuiet = output();
configureAudibleOutput(tooQuiet, -1);
check('volume cannot fall below the audible 25 percent minimum', !tooQuiet.muted && tooQuiet.volume === 0.25);


check('a pause before first playback is not classified as an interruption',
  !shouldTreatPlaybackStopAsInterruption({ playing: false, isBuffering: false }, false));
check('a normal playing status is never classified as an interruption',
  !shouldTreatPlaybackStopAsInterruption({ playing: true, isBuffering: false }, true));
check('temporary native buffering does not stop a lesson or show an interruption error',
  !shouldTreatPlaybackStopAsInterruption({ playing: false, isBuffering: true }, true));
check('a genuine pause after audio was playing is treated as an interruption',
  shouldTreatPlaybackStopAsInterruption({ playing: false, isBuffering: false }, true));
check('a native playback error is handled by its error path, not mislabeled as focus interruption',
  !shouldTreatPlaybackStopAsInterruption({ playing: false, isBuffering: false, error: 'decoder error' }, true));
check('iOS media-services reset is allowed to recover instead of stopping the player',
  !shouldTreatPlaybackStopAsInterruption({ playing: false, isBuffering: false, mediaServicesDidReset: true }, true));

console.log('All shared audio output checks passed.');

const nativeError = describeAudioPlaybackFailure('загрузка WAV', new Error('Файл недоступен'));
check('playback errors identify the failing startup stage', nativeError.includes('загрузка WAV') && nativeError.includes('Файл недоступен'));
const stringError = describeAudioPlaybackFailure('аудиосессия', 'Фокус аудио занят');
check('playback errors support native string failures', stringError.includes('аудиосессия') && stringError.includes('Фокус аудио занят'));
const emptyError = describeAudioPlaybackFailure('', '');
check('empty stage and error details receive safe Russian fallbacks', emptyError.includes('неизвестный этап') && emptyError.includes('нет дополнительной информации'));
const longError = describeAudioPlaybackFailure('запуск', new Error('x'.repeat(800)));
check('playback error detail keeps the expanded diagnostic window', longError.includes('x'.repeat(AUDIO_PLAYBACK_ERROR_DETAIL_LIMIT)));
check('playback error detail remains bounded for the lesson screen', longError.length < AUDIO_PLAYBACK_ERROR_DETAIL_LIMIT + 120);

const stereoCause = 'стерео: decoder rejected two-channel source; '.repeat(3);
const monoCause = 'моно: native player initialization failed; '.repeat(3);
const retryError = new Error(
  'Стерео WAV не запустился (' + stereoCause + '); резервный моно WAV тоже не запустился (' + monoCause + ').',
);
const retryDiagnostic = describeAudioPlaybackFailure('создание резервного моно аудиоплеера', retryError);
check('failed stereo and mono retry causes both remain visible', retryDiagnostic.includes(stereoCause.trim()) && retryDiagnostic.includes(monoCause.trim()));
check('native failure stage remains visible with retry details', retryDiagnostic.includes('создание резервного моно аудиоплеера'));
