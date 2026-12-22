import { toNote, type Score } from '../src/music/core';
import {
  isNativeGuitarLessonEligible,
  isNativeGuitarLessonFeatureEnabled,
} from '../src/music/nativeLessonEligibility';

let failures = 0;
function check(name: string, value: boolean): void {
  console.log((value ? 'OK   ' : 'FAIL ') + name);
  if (!value) failures += 1;
}

const c4 = toNote({ l: 0, a: 0, o: 4 });
const a4 = toNote({ l: 5, a: 0, o: 4 });
const basicScore: Score = {
  inst: 'gt',
  beats: 4,
  bars: 1,
  key: { sharps: 0, minor: false, label: 'До мажор' },
  evs: [
    { t: 0, d: 12, n: [c4] },
    { t: 12, d: 12, n: [a4] },
  ],
};

const base = {
  platform: 'android',
  enabled: true,
  score: basicScore,
  bpm: 120,
  metronome: false,
  loopStartIndex: null as number | null,
  loopEndIndex: null as number | null,
};

check('feature flag is opt-in and defaults off', !isNativeGuitarLessonFeatureEnabled(undefined));
check('only the exact true string enables the feature flag',
  isNativeGuitarLessonFeatureEnabled('true') &&
  !isNativeGuitarLessonFeatureEnabled('1') &&
  !isNativeGuitarLessonFeatureEnabled('TRUE') &&
  !isNativeGuitarLessonFeatureEnabled('false'));
check('accepts a supported Android monophonic guitar lesson',
  isNativeGuitarLessonEligible(base));
check('rejects native guitar playback when the feature flag is off',
  !isNativeGuitarLessonEligible({ ...base, enabled: false }));
check('rejects iOS until a native AudioUnit implementation exists',
  !isNativeGuitarLessonEligible({ ...base, platform: 'ios' }));
check('rejects web playback',
  !isNativeGuitarLessonEligible({ ...base, platform: 'web' }));
check('rejects lessons with the metronome enabled',
  !isNativeGuitarLessonEligible({ ...base, metronome: true }));
check('rejects a selected A position',
  !isNativeGuitarLessonEligible({ ...base, loopStartIndex: 0 }));
check('rejects a selected B position',
  !isNativeGuitarLessonEligible({ ...base, loopEndIndex: 1 }));
check('rejects A–B repeat when both boundaries are selected',
  !isNativeGuitarLessonEligible({ ...base, loopStartIndex: 0, loopEndIndex: 1 }));
check('rejects non-guitar instruments',
  !isNativeGuitarLessonEligible({
    ...base,
    score: { ...basicScore, inst: 'sy' },
  }));
check('rejects chords',
  !isNativeGuitarLessonEligible({
    ...base,
    score: {
      ...basicScore,
      evs: [{ t: 0, d: 12, n: [c4, a4] }],
    },
  }));
check('rejects overlapping notes',
  !isNativeGuitarLessonEligible({
    ...base,
    score: {
      ...basicScore,
      evs: [
        { t: 0, d: 12, n: [c4] },
        { t: 6, d: 6, n: [a4] },
      ],
    },
  }));
check('rejects swing scores',
  !isNativeGuitarLessonEligible({
    ...base,
    score: { ...basicScore, swing: true },
  }));
check('rejects expressive guitar techniques',
  !isNativeGuitarLessonEligible({
    ...base,
    score: {
      ...basicScore,
      evs: [{ t: 0, d: 12, n: [c4], bend: 1 }],
    },
  }));
check('rejects tempos outside the planner range',
  !isNativeGuitarLessonEligible({ ...base, bpm: 20 }));

console.log(failures === 0
  ? 'All native guitar lesson eligibility checks passed.'
  : 'Native guitar lesson eligibility checks failed: ' + failures);
if (failures > 0) process.exitCode = 1;
