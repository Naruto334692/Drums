import { clampLessonSpeed, clampLessonVolume, LESSON_SPEEDS, LESSON_VOLUMES } from '../src/music/playback';

for (const value of [-1, 0, 0.25, 0.5, 1, 1.5, 2]) {
  const actual = clampLessonVolume(value);
  if (actual < 0 || actual > 1) throw new Error(`Volume out of range: ${value} -> ${actual}`);
}
if (clampLessonVolume(Number.NaN) !== 0.8) throw new Error('NaN volume fallback is not safe');
if (clampLessonVolume(Number.POSITIVE_INFINITY) !== 0.8) throw new Error('Infinite volume fallback is not safe');
if (clampLessonSpeed(0.1) !== 0.5 || clampLessonSpeed(2) !== 1.5) throw new Error('Speed clamp failed');
if (clampLessonSpeed(Number.NaN) !== 1) throw new Error('NaN speed fallback is not normal speed');
if (LESSON_SPEEDS.some((x) => x < 0.5 || x > 1.5) || !LESSON_SPEEDS.includes(1)) throw new Error('Invalid speed presets');
if (LESSON_VOLUMES.some((x) => x < 0 || x > 1) || !LESSON_VOLUMES.includes(1)) throw new Error('Invalid volume presets');
console.log('OK lesson playback controls: volume bounds, speed bounds and presets');
