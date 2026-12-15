/**
 * Вспомогательные средства генераторов: сборка партитуры из длительностей и нот, проверка играбельности.
 */
import {
  chordName,
  chordPitches,
  keyOf,
  makeRng,
  midiOf,
  PPQ,
  toNote,
  type Ev,
  type InstId,
  type KeyInfo,
  type PNote,
  type Pitch,
  type Rng,
  type Root,
  type Score,
  type Shape,
} from './core';
import { LEGAL, restLens, type Stroke } from './rhythm';

export interface Made {
  score: Score;
  /** Что именно в этом упражнении (тональность, приём) — подзаголовок */
  sub: string;
  /** Как играть */
  tip: string;
  /** Рекомендуемый темп */
  bpm: number;
}

export type Gen = (level: number, j: number, rng: Rng) => Made;

export interface SectionDef {
  key: string;
  label: string;
  about: string;
  count: number;
  /** Доли упражнений по уровням 1–5 (по умолчанию поровну) */
  w?: number[];
  gen: Gen;
}

export const barTicks = (beats: 3 | 4) => beats * PPQ;

export function score(inst: InstId, beats: 3 | 4, bars: number, key: KeyInfo, evs: Ev[], extra?: Partial<Score>): Score {
  return { inst, beats, bars, key, evs, ...extra };
}

/** Раскладывает длительности по тактам, ноты берёт из генератора по номеру (null = пауза) */
export function eventsFromDurations(
  bars: number[][],
  noteAt: (index: number, ev: { t: number; d: number; bar: number }) => PNote[] | null,
  extra?: (index: number, ev: { t: number; d: number; bar: number }) => Partial<Ev> | undefined,
  hand?: 0 | 1,
): Ev[] {
  const evs: Ev[] = [];
  let idx = 0;
  let t = 0;
  bars.forEach((ds, bar) => {
    for (const d of ds) {
      const n = noteAt(idx, { t, d, bar });
      const e: Ev = { t, d, n: n ?? [] };
      if (hand !== undefined) e.hand = hand;
      const x = n ? extra?.(idx, { t, d, bar }) : undefined;
      if (x) Object.assign(e, x);
      evs.push(e);
      idx++;
      t += d;
    }
  });
  return evs;
}

/** Делает из части нот паузы по вероятности (не трогая первую ноту и последнюю) */
export function sprinkleRests(rng: Rng, durs: number[][], level: number): boolean[][] {
  const p = [0, 0, 0.06, 0.12, 0.16, 0.2][Math.min(5, level)] ?? 0;
  const total = durs.reduce((a, b) => a + b.length, 0);
  let k = 0;
  return durs.map((bar) =>
    bar.map((d) => {
      k++;
      if (k === 1 || k === total || p === 0) return false;
      return rng.chance(p * (d >= 12 ? 0.6 : 1));
    }),
  );
}

/** Проверка: в такте ровно столько тиков, сколько нужно, и каждая длительность записываема */
export function checkBars(sc: Score): string | null {
  const bt = barTicks(sc.beats);
  const hands = new Set(sc.evs.map((e) => e.hand ?? 0));
  for (const h of hands) {
    let t = 0;
    for (const e of sc.evs.filter((x) => (x.hand ?? 0) === h)) {
      if (e.t !== t) return `ручной голос ${h}: разрыв на ${t}, событие в ${e.t}`;
      if (!LEGAL.has(e.d)) return `недопустимая длительность ${e.d}`;
      if (Math.floor(e.t / bt) !== Math.floor((e.t + e.d - 1) / bt)) return `нота пересекает тактовую черту в ${e.t}`;
      t += e.d;
    }
    if (t !== sc.bars * bt) return `голос ${h}: ${t} тиков вместо ${sc.bars * bt}`;
  }
  return null;
}

// ---------------------------------------------------------------------------------------------------------
// Мелодия на гамме
// ---------------------------------------------------------------------------------------------------------

/** Максимальный скачок в ступенях пула по уровню */
export const LEAP = [0, 1, 2, 3, 4, 5];

/**
 * Индексы нот мелодии в пуле (отсортирован по высоте). Идёт случайным шагом не дальше leap,
 * чаще вниз-вверх вокруг центра, заканчивает на одной из ступеней end (ближайшей).
 */
export function walk(rng: Rng, poolLen: number, n: number, leap: number, start: number, ends: number[]): number[] {
  const out: number[] = [];
  let cur = Math.max(0, Math.min(poolLen - 1, start));
  out.push(cur);
  let dirBias = rng.chance(0.5) ? 1 : -1;
  for (let i = 1; i < n - 1; i++) {
    let step = rng.range(-leap, leap);
    if (step === 0 && rng.chance(0.6)) step = dirBias;
    if (rng.chance(0.25)) dirBias = -dirBias;
    let next = cur + step;
    if (next < 0 || next >= poolLen) next = cur - step;
    next = Math.max(0, Math.min(poolLen - 1, next));
    out.push(next);
    cur = next;
  }
  if (n > 1) {
    let best = ends[0];
    for (const e of ends) if (Math.abs(e - cur) < Math.abs(best - cur)) best = e;
    out.push(best);
  }
  return out;
}

export function sig(sc: Score): string {
  // отпечаток упражнения для проверки повторов: ноты, длительности и приёмы
  return sc.evs
    .map((e) => `${e.hand ?? 0}:${e.t}:${e.d}:${e.n.map((x) => x.m + (x.s !== undefined ? `@${x.s}.${x.f}` : '')).join(',')}${e.tech ?? ''}${e.bend ?? ''}${e.pm ? 'm' : ''}${e.strum ?? ''}${e.slash ? 's' : ''}${e.chord ?? ''}`)
    .join('|') + `#${sc.beats}${sc.key.sharps}${sc.key.minor ? 'm' : ''}${sc.swing ? 'w' : ''}`;
}

// ---------------------------------------------------------------------------------------------------------
// Аккорды в событиях
// ---------------------------------------------------------------------------------------------------------

export function pitchNotes(ps: Pitch[]): PNote[] {
  return ps.map((p) => toNote(p));
}

export function chordNote(root: Root, q: string, oct: number): PNote[] {
  return chordPitches(root, q, oct).map((p) => toNote(p));
}

export { chordName, keyOf, makeRng, midiOf, restLens };
export type { Stroke, Shape };
