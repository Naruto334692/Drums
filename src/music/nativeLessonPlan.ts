/**
 * Планирование простых акустических гитарных упражнений для нативного pluck-движка.
 *
 * Принимается только одноголосная акустическая гитара без неподдерживаемых приёмов.
 * Все остальные партитуры продолжают использовать WAV/Expo Audio.
 */
import { midiFreq, PPQ, type Score } from './core';

export const NATIVE_PLUCK_QUEUE_CAPACITY = 64;
export const NATIVE_PLUCK_MAX_NOTES = NATIVE_PLUCK_QUEUE_CAPACITY / 2;

export interface NativeLessonPluckCommand {
  tick: number;
  startFrame: number;
  durationFrames: number;
  frequencyHz: number;
  gain: number;
  pan: 0;
  seed: number;
  voiceId: number;
}

export interface NativeLessonPluckReleaseCommand {
  tick: number;
  startFrame: number;
  voiceId: number;
  releaseFrames: number;
}

export type NativeLessonScheduledCommand =
  | ({ type: 'pluck' } & NativeLessonPluckCommand)
  | ({ type: 'release' } & NativeLessonPluckReleaseCommand);

export interface NativeLessonPluckPlan {
  sampleRateHz: number;
  bpm: number;
  startFrame: number;
  endFrame: number;
  events: NativeLessonPluckCommand[];
  commands: NativeLessonScheduledCommand[];
}

interface Candidate {
  tick: number;
  durationTicks: number;
  midi: number;
  velocity: number;
  order: number;
}

function hasUnsupportedEventFeature(event: Score['evs'][number]): boolean {
  return event.hand !== undefined ||
    event.tech !== undefined ||
    event.bend !== undefined ||
    event.pm === true ||
    event.chord !== undefined ||
    event.strum !== undefined ||
    event.slash === true;
}

/**
 * Возвращает план только для простых одиночных нот inst='gt'.
 * Swing, аккорды, hammer/pull-off, slide, bend, palm mute и automation отклоняются.
 * startFrame — абсолютная позиция первого события в часах Oboe.
 */
export function createNativeLessonPluckPlan(
  score: Score,
  bpm: number,
  sampleRateHz: number,
  startFrame: number,
  seed = 1,
): NativeLessonPluckPlan | null {
  if (
    !score || score.inst !== 'gt' || score.swing === true ||
    (score.beats !== 3 && score.beats !== 4) ||
    !Number.isSafeInteger(score.bars) || score.bars < 1 || score.bars > 256 ||
    !Array.isArray(score.evs) || score.evs.length === 0 ||
    !Number.isFinite(bpm) || bpm < 30 || bpm > 300 ||
    !Number.isSafeInteger(sampleRateHz) || sampleRateHz < 8000 || sampleRateHz > 192000 ||
    !Number.isSafeInteger(startFrame) || startFrame < 0 ||
    !Number.isInteger(seed) || seed < 0 || seed > 0xffffffff
  ) return null;

  const loopTicks = score.beats * score.bars * PPQ;
  if (!Number.isSafeInteger(loopTicks) || loopTicks <= 0) return null;

  const candidates: Candidate[] = [];
  for (let order = 0; order < score.evs.length; order++) {
    const event = score.evs[order];
    if (
      !event || !Number.isSafeInteger(event.t) || event.t < 0 ||
      !Number.isSafeInteger(event.d) || event.d <= 0 ||
      !Array.isArray(event.n) || hasUnsupportedEventFeature(event)
    ) return null;

    const eventEnd = event.t + event.d;
    if (!Number.isSafeInteger(eventEnd) || event.t >= loopTicks || eventEnd > loopTicks) return null;

    // Паузы сохраняют временную структуру такта, но не занимают команду очереди.
    if (event.n.length === 0) continue;
    if (event.n.length !== 1) return null;

    const note = event.n[0];
    if (
      !note || !Number.isInteger(note.m) || note.m < 0 || note.m > 127 ||
      note.gainStart !== undefined || note.gainEnd !== undefined ||
      note.pitchStart !== undefined || note.pitchEnd !== undefined
    ) return null;

    const velocity = note.velocity ?? 1;
    if (!Number.isFinite(velocity) || velocity < 0 || velocity > 1) return null;

    const frequencyHz = midiFreq(note.m);
    if (
      !Number.isFinite(frequencyHz) || frequencyHz < 20 ||
      frequencyHz > 2000 || frequencyHz >= sampleRateHz / 2 ||
      Math.round(sampleRateHz / frequencyHz) > 8192
    ) return null;

    candidates.push({
      tick: event.t,
      durationTicks: event.d,
      midi: note.m,
      velocity,
      order,
    });
  }

  if (candidates.length === 0 || candidates.length > NATIVE_PLUCK_MAX_NOTES) return null;
  candidates.sort((a, b) => a.tick - b.tick || a.order - b.order);
  // This native tone model is monophonic: overlapping score events must stay on WAV.
  for (let index = 1; index < candidates.length; index++) {
    const previous = candidates[index - 1];
    if (candidates[index].tick < previous.tick + previous.durationTicks) return null;
  }

  const framesPerTick = sampleRateHz * 60 / (bpm * PPQ);
  if (!Number.isFinite(framesPerTick) || framesPerTick <= 0) return null;

  // Цикл всегда заканчивается на полной границе размера, а не на последней ноте.
  const loopFrames = Math.round(loopTicks * framesPerTick);
  const endFrame = startFrame + loopFrames;
  if (!Number.isSafeInteger(endFrame) || endFrame <= startFrame) return null;

  const events: NativeLessonPluckCommand[] = [];
  const orderedCommands: Array<{ command: NativeLessonScheduledCommand; order: number }> = [];

  for (let index = 0; index < candidates.length; index++) {
    const candidate = candidates[index];
    const relativeFrame = Math.round(candidate.tick * framesPerTick);
    // Round absolute note boundaries, not start and duration independently.
    // This keeps a note ending on the last tick exactly at the loop boundary.
    const relativeReleaseFrame = Math.round(
      (candidate.tick + candidate.durationTicks) * framesPerTick,
    );
    const durationFrames = relativeReleaseFrame - relativeFrame;
    const absoluteFrame = startFrame + relativeFrame;
    const releaseFrame = startFrame + relativeReleaseFrame;

    if (
      !Number.isSafeInteger(absoluteFrame) || absoluteFrame < startFrame ||
      !Number.isSafeInteger(durationFrames) || durationFrames < 1 ||
      !Number.isSafeInteger(releaseFrame) || releaseFrame > endFrame
    ) return null;

    const voiceId = index + 1;
    const eventSeed = (seed + Math.imul(index + 1, 0x9e3779b9)) >>> 0;
    const event: NativeLessonPluckCommand = {
      tick: candidate.tick,
      startFrame: absoluteFrame,
      durationFrames,
      frequencyHz: midiFreq(candidate.midi),
      gain: 0.25 * candidate.velocity,
      pan: 0,
      seed: eventSeed,
      voiceId,
    };
    events.push(event);
    orderedCommands.push({
      order: candidate.order,
      command: { type: 'pluck', ...event },
    });
    orderedCommands.push({
      order: candidate.order,
      command: {
        type: 'release',
        tick: candidate.tick + candidate.durationTicks,
        startFrame: releaseFrame,
        voiceId,
        releaseFrames: 128,
      },
    });
  }

  orderedCommands.sort((a, b) =>
    a.command.startFrame - b.command.startFrame ||
    (a.command.type === b.command.type ? 0 : a.command.type === 'release' ? -1 : 1) ||
    a.order - b.order,
  );

  const commands = orderedCommands.map((item) => item.command);
  if (commands.length > NATIVE_PLUCK_QUEUE_CAPACITY) return null;

  return { sampleRateHz, bpm, startFrame, endFrame, events, commands };
}
