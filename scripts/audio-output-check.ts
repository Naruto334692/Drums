import { configureAudibleOutput } from '../src/music/audioOutput';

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

console.log('All shared audio output checks passed.');
