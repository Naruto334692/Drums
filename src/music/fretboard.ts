/**
 * Гриф: строи, поиск струны и лада для ноты, аккордовые формы (открытые и баррэ).
 */
import { chordPitches, CHORD_Q, midiOf, toNote, type PNote, type Pitch, type Root, type Shape } from './core';

/** Открытые струны от низкой к высокой (MIDI). Гитара: E2 A2 D3 G3 B3 E4, бас: E1 A1 D2 G2 */
export const TUNING_GUITAR = [40, 45, 50, 55, 59, 64];
export const TUNING_BASS = [28, 33, 38, 43];

export interface Pos {
  s: number;
  f: number;
}

/** Все места, где ноту m можно сыграть: струна и лад (0…maxFret) */
export function placesOf(m: number, tuning: number[], maxFret: number): Pos[] {
  const out: Pos[] = [];
  for (let s = 0; s < tuning.length; s++) {
    const f = m - tuning[s];
    if (f >= 0 && f <= maxFret) out.push({ s, f });
  }
  return out;
}

/** Места в окне ладов lo…hi; открытую струну берём только в первых позициях (lo ≤ 2) или если open = true */
export function placesIn(m: number, tuning: number[], lo: number, hi: number, open = lo <= 2, strings?: number[]): Pos[] {
  return placesOf(m, tuning, hi).filter((p) => (p.f === 0 ? open : p.f >= lo) && (!strings || strings.includes(p.s)));
}

/** Какие звуки (MIDI) можно сыграть в окне ладов, по возрастанию */
export function playableSet(tuning: number[], lo: number, hi: number, open = lo <= 2, strings?: number[]): number[] {
  const set = new Set<number>();
  tuning.forEach((t, s) => {
    if (strings && !strings.includes(s)) return;
    if (open) set.add(t);
    for (let f = Math.max(1, lo); f <= hi; f++) set.add(t + f);
  });
  return [...set].sort((a, b) => a - b);
}

/** Выбор места для ноты: ближайшая к предыдущей струна; на первой ноте предпочитаем низкую струну */
export function choosePos(m: number, tuning: number[], lo: number, hi: number, prev?: Pos, strings?: number[]): Pos | null {
  const c = placesIn(m, tuning, lo, hi, lo <= 2, strings);
  if (!c.length) return null;
  let best = c[0];
  let bestCost = Infinity;
  for (const p of c) {
    const cost = (prev ? Math.abs(p.s - prev.s) * 3 + Math.abs(p.f - prev.f) : p.s * 0.1) + (p.f === 0 ? 0.5 : 0);
    if (cost < bestCost) {
      bestCost = cost;
      best = p;
    }
  }
  return best;
}

export function withPos(n: PNote, p: Pos | null): PNote {
  return p ? { ...n, s: p.s, f: p.f } : n;
}

// ---------------------------------------------------------------------------------------------------------
// Аккордовые формы
// ---------------------------------------------------------------------------------------------------------

export interface ChordForm {
  name: string;
  root: Root;
  q: string;
  frets: number[];
  /** открытая форма (без баррэ) */
  open: boolean;
}

const R = (l: number, a = 0): Root => ({ l, a });
const C_ = 0;
const D_ = 1;
const E_ = 2;
const F_ = 3;
const G_ = 4;
const A_ = 5;
const B_ = 6;

const OPEN: [Root, string, number[]][] = [
  [R(C_), '', [-1, 3, 2, 0, 1, 0]],
  [R(D_), '', [-1, -1, 0, 2, 3, 2]],
  [R(E_), '', [0, 2, 2, 1, 0, 0]],
  [R(G_), '', [3, 2, 0, 0, 0, 3]],
  [R(A_), '', [-1, 0, 2, 2, 2, 0]],
  [R(A_), 'm', [-1, 0, 2, 2, 1, 0]],
  [R(D_), 'm', [-1, -1, 0, 2, 3, 1]],
  [R(E_), 'm', [0, 2, 2, 0, 0, 0]],
  [R(A_), '7', [-1, 0, 2, 0, 2, 0]],
  [R(B_), '7', [-1, 2, 1, 2, 0, 2]],
  [R(C_), '7', [-1, 3, 2, 3, 1, 0]],
  [R(D_), '7', [-1, -1, 0, 2, 1, 2]],
  [R(E_), '7', [0, 2, 0, 1, 0, 0]],
  [R(G_), '7', [3, 2, 0, 0, 0, 1]],
  [R(A_), 'm7', [-1, 0, 2, 0, 1, 0]],
  [R(D_), 'm7', [-1, -1, 0, 2, 1, 1]],
  [R(E_), 'm7', [0, 2, 0, 0, 0, 0]],
  [R(C_), 'maj7', [-1, 3, 2, 0, 0, 0]],
  [R(F_), 'maj7', [-1, -1, 3, 2, 1, 0]],
  [R(G_), 'maj7', [3, 2, 0, 0, 0, 2]],
  [R(D_), 'maj7', [-1, -1, 0, 2, 2, 2]],
  [R(A_), 'maj7', [-1, 0, 2, 1, 2, 0]],
  [R(A_), 'sus2', [-1, 0, 2, 2, 0, 0]],
  [R(A_), 'sus4', [-1, 0, 2, 2, 3, 0]],
  [R(D_), 'sus2', [-1, -1, 0, 2, 3, 0]],
  [R(D_), 'sus4', [-1, -1, 0, 2, 3, 3]],
  [R(E_), 'sus4', [0, 2, 2, 2, 0, 0]],
  [R(C_), 'add9', [-1, 3, 2, 0, 3, 0]],
];

export const OPEN_FORMS: ChordForm[] = OPEN.map(([root, q, frets]) => ({ name: nameOfRoot(root) + q, root, q, frets, open: true }));

function nameOfRoot(r: Root): string {
  return 'CDEFGAB'[r.l] + (r.a > 0 ? '#'.repeat(r.a) : 'b'.repeat(-r.a));
}

/** Подвижные формы (баррэ): шаблон лада f для корня на 6-й или 5-й струне */
type Mover = (f: number) => number[];
export const MOVERS: Record<string, { root: 0 | 1; q: string; make: Mover }> = {
  'E': { root: 0, q: '', make: (f) => [f, f + 2, f + 2, f + 1, f, f] },
  'Em': { root: 0, q: 'm', make: (f) => [f, f + 2, f + 2, f, f, f] },
  'E7': { root: 0, q: '7', make: (f) => [f, f + 2, f, f + 1, f, f] },
  'Em7': { root: 0, q: 'm7', make: (f) => [f, f + 2, f, f, f, f] },
  'Emaj7': { root: 0, q: 'maj7', make: (f) => [f, f + 2, f + 1, f + 1, f, f] },
  'A': { root: 1, q: '', make: (f) => [-1, f, f + 2, f + 2, f + 2, f] },
  'Am': { root: 1, q: 'm', make: (f) => [-1, f, f + 2, f + 2, f + 1, f] },
  'A7': { root: 1, q: '7', make: (f) => [-1, f, f + 2, f, f + 2, f] },
  'Am7': { root: 1, q: 'm7', make: (f) => [-1, f, f + 2, f, f + 1, f] },
  'Amaj7': { root: 1, q: 'maj7', make: (f) => [-1, f, f + 2, f + 1, f + 2, f] },
};

const LOWEST_ROOT_PC = [4, 9]; // E на 6-й струне, A на 5-й

/** Лад баррэ для корня root на нужной струне формы (1…12) */
export function barreFret(root: Root, form: 0 | 1): number {
  const pc = (([0, 2, 4, 5, 7, 9, 11][root.l] + root.a) % 12 + 12) % 12;
  const f = (pc - LOWEST_ROOT_PC[form] + 12) % 12;
  return f === 0 ? 12 : f;
}

export function barreForm(root: Root, q: string, which: 0 | 1): ChordForm | null {
  const key = (which === 0 ? 'E' : 'A') + q;
  const m = MOVERS[key];
  if (!m) return null;
  const f = barreFret(root, which);
  return { name: nameOfRoot(root) + q, root, q, frets: m.make(f), open: false };
}

/** Форма аккорда: открытая, если она есть, иначе баррэ (форма E или A, что ближе к порожку) */
export function formFor(root: Root, q: string, preferOpen = true): ChordForm | null {
  if (preferOpen) {
    const o = OPEN_FORMS.find((x) => x.root.l === root.l && x.root.a === root.a && x.q === q);
    if (o) return o;
  }
  const a = barreForm(root, q, 0);
  const b = barreForm(root, q, 1);
  if (a && b) {
    const fa = a.frets.find((f) => f > 0) ? Math.min(...a.frets.filter((f) => f > 0)) : 0;
    const fb = b.frets.find((f) => f > 0) ? Math.min(...b.frets.filter((f) => f > 0)) : 0;
    return fa <= fb ? a : b;
  }
  return a ?? b;
}

/** Ноты формы (от низкой струны к высокой), с правильным написанием по составу аккорда */
export function formNotes(form: ChordForm, tuning: number[]): PNote[] {
  const tones = chordPitches(form.root, form.q, 2).concat(chordPitches(form.root, form.q, 3), chordPitches(form.root, form.q, 4), chordPitches(form.root, form.q, 5));
  const out: PNote[] = [];
  form.frets.forEach((f, s) => {
    if (f < 0) return;
    const m = tuning[s] + f;
    const hit = tones.find((p) => midiOf(p) === m);
    if (!hit) throw new Error(`Нота ${m} не из аккорда ${form.name}`);
    out.push(toNote(hit, { s, f }));
  });
  return out;
}

/** Схема аккорда для показа */
export function shapeOf(form: ChordForm): Shape {
  const fretted = form.frets.filter((f) => f > 0);
  const max = fretted.length ? Math.max(...fretted) : 0;
  const min = fretted.length ? Math.min(...fretted) : 1;
  const base = max <= 5 ? 1 : min;
  let barre: Shape['barre'];
  if (!form.open) {
    const f = Math.min(...fretted);
    const strings = form.frets.map((x, i) => (x === f ? i : -1)).filter((i) => i >= 0);
    if (strings.length >= 2) barre = { fret: f, from: Math.min(...strings), to: Math.max(...strings) };
  }
  return { name: form.name, frets: form.frets, base, barre };
}

/** Проверка: звуки формы это именно тот аккорд, который заявлен (для тестов) */
export function formIsRight(form: ChordForm, tuning: number[]): boolean {
  const want = new Set(CHORD_Q[form.q].map(([semi]) => (((midiOf({ l: form.root.l, a: form.root.a, o: 3 }) + semi) % 12) + 12) % 12));
  const got = new Set(form.frets.map((f, s) => (f < 0 ? -1 : (tuning[s] + f) % 12)).filter((x) => x >= 0));
  for (const x of got) if (!want.has(x)) return false;
  for (const x of want) if (!got.has(x)) return false;
  // низшая из звучащих струн: корень (для открытых и баррэ-форм без обращений)
  const firstS = form.frets.findIndex((f) => f >= 0);
  const rootPc = ((midiOf({ l: form.root.l, a: form.root.a, o: 3 }) % 12) + 12) % 12;
  return (tuning[firstS] + form.frets[firstS]) % 12 === rootPc;
}

export type { Pitch };
