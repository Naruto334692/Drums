/**
 * Движки, общие для нескольких инструментов: мелодия по гамме в окне ладов и пробег по гамме.
 */
import { keyOf, keyOfScale, makeRng, midiOf, PPQ, SCALES, type Ev, type InstId, type PNote, type Pitch, type Rng, type Root, type Score, type ScaleSpec } from './core';
import { barTicks, checkBars, sprinkleRests, walk, LEAP } from './build';
import { choosePos, placesIn, type Pos } from './fretboard';
import { fingerFor, layoutEven, noteOf, patternOrder, scaleInRange, scaleRuns } from './gen_common';
import { barDurations } from './rhythm';

export interface MelodyOpts {
  inst: InstId;
  tuning: number[];
  rng: Rng;
  level: number;
  tonic: Root;
  spec: ScaleSpec;
  lo: number;
  hi: number;
  strings?: number[];
  bars: number;
  beats: 3 | 4;
  /** Номера пальцев (позиция: один палец на лад) */
  fingers?: boolean;
  /** Не выходить за этот диапазон звуков (MIDI) */
  range?: [number, number];
  /** Прибавка к скачку, ступеней */
  leapPlus?: number;
}

/** Мелодия по гамме в окне ладов; null, если в окне слишком мало нот */
export function melodyScore(o: MelodyOpts): { score: Score; count: number } | null {
  const { rng, tuning, level } = o;
  const top = tuning[tuning.length - 1] + o.hi;
  const [rlo, rhi] = o.range ?? [tuning[0], top];
  const all = scaleInRange(o.tonic, o.spec, rlo, Math.min(rhi, top));
  const pool: Pitch[] = all.filter((p) => placesIn(midiOf(p), tuning, o.lo, o.hi, o.lo <= 2, o.strings).length > 0);
  if (pool.length < 5) return null;
  // подряд идущие по гамме ноты: берём самый длинный отрезок без пропусков по ступеням
  const idxAll = pool.map((p) => all.indexOf(p));
  let best: number[] = [];
  let cur: number[] = [];
  idxAll.forEach((v, i) => {
    if (i > 0 && v === idxAll[i - 1] + 1) cur.push(i);
    else cur = [i];
    if (cur.length > best.length) best = [...cur];
  });
  if (best.length < 5) return null;
  const run = best.map((i) => pool[i]);

  const durs: number[][] = [];
  for (let b = 0; b < o.bars; b++) durs.push(barDurations(rng, o.beats, level));
  const rests = sprinkleRests(rng, durs, level);
  let n = 0;
  rests.forEach((bar) => bar.forEach((r) => !r && n++));
  const tonics = run.map((p, i) => (p.l === o.tonic.l && p.a === o.tonic.a ? i : -1)).filter((i) => i >= 0);
  const ends = tonics.length ? tonics : [0];
  const mid = Math.floor(run.length / 2);
  const startCand = ends.reduce((a, b) => (Math.abs(b - mid) < Math.abs(a - mid) ? b : a), ends[0]);
  const idx = walk(rng, run.length, n, Math.min(LEAP[level] + (o.leapPlus ?? 0), run.length - 1), startCand, ends);

  let prev: Pos | undefined;
  let k = 0;
  const flat: boolean[] = rests.flat();
  const events: Ev[] = [];
  let t = 0;
  let di = 0;
  durs.forEach((bar) =>
    bar.forEach((d) => {
      if (flat[di]) events.push({ t, d, n: [] });
      else {
        const p = run[idx[k++]];
        const pos = choosePos(midiOf(p), tuning, o.lo, o.hi, prev, o.strings);
        if (pos) prev = pos;
        events.push({ t, d, n: [noteOf(p, pos, o.fingers && pos ? { fing: fingerFor(pos.f, o.lo) } : undefined)] });
      }
      t += d;
      di++;
    }),
  );
  const score: Score = { inst: o.inst, beats: o.beats, bars: o.bars, key: keyOfScale(o.tonic.l, o.tonic.a, o.spec), evs: events };
  return { score, count: n };
}

export interface RunOpts {
  inst: InstId;
  tuning: number[];
  rng: Rng;
  level: number;
  tonic: Root;
  specKey: string;
  lo: number;
  hi: number;
  pattern: string;
  /** длительность каждой ноты */
  d: number;
  maxBars: number;
  beats: 3 | 4;
  minLen: number;
  fingers?: boolean;
  strings?: number[];
}

/** Гамма по узору в окне ладов. null, если подходящего отрезка нет */
export function scaleRunScore(o: RunOpts): { score: Score; notes: number; run: Pitch[] } | null {
  const spec = SCALES[o.specKey];
  const runs = scaleRuns(o.tonic, spec, o.tuning, o.lo, o.hi, o.minLen, o.strings);
  if (!runs.length) return null;
  const run = o.rng.pick(runs);
  const bt = barTicks(o.beats);
  const maxNotes = Math.floor((o.maxBars * bt) / o.d);
  // самый длинный отрезок, который укладывается
  let n = Math.min(run.length, spec.degs.length * 2 + 1);
  let order = patternOrder(o.pattern, n);
  while (n > o.minLen && order.length > maxNotes) {
    n--;
    order = patternOrder(o.pattern, n);
  }
  if (order.length > maxNotes || order.length < 4) return null;
  let prev: Pos | undefined;
  const notes: PNote[][] = order.map((i) => {
    const p = run[i];
    const pos = choosePos(midiOf(p), o.tuning, o.lo, o.hi, prev, o.strings);
    if (pos) prev = pos;
    return [noteOf(p, pos, o.fingers && pos ? { fing: fingerFor(pos.f, o.lo) } : undefined)];
  });
  // замыкаем гамму: конечная нота — тоника, если узор заканчивается не на ней
  const { evs, bars } = layoutEven(notes, o.d, o.beats);
  const score: Score = { inst: o.inst, beats: o.beats, bars, key: keyOfScale(o.tonic.l, o.tonic.a, spec), evs };
  return { score, notes: order.length, run };
}

export { checkBars, keyOf, makeRng, PPQ };
