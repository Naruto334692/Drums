/**
 * Lifecycle-safe controller for the sample-frame native lesson loop pump.
 *
 * The controller owns only the JS/control-thread refill timer. The Oboe callback
 * stays independent of JavaScript and consumes only prequeued sample-frame
 * commands. Call stop() on blur, background, cancellation, or WAV fallback.
 */
import {
  pumpNativeLessonLoop,
  type NativeLessonLoopCursor,
  type NativeLessonLoopPumpResult,
  type NativeLessonLoopQueue,
} from './nativeLessonLoop';
import type { NativeLessonPluckPlan } from './nativeLessonPlan';

export interface NativeLessonLoopTimer {
  /** Must defer callback execution, like setTimeout; never invoke it inline. */
  set(callback: () => void, delayMs: number): unknown;
  clear(handle: unknown): void;
}

export type NativeLessonLoopSessionState = 'idle' | 'running' | 'stopped' | 'failed';
export type NativeLessonLoopSessionFailure =
  | 'invalid'
  | 'late'
  | 'submit-failed'
  | 'frame-read-failed'
  | 'timer-failed';

export interface NativeLessonLoopSessionOptions {
  plan: NativeLessonPluckPlan;
  sampleRateHz: number;
  minimumLeadFrames: number;
  horizonFrames: number;
  pollIntervalMs: number;
  queue: NativeLessonLoopQueue;
  getCurrentFrame: () => number;
  timer?: NativeLessonLoopTimer;
  onStateChange?: (
    state: NativeLessonLoopSessionState,
    failure: NativeLessonLoopSessionFailure | null,
  ) => void;
  onPump?: (result: NativeLessonLoopPumpResult) => void;
}

export interface NativeLessonLoopSession {
  start(): boolean;
  stop(): void;
  getState(): NativeLessonLoopSessionState;
  getCursor(): NativeLessonLoopCursor;
  getLastPumpResult(): NativeLessonLoopPumpResult | null;
  getFailure(): NativeLessonLoopSessionFailure | null;
}

const defaultTimer: NativeLessonLoopTimer = {
  set: (callback, delayMs) => setTimeout(callback, delayMs),
  clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

function stopQueueSafely(queue: NativeLessonLoopQueue): void {
  try {
    queue.stop();
  } catch {
    // Cleanup must not throw into a React Native lifecycle callback.
  }
}

function validOptions(options: NativeLessonLoopSessionOptions): boolean {
  return Number.isSafeInteger(options.sampleRateHz) &&
    options.sampleRateHz >= 8000 &&
    options.sampleRateHz <= 192000 &&
    Number.isSafeInteger(options.minimumLeadFrames) &&
    options.minimumLeadFrames >= 1 &&
    Number.isSafeInteger(options.horizonFrames) &&
    options.horizonFrames >= options.minimumLeadFrames &&
    Number.isFinite(options.pollIntervalMs) &&
    options.pollIntervalMs >= 1 &&
    options.pollIntervalMs <= 1000 &&
    typeof options.getCurrentFrame === 'function' &&
    !!options.queue &&
    typeof options.queue.canSchedulePlucks === 'function' &&
    typeof options.queue.schedulePluck === 'function' &&
    typeof options.queue.schedulePluckRelease === 'function' &&
    typeof options.queue.stop === 'function';
}

export function createNativeLessonLoopSession(
  options: NativeLessonLoopSessionOptions,
): NativeLessonLoopSession {
  const timer = options.timer ?? defaultTimer;
  let state: NativeLessonLoopSessionState = 'idle';
  let failure: NativeLessonLoopSessionFailure | null = null;
  let cursor: NativeLessonLoopCursor = { loopIndex: 0, commandIndex: 0 };
  let lastPumpResult: NativeLessonLoopPumpResult | null = null;
  let timerHandle: unknown;
  let hasTimer = false;
  let generation = 0;

  const notifyState = () => {
    try {
      options.onStateChange?.(state, failure);
    } catch {
      // Observer callbacks must not affect audio scheduling or cleanup.
    }
  };

  const clearTimer = () => {
    if (!hasTimer) return;
    const handle = timerHandle;
    timerHandle = undefined;
    hasTimer = false;
    try {
      timer.clear(handle);
    } catch {
      // The generation check still makes an already queued callback inert.
    }
  };

  const fail = (reason: NativeLessonLoopSessionFailure) => {
    if (state !== 'running') return;
    generation += 1;
    clearTimer();
    failure = reason;
    state = 'failed';
    stopQueueSafely(options.queue);
    notifyState();
  };

  const scheduleNext = (sessionGeneration: number) => {
    if (state !== 'running' || generation !== sessionGeneration || hasTimer) return;
    try {
      timerHandle = timer.set(() => {
        hasTimer = false;
        timerHandle = undefined;
        pumpOnce(sessionGeneration);
      }, options.pollIntervalMs);
      hasTimer = true;
    } catch {
      fail('timer-failed');
    }
  };

  const pumpOnce = (sessionGeneration: number) => {
    if (state !== 'running' || generation !== sessionGeneration) return;

    let nowFrame: number;
    try {
      nowFrame = options.getCurrentFrame();
    } catch {
      fail('frame-read-failed');
      return;
    }
    if (!Number.isSafeInteger(nowFrame) || nowFrame < 0) {
      fail('frame-read-failed');
      return;
    }

    let result: NativeLessonLoopPumpResult;
    try {
      result = pumpNativeLessonLoop(
        options.plan,
        cursor,
        nowFrame,
        options.sampleRateHz,
        options.minimumLeadFrames,
        options.horizonFrames,
        options.queue,
      );
    } catch {
      fail('submit-failed');
      return;
    }
    cursor = { ...result.cursor };
    lastPumpResult = result;

    try {
      options.onPump?.(result);
    } catch {
      // Telemetry/UI observers are non-authoritative.
    }

    if (result.status === 'invalid' || result.status === 'late' ||
        result.status === 'submit-failed') {
      fail(result.status);
      return;
    }

    // Both 'ok' (next event is outside the horizon) and 'queue-full'
    // (temporary back-pressure) are retried without advancing the cursor.
    scheduleNext(sessionGeneration);
  };

  return {
    start(): boolean {
      if (state !== 'idle') return false;
      if (!validOptions(options)) {
        failure = 'invalid';
        state = 'failed';
        stopQueueSafely(options.queue);
        notifyState();
        return false;
      }
      state = 'running';
      generation += 1;
      notifyState();
      pumpOnce(generation);
      return state === 'running';
    },

    stop(): void {
      if (state === 'stopped' || state === 'failed') return;
      generation += 1;
      clearTimer();
      state = 'stopped';
      stopQueueSafely(options.queue);
      notifyState();
    },

    getState: () => state,
    getCursor: () => ({ ...cursor }),
    getLastPumpResult: () => lastPumpResult,
    getFailure: () => failure,
  };
}
