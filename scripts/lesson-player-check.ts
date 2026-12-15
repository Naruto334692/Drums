import {
  clampLessonSpeed,
  clampLessonVolume,
  configureLessonPlaybackRate,
  getLessonLoopRange,
  DEFAULT_LESSON_SETTINGS,
  LESSON_SPEEDS,
  LESSON_VOLUMES,
  normalizeLessonSettings,
  parseLessonSettings,
} from '../src/music/playback';

for (const value of [-1, 0, 0.25, 0.5, 1, 1.5, 2]) {
  const actual = clampLessonVolume(value);
  if (actual < 0 || actual > 1) throw new Error(`Volume out of range: ${value} -> ${actual}`);
}
if (clampLessonVolume(Number.NaN) !== 0.8) throw new Error('NaN volume fallback is not safe');
if (clampLessonVolume(0) !== 0.25 || clampLessonVolume(-1) !== 0.25) throw new Error('Legacy muted lesson volume must migrate to the audible 25% minimum');
if (clampLessonVolume(Number.POSITIVE_INFINITY) !== 0.8) throw new Error('Infinite volume fallback is not safe');
if (clampLessonSpeed(0.1) !== 0.5 || clampLessonSpeed(2) !== 1.5) throw new Error('Speed clamp failed');
if (clampLessonSpeed(Number.NaN) !== 1) throw new Error('NaN speed fallback is not normal speed');
let configuredRate = 0;
let pitchCorrectionEnabled = false;
let legacyPlaybackRateSetterUsed = false;
const fakePlayer = {
  set shouldCorrectPitch(value: boolean) { pitchCorrectionEnabled = value; },
  setPlaybackRate(rate: number) { configuredRate = rate; },
  set playbackRate(_value: number) {
    legacyPlaybackRateSetterUsed = true;
    throw new Error('Legacy playbackRate setter must not be used');
  },
};
configureLessonPlaybackRate(fakePlayer, 1.25);
if (!pitchCorrectionEnabled || configuredRate !== 1.25 || legacyPlaybackRateSetterUsed) {
  throw new Error('Lesson playback speed must use setPlaybackRate(rate) and enable pitch correction');
}
configureLessonPlaybackRate(fakePlayer, Number.NaN);
if (configuredRate !== 1) throw new Error('Invalid playback speed must fall back to normal speed');
configureLessonPlaybackRate(fakePlayer, 2);
if (configuredRate !== 1.5) throw new Error('Playback speed must be clamped to 1.5x');
console.log('OK lesson playback rate uses setPlaybackRate() instead of the SDK 58 read-only property');
if (LESSON_SPEEDS.some((x) => x < 0.5 || x > 1.5) || !LESSON_SPEEDS.includes(1)) throw new Error('Invalid speed presets');
if (LESSON_VOLUMES.some((x) => x < 0 || x > 1) || !LESSON_VOLUMES.includes(1)) throw new Error('Invalid volume presets');

const defaultSettings = parseLessonSettings(null);
if (defaultSettings.volume !== 0.8 || defaultSettings.speed !== 1) throw new Error('Default lesson settings changed');
const legacyMuted = parseLessonSettings(JSON.stringify({ volume: 0, speed: 1 }));
if (legacyMuted.volume !== 0.25) throw new Error('Legacy saved 0% volume must be migrated to 25% so instrument lessons remain audible');
const restored = parseLessonSettings(JSON.stringify({ volume: 0.5, speed: 1.25 }));
if (restored.volume !== 0.5 || restored.speed !== 1.25) throw new Error('Saved lesson settings were not restored');
const clamped = parseLessonSettings(JSON.stringify({ volume: 3, speed: 0.1 }));
if (clamped.volume !== 1 || clamped.speed !== 0.5) throw new Error('Persisted values were not clamped');
const partial = normalizeLessonSettings({ volume: 0.25 });
if (partial.volume !== 0.25 || partial.speed !== DEFAULT_LESSON_SETTINGS.speed) throw new Error('Partial settings fallback failed');
const corrupted = parseLessonSettings('{broken-json');
if (corrupted.volume !== 0.8 || corrupted.speed !== 1) throw new Error('Corrupt settings must fall back safely');
const wrongShape = parseLessonSettings(JSON.stringify([1, 2]));
if (wrongShape.volume !== 0.8 || wrongShape.speed !== 1) throw new Error('Invalid settings shape must fall back safely');

console.log('OK lesson playback controls and persistence: bounds, presets, restore and corrupt-data fallback');


const range = getLessonLoopRange([0, 0.5, 1, 1.5], 1, 2, 2);
if (!range || range.startSec !== 0.5 || range.endSec !== 1.5) throw new Error('A–B range must end at the onset after B');
const finalNote = getLessonLoopRange([0, 0.5, 1, 1.5], 3, 3, 2);
if (!finalNote || finalNote.startSec !== 1.5 || finalNote.endSec !== 2) throw new Error('Final note range must end at the loop boundary');
const singleNote = getLessonLoopRange([0, 0.5, 1], 1, 1, 2);
if (!singleNote || singleNote.startSec !== 0.5 || singleNote.endSec !== 1) throw new Error('Single-position loop failed');
if (getLessonLoopRange([0, 0.5], 1, 0, 2) !== null) throw new Error('Reversed A–B range must be rejected');
if (getLessonLoopRange([0, 0.5], -1, 1, 2) !== null) throw new Error('Negative A position must be rejected');
if (getLessonLoopRange([0, 0.5], 0, 2, 2) !== null) throw new Error('B outside score must be rejected');
if (getLessonLoopRange([0, Number.NaN], 0, 1, 2) !== null) throw new Error('Invalid onset must be rejected');
console.log('OK lesson A–B repeat: boundaries, single-position range and invalid selections');

if (getLessonLoopRange([0, Number.NaN], 0, 1, 2) !== null) throw new Error('Invalid B onset must be rejected');
if (getLessonLoopRange([0.5, 0.4, 1], 0, 1, 2) !== null) throw new Error('Unsorted A–B timeline must be rejected');
if (getLessonLoopRange([0, 0.5, Number.POSITIVE_INFINITY], 0, 1, 2) !== null) throw new Error('Invalid next onset must be rejected');
console.log('OK lesson A–B repeat rejects malformed and unsorted onset timelines');
