/**
 * Каталог упражнений четырёх инструментов: по 10 000 на каждый. Упражнение создаётся по номеру в момент открытия:
 * номер → раздел и уровень → зерно случайных чисел → ноты. Ничего не хранится, поэтому приложение остаётся лёгким.
 */
import { hash, makeRng, type InstId, type Score } from './core';
import type { SectionDef } from './build';
import { GT_SECTIONS } from './gen_gt';
import { EG_SECTIONS } from './gen_eg';
import { BS_SECTIONS } from './gen_bs';
import { SY_SECTIONS } from './gen_sy';
import { FIXES } from './fixes';

export const PIECES_PER_INST = 10000;
export const INSTRUMENTS: { id: InstId; name: string; short: string; idx: number }[] = [
  { id: 'gt', name: 'Акустическая гитара', short: 'Гитара', idx: 1 },
  { id: 'eg', name: 'Электрогитара', short: 'Электрогитара', idx: 2 },
  { id: 'bs', name: 'Бас-гитара', short: 'Бас-гитара', idx: 3 },
  { id: 'sy', name: 'Синтезатор', short: 'Синтезатор', idx: 4 },
];

export const SECTIONS: Record<InstId, SectionDef[]> = { gt: GT_SECTIONS, eg: EG_SECTIONS, bs: BS_SECTIONS, sy: SY_SECTIONS };

export const instById = (id: string) => INSTRUMENTS.find((i) => i.id === id);

/** Сколько упражнений на каждом из пяти уровней раздела (сумма равна числу упражнений раздела) */
export function levelCounts(sec: SectionDef): number[] {
  const w = sec.w ?? [1, 1, 1, 1, 1];
  const tot = w.reduce((a, b) => a + b, 0);
  const out = w.map((x) => Math.floor((sec.count * x) / tot));
  let rest = sec.count - out.reduce((a, b) => a + b, 0);
  for (let i = out.length - 1; rest > 0; i = (i + out.length - 1) % out.length, rest--) out[i]++;
  return out;
}

/** Начало каждого раздела (с нуля) и границы уровней внутри раздела */
const START: Record<string, number[]> = {};
const LEVEL_START: Record<string, number[][]> = {};
for (const i of INSTRUMENTS) {
  const st: number[] = [];
  const ls: number[][] = [];
  let a = 0;
  for (const s of SECTIONS[i.id]) {
    st.push(a);
    a += s.count;
    const c = levelCounts(s);
    const b: number[] = [];
    let x = 0;
    for (const v of c) {
      b.push(x);
      x += v;
    }
    ls.push(b);
  }
  START[i.id] = st;
  LEVEL_START[i.id] = ls;
}

export function totalOf(inst: InstId): number {
  const sections = SECTIONS[inst];
  if (!sections) throw new RangeError('Неизвестный инструмент: ' + String(inst));
  return sections.reduce((a, s) => a + s.count, 0);
}

function isInstId(value: unknown): value is InstId {
  return INSTRUMENTS.some((instrument) => instrument.id === value);
}

export interface PieceMeta {
  inst: InstId;
  /** номер 1…10000 */
  n: number;
  section: number;
  /** уровень 1…5 внутри раздела */
  level: number;
  /** номер внутри уровня */
  j: number;
}

/** Номер → раздел и уровень */
export function metaOf(inst: InstId, n: number): PieceMeta {
  if (!isInstId(inst)) throw new RangeError('Неизвестный инструмент: ' + String(inst));
  if (!Number.isInteger(n) || n < 1 || n > totalOf(inst)) {
    throw new RangeError('Номер упражнения должен быть целым от 1 до ' + PIECES_PER_INST + ': ' + String(n));
  }
  const k = n - 1;
  const st = START[inst];
  let sec = st.length - 1;
  while (st[sec] > k) sec--;
  const local = k - st[sec];
  const ls = LEVEL_START[inst][sec];
  let level = 5;
  while (level > 1 && ls[level - 1] > local) level--;
  return { inst, n, section: sec, level, j: local - ls[level - 1] };
}

/**
 * Возвращает номера в диапазоне, начинающиеся с введённого префикса.
 * Не перебирает все номера диапазона и не создаёт промежуточный полный список при поиске.
 */
export function numbersWithPrefixInRange(from: number, to: number, prefix: string): number[] {
  if (!Number.isInteger(from) || !Number.isInteger(to) || from > to || to < 1) return [];
  const first = Math.max(1, from);
  const query = prefix.trim();
  if (!query) {
    const all: number[] = [];
    for (let n = first; n <= to; n++) all.push(n);
    return all;
  }
  if (!/^[0-9]+$/.test(query) || query[0] === '0' || query.length > 5) return [];

  const out: number[] = [];
  const base = Number(query);
  for (let digits = query.length; digits <= 5; digits++) {
    const factor = 10 ** (digits - query.length);
    const low = Math.max(first, base * factor);
    const high = Math.min(to, (base + 1) * factor - 1);
    for (let n = low; n <= high; n++) out.push(n);
  }
  return out;
}

/** Облегчённые данные строки каталога: не создают партитуру и не запускают генератор нот. */
export interface PiecePreview {
  sectionLabel: string;
  level: number;
}

export function previewOf(inst: InstId, n: number): PiecePreview | undefined {
  if (!isInstId(inst) || !Number.isInteger(n) || n < 1 || n > totalOf(inst)) return undefined;
  const meta = metaOf(inst, n);
  const section = SECTIONS[inst][meta.section];
  if (!section) return undefined;
  return { sectionLabel: section.label, level: meta.level };
}

/** Номера (с 1) в разделе sec и уровне lv (0 = любой) */
export function rangeOf(inst: InstId, sec: number, lv: number): [number, number] {
  if (!isInstId(inst)) throw new RangeError('Неизвестный инструмент: ' + String(inst));
  if (!Number.isInteger(sec) || sec < 0 || sec >= SECTIONS[inst].length) {
    throw new RangeError('Недопустимый раздел: ' + String(sec));
  }
  if (!Number.isInteger(lv) || lv < 0 || lv > 5) {
    throw new RangeError('Уровень должен быть от 0 до 5: ' + String(lv));
  }
  const cnt = SECTIONS[inst][sec].count;
  const a = START[inst][sec];
  if (!lv) return [a + 1, a + cnt];
  const ls = LEVEL_START[inst][sec];
  const lo = ls[lv - 1];
  const hi = lv < 5 ? ls[lv] - 1 : cnt - 1;
  return [a + lo + 1, a + hi + 1];
}

export interface Piece {
  meta: PieceMeta;
  title: string;
  sub: string;
  tip: string;
  bpm: number;
  score: Score;
}

const cache = new Map<string, Piece>();

/** Создание упражнения без кэша. attempt > 0 берётся из таблицы замен, чтобы не повторять уже существующее */
export function generate(inst: InstId, n: number, attempt = 0): Piece {
  const meta = metaOf(inst, n);
  const sec = SECTIONS[inst][meta.section];
  const idx = INSTRUMENTS.find((i) => i.id === inst)?.idx ?? 0;
  const base = [idx, meta.section, meta.level, meta.j, 7919];
  const rng = makeRng(attempt ? hash(...base, attempt) : hash(...base));
  const made = sec.gen(meta.level, meta.j, rng);
  return { meta, title: sec.label, sub: made.sub, tip: made.tip, bpm: made.bpm, score: made.score };
}

export function getPiece(inst: InstId, n: number): Piece | undefined {
  if (!isInstId(inst) || !Number.isInteger(n) || n < 1 || n > totalOf(inst)) return undefined;
  const key = `${inst}${n}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const piece = generate(inst, n, FIXES[inst][n] ?? 0);
  if (cache.size > 200) cache.clear();
  cache.set(key, piece);
  return piece;
}

/** Номер отметки «выучено» в общем хранилище: у каждого инструмента свой блок номеров (у барабанов — 1…10 999) */
const LEARN_BASE: Record<InstId, number> = { gt: 100000, eg: 200000, bs: 300000, sy: 400000 };
export const learnId = (inst: InstId, n: number): number => LEARN_BASE[inst] + n;

export function learnedCount(learned: Set<number>, inst: InstId): number {
  let c = 0;
  for (const id of learned) if (id > LEARN_BASE[inst] && id <= LEARN_BASE[inst] + PIECES_PER_INST) c++;
  return c;
}
