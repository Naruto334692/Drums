/**
 * Планирование простых акустических гитарных упражнений для нативного pluck-движка.
 *
 * Это отдельный, пока не подключённый к usePiecePlayer слой. Он допускает только
 * одноголосные ноты акустической гитары без приёмов и автоматизации. Все остальные
 * партитуры должны продолжать воспроизводиться существующим WAV/Expo Audio путём.
 */
import { midiFreq, PPQ, type Score } from './core';

export const NATIVE_PLUCK_QUEUE_CAPACITY = 64;

export interface NativeLessonPluckCommand {
  tick: number;
  startFrame: number;
  frequencyHz: number;
  gain: number;
  pan: 0;
  seed: number;
  voiceId: number;
}

export interface NativeLessonPluckPlan {
  sampleRateHz: number;
  bpm: number;
  startFrame: number;
  endFrame: number;
  events: NativeLessonPluckCommand[];
}

interface Candidate {
  tick: number;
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
 * Возвращает план только для безопасного подмножества: inst='gt', одна нота
 * на событие, без hammer/pull-off/slide/bend/palm mute/strum/chord и кривых.
 * Возвращает null при любом неподдерживаемом или некорректном значении.
 *
 * startFrame — абсолютная позиция первого события в часах Oboe. Вызывающая
 * сторона должна выбрать её в будущем времени (например, с запасом буфера).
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

    // Паузы оставляют временную структуру партитуры, но не занимают команду очереди.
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

    candidates.push({ tick: event.t, midi: note.m, velocity, order });
  }

  if (candidates.length === 0 || candidates.length > NATIVE_PLUCK_QUEUE_CAPACITY) return null;

  // Native SPSC queue requires nondecreasing absolute frame positions.
  candidates.sort((a, b) => a.tick - b.tick || a.order - b.order);

  const framesPerTick = sampleRateHz * 60 / (bpm * PPQ);
  if (!Number.isFinite(framesPerTick) || framesPerTick <= 0) return null;

  // The loop boundary comes from the full time signature and bar count,
  // not from the last note/rest entry in the score.
  const loopFrames = Math.round(loopTicks * framesPerTick);
  const endFrame = startFrame + loopFrames;
  if (!Number.isSafeInteger(endFrame) || endFrame <= startFrame) return null;

  const events: NativeLessonPluckCommand[] = [];
  for (let index = 0; index < candidates.length; index++) {
    const candidate = candidates[index];
    const relativeFrame = Math.round(candidate.tick * framesPerTick);
    const absoluteFrame = startFrame + relativeFrame;
    if (!Number.isSafeInteger(absoluteFrame) || absoluteFrame < startFrame) return null;

    const eventSeed = (seed + Math.imul(index + 1, 0x9e3779b9)) >>> 0;
    events.push({
      tick: candidate.tick,
      startFrame: absoluteFrame,
      frequencyHz: midiFreq(candidate.midi),
      // Conservative initial level; note velocity scales rather than clips.
      gain: 0.25 * candidate.velocity,
      pan: 0,
      seed: eventSeed,
      voiceId: index + 1,
    });
  }

  return { sampleRateHz, bpm, startFrame, endFrame, events };
}
