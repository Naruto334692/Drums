/**
 * Bounded, sample-frame loop pump for native acoustic-guitar lessons.
 *
 * The JS/control thread refills the 64-command native queue ahead of the audio
 * cursor. Oboe consumes note-on and note-off commands in exact frame order.
 */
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

export interface NativeLessonLoopCursor {
  loopIndex: number;
  commandIndex: number;
}

export interface NativeLessonLoopQueue {
  canSchedulePlucks(count: number): boolean;
  schedulePluck(command: NativePluckCommand): boolean;
  schedulePluckRelease(command: NativePluckRelease): boolean;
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

function validPlanCommands(
  plan: NativeLessonPluckPlan,
  sampleRateHz: number,
): boolean {
  if (
    !Array.isArray(plan.events) ||
    plan.events.length === 0 ||
    plan.events.length > 32 ||
    !Array.isArray(plan.commands) ||
    plan.commands.length !== plan.events.length * 2 ||
    plan.commands.length > 64
  ) return false;

  const expectedReleaseFrames = new Map<number, number>();
  for (const event of plan.events) {
    if (
      !Number.isSafeInteger(event.voiceId) ||
      event.voiceId < 1 ||
      event.voiceId > 32 ||
      !Number.isSafeInteger(event.startFrame) ||
      event.startFrame < plan.startFrame ||
      event.startFrame >= plan.endFrame ||
      !Number.isSafeInteger(event.durationFrames) ||
      event.durationFrames < 1 ||
      event.startFrame + event.durationFrames > plan.endFrame ||
      !isValidNativePluckCommand(event, sampleRateHz) ||
      expectedReleaseFrames.has(event.voiceId)
    ) return false;
    expectedReleaseFrames.set(event.voiceId, event.startFrame + event.durationFrames);
  }

  let previousFrame = plan.startFrame;
  let previousType: NativeLessonScheduledCommand['type'] | null = null;
  const activeVoiceIds = new Set<number>();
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
      const expectedRelease = expectedReleaseFrames.get(command.voiceId);
      const event = plan.events.find((candidate) => candidate.voiceId === command.voiceId);
      if (
        command.startFrame >= plan.endFrame ||
        expectedRelease === undefined ||
        noteOnVoiceIds.has(command.voiceId) ||
        !event ||
        event.startFrame !== command.startFrame ||
        event.durationFrames !== command.durationFrames ||
        event.frequencyHz !== command.frequencyHz ||
        event.gain !== command.gain ||
        event.pan !== command.pan ||
        event.seed !== command.seed ||
        activeVoiceIds.has(command.voiceId) ||
        !isValidNativePluckCommand(command, sampleRateHz)
      ) return false;
      activeVoiceIds.add(command.voiceId);
      noteOnVoiceIds.add(command.voiceId);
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
    } else {
      return false;
    }
    previousFrame = command.startFrame;
    previousType = command.type;
  }
  return activeVoiceIds.size === 0 &&
    noteOnVoiceIds.size === plan.events.length &&
    releasedVoiceIds.size === plan.events.length;
}

/**
 * Queues all note-on and note-off events inside the scheduling horizon.
 *
 * Queue-full is transient and preserves the cursor. A missed safety deadline
 * or an unexpected partial write stops Oboe so the caller can use WAV fallback
 * without overlapping already queued native audio.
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
    !Number.isSafeInteger(cursor?.commandIndex) ||
    cursor.commandIndex < 0 ||
    !Array.isArray(plan.commands) ||
    cursor.commandIndex >= plan.commands.length ||
    !Number.isSafeInteger(sampleRateHz) ||
    sampleRateHz < 8000 ||
    sampleRateHz > 192000 ||
    !validPlanCommands(plan, sampleRateHz)
  ) return invalid();

  const loopFrames = plan.endFrame - plan.startFrame;
  const minimumFrame = nowFrame + minimumLeadFrames;
  const horizonEnd = nowFrame + horizonFrames;
  if (
    !Number.isSafeInteger(loopFrames) ||
    !Number.isSafeInteger(minimumFrame) ||
    !Number.isSafeInteger(horizonEnd)
  ) return invalid();

  let next = { ...cursor };
  let scheduledCount = 0;

  while (scheduledCount < 64) {
    const command = plan.commands[next.commandIndex];
    const relativeFrame = command.startFrame - plan.startFrame;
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

    // A voice ID is unique within one loop. Offset it by the loop slot so
    // a release tail from the previous repetition cannot capture a new voice.
    // 134,217,727 loop slots × 32 IDs stay inside uint32 and are far beyond
    // any realistic active-note lifetime.
    const loopVoiceSlot = next.loopIndex % 134217727;
    const playbackVoiceId = loopVoiceSlot * 32 + command.voiceId;
    if (!Number.isSafeInteger(playbackVoiceId) || playbackVoiceId < 1 ||
        playbackVoiceId > 0xffffffff) return invalid();

    let accepted = false;
    if (command.type === 'pluck') {
      accepted = queue.schedulePluck({
        startFrame: absoluteFrame,
        frequencyHz: command.frequencyHz,
        gain: command.gain,
        pan: command.pan,
        seed: command.seed,
        voiceId: playbackVoiceId,
      });
    } else {
      accepted = queue.schedulePluckRelease({
        startFrame: absoluteFrame,
        voiceId: playbackVoiceId,
        releaseFrames: command.releaseFrames,
      });
    }

    if (!accepted) {
      stopSafely(queue);
      return { status: 'submit-failed', cursor: next, scheduledCount };
    }

    scheduledCount += 1;
    next.commandIndex += 1;
    if (next.commandIndex === plan.commands.length) {
      if (next.loopIndex >= Number.MAX_SAFE_INTEGER) return invalid();
      next.loopIndex += 1;
      next.commandIndex = 0;
    }
  }

  return { status: 'ok', cursor: next, scheduledCount };
}
