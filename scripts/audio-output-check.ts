import { configureAudibleOutput, shouldTreatPlaybackStopAsInterruption } from '../src/music/audioOutput';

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

import { describeAudioPlaybackFailure } from '../src/music/audioOutput';

const nativeError = describeAudioPlaybackFailure('загрузка WAV', new Error('Файл недоступен'));
check('playback errors identify the failing startup stage', nativeError.includes('загрузка WAV') && nativeError.includes('Файл недоступен'));
const stringError = describeAudioPlaybackFailure('аудиосессия', 'Фокус аудио занят');
check('playback errors support native string failures', stringError.includes('аудиосессия') && stringError.includes('Фокус аудио занят'));
const emptyError = describeAudioPlaybackFailure('', '');
check('empty stage and error details receive safe Russian fallbacks', emptyError.includes('неизвестный этап') && emptyError.includes('нет дополнительной информации'));
const longError = describeAudioPlaybackFailure('запуск', new Error('x'.repeat(250)));
check('playback error detail is bounded for the lesson screen', longError.length < 280);
