/**
 * Акустическая гитара: восемь разделов по 10 000 упражнений на всю гитару в сумме.
 * Уровень (1–5) и номер внутри уровня задают зерно случайных чисел, поэтому каждое упражнение всегда одинаково.
 */
import { chordName, keyOf, keyOfScale, midiOf, PPQ, SCALES, type Ev, type PNote, type Rng, type Root, type Score, type Shape } from './core';
import { barTicks, type Made, type SectionDef } from './build';
import { formFor, formNotes, OPEN_FORMS, shapeOf, TUNING_GUITAR, type ChordForm } from './fretboard';
import {
  MAJOR_KEYS,
  MINOR_KEYS,
  progression,
  romanLine,
  root,
  strumArrows,
  strumPattern,
  strumSegs,
  type BarChord,
  type Seg,
} from './gen_common';
import { melodyScore, scaleRunScore } from './gen_melody';
import { restLens, soundThenRest, type Stroke } from './rhythm';

export const TG = TUNING_GUITAR;
const bpm = (base: number, level: number, slope = 8, max = 150) => Math.min(max, base + slope * (level - 1));

/** Большие списки тоник для позиций на грифе: до пяти знаков при ключе */
export const TONICS_MAJOR: Root[] = [root(0), root(4), root(1), root(5), root(2), root(6), root(3), root(6, -1), root(2, -1), root(5, -1), root(1, -1)];
export const TONICS_MINOR: Root[] = [root(5), root(2), root(6), root(3, 1), root(0, 1), root(4, 1), root(1), root(4), root(0), root(3), root(6, -1)];

const nameOfRoot = (r: Root) => chordName(r, '');

function tries<T>(n: number, f: () => T | null): T | null {
  for (let i = 0; i < n; i++) {
    const v = f();
    if (v) return v;
  }
  return null;
}

// ---------------------------------------------------------------------------------------------------------
// 1. Открытые струны и первые ноты
// ---------------------------------------------------------------------------------------------------------

const gtOpen = (level: number, j: number, rng: Rng): Made => {
  const nStr = [2, 3, 4, 5, 6][level - 1];
  const strings = Array.from({ length: nStr }, (_, i) => 6 - nStr + i);
  const keys: [Root, string][] = [
    [root(0), 'major'], [root(4), 'major'], [root(5), 'minor'], [root(2), 'minor'], [root(1), 'major'], [root(1), 'minor'], [root(3), 'major'],
  ];
  const beats: 3 | 4 = level >= 3 && rng.chance(0.25) ? 3 : 4;
  const bars = level <= 2 ? 2 : 4;
  const r = tries(40, () => {
    const [tonic, sk] = rng.pick(keys);
    return melodyScore({ inst: 'gt', tuning: TG, rng, level, tonic, spec: SCALES[sk], lo: 1, hi: 3, strings, bars, beats, fingers: true });
  });
  if (!r) throw new Error('gtOpen: нет мелодии');
  return {
    score: r.score,
    sub: `${r.score.key.label}, ${nStr === 6 ? 'все струны' : `${nStr} ${nStr < 5 ? 'струны' : 'струн'} сверху`}, лады 0–3`,
    tip: `Играй медиатором или пальцем, у ладов 1–3 каждый палец отвечает за свой лад (цифры над нотами: 0 — открытая струна, 1–3 — пальцы). Называй ноты вслух и смотри на табулатуру: цифра — это лад на струне. ${beats === 3 ? 'Размер три четверти: считай «раз-два-три». ' : ''}Начни с ${bpm(50, level, 6)} BPM.`,
    bpm: bpm(50, level, 6),
  };
};

// ---------------------------------------------------------------------------------------------------------
// 2. Гаммы в позиции
// ---------------------------------------------------------------------------------------------------------

const SCALE_BY_LEVEL: string[][] = [
  ['majPent', 'minPent'],
  ['major', 'minor', 'majPent', 'minPent'],
  ['major', 'minor', 'majPent', 'minPent', 'dorian', 'mixolydian'],
  ['major', 'minor', 'dorian', 'mixolydian', 'harmonic', 'minPent', 'blues'],
  ['major', 'minor', 'dorian', 'mixolydian', 'harmonic', 'blues', 'majPent', 'minPent'],
];
const PATTERNS_BY_LEVEL: string[][] = [
  ['up', 'updown'],
  ['up', 'updown', 'down'],
  ['up', 'updown', 'thirds', 'threes'],
  ['updown', 'thirds', 'threes', 'fours', 'steps'],
  ['thirds', 'threes', 'fours', 'skip', 'steps', 'updown'],
];

export function scaleSection(inst: 'gt' | 'eg' | 'bs', tuning: number[], base: number, specs: string[][], patterns: string[][], loMax: number, window: number) {
  return (level: number, j: number, rng: Rng): Made => {
    const r = tries(80, () => {
      const sk = rng.pick(specs[level - 1]);
      const spec = SCALES[sk];
      const tonic = rng.pick(spec.minor ? TONICS_MINOR : TONICS_MAJOR);
      const lo = rng.range(1, loMax);
      const w = level >= 4 && rng.chance(0.4) ? window + 1 : window;
      const hi = lo + w - 1;
      const d = level === 1 ? 12 : level <= 3 ? 6 : 3;
      const pattern = rng.pick(patterns[level - 1]);
      const min = spec.degs.length <= 6 ? spec.degs.length + 1 : 8;
      const res = scaleRunScore({
        inst, tuning, rng, level, tonic, specKey: sk, lo, hi, pattern, d, maxBars: 4, beats: 4, minLen: min, fingers: w === window && window === 4,
      });
      return res ? { res, sk, tonic, lo, hi, pattern, d } : null;
    });
    if (!r) throw new Error(`${inst}: нет гаммы на уровне ${level}`);
    const spec = SCALES[r.sk];
    const patName: Record<string, string> = {
      up: 'вверх', updown: 'вверх и вниз', down: 'вниз', thirds: 'через ступень (терции)', threes: 'по три ноты', fours: 'по четыре ноты', skip: 'с перескоком через две ноты', steps: '«вперёд-назад»',
    };
    const nm = (rr: Root) => `${'CDEFGAB'[rr.l]}${rr.a > 0 ? '#' : rr.a < 0 ? 'b' : ''}`;
    return {
      score: r.res.score,
      sub: `${nm(r.tonic)}, ${spec.name}, лады ${r.lo}–${r.hi}, ${patName[r.pattern]}`,
      tip: `Держи руку на ладах ${r.lo}–${r.hi}: ${inst === 'bs' ? 'один палец на лад' : 'по пальцу на лад'}, не прыгай за пределы позиции. Звукоряд ${spec.name} от ${nm(r.tonic)}. Играй ровно, ${r.d === 3 ? 'шестнадцатыми, чередуя медиатор вниз-вверх' : r.d === 6 ? 'восьмыми, чередуя медиатор вниз-вверх' : 'четвертями'}. Начни с ${bpm(base, level, 6)} BPM.`,
      bpm: bpm(base, level, 6, 120),
    };
  };
}

const gtScale = scaleSection('gt', TG, 50, SCALE_BY_LEVEL, PATTERNS_BY_LEVEL, 9, 4);

// ---------------------------------------------------------------------------------------------------------
// Аккордовые прогрессии
// ---------------------------------------------------------------------------------------------------------

interface Prog {
  tonic: Root;
  minor: boolean;
  chords: BarChord[];
  forms: ChordForm[];
}

/** Подбирает тональность и последовательность аккордов так, чтобы для каждого есть форма (открытая или баррэ) */
export function pickProgression(rng: Rng, bars: number, opts: { open: boolean; sevenths: number; keysMaj?: Root[]; keysMin?: Root[] }): Prog {
  for (let i = 0; i < 200; i++) {
    const minor = rng.chance(0.4);
    const tonic = rng.pick(minor ? opts.keysMin ?? MINOR_KEYS : opts.keysMaj ?? MAJOR_KEYS);
    const chords = progression(rng, tonic, minor, bars, opts.sevenths);
    const forms: ChordForm[] = [];
    let ok = true;
    for (const c of chords) {
      let f: ChordForm | null = null;
      if (opts.open) f = OPEN_FORMS.find((x) => x.root.l === c.root.l && x.root.a === c.root.a && x.q === c.q) ?? null;
      else f = formFor(c.root, c.q, false);
      if (!f) {
        ok = false;
        break;
      }
      forms.push(f);
    }
    // баррэ не выше 10-го лада: дальше гитара узкая
    if (ok && !opts.open && forms.some((f) => Math.max(...f.frets) > 14)) ok = false;
    if (ok) return { tonic, minor, chords, forms };
  }
  throw new Error('нет подходящей последовательности аккордов');
}

export function shapesOf(forms: ChordForm[]): Shape[] {
  const seen = new Set<string>();
  const out: Shape[] = [];
  for (const f of forms) {
    const sh = shapeOf(f);
    const key = `${sh.name}:${sh.frets.join(',')}`;
    if (!seen.has(key)) {
      seen.add(key);
      out.push(sh);
    }
  }
  return out;
}

const progKey = (p: Prog) => keyOf(p.tonic.l, p.tonic.a, p.minor);

// ---------------------------------------------------------------------------------------------------------
// 3. Смена аккордов
// ---------------------------------------------------------------------------------------------------------

const gtChord = (level: number, j: number, rng: Rng): Made => {
  const halves = level === 3 || level === 5;
  const beats: 3 | 4 = !halves && level >= 2 && rng.chance(0.15) ? 3 : 4;
  const bt = barTicks(beats);
  const bars = level <= 2 ? rng.pick([4, 6, 8]) : level === 3 ? rng.pick([2, 4]) : level === 4 ? rng.pick([4, 8]) : 4;
  const nChords = halves ? bars * 2 : bars;
  const prog = pickProgression(rng, nChords, { open: level <= 3, sevenths: level >= 4 ? 0.35 : 0 });
  const segs: Seg[] = [];
  const pat = (lenTicks: number): Stroke[] => {
    const slots = lenTicks / 12;
    if (level === 1) return ['D', ...Array.from({ length: slots * 1 - 1 }, () => '-' as Stroke)];
    if (level === 2 || level === 3) return Array.from({ length: slots }, () => 'D' as Stroke);
    // уровень 4–5: восьмые вниз-вверх с пропусками
    return strumPattern(rng, 3, beats).slice(0, lenTicks / 6) as Stroke[];
  };
  for (let i = 0; i < nChords; i++) {
    const len = halves ? bt / 2 : bt;
    const slot = level <= 3 ? 12 : 6;
    const p = pat(len);
    segs.push({ t: i * len, len, form: prog.forms[i], name: prog.chords[i].name, pat: level === 1 ? bigStrum(len) : p, slot: level === 1 ? len : slot });
  }
  const evs = strumSegs(segs, TG, bt);
  const score: Score = { inst: 'gt', beats, bars, key: progKey(prog), evs, shapes: shapesOf(prog.forms) };
  const names = prog.chords.map((c) => c.name).join(' – ');
  return {
    score,
    sub: `${score.key.label}: ${names}`,
    tip: `Выучи формы аккордов по схемам и меняй их без остановки: палец ставится на лад ещё до конца такта. Бей вниз всеми струнами ${level === 1 ? 'один раз на раз' : 'на каждую долю'}. Последовательность ступеней: ${romanLine(prog.chords)}. Начни с ${bpm(50, level, 6)} BPM, меняй аккорд, даже если звук не чистый.`,
    bpm: bpm(50, level, 6, 110),
  };
};

/** Один удар в начале отрезка, звучит весь отрезок */
function bigStrum(len: number): Stroke[] {
  void len;
  return ['D'];
}

// ---------------------------------------------------------------------------------------------------------
// 4. Бой
// ---------------------------------------------------------------------------------------------------------

export function strumSection(inst: 'gt' | 'eg', open: boolean, base: number, sevenths: (level: number) => number, pm: boolean) {
  return (level: number, j: number, rng: Rng): Made => {
    const beats: 3 | 4 = level >= 2 && rng.chance(0.18) ? 3 : 4;
    const bt = barTicks(beats);
    const bars = level <= 2 ? rng.pick([4, 6, 8]) : rng.pick([4, 4, 8]);
    const sixteenth = level >= 5 && rng.chance(0.5);
    const prog = pickProgression(rng, bars, { open, sevenths: sevenths(level) });
    const pat = strumPattern(rng, level, beats, sixteenth);
    // заполнение последнего такта на высоких уровнях: другой рисунок
    const last = level >= 4 && bars > 2 && rng.chance(0.5) ? strumPattern(rng, level, beats, sixteenth) : pat;
    const slot = sixteenth ? 3 : 6;
    const segs: Seg[] = prog.forms.map((f, i) => ({ t: i * bt, len: bt, form: f, name: prog.chords[i].name, pat: i === bars - 1 ? last : pat, slot }));
    const pmBars = pm ? rng.chance(0.6) : false;
    const evs = strumSegs(segs, TG, bt, () => (pmBars ? { pm: true } : undefined));
    const score: Score = { inst, beats, bars, key: progKey(prog), evs, shapes: shapesOf(prog.forms) };
    const arrows = strumArrows(pat);
    return {
      score,
      sub: `${score.key.label}: ${prog.chords.map((c) => c.name).join(' – ')}`,
      tip: `Рука качается ровно вниз-вверх всё время, даже когда не бьёшь по струнам: пропуск — это взмах мимо. Рисунок боя (↓ вниз, ↑ вверх, · пропуск): ${arrows}.${pmBars ? ' Ладонью чуть прижимай струны у подставки (P.M.), звук получается короче и жёстче.' : ''} Начни с ${bpm(base, level, 6)} BPM.`,
      bpm: bpm(base, level, 6, 130),
    };
  };
}

const gtStrum = strumSection('gt', true, 55, (l) => (l >= 4 ? 0.3 : 0), false);

// ---------------------------------------------------------------------------------------------------------
// 5. Перебор
// ---------------------------------------------------------------------------------------------------------

type Slot = 'B' | 'A' | 'M' | '1' | '2' | '3' | '-';

/** Одиночные ноты формы в порядке перебора: слоты B (бас), A (второй бас), M (средняя), 1–3 (три верхние струны) */
function pickPattern(rng: Rng, n: number, level: number): Slot[] {
  const choices: Slot[] = level <= 1 ? ['1', '2', '3'] : level === 2 ? ['1', '2', '3', 'M'] : ['1', '2', '3', 'M', 'A'];
  const out: Slot[] = ['B'];
  for (let i = 1; i < n; i++) {
    let c: Slot;
    do c = rng.pick(choices);
    while (c === out[i - 1]);
    if (level >= 4 && i % 4 === 2 && rng.chance(0.6)) c = 'A';
    if (level >= 3 && rng.chance(0.1) && i % 2 === 1) c = '-';
    out.push(c);
  }
  return out;
}

function slotNote(notes: PNote[], slot: Slot): PNote | null {
  if (slot === '-') return null;
  const n = notes.length;
  switch (slot) {
    case 'B':
      return notes[0];
    case 'A':
      return notes[Math.min(1, n - 1)];
    case 'M':
      return notes[Math.max(1, n - 4)];
    case '1':
      return notes[Math.max(0, n - 3)];
    case '2':
      return notes[Math.max(0, n - 2)];
    default:
      return notes[n - 1];
  }
}

export function pickEvents(prog: Prog, pats: Slot[][], slotTicks: number, beats: 3 | 4): Ev[] {
  const evs: Ev[] = [];
  const bt = beats * PPQ;
  prog.forms.forEach((f, bar) => {
    const notes = formNotes(f, TG);
    const pat = pats[bar % pats.length];
    pat.forEach((s, i) => {
      const t = bar * bt + i * slotTicks;
      const n = slotNote(notes, s);
      const ex: Partial<Ev> = i === 0 ? { chord: prog.chords[bar].name } : {};
      if (n) evs.push({ t, d: slotTicks, n: [n], ...ex });
      else evs.push({ t, d: slotTicks, n: [], ...ex });
    });
  });
  return evs;
}

const gtPick = (level: number, j: number, rng: Rng): Made => {
  const beats: 3 | 4 = level >= 2 && rng.chance(0.2) ? 3 : 4;
  const bars = rng.pick([4, 4, 6, 8]);
  const slotTicks = level === 1 ? 12 : level === 5 ? 3 : 6;
  const slots = (beats * PPQ) / slotTicks;
  const prog = pickProgression(rng, bars, { open: level <= 3, sevenths: level >= 4 ? 0.3 : 0 });
  const pat = pickPattern(rng, slots, level);
  const evs = pickEvents(prog, [pat], slotTicks, beats);
  const score: Score = { inst: 'gt', beats, bars, key: progKey(prog), evs, shapes: shapesOf(prog.forms) };
  const word: Record<Slot, string> = { B: 'бас', A: 'второй бас', M: 'средняя струна', '1': 'третья струна', '2': 'вторая', '3': 'первая', '-': 'пауза' };
  void word;
  return {
    score,
    sub: `${score.key.label}: ${prog.chords.map((c) => c.name).join(' – ')}`,
    tip: `Поставь аккорд целиком и играй его звуки по одному: большой палец на басовых струнах, остальные пальцы на тонких. Рисунок повторяется в каждом такте, струны указаны в табулатуре. Пусть звуки тянутся и не гасят друг друга. Начни с ${bpm(50, level, 6)} BPM.`,
    bpm: bpm(50, level, 6, 120),
  };
};

// ---------------------------------------------------------------------------------------------------------
// 6. Мелодии
// ---------------------------------------------------------------------------------------------------------

const gtMelody = (level: number, j: number, rng: Rng): Made => {
  const beats: 3 | 4 = rng.chance(0.2) ? 3 : 4;
  const bars = level <= 2 ? 4 : level === 5 ? 8 : 4;
  const sks = level <= 2 ? ['major', 'minor'] : level === 3 ? ['major', 'minor', 'majPent', 'minPent'] : ['major', 'minor', 'majPent', 'minPent', 'dorian', 'mixolydian'];
  const r = tries(80, () => {
    const sk = rng.pick(sks);
    const spec = SCALES[sk];
    const tonic = rng.pick(spec.minor ? TONICS_MINOR : TONICS_MAJOR);
    const lo = rng.range(1, 9);
    return melodyScore({ inst: 'gt', tuning: TG, rng, level, tonic, spec, lo, hi: lo + 3 + (level >= 4 ? 1 : 0), bars, beats, fingers: level <= 3, leapPlus: 1 });
  });
  if (!r) throw new Error('gtMelody');
  return {
    score: r.score,
    sub: r.score.key.label,
    tip: `Мелодия в одной позиции: рука стоит на месте, пальцы достают до нужного лада. Сначала сыграй с паузами и пропевай ноты, потом ровнее. Метроном помогает держать длинные ноты и паузы. Начни с ${bpm(55, level, 6)} BPM.`,
    bpm: bpm(55, level, 6, 120),
  };
};

// ---------------------------------------------------------------------------------------------------------
// 7. Арпеджио (по звукам аккорда вверх-вниз)
// ---------------------------------------------------------------------------------------------------------

const ARP_KINDS = ['up', 'updown', 'down', 'skip', 'rock', 'zigzag'];

function arpOrder(kind: string, n: number, len: number): number[] {
  const up = Array.from({ length: n }, (_, i) => i);
  let base: number[];
  switch (kind) {
    case 'up':
      base = up;
      break;
    case 'down':
      base = [...up].reverse();
      break;
    case 'updown':
      base = [...up, ...up.slice(1, -1).reverse()];
      break;
    case 'skip':
      base = up.flatMap((i) => (i + 2 < n ? [i, i + 2] : [i]));
      break;
    case 'rock':
      base = up.flatMap((i) => [i, n - 1]);
      break;
    default:
      base = up.flatMap((i) => (i % 2 === 0 ? [i, n - 1 - i] : [n - 1 - i, i]));
  }
  const out: number[] = [];
  for (let i = 0; i < len; i++) out.push(base[i % base.length]);
  return out;
}

const gtArp = (level: number, j: number, rng: Rng): Made => {
  const beats: 3 | 4 = level >= 3 && rng.chance(0.15) ? 3 : 4;
  const bars = rng.pick([4, 6, 8]);
  const slotTicks = level >= 4 ? 3 : 6;
  const slots = (beats * PPQ) / slotTicks;
  const prog = pickProgression(rng, bars, { open: level <= 2, sevenths: level >= 3 ? 0.4 : 0 });
  const kinds = level === 1 ? ['up', 'down'] : level === 2 ? ['up', 'down', 'updown'] : ARP_KINDS;
  const kind = rng.pick(kinds);
  const evs: Ev[] = [];
  const bt = barTicks(beats);
  prog.forms.forEach((f, bar) => {
    const notes = formNotes(f, TG);
    const order = arpOrder(kind, notes.length, slots);
    order.forEach((idx, i) => {
      const ex: Partial<Ev> = i === 0 ? { chord: prog.chords[bar].name } : {};
      evs.push({ t: bar * bt + i * slotTicks, d: slotTicks, n: [notes[idx]], ...ex });
    });
  });
  const score: Score = { inst: 'gt', beats, bars, key: progKey(prog), evs, shapes: shapesOf(prog.forms) };
  const kindName: Record<string, string> = { up: 'вверх', down: 'вниз', updown: 'вверх и вниз', skip: 'с перескоком', rock: 'с возвращением на верхнюю струну', zigzag: 'зигзагом' };
  return {
    score,
    sub: `${score.key.label}: ${prog.chords.map((c) => c.name).join(' – ')}, ${kindName[kind]}`,
    tip: `Играй звуки аккорда по одному ${kindName[kind]}: сначала ставь форму аккорда целиком, потом перебирай струны. Пальцы держат аккорд до конца такта, звуки должны звенеть вместе. Начни с ${bpm(48, level, 6)} BPM.`,
    bpm: bpm(48, level, 6, 110),
  };
};

// ---------------------------------------------------------------------------------------------------------
// 8. Баррэ
// ---------------------------------------------------------------------------------------------------------

const gtBarre = strumSection('gt', false, 50, (l) => (l >= 3 ? 0.3 : 0), false);

// ---------------------------------------------------------------------------------------------------------

export const GT_SECTIONS: SectionDef[] = [
  { key: 'open', label: 'Первые ноты', about: 'Ноты на открытых струнах и первых трёх ладах: читаем и играем мелодии с пальцами.', count: 800, gen: gtOpen },
  { key: 'scale', label: 'Гаммы в позиции', about: 'Гаммы и пентатоники в разных позициях грифа, десять узоров.', count: 1400, w: [0.75, 1, 1.1, 1.1, 1.1], gen: gtScale },
  { key: 'chord', label: 'Смена аккордов', about: 'Аккорды по схемам, переходы между ними в такт.', count: 1500, gen: gtChord },
  { key: 'strum', label: 'Бой', about: 'Рисунки боя на аккордовых последовательностях: от четвертей до шестнадцатых.', count: 1600, gen: gtStrum },
  { key: 'pick', label: 'Перебор', about: 'Перебор струн по рисункам: бас и три верхние струны.', count: 1500, gen: gtPick },
  { key: 'melody', label: 'Мелодии', about: 'Короткие мелодии в разных тональностях и позициях с ритмом разной сложности.', count: 1400, gen: gtMelody },
  { key: 'arp', label: 'Арпеджио', about: 'Звуки аккорда по одному: вверх, вниз, зигзагом.', count: 800, gen: gtArp },
  { key: 'barre', label: 'Баррэ', about: 'Аккорды с баррэ по всему грифу и бой на них.', count: 1000, gen: gtBarre },
];

void [midiOf, restLens, soundThenRest, keyOfScale, nameOfRoot];
