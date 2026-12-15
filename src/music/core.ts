/**
 * Основа нотной части: типы партитуры, генератор случайных чисел и теория (ноты, гаммы, тональности, аккорды).
 * Всё считается целыми числами и не зависит от движка JavaScript: одно и то же упражнение получается одинаковым
 * на любом телефоне и в вебе.
 */

export type InstId = 'gt' | 'eg' | 'bs' | 'sy';

// ---------------------------------------------------------------------------------------------------------
// Случайные числа
// ---------------------------------------------------------------------------------------------------------

export interface Rng {
  next: () => number;
  int: (n: number) => number;
  pick: <T>(a: readonly T[]) => T;
  chance: (p: number) => boolean;
  range: (a: number, b: number) => number;
}

/** Целочисленное перемешивание нескольких чисел в одно (для зерна генератора) */
export function hash(...v: number[]): number {
  let h = 0x811c9dc5;
  for (const x of v) {
    h ^= x | 0;
    h = Math.imul(h, 0x01000193);
    h ^= h >>> 15;
    h = Math.imul(h, 0x2c1b3c6d);
    h ^= h >>> 12;
  }
  return h >>> 0;
}

export function makeRng(seed: number): Rng {
  let a = seed >>> 0 || 1;
  const next = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (n: number) => Math.floor(next() * n);
  return {
    next,
    int,
    pick: <T,>(arr: readonly T[]) => arr[int(arr.length)],
    chance: (p: number) => next() < p,
    range: (lo: number, hi: number) => lo + int(hi - lo + 1),
  };
}

// ---------------------------------------------------------------------------------------------------------
// Партитура
// ---------------------------------------------------------------------------------------------------------

/** Тиков в четверти: шестнадцатая = 3, восьмая = 6, четверть = 12 */
export const PPQ = 12;

export interface PNote {
  /** Высота звука (MIDI) */
  m: number;
  /** Сила ноты 0…1; отсутствие значения означает обычную динамику. */
  velocity?: number;
  /** Множитель громкости на начале и конце ноты, 0…100%. */
  gainStart?: number;
  gainEnd?: number;
  /** Смещение высоты на начале и конце ноты, −12…+12 полутонов. */
  pitchStart?: number;
  pitchEnd?: number;
  /** Написание ноты: буква (0 = До … 6 = Си), знак (−1 бемоль, +1 диез), октава (До средней октавы = 4) */
  l: number;
  a: number;
  o: number;
  /** Струна (0 = самая низкая) и лад для табулатуры */
  s?: number;
  f?: number;
  /** Номер пальца */
  fing?: string;
}

/** Приём: h лига вверх (хаммер), p лига вниз (пуллофф), s скольжение к ноте, b подтяжка ноты вверх */
export type Tech = 'h' | 'p' | 's' | 'b';

export interface Ev {
  /** Начало и длительность в тиках от начала упражнения */
  t: number;
  d: number;
  /** Ноты; пустой список — пауза */
  n: PNote[];
  /** Верхний (0) или нижний (1) стан: правая и левая рука синтезатора */
  hand?: 0 | 1;
  tech?: Tech;
  /** Подтяжка в полутонах */
  bend?: number;
  /** Глушение ладонью */
  pm?: boolean;
  /** Название аккорда над нотой */
  chord?: string;
  /** Ход вниз или вверх при бое */
  strum?: 'D' | 'U';
  /** Ритмическая черта без нот: играем аккорд, но записываем только ритм */
  slash?: boolean;
}

export interface Shape {
  name: string;
  /** Лад на каждой струне от низкой к высокой: −1 не играть, 0 открытая */
  frets: number[];
  /** Первый показываемый лад схемы */
  base: number;
  /** Баррэ: лад и номера струн от/до */
  barre?: { fret: number; from: number; to: number };
}

export interface KeyInfo {
  /** Диезы (+) или бемоли (−) при ключе, от −7 до 7 */
  sharps: number;
  minor: boolean;
  label: string;
}

export interface Score {
  inst: InstId;
  beats: 3 | 4;
  bars: number;
  key: KeyInfo;
  evs: Ev[];
  /** Восьмые играются «качелями» (шафл) */
  swing?: boolean;
  /** Схемы аккордов под нотами */
  shapes?: Shape[];
}

// ---------------------------------------------------------------------------------------------------------
// Ноты
// ---------------------------------------------------------------------------------------------------------

export const LETTER_SEMI = [0, 2, 4, 5, 7, 9, 11];
export const LETTER = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
export const LETTER_RU = ['До', 'Ре', 'Ми', 'Фа', 'Соль', 'Ля', 'Си'];

export interface Pitch {
  l: number;
  a: number;
  o: number;
}

export const midiOf = (p: Pitch): number => 12 * (p.o + 1) + LETTER_SEMI[p.l] + p.a;

export const accStr = (a: number): string => (a > 0 ? '#'.repeat(a) : a < 0 ? 'b'.repeat(-a) : '');
export const nameOf = (l: number, a: number): string => LETTER[l] + accStr(a);
export const ruName = (l: number, a: number): string => LETTER_RU[l] + (a > 0 ? '-диез' : a < 0 ? '-бемоль' : '');

const SHARP_SPELL: [number, number][] = [[0, 0], [0, 1], [1, 0], [1, 1], [2, 0], [3, 0], [3, 1], [4, 0], [4, 1], [5, 0], [5, 1], [6, 0]];
const FLAT_SPELL: [number, number][] = [[0, 0], [1, -1], [1, 0], [2, -1], [2, 0], [3, 0], [4, -1], [4, 0], [5, -1], [5, 0], [6, -1], [6, 0]];

/** Написание ноты без контекста: диезами или бемолями */
export function spellMidi(m: number, flats: boolean): Pitch {
  const pc = ((m % 12) + 12) % 12;
  const [l, a] = (flats ? FLAT_SPELL : SHARP_SPELL)[pc];
  const o = Math.floor((m - LETTER_SEMI[l] - a) / 12) - 1;
  return { l, a, o };
}

export function toNote(p: Pitch, extra?: Partial<PNote>): PNote {
  return { m: midiOf(p), l: p.l, a: p.a, o: p.o, ...extra };
}

export const midiFreq = (m: number, a4 = 440): number => a4 * Math.pow(2, (m - 69) / 12);

// ---------------------------------------------------------------------------------------------------------
// Гаммы
// ---------------------------------------------------------------------------------------------------------

export const STEPS = {
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
  harmonic: [0, 2, 3, 5, 7, 8, 11],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  mixolydian: [0, 2, 4, 5, 7, 9, 10],
  lydian: [0, 2, 4, 6, 7, 9, 11],
  phrygian: [0, 1, 3, 5, 7, 8, 10],
};

/** Гамма: ступени основной семиступенной гаммы (с поправкой знака) в порядке возрастания */
export interface ScaleSpec {
  name: string;
  steps: number[];
  degs: [number, number][];
  minor: boolean;
  /** Сколько диезов добавляет гамма к мажору с той же тоникой (по кругу квинт): минор −3, дорийский −2 … */
  ks: number;
}
const seven = (): [number, number][] => [0, 1, 2, 3, 4, 5, 6].map((d) => [d, 0]);

export const SCALES: Record<string, ScaleSpec> = {
  major: { name: 'мажор', steps: STEPS.major, degs: seven(), minor: false, ks: 0 },
  minor: { name: 'натуральный минор', steps: STEPS.minor, degs: seven(), minor: true, ks: -3 },
  harmonic: { name: 'гармонический минор', steps: STEPS.harmonic, degs: seven(), minor: true, ks: -3 },
  dorian: { name: 'дорийский лад', steps: STEPS.dorian, degs: seven(), minor: true, ks: -2 },
  mixolydian: { name: 'миксолидийский лад', steps: STEPS.mixolydian, degs: seven(), minor: false, ks: -1 },
  majPent: { name: 'мажорная пентатоника', steps: STEPS.major, degs: [[0, 0], [1, 0], [2, 0], [4, 0], [5, 0]], minor: false, ks: 0 },
  minPent: { name: 'минорная пентатоника', steps: STEPS.minor, degs: [[0, 0], [2, 0], [3, 0], [4, 0], [6, 0]], minor: true, ks: -3 },
  blues: { name: 'блюзовая гамма', steps: STEPS.minor, degs: [[0, 0], [2, 0], [3, 0], [4, -1], [4, 0], [6, 0]], minor: true, ks: -3 },
};

/** k-я ступень гаммы от тоники (k может быть больше 6 и меньше 0) */
export function degreePitch(tonic: Pitch, steps: number[], k: number, alt = 0): Pitch {
  const n = steps.length;
  const oct = Math.floor(k / n);
  const idx = ((k % n) + n) % n;
  const letterAbs = tonic.l + k;
  const l = ((letterAbs % 7) + 7) % 7;
  const o = tonic.o + Math.floor(letterAbs / 7);
  const target = midiOf(tonic) + steps[idx] + 12 * oct + alt;
  return { l, a: target - (12 * (o + 1) + LETTER_SEMI[l]), o };
}

/** Звуки гаммы по возрастанию: count нот, начиная с i0-й */
export function scaleNotes(tonic: Pitch, spec: ScaleSpec, count: number, i0 = 0): Pitch[] {
  const len = spec.degs.length;
  const out: Pitch[] = [];
  for (let i = i0; i < i0 + count; i++) {
    const oct = Math.floor(i / len);
    const [deg, alt] = spec.degs[((i % len) + len) % len];
    out.push(degreePitch(tonic, spec.steps, deg + 7 * oct, alt));
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------
// Тональности
// ---------------------------------------------------------------------------------------------------------

/** Число диезов (+) или бемолей (−) в тональности по тонике */
export function keySharps(tl: number, ta: number, minor: boolean): number {
  const fifths = [0, 2, 4, -1, 1, 3, 5];
  // C=0, D=2, E=4, F=-1, G=1, A=3, B=5
  const base = fifths[tl] + 7 * ta;
  return minor ? base - 3 : base;
}

/** Тональность (знаки при ключе) для гаммы от тоники; минорные и модальные гаммы по родственному мажору */
export function keyOfScale(tl: number, ta: number, spec: ScaleSpec): KeyInfo {
  const major = keySharps(tl, ta, false);
  return { sharps: major + spec.ks, minor: spec.minor, label: `${ruName(tl, ta)} ${spec.name}` };
}

export function keyOf(tl: number, ta: number, minor: boolean): KeyInfo {
  return { sharps: keySharps(tl, ta, minor), minor, label: `${ruName(tl, ta)} ${minor ? 'минор' : 'мажор'}` };
}

// ---------------------------------------------------------------------------------------------------------
// Аккорды
// ---------------------------------------------------------------------------------------------------------

/** Состав аккорда: полутоны от тоники и сдвиг по буквам (3 = терция, 4 = квинта …) */
export const CHORD_Q: Record<string, [number, number][]> = {
  '': [[0, 0], [4, 2], [7, 4]],
  m: [[0, 0], [3, 2], [7, 4]],
  '7': [[0, 0], [4, 2], [7, 4], [10, 6]],
  maj7: [[0, 0], [4, 2], [7, 4], [11, 6]],
  m7: [[0, 0], [3, 2], [7, 4], [10, 6]],
  sus2: [[0, 0], [2, 1], [7, 4]],
  sus4: [[0, 0], [5, 3], [7, 4]],
  add9: [[0, 0], [4, 2], [7, 4], [14, 8]],
  '5': [[0, 0], [7, 4]],
  dim: [[0, 0], [3, 2], [6, 4]],
};

export interface Root {
  l: number;
  a: number;
}

/** Ноты аккорда вверх от тоники root в октаве oct (октава тоники): правильно записанные */
export function chordPitches(root: Root, q: string, oct: number): Pitch[] {
  const base: Pitch = { l: root.l, a: root.a, o: oct };
  return CHORD_Q[q].map(([semi, steps]) => {
    const l = (root.l + steps) % 7;
    const o = oct + Math.floor((root.l + steps) / 7);
    const target = midiOf(base) + semi;
    return { l, a: target - (12 * (o + 1) + LETTER_SEMI[l]), o };
  });
}

export const chordName = (root: Root, q: string): string => nameOf(root.l, root.a) + q;

/** Аккорд на ступени гаммы: корень и качество по терциям гаммы */
export function diatonicChord(tonic: Root, steps: number[], deg: number, sevenths: boolean): { root: Root; q: string } {
  const t: Pitch = { l: tonic.l, a: tonic.a, o: 4 };
  const at = (k: number) => midiOf(degreePitch(t, steps, k));
  const r = degreePitch(t, steps, deg);
  const third = at(deg + 2) - at(deg);
  const fifth = at(deg + 4) - at(deg);
  const sev = at(deg + 6) - at(deg);
  let q: string;
  if (third === 4 && fifth === 7) q = sevenths ? (sev === 11 ? 'maj7' : '7') : '';
  else if (third === 3 && fifth === 7) q = sevenths ? 'm7' : 'm';
  else if (third === 3 && fifth === 6) q = 'dim';
  else q = '';
  return { root: { l: r.l, a: r.a }, q };
}

export const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];
