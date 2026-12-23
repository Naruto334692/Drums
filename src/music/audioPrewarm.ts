/**
 * Deferred WAV warmup for the currently visible lesson.
 *
 * The renderer still runs on the React Native JS thread. Scheduling it after
 * the lesson screen has settled keeps the Play action from paying the cold
 * render cost in the common case where the user first looks at the score.
 */
import { renderPieceCached, type Rendered, type Timbre } from './audio';
import type { Score } from './core';

export interface PieceAudioWarmupRequest {
  score: Score;
  bpm: number;
  metronome: boolean;
  timbre: Timbre;
}

export interface PieceAudioWarmupScheduler {
  /** Must defer callback execution, like setTimeout; never invoke it inline. */
  schedule(callback: () => void, delayMs: number): unknown;
  cancel(handle: unknown): void;
}

export interface PieceAudioWarmupOptions {
  scheduler?: PieceAudioWarmupScheduler;
  delayMs?: number;
  isPlaybackBusy?: () => boolean;
  /** Resolve the newest lesson settings when the deferred task actually runs. */
  getRequest?: () => PieceAudioWarmupRequest;
  /** Injectable to test scheduling without running DSP during the test. */
  render?: (request: PieceAudioWarmupRequest) => unknown;
}

export const DEFAULT_PIECE_AUDIO_WARMUP_DELAY_MS = 450;

const defaultScheduler: PieceAudioWarmupScheduler = {
  schedule: (callback, delayMs) => setTimeout(callback, delayMs),
  cancel: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

/**
 * Schedules one best-effort warmup and returns an idempotent cancellation
 * function. A cancelled or busy lesson is never rendered in the background.
 * Render failures are intentionally swallowed: explicit playback remains the
 * authoritative path and reports any real startup error to the user.
 */
export function schedulePieceAudioWarmup(
  request: PieceAudioWarmupRequest,
  options: PieceAudioWarmupOptions = {},
): () => void {
  const scheduler = options.scheduler ?? defaultScheduler;
  const delayMs = Number.isFinite(options.delayMs) && (options.delayMs ?? 0) >= 0
    ? options.delayMs ?? DEFAULT_PIECE_AUDIO_WARMUP_DELAY_MS
    : DEFAULT_PIECE_AUDIO_WARMUP_DELAY_MS;

  let pending = true;
  let cancelled = false;
  let handle: unknown;

  const run = () => {
    if (!pending) return;
    pending = false;
    if (cancelled) return;

    try {
      if (options.isPlaybackBusy?.()) return;
      const currentRequest = options.getRequest?.() ?? request;
      if (options.render) {
        options.render(currentRequest);
      } else {
        const rendered: Rendered = renderPieceCached(
          currentRequest.score,
          currentRequest.bpm,
          currentRequest.metronome,
          currentRequest.timbre,
        );
        void rendered;
      }
    } catch {
      // A best-effort warmup must never interrupt lesson navigation.
    }
  };

  try {
    handle = scheduler.schedule(run, delayMs);
  } catch {
    pending = false;
  }

  return () => {
    if (cancelled) return;
    cancelled = true;
    if (!pending) return;
    pending = false;
    try {
      scheduler.cancel(handle);
    } catch {
      // An already-fired timer is harmless because run() checks pending.
    }
  };
}
