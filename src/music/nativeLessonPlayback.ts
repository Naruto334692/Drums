/**
 * Conservative native guitar lesson startup adapter.
 *
 * It deliberately does not own WAV playback or change usePiecePlayer. A false
 * result means the caller must keep/use the existing WAV path. On any failure
 * after Oboe preparation, native output is stopped before returning.
 */
import type { NativePluckCommand, NativePluckRelease } from '../lib/nativeAudioValidation';
import type { Score } from './core';
import {
  createNativeLessonLoopSession,
  type NativeLessonLoopSession,
  type NativeLessonLoopTimer,
  type NativeLessonLoopSessionState,
  type NativeLessonLoopSessionFailure,
} from './nativeLessonLoopSession';
import type { NativeLessonLoopPumpResult } from './nativeLessonLoop';
import { isNativeGuitarLessonEligible } from './nativeLessonEligibility';
import { createNativeLessonPluckPlan, type NativeLessonPluckPlan } from './nativeLessonPlan';

export const NATIVE_LESSON_REQUESTED_SAMPLE_RATE_HZ = 48000;
export const NATIVE_LESSON_REQUESTED_BUFFER_FRAMES = 256;
export const NATIVE_LESSON_REFILL_INTERVAL_MS = 12;

export interface NativeLessonAudioStatus {
  available: boolean;
  running: boolean;
  sampleRateHz: number;
  bufferFrames: number;
  currentFrame: number;
}

export interface NativeLessonAudioPort {
  prepare(config: { sampleRateHz: number; bufferFrames: number }): boolean;
  getStatus(): NativeLessonAudioStatus;
  canSchedulePlucks(count: number): boolean;
  schedulePluck(command: NativePluckCommand): boolean;
  schedulePluckRelease(command: NativePluckRelease): boolean;
  stop(): void;
}

export interface NativeLessonPlaybackOptions {
  platform: string;
  enabled: boolean;
  score: Score;
  bpm: number;
  metronome: boolean;
  loopStartIndex: number | null;
  loopEndIndex: number | null;
  audio: NativeLessonAudioPort;
  timer?: NativeLessonLoopTimer;
  onStateChange?: (
    state: NativeLessonLoopSessionState,
    failure: NativeLessonLoopSessionFailure | null,
  ) => void;
  onPump?: (result: NativeLessonLoopPumpResult) => void;
}

export type NativeLessonPlaybackFailure =
  | 'ineligible'
  | 'status-read-failed'
  | 'audio-unavailable'
  | 'audio-busy'
  | 'prepare-failed'
  | 'stream-not-ready'
  | 'sample-rate-unsupported'
  | 'frame-clock-invalid'
  | 'plan-invalid'
  | 'session-failed';

export type NativeLessonPlaybackStartResult =
  | {
      ok: true;
      plan: NativeLessonPluckPlan;
      session: NativeLessonLoopSession;
      stop: () => void;
    }
  | {
      ok: false;
      reason: NativeLessonPlaybackFailure;
      sessionFailure?: NativeLessonLoopSessionFailure | null;
    };

function stopSafely(audio: NativeLessonAudioPort): void {
  try {
    audio.stop();
  } catch {
    // Cleanup must not mask the original startup failure.
  }
}

function validFrame(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 0;
}

/**
 * Starts native playback only for the explicitly enabled first-rollout subset.
 * The current player remains the caller's fallback; this function never starts
 * WAV itself. Oboe is stopped before returning every post-prepare failure.
 */
export function startNativeGuitarLessonPlayback(
  options: NativeLessonPlaybackOptions,
): NativeLessonPlaybackStartResult {
  if (!isNativeGuitarLessonEligible({
    platform: options.platform,
    enabled: options.enabled,
    score: options.score,
    bpm: options.bpm,
    metronome: options.metronome,
    loopStartIndex: options.loopStartIndex,
    loopEndIndex: options.loopEndIndex,
  })) return { ok: false, reason: 'ineligible' };

  let before: NativeLessonAudioStatus;
  try {
    before = options.audio.getStatus();
  } catch {
    return { ok: false, reason: 'status-read-failed' };
  }

  if (!before.available) return { ok: false, reason: 'audio-unavailable' };
  // Do not call prepare() over a running synth/keyboard or another lesson.
  if (before.running) return { ok: false, reason: 'audio-busy' };

  let prepared = false;
  try {
    prepared = options.audio.prepare({
      sampleRateHz: NATIVE_LESSON_REQUESTED_SAMPLE_RATE_HZ,
      bufferFrames: NATIVE_LESSON_REQUESTED_BUFFER_FRAMES,
    });
  } catch {
    stopSafely(options.audio);
    return { ok: false, reason: 'prepare-failed' };
  }
  if (!prepared) {
    stopSafely(options.audio);
    return { ok: false, reason: 'prepare-failed' };
  }

  let status: NativeLessonAudioStatus;
  try {
    status = options.audio.getStatus();
  } catch {
    stopSafely(options.audio);
    return { ok: false, reason: 'status-read-failed' };
  }

  if (!status.available || !status.running ||
      !Number.isSafeInteger(status.bufferFrames) || status.bufferFrames < 1) {
    stopSafely(options.audio);
    return { ok: false, reason: 'stream-not-ready' };
  }
  // Oboe may negotiate 44.1 kHz or another supported device rate even when
  // 48 kHz was requested. Plan notes from the actual rate rather than rejecting
  // otherwise capable devices. The live session rechecks that rate on every refill.
  if (!Number.isSafeInteger(status.sampleRateHz) ||
      status.sampleRateHz < 8000 || status.sampleRateHz > 192000) {
    stopSafely(options.audio);
    return { ok: false, reason: 'sample-rate-unsupported' };
  }
  if (!validFrame(status.currentFrame)) {
    stopSafely(options.audio);
    return { ok: false, reason: 'frame-clock-invalid' };
  }

  const minimumLeadFrames = Math.max(
    status.bufferFrames * 4,
    Math.ceil(status.sampleRateHz * 0.04),
    256,
  );
  const horizonFrames = Math.max(
    Math.ceil(status.sampleRateHz * 0.25),
    minimumLeadFrames * 4,
  );
  const startFrame = status.currentFrame + minimumLeadFrames * 2;
  if (!Number.isSafeInteger(minimumLeadFrames) ||
      !Number.isSafeInteger(horizonFrames) ||
      !validFrame(startFrame)) {
    stopSafely(options.audio);
    return { ok: false, reason: 'frame-clock-invalid' };
  }

  const plan = createNativeLessonPluckPlan(
    options.score,
    options.bpm,
    status.sampleRateHz,
    startFrame,
    1,
  );
  if (!plan) {
    stopSafely(options.audio);
    return { ok: false, reason: 'plan-invalid' };
  }

  const session = createNativeLessonLoopSession({
    plan,
    sampleRateHz: status.sampleRateHz,
    minimumLeadFrames,
    horizonFrames,
    pollIntervalMs: NATIVE_LESSON_REFILL_INTERVAL_MS,
    queue: {
      canSchedulePlucks: (count) => options.audio.canSchedulePlucks(count),
      schedulePluck: (command) => options.audio.schedulePluck(command),
      schedulePluckRelease: (command) => options.audio.schedulePluckRelease(command),
      stop: () => stopSafely(options.audio),
    },
    getCurrentFrame: () => {
      const current = options.audio.getStatus();
      if (
        !current.available ||
        !current.running ||
        current.sampleRateHz !== status.sampleRateHz ||
        !validFrame(current.currentFrame)
      ) throw new Error('Native audio frame clock is unavailable');
      return current.currentFrame;
    },
    timer: options.timer,
    onStateChange: options.onStateChange,
    onPump: options.onPump,
  });

  if (!session.start()) {
    return {
      ok: false,
      reason: 'session-failed',
      sessionFailure: session.getFailure(),
    };
  }

  return {
    ok: true,
    plan,
    session,
    stop: () => session.stop(),
  };
}
