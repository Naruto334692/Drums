/**
 * Общие части генераторов: тональности, последовательности аккордов, бой, мелодия по гамме, пробег по гамме.
 */
import {
  chordName,
  degreePitch,
  diatonicChord,
  midiOf,
  PPQ,
  ROMAN,
  scaleNotes,
  STEPS,
  toNote,
  type Ev,
  type PNote,
  type Pitch,
  type Rng,
  type Root,
  type ScaleSpec,
} from './core';
import { choosePos, formNotes, playableSet, type ChordForm, type Pos } from './fretboard';
import { barDurations, restLens, soundThenRest, strumPattern, type Stroke } from './rhythm';

export const root = (l: number, a = 0): Root => ({ l, a });

export const MAJOR_KEYS: Root[] = [root(0), root(4), root(1), root(5), root(2), root(3), root(6, -1), root(2, -1)];
export const MINOR_KEYS: Root[] = [root(5), root(2), root(1), root(6), root(4), root(0), root(3, 1)];

// ---------------------------------------------------------------------------------------------------------
// Последовательности аккордов
// ---------------------------------------------------------------------------------------------------------

export interface BarChord {
  root: Root;
  q: string;
  name: string;
  roman: string;
}

type Deg = number | [number, 'V'];

const MAJOR_PROGS: Deg[][] = [
  [0, 3, 4, 0],
  [0, 4, 5, 3],
  [5, 3, 0, 4],
  [0, 5, 3, 4],
  [0, 3, 0, 4],
  [0, 3, 4, 3],
  [0, 2, 3, 4],
  [1, 4, 0, 0],
  [0, 4, 3, 4],
  [0, 5, 1, 4],
  [3, 4, 2, 5],
  [0, 3, 5, 4],
];
const MINOR_PROGS: Deg[][] = [
  [0, 5, 6, 0],
  [0, 3, [4, 'V'], 0],
  [0, 6, 5, [4, 'V']],
  [0, 3, 6, 2],
  [0, 5, 2, 6],
  [0, 3, 0, [4, 'V']],
  [0, 2, 6, 3],
  [0, 6, 3, [4, 'V']],
  [0, 0, 3, [4, 'V']],
  [0, 4, 5, 6],
];

export function progression(rng: Rng, tonic: Root, minor: boolean, bars: number, sevenths: number): BarChord[] {
  const set = minor ? MINOR_PROGS : MAJOR_PROGS;
  let degs: Deg[] = [...rng.pick(set)];
  if (bars > 4) degs = degs.concat(rng.pick(set));
  if (rng.chance(0.5)) {
    // свободная последовательность: начинаем с тоники, соседние аккорды разные, кончаем на тонике или доминанте
    const pool: Deg[] = minor ? [0, 2, 3, [4, 'V'], 5, 6] : [0, 1, 2, 3, 4, 5];
    const key = (d: Deg) => (Array.isArray(d) ? d[0] + 0.5 : d);
    degs = [0];
    for (let i = 1; i < bars; i++) {
      let d: Deg;
      do d = rng.pick(pool);
      while (key(d) === key(degs[i - 1]) || (i === bars - 1 && key(d) !== 0 && key(d) !== 4 && key(d) !== 4.5));
      degs.push(d);
    }
  }
  degs = degs.slice(0, bars);
  while (degs.length < bars) degs.push(degs[degs.length - 1]);
  const steps = minor ? STEPS.minor : STEPS.major;
  return degs.map((d) => {
    const deg = Array.isArray(d) ? d[0] : d;
    const useSev = sevenths > 0 && rng.chance(sevenths);
    const c = Array.isArray(d) ? diatonicChord(tonic, STEPS.harmonic, deg, useSev) : diatonicChord(tonic, steps, deg, useSev);
    let rn = ROMAN[deg];
    if (c.q.startsWith('m') || c.q === 'dim') rn = rn.toLowerCase();
    if (c.q.endsWith('7')) rn += c.q === 'maj7' ? 'maj7' : '7';
    return { root: c.root, q: c.q, name: chordName(c.root, c.q), roman: rn };
  });
}

export const romanLine = (ch: BarChord[]): string => ch.map((c) => c.roman).join('–');

// ---------------------------------------------------------------------------------------------------------
// Бой и перебор
// ---------------------------------------------------------------------------------------------------------

export interface Seg {
  /** начало и длина отрезка в тиках */
  t: number;
  len: number;
  form: ChordForm | null;
  name: string;
  pat: Stroke[];
  /** тиков на слот рисунка */
  slot: number;
}

/** События боя по отрезкам: рисунок боя на каждый отрезок, аккорд на отрезок */
export function strumSegs(segs: Seg[], tuning: number[], bt: number, extra?: (seg: number, hit: number) => Partial<Ev> | undefined): Ev[] {
  const evs: Ev[] = [];
  segs.forEach((seg, si) => {
    const notes = seg.form ? formNotes(seg.form, tuning) : [];
    const hits = seg.pat.map((s, i) => (s === '-' ? -1 : i)).filter((i) => i >= 0);
    hits.forEach((i, h) => {
      const t = seg.t + i * seg.slot;
      const end = h + 1 < hits.length ? seg.t + hits[h + 1] * seg.slot : seg.t + seg.len;
      const ex: Partial<Ev> = { slash: true, strum: seg.pat[i] as 'D' | 'U', ...(extra?.(si, h) ?? {}) };
      if (h === 0 && (si === 0 || segs[si - 1].name !== seg.name || seg.t % bt === 0)) ex.chord = seg.name;
      evs.push(...soundThenRest(t, end - t, notes, ex));
    });
  });
  return evs;
}

export function strumArrows(p: Stroke[]): string {
  return p.map((s) => (s === 'D' ? '↓' : s === 'U' ? '↑' : '·')).join(' ');
}

export { strumPattern };

// ---------------------------------------------------------------------------------------------------------
// Мелодия по пулу нот
// ---------------------------------------------------------------------------------------------------------

export interface PoolNote {
  p: Pitch;
  pos?: Pos;
}

/** Ноты гаммы в диапазоне MIDI lo…hi (по возрастанию) */
export function scaleInRange(tonic: Root, spec: ScaleSpec, lo: number, hi: number): Pitch[] {
  const out: Pitch[] = [];
  // тоника в октавах от 0 до 6: берём нужный отрезок
  const base: Pitch = { l: tonic.l, a: tonic.a, o: 0 };
  const all = scaleNotes(base, spec, spec.degs.length * 8, 0);
  for (const p of all) {
    const m = midiOf(p);
    if (m >= lo && m <= hi) out.push(p);
  }
  return out;
}

export function noteOf(p: Pitch, pos?: Pos | null, extra?: Partial<PNote>): PNote {
  return toNote(p, { ...(pos ? { s: pos.s, f: pos.f } : {}), ...extra });
}

/** Лады на каждую ноту и номера пальцев для позиции (один палец на лад) */
export function fingerFor(f: number, lo: number): string {
  return f === 0 ? '0' : String(f - lo + 1);
}

// ---------------------------------------------------------------------------------------------------------
// Пробег по гамме
// ---------------------------------------------------------------------------------------------------------

/** Подходящие отрезки гаммы в окне ладов: от тоники вверх, все ноты играбельны */
export function scaleRuns(tonic: Root, spec: ScaleSpec, tuning: number[], lo: number, hi: number, minLen: number, strings?: number[]): Pitch[][] {
  const ok = new Set(playableSet(tuning, lo, hi, lo <= 2, strings));
  const len = spec.degs.length;
  const base: Pitch = { l: tonic.l, a: tonic.a, o: 1 };
  const all = scaleNotes(base, spec, len * 6, 0);
  const runs: Pitch[][] = [];
  for (let i = 0; i < all.length; i += len) {
    // от этой тоники вверх, пока играбельно
    const cur: Pitch[] = [];
    for (let k = i; k < all.length && ok.has(midiOf(all[k])); k++) cur.push(all[k]);
    if (cur.length >= minLen) runs.push(cur);
  }
  return runs;
}

/** Порядок нот по узору: индексы в отрезке длиной n */
export function patternOrder(kind: string, n: number): number[] {
  const up = Array.from({ length: n }, (_, i) => i);
  switch (kind) {
    case 'up':
      return up;
    case 'updown':
      return [...up, ...up.slice(0, -1).reverse()];
    case 'down':
      return [...up].reverse();
    case 'thirds': {
      const o: number[] = [];
      for (let i = 0; i + 2 < n; i++) o.push(i, i + 2);
      return o;
    }
    case 'threes': {
      const o: number[] = [];
      for (let i = 0; i + 2 < n; i++) o.push(i, i + 1, i + 2);
      return o;
    }
    case 'fours': {
      const o: number[] = [];
      for (let i = 0; i + 3 < n; i++) o.push(i, i + 1, i + 2, i + 3);
      return o;
    }
    case 'skip': {
      const o: number[] = [];
      for (let i = 0; i + 3 < n; i++) o.push(i, i + 3);
      return o;
    }
    case 'steps': {
      const o: number[] = [];
      for (let i = 0; i + 1 < n; i++) o.push(i, i + 1, i);
      return o;
    }
    default:
      return up;
  }
}

/**
 * Раскладывает ноты одной длительности по тактам. Если последний такт неполный, последняя нота растягивается
 * до конца такта (насколько позволяют допустимые длительности), остаток паузой.
 */
export function layoutEven(notes: PNote[][], d: number, beats: 3 | 4, extra?: (i: number) => Partial<Ev> | undefined): { evs: Ev[]; bars: number } {
  const bt = beats * PPQ;
  const evs: Ev[] = [];
  let t = 0;
  notes.forEach((n, i) => {
    // последняя нота: заполняем остаток такта
    const last = i === notes.length - 1;
    const room = bt - (t % bt);
    if (last && room > d) {
      evs.push(...soundThenRest(t, room, n, extra?.(i)));
      t += room;
    } else {
      evs.push({ t, d, n, ...(extra?.(i) ?? {}) });
      t += d;
    }
  });
  const bars = Math.ceil(t / bt);
  return { evs, bars };
}

export { barDurations, degreePitch, restLens, soundThenRest };
