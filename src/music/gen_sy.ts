/**
 * Синтезатор: восемь разделов, 10 000 упражнений. Правая рука пишется на скрипичном стане, левая на басовом;
 * цифры над и под нотами — пальцы (1 — большой, 5 — мизинец).
 */
import {
  chordPitches,
  keyOf,
  keyOfScale,
  midiOf,
  SCALES,
  scaleNotes,
  toNote,
  type Ev,
  type PNote,
  type Pitch,
  type Rng,
  type Root,
  type ScaleSpec,
  type Score,
} from './core';
import { LEAP, sprinkleRests, walk, type Gen, type SectionDef } from './build';
import { MAJOR_KEYS, MINOR_KEYS, patternOrder, progression, romanLine, type BarChord } from './gen_common';
import { TONICS_MAJOR, TONICS_MINOR } from './gen_gt';
import { barDurations } from './rhythm';

const bpmOf = (base: number, level: number, slope = 6, max = 140) => Math.min(max, base + slope * (level - 1));
const nm = (r: Root) => `${'CDEFGAB'[r.l]}${r.a > 0 ? '#' : r.a < 0 ? 'b' : ''}`;

function tries<T>(n: number, f: () => T | null): T | null {
  for (let i = 0; i < n; i++) {
    const v = f();
    if (v) return v;
  }
  return null;
}

interface HC {
  d: number;
  n: PNote[];
  chord?: string;
}

const rest = (d: number): HC => ({ d, n: [] });

/** Октава тоники для правой руки: высокие тоники берём на октаву ниже, чтобы мелодия не уходила далеко за стан */
const rhOct = (t: Root): number => (midiOf({ l: t.l, a: t.a, o: 4 }) >= 67 ? 3 : 4);
/** Для левой руки: от E2 до D#3 */
const lhOct = (t: Root): number => (midiOf({ l: t.l, a: t.a, o: 3 }) >= 55 ? 2 : 3);
const note = (p: Pitch, fing?: string): PNote => toNote(p, fing ? { fing } : undefined);

function toEvs(hand: 0 | 1, bars: HC[][], labels = false): Ev[] {
  const evs: Ev[] = [];
  let t = 0;
  for (const bar of bars) {
    for (const c of bar) {
      const e: Ev = { t, d: c.d, n: c.n, hand };
      if (labels && c.chord) e.chord = c.chord;
      evs.push(e);
      t += c.d;
    }
  }
  return evs;
}

const barSum = (b: HC[]) => b.reduce((a, c) => a + c.d, 0);

/** Простые тональности и тоники для разных уровней */
const EASY_MAJ: Root[] = [{ l: 0, a: 0 }, { l: 4, a: 0 }, { l: 3, a: 0 }];
const EASY_MIN: Root[] = [{ l: 5, a: 0 }, { l: 2, a: 0 }, { l: 1, a: 0 }];

// ---------------------------------------------------------------------------------------------------------
// Аккорды: голосоведение
// ---------------------------------------------------------------------------------------------------------

interface Voicing {
  notes: PNote[];
  inv: number;
  centroid: number;
}

/** Расположение аккорда рядом с target (MIDI) и поближе к предыдущему аккорду */
function voicing(root: Root, q: string, target: number, prev: number | null, invMax: number): Voicing {
  let best: Voicing | null = null;
  let bestCost = Infinity;
  // основное положение: корень в окне от target−8 до target+3, чтобы все аккорды стояли в одном регистре
  const octs = [1, 2, 3, 4, 5].filter((o) => {
    if (invMax > 0) return true;
    const m = midiOf({ l: root.l, a: root.a, o });
    return m >= target - 8 && m <= target + 3;
  });
  for (const oct of octs) {
    const base = chordPitches(root, q, oct);
    for (let inv = 0; inv <= Math.min(invMax, base.length - 1); inv++) {
      const ps = base.map((p, i) => (i < inv ? { ...p, o: p.o + 1 } : p)).sort((a, b) => midiOf(a) - midiOf(b));
      const lo = midiOf(ps[0]);
      const hi = midiOf(ps[ps.length - 1]);
      if (lo < target - 13 || hi > target + 13) continue;
      const c = ps.reduce((a, p) => a + midiOf(p), 0) / ps.length;
      const cost = Math.abs(c - (prev ?? target)) + (inv > 0 ? 0.3 : 0);
      if (cost < bestCost) {
        bestCost = cost;
        best = { notes: ps.map((p) => note(p)), inv, centroid: c };
      }
    }
  }
  if (!best) throw new Error('syChord: нет расположения');
  return best;
}

function addChordFinger(v: Voicing, hand: 0 | 1): void {
  if (v.notes.length !== 3) return;
  const rh = ['1-3-5', '1-2-5', '1-3-5'];
  const lh = ['5-3-1', '5-3-1', '5-2-1'];
  v.notes[0].fing = (hand === 0 ? rh : lh)[v.inv];
}

/** Корень для левой руки: от E2 до D#3, лучше читается в басовом ключе */
function lhRoot(root: Root, up = false): Pitch {
  const pc = (([0, 2, 4, 5, 7, 9, 11][root.l] + root.a) % 12 + 12) % 12;
  const m = 40 + ((pc - 4 + 12) % 12) + (up ? 12 : 0);
  const l = root.l;
  const base = [0, 2, 4, 5, 7, 9, 11][l] + root.a;
  const o = (m - base) / 12 - 1;
  return { l, a: root.a, o };
}

function scaleOf(minor: boolean, harmonic = true): ScaleSpec {
  return minor ? (harmonic ? SCALES.harmonic : SCALES.minor) : SCALES.major;
}

function pickProg(rng: Rng, bars: number, sevenths: number, easy = false): { tonic: Root; minor: boolean; chords: BarChord[] } {
  const minor = rng.chance(0.4);
  const tonic = rng.pick(easy ? (minor ? EASY_MIN : EASY_MAJ) : minor ? MINOR_KEYS : MAJOR_KEYS);
  return { tonic, minor, chords: progression(rng, tonic, minor, bars, sevenths) };
}

// ---------------------------------------------------------------------------------------------------------
// 1. Чтение нот: позиция из пяти пальцев
// ---------------------------------------------------------------------------------------------------------

const EASY_KEYS: [Root, string][] = [
  [{ l: 0, a: 0 }, 'major'], [{ l: 4, a: 0 }, 'major'], [{ l: 3, a: 0 }, 'major'], [{ l: 5, a: 0 }, 'minor'], [{ l: 2, a: 0 }, 'minor'], [{ l: 1, a: 0 }, 'minor'], [{ l: 1, a: 0 }, 'major'], [{ l: 0, a: 0 }, 'minor'],
];

function melodyBars(rng: Rng, level: number, beats: 3 | 4, bars: number, poolLen: number, start: number, ends: number[], mk: (idx: number, d: number, k: number) => PNote[]): HC[][] {
  const durs: number[][] = [];
  for (let b = 0; b < bars; b++) durs.push(barDurations(rng, beats, level));
  const rests = sprinkleRests(rng, durs, level);
  let n = 0;
  rests.forEach((bar) => bar.forEach((r) => !r && n++));
  const idx = walk(rng, poolLen, n, Math.max(1, Math.min(LEAP[level], poolLen - 1)), start, ends);
  let k = 0;
  return durs.map((bar, b) =>
    bar.map((d, i) => {
      if (rests[b][i]) return rest(d);
      const ix = idx[k++];
      return { d, n: mk(ix, d, k) };
    }),
  );
}

const syRead: Gen = (level, _j, rng) => {
  const hand: 0 | 1 = rng.chance(0.65) ? 0 : 1;
  const beats: 3 | 4 = level >= 2 && rng.chance(0.2) ? 3 : 4;
  const bars = level === 1 ? 2 : level === 2 ? rng.pick([2, 4]) : 4;
  const keys = level <= 2 ? EASY_KEYS.slice(0, 6) : level === 3 ? EASY_KEYS : null;
  const [tonic, sk] = keys ? rng.pick(keys) : rng.chance(0.5) ? [rng.pick(TONICS_MAJOR), 'major'] : [rng.pick(TONICS_MINOR), 'harmonic'];
  const spec = SCALES[sk];
  const n = [3, 5, 5, 6, 8][level - 1];
  const base: Pitch = { l: tonic.l, a: tonic.a, o: hand === 0 ? rhOct(tonic) : lhOct(tonic) };
  const pool = scaleNotes(base, spec, n, 0);
  const fixedHand = level <= 3;
  const mk = (ix: number): PNote[] => [note(pool[ix], fixedHand ? String(hand === 0 ? ix + 1 : 5 - ix) : undefined)];
  const start = rng.chance(0.6) ? 0 : Math.floor(n / 2);
  const bs = melodyBars(rng, level, beats, bars, n, start, [0], mk);
  const evs = toEvs(hand, bs);
  const score: Score = { inst: 'sy', beats, bars, key: keyOfScale(tonic.l, tonic.a, spec), evs };
  return {
    score,
    sub: `${hand === 0 ? 'Правая рука' : 'Левая рука'}, ${score.key.label}, ${n} ${n < 5 ? 'ноты' : 'нот'}`,
    tip: `${hand === 0 ? 'Правая рука: большой палец на первой ноте, дальше по пальцу на каждую ноту.' : 'Левая рука: мизинец (5) на первой ноте, большой палец (1) на пятой.'} ${fixedHand ? 'Цифры у нот — номера пальцев: рука стоит на месте и не прыгает. ' : 'Позиция руки меняется: смотри вперёд на несколько нот. '}Называй ноты вслух, потом играй. Начни с ${bpmOf(50, level, 6)} BPM.`,
    bpm: bpmOf(50, level, 6),
  };
};

// ---------------------------------------------------------------------------------------------------------
// 2. Гаммы
// ---------------------------------------------------------------------------------------------------------

/** Аппликатура гамм для простых тональностей (по возрастанию, правая рука) */
const FING_RH: Record<number, number[]> = {
  8: [1, 2, 3, 1, 2, 3, 4, 5],
  15: [1, 2, 3, 1, 2, 3, 4, 1, 2, 3, 1, 2, 3, 4, 5],
};
const FING_LH: Record<number, number[]> = {
  8: [5, 4, 3, 2, 1, 3, 2, 1],
  15: [5, 4, 3, 2, 1, 3, 2, 1, 4, 3, 2, 1, 3, 2, 1],
};
const FING_KEYS = new Set(['0.0.major', '4.0.major', '1.0.major', '5.0.major', '2.0.major', '5.0.minor', '2.0.minor', '1.0.minor', '5.0.harmonic', '2.0.harmonic', '1.0.harmonic']);

const SC_FIRST: Root[] = [{ l: 0, a: 0 }, { l: 4, a: 0 }, { l: 1, a: 0 }, { l: 5, a: 0 }, { l: 2, a: 0 }, { l: 3, a: 0 }];
const SC_SPECS: string[][] = [['major'], ['major', 'minor'], ['major', 'minor', 'harmonic', 'majPent', 'minPent'], ['major', 'minor', 'harmonic', 'majPent', 'minPent', 'dorian', 'mixolydian', 'blues'], ['major', 'minor', 'harmonic', 'majPent', 'minPent', 'dorian', 'mixolydian', 'blues']];
const SC_PAT: string[][] = [['up', 'down', 'updown'], ['up', 'updown', 'down'], ['up', 'updown', 'down', 'threes'], ['up', 'updown', 'down', 'thirds', 'threes', 'fours'], ['updown', 'thirds', 'threes', 'fours', 'skip', 'steps']];

function layoutNotes(notes: PNote[][], d: number, beats: 3 | 4): HC[][] {
  const bt = beats * 12;
  const bars: HC[][] = [];
  let cur: HC[] = [];
  let t = 0;
  notes.forEach((n, i) => {
    const last = i === notes.length - 1;
    const room = bt - (t % bt);
    if (last && room > d) {
      // последняя нота тянется до конца такта
      let len = room;
      const legal = new Set([3, 6, 9, 12, 18, 24, 36, 48]);
      let dd = len;
      while (!legal.has(dd)) dd--;
      cur.push({ d: dd, n });
      t += dd;
      len -= dd;
      while (len > 0) {
        const r = len >= 12 ? 12 : len >= 6 ? 6 : 3;
        cur.push(rest(r));
        t += r;
        len -= r;
      }
    } else {
      cur.push({ d, n });
      t += d;
    }
    if (t % bt === 0) {
      bars.push(cur);
      cur = [];
    }
  });
  if (cur.length) bars.push(cur);
  return bars;
}

const sySc: Gen = (level, _j, rng) => {
  const r = tries(60, () => {
    const sk = rng.pick(SC_SPECS[level - 1]);
    const spec = SCALES[sk];
    const tonic = level === 1 ? rng.pick(SC_FIRST) : rng.pick(spec.minor ? TONICS_MINOR : TONICS_MAJOR);
    const len = spec.degs.length;
    const mode = level <= 1 ? rng.pick(['rh', 'lh']) : level === 2 ? rng.pick(['rh', 'lh', 'rh', 'both']) : level === 3 ? rng.pick(['rh', 'lh', 'both', 'both']) : rng.pick(['both', 'both', 'contrary', 'contrary', 'rh', 'lh']);
    // в противоположном движении ограничиваемся одной октавой: две октавы расходятся слишком далеко
    const octs = mode === 'contrary' ? 1 : level === 1 ? 1 : level === 2 ? rng.pick([1, 1, 2]) : rng.pick([1, 2, 2]);
    const n = len * octs + 1;
    const pattern = rng.pick(SC_PAT[level - 1]);
    const d = level === 1 ? rng.pick([12, 24]) : level === 2 ? rng.pick([12, 6]) : level === 3 ? 6 : rng.pick([6, 3]);
    return { sk, spec, tonic, n, pattern, mode, d, octs };
  });
  if (!r) throw new Error('sySc');
  const { sk, spec, tonic, n, pattern, mode, d, octs } = r;
  const order = patternOrder(pattern, n);
  // начальная октава: чем выше тоника, тем ниже начинаем, чтобы гамма не уходила слишком высоко
  const tonicMidi4 = midiOf({ l: tonic.l, a: tonic.a, o: 4 });
  const oR = tonicMidi4 >= (octs === 2 ? 64 : 67) ? 3 : 4;
  const oL = mode === 'contrary' ? oR : oR - 1;
  const rhPool = scaleNotes({ l: tonic.l, a: tonic.a, o: oR }, spec, n, 0);
  const lhPool = scaleNotes({ l: tonic.l, a: tonic.a, o: oL }, spec, n, 0);
  const lhDown = scaleNotes({ l: tonic.l, a: tonic.a, o: oL }, spec, n, -(n - 1)).reverse(); // от тоники вниз
  const keyTag = `${tonic.l}.${tonic.a}.${sk}`;
  const showFing = FING_KEYS.has(keyTag) && (pattern === 'up' || pattern === 'down' || pattern === 'updown') && (n === 8 || n === 15);
  const beats: 3 | 4 = 4;
  const fingFor = (idx: number, hand: 'rh' | 'lh' | 'cLh'): string | undefined => {
    if (!showFing) return undefined;
    const arr = hand === 'lh' ? FING_LH[n] : FING_RH[n];
    return String(arr[idx]);
  };
  const mkVoice = (pool: Pitch[], hand: 'rh' | 'lh' | 'cLh'): HC[][] => layoutNotes(order.map((i) => [note(pool[i], fingFor(i, hand))]), d, beats);
  const bars: { hand: 0 | 1; bars: HC[][] }[] = [];
  if (mode === 'rh') bars.push({ hand: 0, bars: mkVoice(rhPool, 'rh') });
  else if (mode === 'lh') bars.push({ hand: 1, bars: mkVoice(lhPool, 'lh') });
  else if (mode === 'both') bars.push({ hand: 0, bars: mkVoice(rhPool, 'rh') }, { hand: 1, bars: mkVoice(lhPool, 'lh') });
  else bars.push({ hand: 0, bars: mkVoice(rhPool, 'rh') }, { hand: 1, bars: mkVoice(lhDown, 'cLh') });
  const evs = bars.flatMap((b) => toEvs(b.hand, b.bars));
  const total = bars[0].bars.length;
  const score: Score = { inst: 'sy', beats, bars: total, key: keyOfScale(tonic.l, tonic.a, spec), evs };
  const modeName: Record<string, string> = { rh: 'правая рука', lh: 'левая рука', both: 'две руки вместе (левая на октаву ниже)', contrary: 'две руки в противоположных направлениях' };
  const patName: Record<string, string> = { up: 'вверх', down: 'вниз', updown: 'вверх и вниз', thirds: 'через ступень', threes: 'по три ноты', fours: 'по четыре ноты', skip: 'с перескоком', steps: '«вперёд-назад»' };
  return {
    score,
    sub: `${nm(tonic)}, ${spec.name}, ${octs === 1 ? 'одна октава' : 'две октавы'}, ${modeName[mode]}, ${patName[pattern]}`,
    tip: `${showFing ? 'Цифры — пальцы. Большой палец проходит под рукой на смене позиции, не поднимая кисть. ' : 'Смотри на знаки при ключе: каждая гамма имеет свои чёрные клавиши. '}Играй ровно и связно: каждая нота звучит, пока не начнётся следующая. ${mode === 'contrary' ? 'Обе руки начинают с тоники и расходятся в стороны, пальцы симметричны. ' : ''}Начни с ${bpmOf(50, level, 6, 120)} BPM.`,
    bpm: bpmOf(50, level, 6, 120),
  };
};

// ---------------------------------------------------------------------------------------------------------
// 3. Аккорды и обращения
// ---------------------------------------------------------------------------------------------------------

function chordCells(rng: Rng, level: number, beats: 3 | 4): number[] {
  const bt = beats * 12;
  if (level === 1) return [bt];
  if (level === 2) return beats === 4 ? [24, 24] : [24, 12];
  if (level === 3) return Array.from({ length: beats }, () => 12);
  return barDurations(rng, beats, level);
}

const syChord: Gen = (level, _j, rng) => {
  const beats: 3 | 4 = level >= 2 && rng.chance(0.15) ? 3 : 4;
  const nb = level <= 2 ? rng.pick([4, 4, 6, 8]) : rng.pick([4, 4, 8]);
  const prog = pickProg(rng, nb, level === 4 ? 0.4 : level >= 5 ? 0.7 : 0, level <= 2);
  const mode = level <= 1 ? rng.pick(['rh', 'lh']) : level === 2 ? rng.pick(['rh', 'lh', 'both']) : rng.pick(['rh', 'lh', 'both', 'both']);
  const invMax = level === 1 ? 0 : level === 2 ? 2 : 3;
  const restP = level >= 5 ? 0.12 : 0;
  const rh: HC[][] = [];
  const lh: HC[][] = [];
  let prevR: number | null = null;
  let prevL: number | null = null;
  prog.chords.forEach((c) => {
    const cells = chordCells(rng, level, beats);
    const vr = mode !== 'lh' ? voicing(c.root, c.q, 67, level === 1 ? null : prevR, invMax) : null;
    const vl = mode === 'lh' ? voicing(c.root, c.q, 50, level === 1 ? null : prevL, invMax) : null;
    if (vr) {
      prevR = vr.centroid;
      addChordFinger(vr, 0);
    }
    if (vl) {
      prevL = vl.centroid;
      addChordFinger(vl, 1);
    }
    const bt = beats * 12;
    const barR: HC[] = [];
    const barL: HC[] = [];
    cells.forEach((d, i) => {
      const isRest = i > 0 && d <= 12 && rng.chance(restP);
      if (isRest) {
        barR.push(rest(d));
        barL.push(rest(d));
        return;
      }
      const chord = i === 0 ? c.name : undefined;
      if (vr) barR.push({ d, n: vr.notes.map((x) => ({ ...x })), chord });
      if (vl) barL.push({ d, n: vl.notes.map((x) => ({ ...x })), chord });
      if (mode === 'both') {
        const r = lhRoot(c.root);
        barL.push({ d, n: level >= 4 && rng.chance(0.3) ? [note(r), note({ ...r, o: r.o + 1 })] : [note(r)] });
      }
    });
    void bt;
    if (mode === 'both') {
      // левая рука: по одной ноте на каждое событие правой, барL собран выше
    }
    if (vr) rh.push(barR);
    if (mode === 'both' || vl) lh.push(barL);
  });
  const evs: Ev[] = [];
  if (mode === 'rh' || mode === 'both') evs.push(...toEvs(0, rh, true));
  if (mode === 'lh') evs.push(...toEvs(1, lh, true));
  if (mode === 'both') evs.push(...toEvs(1, lh));
  const key = keyOf(prog.tonic.l, prog.tonic.a, prog.minor);
  const score: Score = { inst: 'sy', beats, bars: nb, key, evs };
  return {
    score,
    sub: `${key.label}: ${prog.chords.map((c) => c.name).join(' – ')}${mode === 'both' ? ', две руки' : mode === 'rh' ? ', правая рука' : ', левая рука'}`,
    tip: `Ставь все пальцы аккорда на клавиши одновременно и нажимай их разом. ${level >= 2 ? 'Обращения подобраны так, чтобы рука почти не двигалась между аккордами: меняются только одна-две ноты. ' : ''}Название над нотой — аккорд, ступени: ${romanLine(prog.chords)}. ${mode === 'both' ? 'Левая рука играет корень, правая — сам аккорд. ' : ''}Начни с ${bpmOf(50, level, 6, 110)} BPM.`,
    bpm: bpmOf(50, level, 6, 110),
  };
};

// ---------------------------------------------------------------------------------------------------------
// 4. Мелодия и аккомпанемент
// ---------------------------------------------------------------------------------------------------------

/** Левая рука: рисунок на такт по аккорду. Возвращает клетки такта */
function lhPattern(rng: Rng, level: number, beats: 3 | 4, c: BarChord, kind: string): HC[] {
  const bt = beats * 12;
  const r = lhRoot(c.root);
  const tones = chordPitches(c.root, c.q.endsWith('7') ? c.q.replace('maj7', 'maj7') : c.q, r.o);
  // тоны в порядке корень, терция, квинта: поднимаем до слышимой позиции не выше октавы
  const T = tones.map((p) => ({ ...p }));
  const oct = { ...r, o: r.o + 1 };
  const R = r;
  const third = T[1];
  const fifth = T[2];
  void rng;
  const mk = (ps: (Pitch | null)[], d: number): HC[] => ps.map((p) => (p ? { d, n: [note(p)] } : rest(d)));
  switch (kind) {
    case 'whole':
      return [{ d: bt, n: [note(R)] }];
    case 'half':
      return beats === 4 ? mk([R, fifth], 24) : [{ d: 24, n: [note(R)] }, { d: 12, n: [note(fifth)] }];
    case 'quarter':
      return mk(beats === 4 ? [R, fifth, R, fifth] : [R, fifth, fifth], 12);
    case 'broken':
      return mk(beats === 4 ? [R, third, fifth, third, R, third, fifth, third] : [R, third, fifth, third, R, third], 6);
    case 'alberti':
      return mk(beats === 4 ? [R, fifth, third, fifth, R, fifth, third, fifth] : [R, fifth, third, fifth, R, fifth], 6);
    case 'octave':
      return mk(beats === 4 ? [R, oct, R, oct, R, oct, R, oct] : [R, oct, R, oct, R, oct], 6);
    case 'rolling':
      return mk(beats === 4 ? [R, third, fifth, oct, fifth, third, R, third, fifth, oct, fifth, third, R, third, fifth, third] : [R, third, fifth, oct, fifth, third, R, third, fifth, oct, fifth, third], 3);
    default:
      return mk([R], bt);
  }
}

const LH_KINDS: string[][] = [['whole'], ['whole', 'half'], ['half', 'quarter', 'whole'], ['quarter', 'broken', 'alberti', 'octave', 'half'], ['broken', 'alberti', 'octave', 'rolling', 'quarter']];

const syMelody: Gen = (level, _j, rng) => {
  const beats: 3 | 4 = level >= 2 && rng.chance(0.18) ? 3 : 4;
  const nb = level <= 2 ? rng.pick([4, 4, 6]) : rng.pick([4, 8]);
  const prog = pickProg(rng, nb, level >= 4 ? 0.2 : 0, level <= 2);
  const spec = scaleOf(prog.minor);
  const len = level <= 2 ? 6 : level === 3 ? 8 : 10;
  const pool = scaleNotes({ l: prog.tonic.l, a: prog.tonic.a, o: rhOct(prog.tonic) }, spec, len, 0);
  const fixed = level <= 2 && len === 6;
  const mk = (ix: number): PNote[] => [note(pool[ix], fixed ? String(Math.min(5, ix + 1)) : undefined)];
  const bs = melodyBars(rng, level, beats, nb, len, rng.chance(0.6) ? 0 : 2, [0], mk);
  const kind = rng.pick(LH_KINDS[level - 1]);
  const lhBars: HC[][] = prog.chords.map((c) => lhPattern(rng, level, beats, c, kind));
  // подпись аккорда над мелодией
  prog.chords.forEach((c, b) => {
    if (bs[b].length) bs[b][0].chord = c.name;
  });
  const evs = [...toEvs(0, bs, true), ...toEvs(1, lhBars)];
  const key = keyOf(prog.tonic.l, prog.tonic.a, prog.minor);
  const score: Score = { inst: 'sy', beats, bars: nb, key, evs };
  const kn: Record<string, string> = { whole: 'нота на весь такт', half: 'корень и квинта половинными', quarter: 'корень и квинта четвертями', broken: 'ломаный аккорд', alberti: 'альбертиев бас', octave: 'октавы', rolling: 'бегущий аккомпанемент' };
  return {
    score,
    sub: `${key.label}: ${prog.chords.map((c) => c.name).join(' – ')}, левая рука — ${kn[kind]}`,
    tip: `Сначала выучи каждую руку отдельно, потом соединяй. Левая рука задаёт ритм и гармонию: играй её ровнее и тише, правая поёт мелодию. Название над нотой — аккорд, под который играет левая рука. Если ошибся, не останавливайся: держи темп и возвращайся на первую долю. Начни с ${bpmOf(50, level, 6, 110)} BPM.`,
    bpm: bpmOf(50, level, 6, 110),
  };
};

// ---------------------------------------------------------------------------------------------------------
// 5. Арпеджио и аккомпанемент
// ---------------------------------------------------------------------------------------------------------

const syArp: Gen = (level, _j, rng) => {
  const beats: 3 | 4 = level >= 3 && rng.chance(0.15) ? 3 : 4;
  const nb = rng.pick([4, 4, 6, 8]);
  const prog = pickProg(rng, nb, level >= 3 ? 0.4 : 0, level <= 2);
  const kind = rng.pick(['quarter', 'broken', 'alberti', 'octave', 'rolling'].slice(0, Math.min(5, 1 + level)));
  const rhKind = level <= 2 ? 'chord' : rng.pick(['chord', 'chord', 'tones', 'none']);
  const lhBars: HC[][] = prog.chords.map((c) => lhPattern(rng, level, beats, c, kind));
  const bt = beats * 12;
  const rhBars: HC[][] = [];
  let prev: number | null = null;
  prog.chords.forEach((c) => {
    if (rhKind === 'chord') {
      const v = voicing(c.root, c.q, 67, prev, 2);
      prev = v.centroid;
      addChordFinger(v, 0);
      rhBars.push([{ d: bt, n: v.notes, chord: c.name }]);
    } else if (rhKind === 'tones') {
      const t = chordPitches(c.root, c.q, 4);
      const pick = rng.pick(t.slice(0, 3));
      rhBars.push(beats === 4 ? [{ d: 24, n: [note(pick)], chord: c.name }, { d: 24, n: [note(rng.pick(t.slice(0, 3)))] }] : [{ d: 36, n: [note(pick)], chord: c.name }]);
    } else rhBars.push([{ d: bt, n: [], chord: c.name }]);
  });
  const evs: Ev[] = [];
  if (rhKind !== 'none') evs.push(...toEvs(0, rhBars, true));
  evs.push(...toEvs(1, lhBars, rhKind === 'none'));
  const key = keyOf(prog.tonic.l, prog.tonic.a, prog.minor);
  const score: Score = { inst: 'sy', beats, bars: nb, key, evs };
  const kn: Record<string, string> = { quarter: 'корень и квинта четвертями', broken: 'ломаный аккорд', alberti: 'альбертиев бас', octave: 'октавы', rolling: 'бегущие шестнадцатые' };
  return {
    score,
    sub: `${key.label}: ${prog.chords.map((c) => c.name).join(' – ')}, ${kn[kind]}`,
    tip: `Левая рука играет аккорд по одной ноте — «раскладывает» его, правая ${rhKind === 'chord' ? 'держит аккорд' : rhKind === 'tones' ? 'играет звуки аккорда' : 'отдыхает'}. Все звуки одного аккорда должны звучать вместе: не отпускай клавиши раньше времени. Корень каждого аккорда указан над нотами. Начни с ${bpmOf(50, level, 6, 110)} BPM.`,
    bpm: bpmOf(50, level, 6, 110),
  };
};

// ---------------------------------------------------------------------------------------------------------
// 6. Аккомпанемент для песен
// ---------------------------------------------------------------------------------------------------------

const syComp: Gen = (level, _j, rng) => {
  const beats: 3 | 4 = level >= 2 && rng.chance(0.15) ? 3 : 4;
  const nb = rng.pick([4, 4, 8]);
  const prog = pickProg(rng, nb, level <= 2 ? 0 : level === 3 ? 0.5 : 1);
  const restP = [0, 0.05, 0.12, 0.16, 0.2][level - 1];
  const pat = barDurations(rng, beats, level);
  const alt = level >= 3 && rng.chance(0.5) ? barDurations(rng, beats, level) : pat;
  const rhBars: HC[][] = [];
  const lhBars: HC[][] = [];
  let prev: number | null = null;
  const bt = beats * 12;
  prog.chords.forEach((c, b) => {
    const v = voicing(c.root, c.q, 66, prev, 3);
    prev = v.centroid;
    addChordFinger(v, 0);
    const cells = b === nb - 1 ? alt : pat;
    rhBars.push(
      cells.map((d, i) => {
        if (i > 0 && d <= 6 && rng.chance(restP)) return rest(d);
        const n = v.notes.map((x) => ({ ...x }));
        return { d, n, chord: i === 0 ? c.name : undefined };
      }),
    );
    const r = lhRoot(c.root);
    const fifth = chordPitches(c.root, c.q, r.o)[2];
    if (level <= 1) lhBars.push([{ d: bt, n: [note(r)] }]);
    else if (beats === 4) lhBars.push([{ d: 24, n: [note(r)] }, { d: 24, n: [note(level >= 3 ? fifth : r)] }]);
    else lhBars.push([{ d: 24, n: [note(r)] }, { d: 12, n: [note(fifth)] }]);
  });
  const evs = [...toEvs(0, rhBars, true), ...toEvs(1, lhBars)];
  const key = keyOf(prog.tonic.l, prog.tonic.a, prog.minor);
  const score: Score = { inst: 'sy', beats, bars: nb, key, evs };
  return {
    score,
    sub: `${key.label}: ${prog.chords.map((c) => c.name).join(' – ')}`,
    tip: `Так аккомпанируют песням: правая рука отбивает ритм аккордами, левая играет басовые ноты. Следи, чтобы правая рука не тянулась за левой: у каждой свой ритм. ${level >= 4 ? 'Аккорды с септимой звучат мягче и «джазовее»; рука плавно перемещается между ними. ' : ''}Ступени: ${romanLine(prog.chords)}. Начни с ${bpmOf(55, level, 6, 120)} BPM.`,
    bpm: bpmOf(55, level, 6, 120),
  };
};

// ---------------------------------------------------------------------------------------------------------
// 7. Ритм
// ---------------------------------------------------------------------------------------------------------

const syRhythm: Gen = (level, _j, rng) => {
  const beats: 3 | 4 = level >= 2 && rng.chance(0.2) ? 3 : 4;
  const nb = level <= 2 ? 2 : rng.pick([2, 3, 4]);
  const tonic = rng.pick(rng.chance(0.5) ? TONICS_MAJOR : TONICS_MINOR);
  const minor = TONICS_MINOR.includes(tonic);
  const spec = scaleOf(minor, false);
  const rhPool = scaleNotes({ l: tonic.l, a: tonic.a, o: rhOct(tonic) }, spec, 5, 0);
  const lhPool = scaleNotes({ l: tonic.l, a: tonic.a, o: lhOct(tonic) }, spec, 5, 0);
  const restP = [0, 0.05, 0.1, 0.14, 0.18][level - 1];
  const rhBars: HC[][] = [];
  const lhBars: HC[][] = [];
  const lhLevel = Math.max(1, level - 2);
  const lhCells = barDurations(rng, beats, lhLevel);
  const rhPat = Array.from({ length: Math.min(nb, 2) }, () => barDurations(rng, beats, level));
  const rhIdx = level >= 3 ? [0, 2, 4, 2] : [0, 0, 0, 0];
  const lhIdx = level >= 2 && rng.chance(0.5) ? [0, 4] : [0];
  for (let b = 0; b < nb; b++) {
    const ds = rhPat[b % rhPat.length];
    const pr = rhPool[rhIdx[b % 4]];
    rhBars.push(ds.map((d, i) => (i > 0 && d <= 6 && rng.chance(restP) ? rest(d) : { d, n: [note(pr)] })));
    lhBars.push(lhCells.map((d, i) => ({ d, n: [note(lhPool[lhIdx[i % lhIdx.length]])] })));
  }
  const evs = [...toEvs(0, rhBars), ...toEvs(1, lhBars)];
  const score: Score = { inst: 'sy', beats, bars: nb, key: keyOfScale(tonic.l, tonic.a, spec), evs };
  return {
    score,
    sub: `${nm(tonic)} ${spec.name}: ритм правой и левой руки`,
    tip: `Здесь важен ритм, а не ноты. Сначала простучи ритм каждой руки по очереди (хлопком или пальцем по столу), считая вслух «раз-и-два-и», потом играй двумя руками. Левая рука проще: держи ровную пульсацию, а правая выполняет рисунок. Начни с ${bpmOf(50, level, 6, 110)} BPM.`,
    bpm: bpmOf(50, level, 6, 110),
  };
};

// ---------------------------------------------------------------------------------------------------------
// 8. Две руки вместе
// ---------------------------------------------------------------------------------------------------------

const HANDS_KINDS: string[][] = [['answer', 'ostinato'], ['answer', 'ostinato', 'contrary'], ['answer', 'ostinato', 'contrary', 'canon'], ['ostinato', 'contrary', 'canon', 'thirds'], ['ostinato', 'contrary', 'canon', 'thirds', 'answer']];

const syHands: Gen = (level, _j, rng) => {
  const kind = rng.pick(HANDS_KINDS[level - 1]);
  const easy = level <= 2;
  const minor = rng.chance(0.4);
  const tonic = rng.pick(easy ? (minor ? EASY_MIN : EASY_MAJ) : minor ? TONICS_MINOR : TONICS_MAJOR);
  const spec = scaleOf(minor, level >= 4 ? rng.chance(0.5) : false);
  const key = keyOfScale(tonic.l, tonic.a, spec);
  const mkPool = (o: number, n: number, i0 = 0) => scaleNotes({ l: tonic.l, a: tonic.a, o: o === 4 ? rhOct(tonic) : lhOct(tonic) }, spec, n, i0);
  const beats: 3 | 4 = 4;
  const bt = 48;
  let rhBars: HC[][] = [];
  let lhBars: HC[][] = [];
  let name = '';
  let tip = '';
  switch (kind) {
    case 'answer': {
      const nb = rng.pick([2, 4]);
      const rhPool = mkPool(4, 6);
      const lhPool = mkPool(3, 6);
      for (let b = 0; b < nb; b++) {
        const first = b % 2 === 0;
        const mkHalf = (pool: Pitch[]): HC[] => {
          const cell = rng.pick([[24], [12, 12], [12, 6, 6], [6, 6, 12], [6, 6, 6, 6]].filter((c) => c.length <= level + 1));
          return cell.map((d) => ({ d, n: [note(rng.pick(pool))] }));
        };
        const h1 = mkHalf(first ? rhPool : lhPool);
        const h2 = mkHalf(first ? lhPool : rhPool);
        // каждый такт: первая половина у одной руки, вторая у другой
        if (first) {
          rhBars.push([...h1, rest(24)]);
          lhBars.push([rest(24), ...h2]);
        } else {
          lhBars.push([...h1, rest(24)]);
          rhBars.push([rest(24), ...h2]);
        }
      }
      name = 'руки отвечают друг другу';
      tip = 'Руки играют по очереди, как два собеседника: первая половина такта у одной руки, вторая у другой. Пока играет одна рука, вторая ждёт на месте. Считай вслух, чтобы не пропустить свою долю.';
      break;
    }
    case 'ostinato': {
      const nb = rng.pick([4, 4, 8]);
      const lhPool = mkPool(3, 6);
      const rhPool = mkPool(4, 8);
      const pat = rng.pick([[0, 4], [0, 2, 4, 2], [0, 4, 2, 4], [0, 0, 4, 4]]);
      const dd = pat.length === 2 ? 24 : 12;
      const mk = (ix: number): PNote[] => [note(rhPool[ix])];
      rhBars = melodyBars(rng, level, beats, nb, 8, rng.chance(0.5) ? 0 : 4, [0], mk);
      lhBars = Array.from({ length: nb }, () => pat.map((i) => ({ d: dd, n: [note(lhPool[i])] })));
      name = 'левая рука повторяет рисунок';
      tip = 'Левая рука играет один и тот же короткий рисунок (остинато) на протяжении всего упражнения и не должна сбиваться, пока правая поёт мелодию. Сначала доведи левую до автоматизма.';
      break;
    }
    case 'contrary': {
      const n = level <= 2 ? 5 : 8;
      const pattern = rng.pick(level <= 3 ? ['up', 'updown'] : ['up', 'updown', 'thirds', 'threes']);
      const order = patternOrder(pattern, n);
      const rh = mkPool(4, n);
      const lh = mkPool(3, n, -(n - 1)).reverse();
      const d = level <= 2 ? 12 : rng.pick([12, 6]);
      rhBars = layoutNotes(order.map((i) => [note(rh[i], n <= 8 && (pattern === 'up' || pattern === 'updown') && FING_KEYS.has(`${tonic.l}.${tonic.a}.${spec === SCALES.major ? 'major' : spec === SCALES.harmonic ? 'harmonic' : 'minor'}`) && n === 8 ? String(FING_RH[8][i]) : undefined)]), d, beats);
      lhBars = layoutNotes(order.map((i) => [note(lh[i])]), d, beats);
      name = 'руки в противоположные стороны';
      tip = 'Обе руки начинают с тоники и расходятся: правая идёт вверх, левая вниз. Пальцы работают симметрично — большие пальцы первыми, мизинцы последними. Следи, чтобы звуки обеих рук совпадали по времени.';
      break;
    }
    case 'canon': {
      const mb = rng.pick([2, 3]);
      const pool = mkPool(4, 8);
      const mk = (ix: number): PNote[] => [note(pool[ix])];
      const mel = melodyBars(rng, Math.min(level, 3), beats, mb, 8, 0, [0], mk);
      const low = mel.map((bar) => bar.map((c) => ({ d: c.d, n: c.n.map((x) => note({ l: x.l, a: x.a, o: x.o - 1 })) })));
      rhBars = [...mel, [rest(bt)]];
      lhBars = [[rest(bt)], ...low];
      name = 'канон: левая рука повторяет за правой';
      tip = 'Левая рука повторяет мелодию правой на октаву ниже и на один такт позже. Это канон: две одинаковые линии, которые догоняют друг друга. Слушай обе руки сразу.';
      break;
    }
    default: {
      // параллельные терции в правой, левая рука — опорные ноты
      const nb = rng.pick([4, 4, 6]);
      const pool = mkPool(4, 9);
      const lhPool = mkPool(3, 5);
      const mk = (ix: number): PNote[] => [note(pool[ix]), note(pool[ix + 2])];
      rhBars = melodyBars(rng, Math.min(level, 3), beats, nb, 7, 0, [0], mk);
      lhBars = Array.from({ length: nb }, (_, b) => (b % 2 === 0 ? [{ d: bt, n: [note(lhPool[0])] }] : [{ d: 24, n: [note(lhPool[4])] }, { d: 24, n: [note(lhPool[0])] }]));
      name = 'правая рука играет терциями';
      tip = 'В правой руке ноты звучат парами через одну ступень (терции): нажимай обе клавиши одновременно. Левая рука играет опорные ноты тоники и квинты. Терции звучат красиво, только если пальцы нажимают одновременно.';
    }
  }
  const nbars = Math.max(rhBars.length, lhBars.length);
  const fix = (bs: HC[][]) => bs.filter((b) => barSum(b) === bt);
  rhBars = fix(rhBars);
  lhBars = fix(lhBars);
  if (rhBars.length !== nbars || lhBars.length !== nbars) throw new Error('syHands: рассинхрон тактов');
  const evs = [...toEvs(0, rhBars), ...toEvs(1, lhBars)];
  const score: Score = { inst: 'sy', beats, bars: nbars, key, evs };
  return { score, sub: `${key.label}, ${name}`, tip: `${tip} Начни с ${bpmOf(50, level, 6, 110)} BPM.`, bpm: bpmOf(50, level, 6, 110) };
};

// ---------------------------------------------------------------------------------------------------------

export const SY_SECTIONS: SectionDef[] = [
  { key: 'read', label: 'Чтение нот', about: 'Первые мелодии в позиции из пяти пальцев: правая рука, левая рука, пальцы подписаны.', count: 800, w: [0.5, 1, 1.2, 1.3, 1.3], gen: syRead },
  { key: 'scale', label: 'Гаммы', about: 'Гаммы в одну и две октавы: одной рукой, двумя вместе, в противоположных направлениях.', count: 1400, w: [0.12, 1, 1.2, 1.3, 1.3], gen: sySc },
  { key: 'chord', label: 'Аккорды и обращения', about: 'Трезвучия и септаккорды в обращениях, переходы между ними по кратчайшему пути.', count: 1500, w: [0.6, 1, 1.1, 1.1, 1.1], gen: syChord },
  { key: 'melody', label: 'Мелодия и аккомпанемент', about: 'Правая рука поёт мелодию, левая аккомпанирует: бас, квинта, ломаные аккорды.', count: 1500, gen: syMelody },
  { key: 'arp', label: 'Арпеджио и аккомпанемент', about: 'Рисунки левой руки: альбертиев бас, ломаные аккорды, октавы; правая держит аккорд.', count: 1400, gen: syArp },
  { key: 'comp', label: 'Аккомпанемент для песен', about: 'Ритмичные аккорды правой руки и басовые ноты левой: поп и джазовые прогрессии.', count: 1200, gen: syComp },
  { key: 'rhythm', label: 'Ритм двух рук', about: 'Разные ритмы в правой и левой руке на простых звуках.', count: 800, gen: syRhythm },
  { key: 'hands', label: 'Две руки вместе', about: 'Вопрос-ответ, остинато, противоположное движение, канон, терции.', count: 1400, gen: syHands },
];

void [keyOfScale, MAJOR_KEYS, MINOR_KEYS];
