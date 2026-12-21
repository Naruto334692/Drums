/**
 * Bounded, sample-frame loop pump for native acoustic-guitar lessons.
 *
 * The JS/control thread refills the 64-command native queue ahead of the audio
 * cursor. The Oboe callback still consumes only prequeued fixed-size commands.
 */
import type { NativeLessonPluckPlan } from './nativeLessonPlan';
import {
  isValidNativePluckCommand,
  type NativePluckCommand,
} from '../lib/nativeAudioValidation';

export interface NativeLessonLoopCursor {
  loopIndex: number;
  eventIndex: number;
}

export interface NativeLessonLoopQueue {
  canSchedulePlucks(count: number): boolean;
  schedulePluck(command: NativePluckCommand): boolean;
  stop(): void;
}

export type NativeLessonLoopPumpStatus =
  | 'ok'
  | 'queue-full'
  | 'late'
  | 'invalid'
  | 'submit-failed';

export interface NativeLessonLoopPumpResult {
  status: NativeLessonLoopPumpStatus;
  cursor: NativeLessonLoopCursor;
  scheduledCount: number;
}

function stopSafely(queue: NativeLessonLoopQueue): void {
  try {
    queue.stop();
  } catch {
    // Preserve the explicit failure result even if the native stream is already gone.
  }
}

/**
 * Queues every event that falls inside the scheduling horizon.
 *
 * - Each event uses an absolute frame in the correct repetition of the loop.
 * - Queue-full is transient and preserves the cursor for the next timer tick.
 * - A missed safety deadline or partial native write stops Oboe so the caller
 *   can restart with the existing WAV fallback without overlapping audio.
 * - The function is synchronous: preflight and writes stay on the one producer
 *   thread required by the native SPSC queue.
 */
export function pumpNativeLessonLoop(
  plan: NativeLessonPluckPlan,
  cursor: NativeLessonLoopCursor,
  nowFrame: number,
  sampleRateHz: number,
  minimumLeadFrames: number,
  horizonFrames: number,
  queue: NativeLessonLoopQueue,
): NativeLessonLoopPumpResult {
  const invalid = (): NativeLessonLoopPumpResult => {
    stopSafely(queue);
    return { status: 'invalid', cursor, scheduledCount: 0 };
  };

  if (
    !plan ||
    !Array.isArray(plan.events) ||
    plan.events.length === 0 ||
    plan.events.length > 64 ||
    !Number.isSafeInteger(plan.sampleRateHz) ||
    plan.sampleRateHz !== sampleRateHz ||
    !Number.isFinite(plan.bpm) ||
    plan.bpm < 30 ||
    plan.bpm > 300 ||
    !Number.isSafeInteger(plan.startFrame) ||
    plan.startFrame < 0 ||
    !Number.isSafeInteger(plan.endFrame) ||
    plan.endFrame <= plan.startFrame ||
    !Number.isSafeInteger(nowFrame) ||
    nowFrame < 0 ||
    !Number.isSafeInteger(minimumLeadFrames) ||
    minimumLeadFrames < 1 ||
    !Number.isSafeInteger(horizonFrames) ||
    horizonFrames < minimumLeadFrames ||
    !Number.isSafeInteger(cursor?.loopIndex) ||
    cursor.loopIndex < 0 ||
    !Number.isSafeInteger(cursor?.eventIndex) ||
    cursor.eventIndex < 0 ||
    cursor.eventIndex >= plan.events.length
  ) return invalid();

  const loopFrames = plan.endFrame - plan.startFrame;
  const minimumFrame = nowFrame + minimumLeadFrames;
  const horizonEnd = nowFrame + horizonFrames;
  if (
    !Number.isSafeInteger(sampleRateHz) ||
    sampleRateHz < 8000 ||
    sampleRateHz > 192000 ||
    !Number.isSafeInteger(loopFrames) ||
    !Number.isSafeInteger(minimumFrame) ||
    !Number.isSafeInteger(horizonEnd)
  ) return invalid();

  let previousFrame = plan.startFrame;
  for (const event of plan.events) {
    if (
      !event ||
      !Number.isSafeInteger(event.tick) ||
      event.tick < 0 ||
      !Number.isSafeInteger(event.startFrame) ||
      event.startFrame < previousFrame ||
      event.startFrame >= plan.endFrame ||
      !isValidNativePluckCommand(event, sampleRateHz)
    ) return invalid();
    previousFrame = event.startFrame;
  }

  let next = { ...cursor };
  let scheduledCount = 0;

  // One pump never performs more than one queue's worth of bridge calls.
  while (scheduledCount < 64) {
    const event = plan.events[next.eventIndex];
    const relativeFrame = event.startFrame - plan.startFrame;
    const cycleOffset = next.loopIndex * loopFrames;
    const absoluteFrame = plan.startFrame + cycleOffset + relativeFrame;

    if (
      !Number.isSafeInteger(cycleOffset) ||
      !Number.isSafeInteger(absoluteFrame) ||
      absoluteFrame < 0
    ) return invalid();

    if (absoluteFrame < minimumFrame) {
      stopSafely(queue);
      return { status: 'late', cursor: next, scheduledCount };
    }
    if (absoluteFrame > horizonEnd) {
      return { status: 'ok', cursor: next, scheduledCount };
    }
    if (!queue.canSchedulePlucks(1)) {
      return { status: 'queue-full', cursor: next, scheduledCount };
    }
    if (!queue.schedulePluck({ ...event, startFrame: absoluteFrame })) {
      stopSafely(queue);
      return { status: 'submit-failed', cursor: next, scheduledCount };
    }

    scheduledCount += 1;
    next.eventIndex += 1;
    if (next.eventIndex === plan.events.length) {
      if (next.loopIndex >= Number.MAX_SAFE_INTEGER) return invalid();
      next.loopIndex += 1;
      next.eventIndex = 0;
    }
  }

  return { status: 'ok', cursor: next, scheduledCount };
}
