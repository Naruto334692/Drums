/**
 * Бас-гитара: девять разделов, 10 000 упражнений. Строй E A D G, ноты записаны в басовом ключе на октаву выше звучания,
 * под ними табулатура на четыре струны.
 */
import { keyOf, keyOfScale, LETTER_SEMI, midiOf, SCALES, scaleNotes, toNote, type Ev, type PNote, type Pitch, type Rng, type Root, type Score } from './core';
import { type Gen, type Made, type SectionDef } from './build';
import { choosePos, TUNING_BASS, type Pos } from './fretboard';
import { MAJOR_KEYS, MINOR_KEYS, progression, romanLine, type BarChord } from './gen_common';
import { scaleSection, TONICS_MAJOR, TONICS_MINOR } from './gen_gt';
import { melodyScore } from './gen_melody';
import { addTech, intervalPitch, spellOnLetter, techLegend } from './gen_lines';
import { barDurations } from './rhythm';

const TB = TUNING_BASS;
const bpmOf = (base: number, level: number, slope = 7, max = 150) => Math.min(max, base + slope * (level - 1));
const nm = (r: Root) => `${'CDEFGAB'[r.l]}${r.a > 0 ? '#' : r.a < 0 ? 'b' : ''}`;

function tries<T>(n: number, f: () => T | null): T | null {
  for (let i = 0; i < n; i++) {
    const v = f();
    if (v) return v;
  }
  return null;
}

// ---------------------------------------------------------------------------------------------------------
// Общее: корни аккордов, интервалы, линия по тактам
// ---------------------------------------------------------------------------------------------------------

/** Корень в нижней октаве баса (E1…D#2) или на октаву выше */
function rootM(root: Root, up: boolean): number {
  const pc = (((LETTER_SEMI[root.l] + root.a) % 12) + 12) % 12;
  return 28 + ((pc - 4 + 12) % 12) + (up ? 12 : 0);
}

/** Название интервала с учётом качества аккорда */
function ivFor(name: string, q: string): string {
  if (name === '3') return q === 'm' || q === 'm7' || q === 'dim' ? 'b3' : '3';
  if (name === '5') return q === 'dim' ? 'b5' : '5';
  if (name === '7' || name === 'b7') return q === 'maj7' ? '7' : 'b7';
  return name;
}

interface Cell {
  d: number;
  iv: string | null;
}

interface Bar {
  chord: BarChord;
  cells: Cell[];
}

function placeAt(m: number, prev: Pos | undefined): Pos | null {
  return choosePos(m, TB, 0, 10, prev);
}

/** События по тактам: каждая клетка — интервал от корня аккорда такта */
function buildBars(bars: Bar[], up: boolean, beats: 3 | 4, firstLabel = true): { evs: Ev[]; ok: boolean } {
  const bt = beats * 12;
  const evs: Ev[] = [];
  let prev: Pos | undefined;
  let lastName = '';
  let ok = true;
  bars.forEach((bar, b) => {
    const rm = rootM(bar.chord.root, up);
    let t = b * bt;
    bar.cells.forEach((c, i) => {
      const e: Ev = { t, d: c.d, n: [] };
      if (i === 0 && (bar.chord.name !== lastName || (b === 0 && firstLabel))) {
        e.chord = bar.chord.name;
        lastName = bar.chord.name;
      }
      if (c.iv) {
        const name = ivFor(c.iv, bar.chord.q);
        let p: Pitch = intervalPitch(bar.chord.root, rm, name);
        let pos = placeAt(midiOf(p), prev);
        if (!pos) {
          p = { ...p, o: p.o - 1 };
          pos = placeAt(midiOf(p), prev);
        }
        if (pos) {
          prev = pos;
          e.n = [toNote(p, { s: pos.s, f: pos.f })];
        } else ok = false;
      }
      evs.push(e);
      t += c.d;
    });
  });
  return { evs, ok };
}

interface Prog {
  tonic: Root;
  minor: boolean;
  chords: BarChord[];
}

function pickProg(rng: Rng, bars: number, sevenths: number): Prog {
  const minor = rng.chance(0.4);
  const tonic = rng.pick(minor ? MINOR_KEYS : MAJOR_KEYS);
  return { tonic, minor, chords: progression(rng, tonic, minor, bars, sevenths) };
}

function finish(prog: Prog, beats: 3 | 4, bars: Bar[], up: boolean, swing = false): Score {
  const { evs, ok } = buildBars(bars, up, beats);
  if (!ok) throw new Error('bs: нота вне грифа');
  return { inst: 'bs', beats, bars: bars.length, key: keyOf(prog.tonic.l, prog.tonic.a, prog.minor), evs, ...(swing ? { swing: true } : {}) };
}

const chordNames = (p: Prog) => p.chords.map((c) => c.name).join(' – ');

// ---------------------------------------------------------------------------------------------------------
// 1. Первые ноты
// ---------------------------------------------------------------------------------------------------------

const OPEN_KEYS: [Root, string][] = [
  [{ l: 0, a: 0 }, 'major'], [{ l: 4, a: 0 }, 'major'], [{ l: 5, a: 0 }, 'minor'], [{ l: 2, a: 0 }, 'minor'], [{ l: 1, a: 0 }, 'major'], [{ l: 1, a: 0 }, 'minor'], [{ l: 3, a: 0 }, 'major'], [{ l: 5, a: 0 }, 'major'], [{ l: 2, a: 0 }, 'major'],
];

const bsOpen: Gen = (level, _j, rng) => {
  const strings = [[0, 1], [0, 1, 2], [0, 1, 2, 3], [0, 1, 2, 3], [0, 1, 2, 3]][level - 1];
  const beats: 3 | 4 = level >= 3 && rng.chance(0.2) ? 3 : 4;
  const bars = level <= 2 ? 2 : 4;
  const hi = level <= 2 ? 3 : level === 3 ? 4 : 5;
  const r = tries(60, () => {
    const [tonic, sk] = rng.pick(OPEN_KEYS);
    return melodyScore({ inst: 'bs', tuning: TB, rng, level, tonic, spec: SCALES[sk], lo: 1, hi, strings, bars, beats, fingers: true });
  });
  if (!r) throw new Error('bsOpen');
  return {
    score: r.score,
    sub: `${r.score.key.label}, ${strings.length === 4 ? 'все струны' : strings.length === 2 ? 'струны Ми и Ля' : 'струны Ми, Ля, Ре'}, лады 0–${hi}`,
    tip: `Щипай струну указательным и средним пальцами правой руки по очереди. Левая рука: один палец на лад, цифры над нотами — пальцы (0 — открытая струна). Называй ноты вслух и смотри на табулатуру: цифра — лад на струне. Стремись к равной громкости и длине звуков. Начни с ${bpmOf(50, level, 6)} BPM.`,
    bpm: bpmOf(50, level, 6),
  };
};

// ---------------------------------------------------------------------------------------------------------
// 2. Корневые ноты
// ---------------------------------------------------------------------------------------------------------

const bsRoot: Gen = (level, _j, rng) => {
  const beats: 3 | 4 = level >= 2 && rng.chance(0.12) ? 3 : 4;
  const nb = level <= 2 ? rng.pick([4, 6, 8]) : rng.pick([4, 4, 8]);
  const prog = pickProg(rng, nb, level >= 4 ? 0.3 : 0);
  const octP = [0, 0, 0.1, 0.2, 0.25][level - 1];
  const restP = [0, 0, 0.05, 0.1, 0.15][level - 1];
  const bars: Bar[] = prog.chords.map((c, b) => {
    let ds: number[];
    if (level === 1) ds = rng.chance(0.6) ? [beats * 12] : beats === 4 ? [24, 24] : [24, 12];
    else ds = barDurations(rng, beats, level);
    const cells: Cell[] = ds.map((d, i) => ({ d, iv: i > 0 && d <= 12 && rng.chance(restP) ? null : i > 0 && rng.chance(octP) ? '8' : 'R' }));
    return { chord: c, cells };
  });
  const up = level >= 3 && rng.chance(0.25);
  const score = finish(prog, beats, bars, up);
  return {
    score,
    sub: `${score.key.label}: ${chordNames(prog)}`,
    tip: `Задача баса — играть корень каждого аккорда и держать ровный ритм. Название аккорда над нотой — это и есть нота, которую надо играть. Ступени: ${romanLine(prog.chords)}. Щипай указательным и средним пальцами по очереди, звук гаси, когда нота кончилась. Начни с ${bpmOf(55, level, 6)} BPM.`,
    bpm: bpmOf(55, level, 6),
  };
};

// ---------------------------------------------------------------------------------------------------------
// 3. Корень, квинта, октава
// ---------------------------------------------------------------------------------------------------------

const CYCLES: string[][][] = [
  [['R', '5'], ['R', '8'], ['R', 'R', '5', '5']],
  [['R', '5'], ['R', '8'], ['R', 'R', '5', '5'], ['R', '5', '8', '5'], ['R', 'R', '5', '8'], ['R', '5', 'R', '8']],
  [['R', '5'], ['R', '8'], ['R', '5', '8', '5'], ['R', 'R', '5', '8'], ['R', '5', '6', '5'], ['R', '3', '5', '3'], ['R', '8', '5', 'R']],
  [['R', '5', '8', '5'], ['R', 'R', 'b7', '5'], ['R', '5', 'b7', '8'], ['R', '3', '5', '6'], ['R', '8', 'R', '5'], ['R', '5', '3', '5']],
  [['R', '8', 'R', '5', 'R', 'b7'], ['R', 'R', '5', 'R', '8', '5'], ['R', '5', 'b7', '8', 'b7', '5'], ['R', '3', '5', '6', '5', '3'], ['R', '8', '5', '8'], ['R', 'b7', '5', '4']],
];

const bsFifth: Gen = (level, _j, rng) => {
  const beats: 3 | 4 = level >= 3 && rng.chance(0.12) ? 3 : 4;
  const nb = level <= 2 ? rng.pick([4, 6, 8]) : rng.pick([4, 4, 8]);
  const prog = pickProg(rng, nb, level >= 3 ? 0.3 : 0);
  const cyc = rng.pick(CYCLES[level - 1]);
  const restP = level >= 4 ? 0.1 : 0;
  const mk = (): Cell[] => barDurations(rng, beats, level).map((d, i) => ({ d, iv: i > 0 && d <= 6 && rng.chance(restP) ? null : cyc[i % cyc.length] }));
  const same = level <= 2 || rng.chance(0.5);
  const base = mk();
  const bars: Bar[] = prog.chords.map((c, b) => ({ chord: c, cells: same || b % 2 === 0 ? base : mk() }));
  const score = finish(prog, beats, bars, false);
  return {
    score,
    sub: `${score.key.label}: ${chordNames(prog)}, рисунок ${cyc.join('-')}`,
    tip: `Рисунок строится от корня: R — корень, 5 — квинта (на два лада дальше и на струну выше), 8 — октава (на два лада дальше и на две струны выше). ${cyc.includes('3') ? 'Терция даёт аккорду окраску: в мажоре она на четыре лада выше корня, в миноре — на три. ' : ''}Позицию левой руки держи, не прыгай. Начни с ${bpmOf(55, level, 6)} BPM.`,
    bpm: bpmOf(55, level, 6),
  };
};

// ---------------------------------------------------------------------------------------------------------
// 4. Уокинг-бас
// ---------------------------------------------------------------------------------------------------------

const BLUES_FORMS = [
  [0, 0, 0, 0, 3, 3, 0, 0, 4, 3, 0, 4],
  [0, 3, 0, 0, 3, 3, 0, 0, 4, 3, 0, 4],
  [0, 3, 0, 0, 3, 3, 0, 4, 4, 3, 0, 4],
  [0, 0, 0, 0, 3, 3, 0, 0, 4, 4, 0, 4],
];

function bluesChords(rng: Rng): Prog {
  const tonic = rng.pick([...MAJOR_KEYS, { l: 6, a: 0 }] as Root[]);
  const form = rng.pick(BLUES_FORMS);
  const names = [0, 0, 0, 0, 0, 0, 0];
  void names;
  const chords: BarChord[] = form.map((deg) => {
    const steps = deg === 0 ? 0 : deg === 3 ? 3 : 4;
    const semi = deg === 0 ? 0 : deg === 3 ? 5 : 7;
    const m = 60 + ((LETTER_SEMI[tonic.l] + tonic.a + semi + 120) % 12);
    const p = spellOnLetter((tonic.l + steps) % 7, m);
    return { root: { l: p.l, a: p.a }, q: '7', name: `${nm({ l: p.l, a: p.a })}7`, roman: deg === 0 ? 'I7' : deg === 3 ? 'IV7' : 'V7' };
  });
  return { tonic, minor: false, chords };
}

const bsWalk: Gen = (level, _j, rng) => {
  const blues = level >= 4 && rng.chance(0.5);
  const prog = blues ? bluesChords(rng) : pickProg(rng, level <= 2 ? rng.pick([4, 6, 8]) : rng.pick([4, 8]), level === 3 ? 0.4 : level >= 5 ? 1 : 0);
  const nb = prog.chords.length;
  const chromatic = level >= 3;
  const eighthP = level >= 4 ? 0.25 : level === 3 ? 0.12 : 0;
  const tonesAll = level <= 1 ? ['3', '5'] : level === 2 ? ['3', '5', '6'] : level === 3 ? ['3', '5', '6', '7'] : ['3', '5', '6', '7', '4', '2'];
  const bars: Bar[] = prog.chords.map((c, b) => {
    const next = prog.chords[(b + 1) % nb];
    const cells: Cell[] = [{ d: 12, iv: 'R' }];
    const a = rng.pick(tonesAll);
    let c3 = rng.pick(tonesAll.filter((x) => x !== a));
    if (!c3) c3 = '5';
    cells.push({ d: 12, iv: a }, { d: 12, iv: c3 });
    // последняя доля: подход к корню следующего аккорда
    const rmThis = rootM(c.root, false);
    const rmNext = rootM(next.root, false);
    const diff = (rmNext - rmThis + 12) % 12;
    const above = diff < 6;
    void above;
    cells.push({ d: 12, iv: `~${chromatic ? 1 : 2}${rng.chance(0.5) ? 'u' : 'd'}` });
    if (rng.chance(eighthP)) {
      cells[1] = { d: 6, iv: a };
      cells.splice(2, 0, { d: 6, iv: rng.pick(tonesAll) });
    }
    return { chord: c, cells };
  });
  // подходы считаем отдельно: разбираем «~» в нотах рядом с корнем следующего такта
  const { evs, ok } = buildWalk(bars, prog);
  if (!ok) throw new Error('bsWalk');
  const score: Score = { inst: 'bs', beats: 4, bars: nb, key: blues ? { ...keyOfScale(prog.tonic.l, prog.tonic.a, SCALES.mixolydian), label: `${nm(prog.tonic)} блюз` } : keyOf(prog.tonic.l, prog.tonic.a, prog.minor), evs, swing: level >= 3 && rng.chance(0.8) };
  return {
    score,
    sub: `${score.key.label}: ${chordNames(prog)}`,
    tip: `Уокинг-бас: на каждую долю — отдельная нота, как будто бас «шагает». Первая доля — корень аккорда, вторая и третья — звуки аккорда или гаммы, четвёртая подводит к корню следующего аккорда на полтона${level <= 2 ? ' или тон' : ''} снизу или сверху. Играй ровно, как метроном, и слушай, как линия ведёт слушателя к следующему аккорду. Начни с ${bpmOf(70, level, 8, 170)} BPM.`,
    bpm: bpmOf(70, level, 8, 170),
  };
};

function buildWalk(bars: Bar[], prog: Prog): { evs: Ev[]; ok: boolean } {
  const keyPcs = new Set(scaleNotes({ l: prog.tonic.l, a: prog.tonic.a, o: 3 }, prog.minor ? SCALES.minor : SCALES.major, 7, 0).map((x) => ((midiOf(x) % 12) + 12) % 12));
  const evs: Ev[] = [];
  let prev: Pos | undefined;
  let lastName = '';
  let ok = true;
  const nb = bars.length;
  bars.forEach((bar, b) => {
    const rm = rootM(bar.chord.root, false);
    const nextChord = bars[(b + 1) % nb].chord;
    const nextRm = rootM(nextChord.root, false);
    let t = b * 48;
    bar.cells.forEach((c, i) => {
      const e: Ev = { t, d: c.d, n: [] };
      if (i === 0 && bar.chord.name !== lastName) {
        e.chord = bar.chord.name;
        lastName = bar.chord.name;
      }
      let p: Pitch | null = null;
      if (c.iv && c.iv.startsWith('~')) {
        const k = Number(c.iv[1]);
        // подход к корню следующего аккорда: снизу на k полутонов или сверху; ниже самой низкой ноты баса идти нельзя
        let dirUp = c.iv[2] === 'u';
        if (dirUp && nextRm - 1 < 28) dirUp = false;
        let kk = k;
        if (k === 2) {
          // тон допускается, только если звук входит в гамму тональности; иначе полтона
          const pcT = (nextRm + (dirUp ? -2 : 2) + 120) % 12;
          if (!keyPcs.has(pcT)) kk = 1;
        }
        const target = dirUp ? nextRm - kk : nextRm + kk;
        p = spellOnLetter((nextChord.root.l + (dirUp ? 6 : 1)) % 7, target);
      } else if (c.iv) {
        p = intervalPitch(bar.chord.root, rm, ivFor(c.iv, bar.chord.q));
      }
      if (p) {
        let pos = placeAt(midiOf(p), prev);
        if (!pos) {
          p = { ...p, o: p.o - 1 };
          pos = placeAt(midiOf(p), prev);
        }
        if (pos) {
          prev = pos;
          e.n = [toNote(p, { s: pos.s, f: pos.f })];
        } else ok = false;
      }
      evs.push(e);
      t += c.d;
    });
  });
  void prog;
  return { evs, ok };
}

// ---------------------------------------------------------------------------------------------------------
// 5. Грув
// ---------------------------------------------------------------------------------------------------------

const GROOVE_PALETTE: string[][] = [
  ['R', 'R', 'R', '5'],
  ['R', 'R', '5', '8'],
  ['R', 'R', 'R', '5', '8', 'b7'],
  ['R', 'R', '5', '8', 'b7', '3', '4'],
  ['R', 'R', '5', '8', 'b7', '3', '4', '6', '2'],
];

const bsGroove: Gen = (level, _j, rng) => {
  const beats: 3 | 4 = level >= 2 && rng.chance(0.1) ? 3 : 4;
  const nb = rng.pick([4, 4, 8]);
  const prog = pickProg(rng, nb, level >= 4 ? 0.3 : 0);
  const pal = GROOVE_PALETTE[level - 1];
  const restP = [0.05, 0.1, 0.16, 0.2, 0.24][level - 1];
  const octaves = level >= 2 && beats === 4 && rng.chance(0.14);
  const mk = (): Cell[] => {
    const ds = barDurations(rng, beats, level);
    return ds.map((d, i) => {
      if (octaves) return { d, iv: i % 2 === 0 ? 'R' : '8' };
      if (i === 0) return { d, iv: 'R' };
      if (rng.chance(restP * (d >= 12 ? 0.5 : 1))) return { d, iv: null };
      return { d, iv: rng.pick(pal) };
    });
  };
  const pat = mk();
  const fill = level >= 3 && rng.chance(0.5) ? mk() : pat;
  const bars: Bar[] = prog.chords.map((c, b) => ({ chord: c, cells: b === nb - 1 ? fill : pat }));
  const score = finish(prog, beats, bars, false);
  return {
    score,
    sub: `${score.key.label}: ${chordNames(prog)}${octaves ? ', октавный грув' : ''}`,
    tip: `Грув — это точное попадание в ритм вместе с бочкой: когда нота падает на долю, она должна звучать вместе с ударом. Паузы так же важны, как ноты: гаси струну сразу, как только нота закончилась. Один и тот же рисунок повторяется на каждом аккорде, меняется только корень. Начни с ${bpmOf(60, level, 6, 130)} BPM.`,
    bpm: bpmOf(60, level, 6, 130),
  };
};

// ---------------------------------------------------------------------------------------------------------
// 6. Гаммы
// ---------------------------------------------------------------------------------------------------------

const BS_SPECS: string[][] = [
  ['majPent', 'minPent'],
  ['major', 'minor', 'majPent', 'minPent'],
  ['major', 'minor', 'majPent', 'minPent', 'dorian', 'mixolydian'],
  ['major', 'minor', 'dorian', 'mixolydian', 'harmonic', 'minPent', 'blues'],
  ['major', 'minor', 'dorian', 'mixolydian', 'harmonic', 'blues', 'majPent', 'minPent'],
];
const BS_PAT: string[][] = [
  ['up', 'updown'],
  ['up', 'updown', 'down'],
  ['up', 'updown', 'thirds', 'threes'],
  ['updown', 'thirds', 'threes', 'fours', 'steps'],
  ['thirds', 'threes', 'fours', 'skip', 'steps', 'updown'],
];

const bsScale = scaleSection('bs', TB, 50, BS_SPECS, BS_PAT, 12, 4);

// ---------------------------------------------------------------------------------------------------------
// 7. Арпеджио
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
  return Array.from({ length: len }, (_, i) => base[i % base.length]);
}

const bsArp: Gen = (level, _j, rng) => {
  const nb = rng.pick([4, 4, 6, 8]);
  const prog = pickProg(rng, nb, level >= 2 ? 0.5 : 0);
  const kind = rng.pick(level === 1 ? ['up', 'down'] : level === 2 ? ['up', 'down', 'updown'] : ARP_KINDS);
  const d = level <= 2 ? 12 : level <= 4 ? 6 : 3;
  const slots = 48 / d;
  const bars: Bar[] = prog.chords.map((c) => {
    const seventh = c.q.endsWith('7');
    const names = seventh ? ['R', '3', '5', '7', '8'] : ['R', '3', '5', '8'];
    const order = arpOrder(kind, names.length, slots);
    return { chord: c, cells: order.map((k) => ({ d, iv: names[k] })) };
  });
  const score = finish(prog, 4, bars, false);
  const kindName: Record<string, string> = { up: 'вверх', down: 'вниз', updown: 'вверх и вниз', skip: 'с перескоком', rock: 'с возвращением на октаву', zigzag: 'зигзагом' };
  return {
    score,
    sub: `${score.key.label}: ${chordNames(prog)}, ${kindName[kind]}`,
    tip: `Арпеджио — звуки аккорда по одному: корень, терция, квинта, (септима,) октава. Играй ${kindName[kind]}, левую руку держи в одной позиции и меняй её только на смене аккорда. Терция показывает, мажорный аккорд или минорный. Начни с ${bpmOf(50, level, 6, 120)} BPM.`,
    bpm: bpmOf(50, level, 6, 120),
  };
};

// ---------------------------------------------------------------------------------------------------------
// 8. Приёмы
// ---------------------------------------------------------------------------------------------------------

const TECH_SPECS: string[][] = [
  ['minPent', 'majPent'],
  ['minPent', 'majPent', 'minor'],
  ['minPent', 'majPent', 'minor', 'dorian', 'blues'],
  ['minPent', 'majPent', 'minor', 'dorian', 'blues', 'mixolydian'],
  ['minPent', 'majPent', 'minor', 'dorian', 'blues', 'mixolydian', 'major'],
];

const bsTech: Gen = (level, _j, rng) => {
  const bars = level <= 2 ? 2 : 4;
  const r = tries(80, () => {
    const spec = SCALES[rng.pick(TECH_SPECS[level - 1])];
    const tonic = rng.pick(spec.minor ? TONICS_MINOR : TONICS_MAJOR);
    const lo = rng.range(1, 10);
    const res = melodyScore({ inst: 'bs', tuning: TB, rng, level, tonic, spec, lo, hi: lo + 4, bars, beats: 4, leapPlus: 1, fingers: false });
    return res ? { res, spec, tonic, lo } : null;
  });
  if (!r) throw new Error('bsTech');
  const evs = r.res.score.evs;
  addTech(evs, rng, { h: [0.4, 0.45, 0.5, 0.55, 0.55][level - 1], s: [0, 0.15, 0.2, 0.25, 0.25][level - 1], maxStep: 4 });
  // если приёмов не вышло, делаем хаммер на первой подходящей паре
  if (!evs.some((e) => e.tech)) addTech(evs, rng, { h: 1, s: 0, maxStep: 5 });
  return {
    score: r.res.score,
    sub: `${nm(r.tonic)} ${r.spec.name}, лады ${r.lo}–${r.lo + 4}`,
    tip: `Лиги и слайды делает левая рука — правая не щиплет вторую ноту, и звук получается плавным.${techLegend(evs)} Следи, чтобы связанные ноты звучали так же громко, как щипнутые. Начни с ${bpmOf(55, level, 6, 120)} BPM.`,
    bpm: bpmOf(55, level, 6, 120),
  };
};

// ---------------------------------------------------------------------------------------------------------
// 9. Мелодии
// ---------------------------------------------------------------------------------------------------------

const bsMelody: Gen = (level, _j, rng) => {
  const beats: 3 | 4 = rng.chance(0.15) ? 3 : 4;
  const bars = level <= 2 ? 4 : level === 5 ? 8 : rng.pick([4, 8]);
  const sks = level <= 2 ? ['major', 'minor'] : level === 3 ? ['major', 'minor', 'majPent', 'minPent'] : ['major', 'minor', 'majPent', 'minPent', 'dorian', 'mixolydian', 'blues'];
  const r = tries(80, () => {
    const spec = SCALES[rng.pick(sks)];
    const tonic = rng.pick(spec.minor ? TONICS_MINOR : TONICS_MAJOR);
    const lo = rng.range(1, 9);
    return melodyScore({ inst: 'bs', tuning: TB, rng, level, tonic, spec, lo, hi: lo + 4 + (level >= 4 ? 1 : 0), bars, beats, fingers: level <= 2, leapPlus: 1 });
  });
  if (!r) throw new Error('bsMelody');
  return {
    score: r.score,
    sub: r.score.key.label,
    tip: `Бас тоже умеет петь: сыграй мелодию в одной позиции, поддерживая ровную громкость и красивое окончание нот. Паузы держи точно — метроном поможет не торопиться. Начни с ${bpmOf(55, level, 6, 120)} BPM.`,
    bpm: bpmOf(55, level, 6, 120),
  };
};

// ---------------------------------------------------------------------------------------------------------

export const BS_SECTIONS: SectionDef[] = [
  { key: 'open', label: 'Первые ноты', about: 'Открытые струны и первые лады: читаем ноты в басовом ключе и играем мелодии.', count: 800, gen: bsOpen },
  { key: 'root', label: 'Корневые ноты', about: 'Корни аккордов в разных ритмах: основа работы баса.', count: 1300, w: [0.7, 1, 1.1, 1.1, 1.1], gen: bsRoot },
  { key: 'fifth', label: 'Корень, квинта, октава', about: 'Классические рисунки баса: корень с квинтой и октавой.', count: 1100, w: [0.7, 1, 1.1, 1.1, 1.1], gen: bsFifth },
  { key: 'walk', label: 'Уокинг-бас', about: 'Шагающий бас по четвертям: от простых аккордов до блюза и джаза.', count: 1300, gen: bsWalk },
  { key: 'groove', label: 'Грув', about: 'Ритмические рисунки на аккордах: рок, фанк, диско, синкопы и паузы.', count: 1500, gen: bsGroove },
  { key: 'scale', label: 'Гаммы', about: 'Гаммы и пентатоники в позициях по грифу, разные узоры.', count: 1300, w: [0.45, 1, 1.15, 1.2, 1.2], gen: bsScale },
  { key: 'arp', label: 'Арпеджио', about: 'Звуки аккорда по одному: вверх, вниз, зигзагом.', count: 900, gen: bsArp },
  { key: 'tech', label: 'Приёмы: лиги и слайды', about: 'Хаммеры, пуллоффы и слайды на басовых фразах.', count: 900, gen: bsTech },
  { key: 'melody', label: 'Мелодии', about: 'Короткие мелодии в разных тональностях и позициях.', count: 900, gen: bsMelody },
];

void [(_: Made) => 0];
