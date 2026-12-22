/** Atomic validation and submission guard for a native lesson command plan. */
import { NATIVE_PLUCK_MAX_NOTES } from './nativeLessonPlan';
import type {
  NativeLessonPluckPlan,
  NativeLessonScheduledCommand,
} from './nativeLessonPlan';
import {
  isValidNativePluckCommand,
  isValidNativePluckRelease,
  type NativePluckCommand,
  type NativePluckRelease,
} from '../lib/nativeAudioValidation';

export interface NativePluckQueuePort {
  canSchedulePlucks(count: number): boolean;
  schedulePluck(command: NativePluckCommand): boolean;
  schedulePluckRelease(command: NativePluckRelease): boolean;
  stop(): void;
}

/**
 * Validates every note-on/note-off pair and the complete queue budget before
 * the first write. The SPSC producer contract requires synchronous submission.
 * An unexpected mid-write failure stops native output before WAV fallback.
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
    plan.events.length > 32 ||
    !Array.isArray(plan.commands) ||
    plan.commands.length !== plan.events.length * 2 ||
    plan.commands.length > 64 ||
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

  const expectedReleaseFrames = new Map<number, number>();
  const eventsByVoiceId = new Map<number, typeof plan.events[number]>();
  for (const event of plan.events) {
    if (
      !Number.isSafeInteger(event.voiceId) ||
      event.voiceId < 1 ||
      event.voiceId > NATIVE_PLUCK_MAX_NOTES ||
      !Number.isSafeInteger(event.startFrame) ||
      !Number.isSafeInteger(event.durationFrames) ||
      event.durationFrames < 1 ||
      event.startFrame < plan.startFrame ||
      event.startFrame + event.durationFrames > plan.endFrame ||
      !isValidNativePluckCommand(event, sampleRateHz) ||
      expectedReleaseFrames.has(event.voiceId)
    ) return false;
    expectedReleaseFrames.set(event.voiceId, event.startFrame + event.durationFrames);
    eventsByVoiceId.set(event.voiceId, event);
  }

  let previousFrame = plan.startFrame;
  const activeVoiceIds = new Set<number>();
  let pluckCount = 0;
  let releaseCount = 0;
  let previousType: NativeLessonScheduledCommand['type'] | null = null;
  const noteOnVoiceIds = new Set<number>();
  const releasedVoiceIds = new Set<number>();
  for (const command of plan.commands) {
    if (
      !command ||
      !Number.isSafeInteger(command.tick) ||
      command.tick < 0 ||
      !Number.isSafeInteger(command.startFrame) ||
      command.startFrame < previousFrame ||
      command.startFrame > plan.endFrame
    ) return false;

    if (
      command.startFrame === previousFrame &&
      previousType === 'pluck' &&
      command.type === 'release'
    ) return false;

    if (command.type === 'pluck') {
      const event = eventsByVoiceId.get(command.voiceId);
      if (
        command.startFrame >= plan.endFrame ||
        !event ||
        noteOnVoiceIds.has(command.voiceId) ||
        event.tick !== command.tick ||
        event.startFrame !== command.startFrame ||
        event.durationFrames !== command.durationFrames ||
        event.frequencyHz !== command.frequencyHz ||
        event.gain !== command.gain ||
        event.pan !== command.pan ||
        event.seed !== command.seed ||
        !Number.isSafeInteger(command.durationFrames) ||
        command.durationFrames < 1 ||
        command.startFrame + command.durationFrames > plan.endFrame ||
        activeVoiceIds.has(command.voiceId) ||
        !isValidNativePluckCommand(command, sampleRateHz)
      ) return false;
      activeVoiceIds.add(command.voiceId);
      noteOnVoiceIds.add(command.voiceId);
      pluckCount += 1;
    } else if (command.type === 'release') {
      if (
        !activeVoiceIds.has(command.voiceId) ||
        releasedVoiceIds.has(command.voiceId) ||
        expectedReleaseFrames.get(command.voiceId) !== command.startFrame ||
        !isValidNativePluckRelease({
          startFrame: command.startFrame,
          voiceId: command.voiceId,
          releaseFrames: command.releaseFrames,
        })
      ) return false;
      activeVoiceIds.delete(command.voiceId);
      releasedVoiceIds.add(command.voiceId);
      releaseCount += 1;
    } else {
      return false;
    }

    previousFrame = command.startFrame;
    previousType = command.type;
  }

  if (
    activeVoiceIds.size !== 0 ||
    noteOnVoiceIds.size !== plan.events.length ||
    releasedVoiceIds.size !== plan.events.length ||
    pluckCount !== plan.events.length ||
    releaseCount !== plan.events.length
  ) return false;

  if (!port.canSchedulePlucks(plan.commands.length)) return false;

  for (const command of plan.commands) {
    let accepted: boolean;
    if (command.type === 'pluck') {
      accepted = port.schedulePluck({
        startFrame: command.startFrame,
        frequencyHz: command.frequencyHz,
        gain: command.gain,
        pan: command.pan,
        seed: command.seed,
        voiceId: command.voiceId,
      });
    } else {
      accepted = port.schedulePluckRelease({
        startFrame: command.startFrame,
        voiceId: command.voiceId,
        releaseFrames: command.releaseFrames,
      });
    }

    if (!accepted) {
      try {
        port.stop();
      } catch {
        // Caller still receives failure and must not start native playback.
      }
      return false;
    }
  }
  return true;
}
