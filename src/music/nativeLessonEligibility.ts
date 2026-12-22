/**
 * Conservative eligibility gate for the first native guitar-lesson rollout.
 *
 * This is intentionally separate from playback startup. Callers must still
 * prepare Oboe, verify the actual device sample rate, and fall back to WAV
 * unless every startup/lifecycle check succeeds. The feature flag is opt-in.
 */
import type { Score } from './core';
import { createNativeLessonPluckPlan } from './nativeLessonPlan';

export const NATIVE_GUITAR_LESSON_FEATURE_FLAG =
  'EXPO_PUBLIC_ENABLE_NATIVE_LESSON_GUITAR';

export function isNativeGuitarLessonFeatureEnabled(value: unknown): boolean {
  return value === 'true';
}

export interface NativeLessonEligibilityInput {
  platform: string;
  enabled: boolean;
  score: Score;
  bpm: number;
  metronome: boolean;
  loopStartIndex: number | null;
  loopEndIndex: number | null;
}

/**
 * The first rollout supports only Android, plain monophonic acoustic guitar,
 * a disabled metronome, and no A–B range. Chords, overlaps, expressive
 * techniques, unsupported meters, and other scores remain on the WAV player.
 *
 * The 48 kHz planning probe matches the requested initial Oboe stream rate.
 * The playback caller must compare the actual opened stream rate before use.
 */
export function isNativeGuitarLessonEligible(
  input: NativeLessonEligibilityInput,
): boolean {
  if (
    input.platform !== 'android' ||
    input.enabled !== true ||
    input.metronome !== false ||
    input.loopStartIndex !== null ||
    input.loopEndIndex !== null
  ) return false;

  return createNativeLessonPluckPlan(
    input.score,
    input.bpm,
    48000,
    0,
    1,
  ) !== null;
}
