/** Pure all-or-stop submission guard for a native lesson pluck plan. */
import type { NativeLessonPluckPlan } from './nativeLessonPlan';
import {
  isValidNativePluckCommand,
  type NativePluckCommand,
} from '../lib/nativeAudioValidation';

export interface NativePluckQueuePort {
  canSchedulePlucks(count: number): boolean;
  schedulePluck(command: NativePluckCommand): boolean;
  stop(): void;
}

/**
 * Validates the entire plan and queue capacity before the first write.
 * The queue follows a single-producer contract, so preflight and writes must
 * execute synchronously on the same JS thread without awaiting between them.
 * An unexpected mid-write failure stops native output to discard any partial
 * batch before the caller starts WAV fallback playback.
 */
export function submitNativePluckPlan(
  plan: NativeLessonPluckPlan,
  sampleRateHz: number,
  port: NativePluckQueuePort,
): boolean {
  if (
    !plan ||
    !Array.isArray(plan.events) ||
    plan.events.length === 0 ||
    plan.events.length > 64 ||
    !Number.isSafeInteger(sampleRateHz) ||
    sampleRateHz < 8000 ||
    sampleRateHz > 192000 ||
    plan.sampleRateHz !== sampleRateHz ||
    !Number.isFinite(plan.bpm) ||
    plan.bpm < 30 ||
    plan.bpm > 300 ||
    !Number.isSafeInteger(plan.startFrame) ||
    plan.startFrame < 0 ||
    !Number.isSafeInteger(plan.endFrame) ||
    plan.endFrame <= plan.startFrame
  ) return false;

  let previousFrame = plan.startFrame;
  for (const command of plan.events) {
    if (
      !command ||
      !Number.isSafeInteger(command.startFrame) ||
      command.startFrame < previousFrame ||
      command.startFrame > plan.endFrame ||
      !isValidNativePluckCommand(command, sampleRateHz)
    ) return false;
    previousFrame = command.startFrame;
  }

  if (!port.canSchedulePlucks(plan.events.length)) return false;

  for (const command of plan.events) {
    if (!port.schedulePluck(command)) {
      try {
        port.stop();
      } catch {
        // The caller still receives failure and must not start native playback.
      }
      return false;
    }
  }
  return true;
}
