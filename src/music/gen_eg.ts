/**
 * Электрогитара: восемь разделов, 10 000 упражнений. Строй тот же, что у гитары (E A D G B E),
 * ноты записаны в скрипичном ключе на октаву выше звучания, под ними табулатура.
 */
import { chordName, keyOf, keyOfScale, midiOf, PPQ, SCALES, spellMidi, toNote, type Ev, type PNote, type Pitch, type Rng, type Root, type Score } from './core';
import { barTicks, type Gen, type Made, type SectionDef } from './build';
import { choosePos, shapeOf, TUNING_GUITAR, type ChordForm, type Pos } from './fretboard';
import { MAJOR_KEYS, MINOR_KEYS, progression, romanLine, scaleInRange, strumArrows, strumPattern, strumSegs, type Seg } from './gen_common';
import { shapesOf, scaleSection, strumSection, TONICS_MAJOR, TONICS_MINOR, pickProgression } from './gen_gt';
import { melodyScore } from './gen_melody';
import { addBends, addTech, hasPm, IV, intervalPitch, pcsOf, powerNotes, spellOnLetter, techLegend } from './gen_lines';
import { barDurations } from './rhythm';

const TG = TUNING_GUITAR;
const bpmOf = (base: number, level: number, slope = 7, max = 160) => Math.min(max, base + slope * (level - 1));
const nm = (r: Root) => `${'CDEFGAB'[r.l]}${r.a > 0 ? '#' : r.a < 0 ? 'b' : ''}`;

function tries<T>(n: number, f: () => T | null): T | null {
  for (let i = 0; i < n; i++) {
    const v = f();
    if (v) return v;
  }
  return null;
}

// ---------------------------------------------------------------------------------------------------------
// 1. Пауэр-аккорды и риффы
// ---------------------------------------------------------------------------------------------------------

const POWER_SPECS: string[][] = [
  ['minPent', 'minor'],
  ['minPent', 'minor', 'majPent', 'major'],
  ['minPent', 'minor', 'dorian', 'mixolydian', 'major'],
  ['minPent', 'minor', 'dorian', 'mixolydian', 'harmonic', 'blues'],
  ['minPent', 'minor', 'dorian', 'mixolydian', 'harmonic', 'blues', 'major'],
];

const egPower: Gen = (level, _j, rng) => {
  const beats: 3 | 4 = level >= 3 && rng.chance(0.12) ? 3 : 4;
  const bars = level <= 2 ? rng.pick([2, 4]) : rng.pick([4, 4, 8]);
  const r = tries(60, () => {
    const sk = rng.pick(POWER_SPECS[level - 1]);
    const spec = SCALES[sk];
    const tonic = rng.pick(spec.minor ? TONICS_MINOR : TONICS_MAJOR);
    const pool = scaleInRange(tonic, spec, 40, 57);
    return pool.length >= 5 ? { sk, spec, tonic, pool } : null;
  });
  if (!r) throw new Error('egPower: нет пула');
  const { spec, tonic, pool } = r;
  const sPref = rng.chance(0.6) ? 0 : 1;
  const posOf = (m: number): number => {
    const f0 = m - TG[0];
    const f1 = m - TG[1];
    if (sPref === 0) return f0 <= 12 ? 0 : 1;
    return f1 >= 0 ? 1 : 0;
  };
  const tonicIdx = Math.max(0, pool.findIndex((p) => p.l === tonic.l && p.a === tonic.a));
  const leap = [0, 1, 2, 3, 4][level - 1] + 1;
  const mv = [0, 0.12, 0.28, 0.4, 0.5][level - 1];
  const pcP = [1, 0.8, 0.6, 0.5, 0.45][level - 1];
  const restP = level >= 3 ? 0.1 : 0;
  // корни по тактам: идём вокруг тоники
  const baseIdx: number[] = [tonicIdx];
  for (let b = 1; b < bars; b++) {
    if (level === 1 || rng.chance(0.25)) baseIdx.push(tonicIdx);
    else baseIdx.push(Math.max(0, Math.min(pool.length - 1, tonicIdx + rng.range(-leap, leap))));
  }
  const pmBars = baseIdx.map(() => level >= 2 && rng.chance(0.5));
  const chugPm = level >= 2 && rng.chance(0.8);
  const evs: Ev[] = [];
  let t = 0;
  for (let b = 0; b < bars; b++) {
    const ds = barDurations(rng, beats, level);
    ds.forEach((d, i) => {
      let idx = baseIdx[b];
      if (i > 0 && rng.chance(mv)) idx = Math.max(0, Math.min(pool.length - 1, idx + rng.pick([-2, -1, 1, 2])));
      const p = pool[idx];
      const m = midiOf(p);
      const s = posOf(m);
      const rest = i > 0 && d <= 6 && rng.chance(restP);
      if (rest) evs.push({ t, d, n: [] });
      else if (d >= 12 || rng.chance(pcP)) {
        const oct = level >= 3 && s <= 1 && rng.chance(0.3);
        const e: Ev = { t, d, n: powerNotes({ l: p.l, a: p.a }, m, s, oct, TG) };
        if (pmBars[b]) e.pm = true;
        evs.push(e);
      } else {
        const e: Ev = { t, d, n: [toNote(p, { s, f: m - TG[s] })] };
        if (chugPm) e.pm = true;
        evs.push(e);
      }
      t += d;
    });
  }
  const score: Score = { inst: 'eg', beats, bars, key: keyOfScale(tonic.l, tonic.a, spec), evs };
  const pm = hasPm(evs);
  return {
    score,
    sub: `${nm(tonic)} ${spec.name}, риф на ${bars} ${bars < 5 ? 'такта' : 'тактов'}`,
    tip: `Пауэр-аккорд — две ноты (корень и квинта) или три, если добавлена октава: указательный палец на низкой струне, безымянный и мизинец на два лада выше на соседних струнах. Передвигай форму по грифу целиком, лишние струны заглушай ладонью. ${pm ? 'P.M. — упри ребро ладони в струны у подставки: звук получается коротким и плотным. ' : ''}Играй строго вниз, на быстрых нотах чередуй вниз-вверх. Начни с ${bpmOf(60, level)} BPM.`,
    bpm: bpmOf(60, level, 8),
  };
};

// ---------------------------------------------------------------------------------------------------------
// 2, 7. Гаммы
// ---------------------------------------------------------------------------------------------------------

const PENTA_SPECS: string[][] = [
  ['minPent'],
  ['minPent', 'majPent'],
  ['minPent', 'majPent', 'blues'],
  ['minPent', 'majPent', 'blues', 'minor', 'dorian'],
  ['minPent', 'majPent', 'blues', 'minor', 'dorian', 'mixolydian'],
];
const PENTA_PAT: string[][] = [
  ['up', 'updown'],
  ['up', 'updown', 'down'],
  ['updown', 'thirds', 'threes', 'down'],
  ['updown', 'thirds', 'threes', 'fours', 'steps'],
  ['thirds', 'threes', 'fours', 'skip', 'steps', 'updown'],
];
const SEVEN_SPECS: string[][] = [
  ['major', 'minor'],
  ['major', 'minor', 'mixolydian'],
  ['major', 'minor', 'dorian', 'mixolydian'],
  ['major', 'minor', 'dorian', 'mixolydian', 'harmonic'],
  ['major', 'minor', 'dorian', 'mixolydian', 'harmonic'],
];
const SEVEN_PAT: string[][] = [
  ['up', 'updown'],
  ['up', 'updown', 'down', 'threes'],
  ['updown', 'thirds', 'threes', 'down'],
  ['updown', 'thirds', 'threes', 'fours', 'steps'],
  ['thirds', 'threes', 'fours', 'skip', 'steps', 'updown'],
];

function legato(base: Gen, pFn: (lv: number) => number, sFn: (lv: number) => number): Gen {
  return (level, j, rng) => {
    const m = base(level, j, rng);
    addTech(m.score.evs, rng, { h: pFn(level), s: sFn(level), maxStep: 4 });
    const lg = techLegend(m.score.evs);
    return lg ? { ...m, tip: m.tip + lg } : m;
  };
}

const egPenta = legato(scaleSection('eg', TG, 60, PENTA_SPECS, PENTA_PAT, 12, 5), (l) => [0, 0.15, 0.3, 0.4, 0.45][l - 1], (l) => (l >= 3 ? 0.1 : 0));
const egScale = legato(scaleSection('eg', TG, 55, SEVEN_SPECS, SEVEN_PAT, 12, 5), (l) => [0, 0.2, 0.35, 0.5, 0.55][l - 1], () => 0);

// ---------------------------------------------------------------------------------------------------------
// 3, 8. Лики и соло-фразы
// ---------------------------------------------------------------------------------------------------------

const LICK_SPECS: string[][] = [
  ['minPent', 'blues'],
  ['minPent', 'blues', 'majPent'],
  ['minPent', 'blues', 'majPent', 'dorian'],
  ['minPent', 'blues', 'majPent', 'dorian', 'minor', 'mixolydian'],
  ['minPent', 'blues', 'majPent', 'dorian', 'minor', 'mixolydian', 'harmonic'],
];

function lickMade(level: number, rng: Rng, bars: number, solo: boolean): Made {
  const r = tries(80, () => {
    const sk = rng.pick(LICK_SPECS[level - 1]);
    const spec = SCALES[sk];
    const tonic = rng.pick(spec.minor ? TONICS_MINOR : TONICS_MAJOR);
    const lo = rng.range(1, 12);
    const res = melodyScore({ inst: 'eg', tuning: TG, rng, level, tonic, spec, lo, hi: lo + 4 + (level >= 4 ? 1 : 0), bars, beats: 4, leapPlus: 1, fingers: false });
    return res ? { res, spec, tonic, lo } : null;
  });
  if (!r) throw new Error('egLick');
  const evs = r.res.score.evs;
  addTech(evs, rng, { h: [0.25, 0.35, 0.45, 0.5, 0.55][level - 1], s: level >= 2 ? 0.12 : 0, maxStep: 4 });
  const bends = level >= 2 ? addBends(evs, rng, solo ? 0.35 : 0.22, pcsOf(r.tonic, r.spec), solo ? 3 : 2) : 0;
  void bends;
  return {
    score: r.res.score,
    sub: `${nm(r.tonic)} ${r.spec.name}, лады ${r.lo}–${r.lo + 4 + (level >= 4 ? 1 : 0)}`,
    tip: `${solo ? 'Соло-фраза: играй её как песню, с дыханием между нотами. ' : 'Лик — короткая запоминающаяся фраза. Сначала выучи позицию на ладах, потом ритм. '}Рука стоит на месте, указательный палец у первого лада позиции.${techLegend(evs)} Начни с ${bpmOf(60, level, 6, 140)} BPM.`,
    bpm: bpmOf(60, level, 6, 140),
  };
}

const egLick: Gen = (level, _j, rng) => lickMade(level, rng, level <= 2 ? 2 : 4, false);
const egSolo: Gen = (level, _j, rng) => lickMade(level, rng, 8, true);

// ---------------------------------------------------------------------------------------------------------
// 4. Блюз и шафл
// ---------------------------------------------------------------------------------------------------------

const BLUES_KEYS: Root[] = [
  { l: 2, a: 0 }, { l: 5, a: 0 }, { l: 4, a: 0 }, { l: 1, a: 0 }, { l: 0, a: 0 }, { l: 3, a: 0 }, { l: 6, a: 0 }, { l: 6, a: -1 }, { l: 2, a: -1 },
];

/** Формы блюза: ступени (0 = I, 3 = IV, 4 = V) по тактам */
const FORMS: { n: number; degs: number[]; lv: number }[] = [
  { n: 4, degs: [0, 0, 3, 0], lv: 1 },
  { n: 4, degs: [0, 3, 0, 4], lv: 1 },
  { n: 4, degs: [0, 0, 3, 3], lv: 1 },
  { n: 4, degs: [0, 3, 3, 0], lv: 1 },
  { n: 4, degs: [0, 0, 4, 3], lv: 1 },
  { n: 4, degs: [0, 3, 4, 0], lv: 1 },
  { n: 4, degs: [0, 0, 0, 4], lv: 2 },
  { n: 8, degs: [0, 0, 3, 3, 0, 0, 4, 0], lv: 2 },
  { n: 8, degs: [0, 3, 0, 0, 3, 3, 0, 4], lv: 2 },
  { n: 12, degs: [0, 0, 0, 0, 3, 3, 0, 0, 4, 3, 0, 0], lv: 3 },
  { n: 12, degs: [0, 3, 0, 0, 3, 3, 0, 0, 4, 3, 0, 4], lv: 3 },
  { n: 12, degs: [0, 3, 0, 0, 3, 3, 0, 0, 4, 3, 0, 0], lv: 4 },
  { n: 12, degs: [0, 0, 0, 0, 3, 3, 0, 0, 4, 4, 0, 4], lv: 4 },
  { n: 12, degs: [0, 3, 0, 0, 3, 3, 0, 4, 4, 3, 0, 4], lv: 5 },
];

/** Ступени линии: чем выше уровень, тем шире набор интервалов */
const LINE_STEPS: string[][] = [
  ['R', '5'],
  ['R', '5', '6'],
  ['R', '3', '5', '6', 'b7'],
  ['R', '3', '4', '5', '6', 'b7', '8'],
  ['R', 'b3', '3', '4', 'b5', '5', '6', 'b7', '8'],
];
const LINE_ORDER = ['R', 'b3', '3', '4', 'b5', '5', '6', 'b7', '8'];

interface Cell {
  d: number;
  iv: string | null;
  hit: boolean;
}

function bluesBar(rng: Rng, level: number): Cell[] {
  const ds = barDurations(rng, 4, level);
  const steps = LINE_STEPS[level - 1].slice().sort((a, b) => LINE_ORDER.indexOf(a) - LINE_ORDER.indexOf(b));
  let k = 0;
  const hitP = [0, 0.12, 0.2, 0.28, 0.3][level - 1];
  const restP = level >= 4 ? 0.1 : 0;
  let dir = 1;
  return ds.map((d, i) => {
    if (i > 0 && d <= 6 && rng.chance(restP)) return { d, iv: null, hit: false };
    if (i > 0 && rng.chance(hitP)) return { d, iv: 'R', hit: true };
    const c = { d, iv: steps[k], hit: false };
    if (level === 1 || (level === 2 && rng.chance(0.3))) {
      /* остаёмся на месте */
    } else {
      if (k + dir < 0 || k + dir >= steps.length) dir = -dir;
      k += dir;
      if (rng.chance(0.2)) dir = -dir;
    }
    return c;
  });
}

const egBlues: Gen = (level, _j, rng) => {
  const forms = FORMS.filter((f) => f.lv <= level && f.lv >= level - 2);
  const form = rng.pick(forms.length ? forms : FORMS);
  const tonic = rng.pick(BLUES_KEYS);
  const sBase = rng.chance(0.5) ? 0 : 1;
  const pc = (((LETTER_SEMI_OF(tonic) % 12) + 12) % 12);
  const m0 = TG[sBase] + ((pc - (TG[sBase] % 12) + 12) % 12);
  const lineA = bluesBar(rng, level);
  const lineB = level >= 2 && rng.chance(0.7) ? bluesBar(rng, level) : lineA;
  const lineC = level >= 3 && rng.chance(0.4) ? bluesBar(rng, level) : lineA;
  const swing = level >= 2 && rng.chance(0.85);
  const evs: Ev[] = [];
  let t = 0;
  let prev: Pos | undefined;
  form.degs.forEach((deg, b) => {
    const semi = deg === 0 ? 0 : deg === 3 ? 5 : 7;
    const steps = deg === 0 ? 0 : deg === 3 ? 3 : 4;
    let rm = m0 + semi;
    if (rm - TG[sBase] > 12) rm -= 12;
    const root: Root = { l: (tonic.l + steps) % 7, a: spellOnLetter((tonic.l + steps) % 7, rm).a };
    const s = sBase;
    const f = rm - TG[s];
    const line = b === form.n - 1 || (deg === 4 && b > 4) ? lineB : b % 4 === 3 && form.n > 4 ? lineC : lineA;
    const chordLabel = `${nm(root)}7`;
    line.forEach((c, i) => {
      const e: Ev = { t, d: c.d, n: [] };
      if (i === 0) e.chord = chordLabel;
      if (c.iv && c.hit) {
        e.n = powerNotes(root, rm, s, false, TG);
        e.pm = false;
      } else if (c.iv) {
        const p = intervalPitch(root, rm, c.iv);
        const pos = choosePos(midiOf(p), TG, Math.max(0, f - 1), f + 7, prev, [s, s + 1, s + 2].filter((x) => x < 6));
        if (pos) {
          prev = pos;
          e.n = [toNote(p, { s: pos.s, f: pos.f })];
        }
      }
      evs.push(e);
      t += c.d;
    });
  });
  const key = keyOfScale(tonic.l, tonic.a, SCALES.mixolydian);
  const score: Score = { inst: 'eg', beats: 4, bars: form.n, key: { ...key, label: `${nm(tonic)} блюз` }, evs, swing };
  addTech(evs, rng, { h: level >= 3 ? 0.18 : 0, s: level >= 4 ? 0.08 : 0, maxStep: 3 });
  return {
    score,
    sub: `${nm(tonic)}: ${form.n} ${form.n === 12 ? 'тактов, классическая форма' : 'такта'} — ${form.degs.map((d) => (d === 0 ? 'I' : d === 3 ? 'IV' : 'V')).join(' ')}`,
    tip: `Играй восьмые «качелями»: длинная-короткая, как в слове «тра-та, тра-та»${swing ? '' : ' (здесь можно и ровно)'}. Линия строится от корня аккорда: корень, квинта, секста, септима — рука остаётся в позиции. Названия над станом — аккорд, на который переходит линия. ${techLegend(evs)} Начни с ${bpmOf(70, level, 6, 130)} BPM.`,
    bpm: bpmOf(70, level, 6, 130),
  };
};

function LETTER_SEMI_OF(r: Root): number {
  return [0, 2, 4, 5, 7, 9, 11][r.l] + r.a;
}

// ---------------------------------------------------------------------------------------------------------
// 5. Беглость
// ---------------------------------------------------------------------------------------------------------

function permutations(a: number[]): number[][] {
  if (a.length <= 1) return [a];
  return a.flatMap((x, i) => permutations([...a.slice(0, i), ...a.slice(i + 1)]).map((r) => [x, ...r]));
}
/** Узоры из ладов 0–3 (пальцы 1–4): перестановки четырёх, перестановки троек и шестиногие «качели». Порядок: от простых к сложным */
const PATS: number[][] = (() => {
  const all: number[][] = [...permutations([0, 1, 2, 3])];
  for (const drop of [0, 1, 2, 3]) all.push(...permutations([0, 1, 2, 3].filter((x) => x !== drop)));
  all.push([0, 1, 2, 3, 2, 1], [3, 2, 1, 0, 1, 2], [0, 1, 2, 1, 2, 3], [0, 2, 1, 3, 1, 2], [0, 1, 0, 2, 0, 3], [3, 2, 3, 1, 3, 0], [0, 3, 1, 3, 2, 3], [1, 0, 2, 1, 3, 2]);
  const cost = (p: number[]) => p.reduce((a, v, i) => a + (i ? Math.abs(v - p[i - 1]) : 0), 0) / p.length + p.length * 0.15;
  return all.map((p) => ({ p, c: cost(p) })).sort((x, y) => x.c - y.c || x.p.join('').localeCompare(y.p.join(''))).map((x) => x.p);
})();

const PATH_NAME: Record<string, string> = {
  one: 'на одной струне, лад за ладом',
  asc: 'по струнам вверх',
  desc: 'по струнам вниз',
  updown: 'вверх и обратно «паук»',
  pairs: 'через струну',
  skip: 'с перескоком струн',
};

function strPath(kind: string, a: number, b: number): number[] {
  const up: number[] = [];
  for (let s = a; s <= b; s++) up.push(s);
  switch (kind) {
    case 'asc':
      return up;
    case 'desc':
      return [...up].reverse();
    case 'updown':
      return [...up, ...up.slice(1, -1).reverse()];
    case 'pairs':
      return [0, 2, 1, 3, 2, 4, 3, 5].filter((s) => s >= a && s <= b);
    default:
      return [0, 2, 4, 1, 3, 5].filter((s) => s >= a && s <= b);
  }
}

const egSpeed: Gen = (level, _j, rng) => {
  const d = level <= 2 ? 6 : rng.chance(0.5) ? 3 : 6;
  const bars = rng.pick(level <= 1 ? [2, 3] : [2, 3, 4]);
  const N = (bars * 48) / d;
  const kinds = [['one', 'asc'], ['one', 'asc', 'desc'], ['one', 'asc', 'desc', 'updown'], ['asc', 'desc', 'updown', 'pairs', 'one'], ['updown', 'pairs', 'skip', 'asc', 'desc', 'one']][level - 1];
  const kind = rng.pick(kinds);
  const pat = rng.pick(PATS.slice(0, [3, 8, 20, 40, PATS.length][level - 1]));
  const flats = rng.chance(0.4);
  const oneStr = rng.range(0, 5);
  const wide = kind === 'pairs' || kind === 'skip';
  const a = wide ? 0 : rng.range(0, 3);
  const b = wide ? 5 : rng.range(a + 1, 5);
  const shift0 = kind === 'one' ? (rng.chance(0.75) ? 1 : -1) : rng.pick([1, 1, 0, -1]);
  let seq: { s: number; f: number; o: number }[] | null = null;
  for (let tr = 0; tr < 60 && !seq; tr++) {
    const p0 = rng.range(shift0 < 0 ? 5 : 1, shift0 < 0 ? 14 : 12);
    const cur: { s: number; f: number; o: number }[] = [];
    let p = p0;
    let shift = shift0;
    // дойдя до края грифа, узор разворачивается и идёт обратно
    const step = () => {
      p += shift;
      if (shift !== 0 && (p + 3 > 17 || p < 1)) {
        shift = -shift;
        p += 2 * shift;
      }
    };
    let guard = 0;
    while (cur.length < N && guard++ < 200) {
      const strs = kind === 'one' ? [oneStr] : strPath(kind, a, b);
      for (const s of strs) {
        for (const o of pat) cur.push({ s, f: p + o, o });
        if (kind === 'one') step();
        if (cur.length >= N) break;
      }
      if (kind !== 'one') step();
    }
    cur.length = N;
    const lo = Math.min(...cur.map((x) => x.f));
    const hi = Math.max(...cur.map((x) => x.f));
    if (lo >= 1 && hi <= 17) seq = cur;
  }
  if (!seq) throw new Error('egSpeed: не уложились в гриф');
  const notes: PNote[][] = seq.map((x) => {
    const m = TG[x.s] + x.f;
    const note = toNote(spellMidi(m, flats), { s: x.s, f: x.f });
    if (d === 6 || level <= 2) note.fing = String(x.o + 1);
    return [note];
  });
  const evs: Ev[] = notes.map((n, i) => ({ t: i * d, d, n }));
  const score: Score = { inst: 'eg', beats: 4, bars, key: keyOf(0, 0, false), evs };
  return {
    score,
    sub: `Узор ${pat.map((x) => x + 1).join('-')}, ${PATH_NAME[kind]}, ${d === 3 ? 'шестнадцатые' : 'восьмые'}`,
    tip: `Цифры над нотами — пальцы 1–4, на каждый лад свой палец. Играй медиатором строго вниз-вверх без пропусков, даже когда меняешь струну. Пальцы держи близко к грифу. Сначала чисто, потом быстрее. Начни с ${bpmOf(50, level, 6, 140)} BPM.`,
    bpm: bpmOf(50, level, 6, 140),
  };
};

// ---------------------------------------------------------------------------------------------------------
// 6. Ритм-гитара
// ---------------------------------------------------------------------------------------------------------

function powerForm(rng: Rng, root: Root): ChordForm {
  const pc = (LETTER_SEMI_OF(root) + 120) % 12;
  const opts: ChordForm[] = [];
  for (const s of [0, 1]) {
    const f = (pc - (TG[s] % 12) + 12) % 12;
    const frets = new Array(6).fill(-1);
    frets[s] = f;
    frets[s + 1] = f + 2;
    if (rng.chance(0.4)) frets[s + 2] = f + 2;
    opts.push({ name: `${nm(root)}5`, root, q: '5', frets, open: f === 0 });
  }
  return rng.pick(opts);
}

const egRhythm: Gen = (level, _j, rng) => {
  const usePower = rng.chance(0.6);
  if (!usePower) return strumSection('eg', false, 60, (l) => (l >= 3 ? 0.3 : 0), true)(level, _j, rng);
  const beats: 3 | 4 = level >= 2 && rng.chance(0.15) ? 3 : 4;
  const bt = barTicks(beats);
  const bars = level <= 2 ? rng.pick([4, 6, 8]) : rng.pick([4, 4, 8]);
  const sixteenth = level >= 5 && rng.chance(0.5);
  const slot = sixteenth ? 3 : 6;
  let chosen: { tonic: Root; minor: boolean; forms: ChordForm[]; names: string[]; roman: string } | null = null;
  for (let i = 0; i < 60 && !chosen; i++) {
    const minor = rng.chance(0.55);
    const tonic = rng.pick(minor ? MINOR_KEYS : MAJOR_KEYS);
    const chords = progression(rng, tonic, minor, bars, 0);
    const forms = chords.map((c) => powerForm(rng, c.root));
    if (forms.some((f) => Math.max(...f.frets) > 14)) continue;
    chosen = { tonic, minor, forms, names: forms.map((f) => f.name), roman: romanLine(chords) };
  }
  if (!chosen) throw new Error('egRhythm: нет аккордов');
  const pat = strumPattern(rng, level, beats, sixteenth);
  const last = level >= 4 && bars > 2 && rng.chance(0.5) ? strumPattern(rng, level, beats, sixteenth) : pat;
  const segs: Seg[] = chosen.forms.map((f, i) => ({ t: i * bt, len: bt, form: f, name: chosen!.names[i], pat: i === bars - 1 ? last : pat, slot }));
  const pm = level >= 2 && rng.chance(0.6);
  const evs = strumSegs(segs, TG, bt, () => (pm ? { pm: true } : undefined));
  const key = keyOf(chosen.tonic.l, chosen.tonic.a, chosen.minor);
  const score: Score = { inst: 'eg', beats, bars, key, evs, shapes: shapesOf(chosen.forms) };
  return {
    score,
    sub: `${key.label}: ${chosen.names.join(' – ')}`,
    tip: `Пауэр-аккорды: бей только по тем струнам, что указаны на схеме. Рука качается вниз-вверх без остановки, пропуск — взмах мимо. Рисунок (↓ вниз, ↑ вверх, · пропуск): ${strumArrows(pat)}.${pm ? ' P.M.: ладонь касается струн у подставки — звук короткий и жёсткий.' : ''} Ступени: ${chosen.roman}. Начни с ${bpmOf(60, level, 6, 140)} BPM.`,
    bpm: bpmOf(60, level, 6, 140),
  };
};

// ---------------------------------------------------------------------------------------------------------

export const EG_SECTIONS: SectionDef[] = [
  { key: 'power', label: 'Пауэр-аккорды и риффы', about: 'Риффы на пауэр-аккордах и одиночных нотах: глушение ладонью, перемещения по грифу.', count: 1500, gen: egPower },
  { key: 'penta', label: 'Пентатоники и блюзовая гамма', about: 'Пентатонические коробки по всему грифу, узоры и легато.', count: 1600, w: [0.7, 1, 1.1, 1.1, 1.1], gen: egPenta },
  { key: 'lick', label: 'Лики и приёмы', about: 'Короткие фразы с хаммерами, пуллоффами, слайдами и подтяжками.', count: 1800, gen: egLick },
  { key: 'blues', label: 'Блюз и шафл', about: 'Блюзовые формы на 4, 8 и 12 тактов, линии с «качелями».', count: 1200, w: [0.7, 1, 1.1, 1.1, 1.1], gen: egBlues },
  { key: 'speed', label: 'Беглость и разминка', about: 'Хроматические узоры, «паук», перескоки струн: техника правой и левой руки.', count: 1200, gen: egSpeed },
  { key: 'rhythm', label: 'Ритм-гитара', about: 'Бой на пауэр-аккордах и баррэ с глушением ладонью.', count: 1200, gen: egRhythm },
  { key: 'scale', label: 'Гаммы и легато', about: 'Семиступенные лады в позициях, узоры и легато.', count: 1000, w: [0.7, 1, 1.1, 1.1, 1.1], gen: egScale },
  { key: 'solo', label: 'Соло-фразы', about: 'Длинные соло на восемь тактов: подтяжки, слайды, лиги.', count: 500, w: [0.1, 0.15, 0.25, 0.25, 0.25], gen: egSolo },
];

void [chordName, shapeOf, IV, PPQ, MAJOR_KEYS, MINOR_KEYS, pickProgression];
export type { Pitch };
