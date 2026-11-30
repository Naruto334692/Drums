/**
 * Библиотека из 10 000 упражнений для приложения. Сами ритмы лежат в library.json, который создаёт генератор
 * (src/data/librarygen.ts, запуск: scripts/gen-library.ts). Здесь только чтение готового файла, подписи и подсказки.
 */
import { buildPattern, posName, ROWS } from './build';
import raw from './library.json';
import { decode, isLibraryId, LIB_FIRST, LIB_SIZE, SECTIONS, type Cand, type Section } from './libsections';
import type { Pattern } from './types';

export { isLibraryId, libNumber, LIB_FIRST, LIB_LAST, LIB_SIZE, MASK, SECTIONS } from './libsections';
export type { Section } from './libsections';

interface Table {
  sec: Uint8Array;
  lvl: Uint8Array;
  mask: Uint16Array;
  n: Uint8Array;
  codes: string[];
}

let table: Table | null = null;

function load(): Table {
  if (table) return table;
  const lines = (raw as { lines: string[] }).lines;
  const m = lines.length;
  const t: Table = {
    sec: new Uint8Array(m),
    lvl: new Uint8Array(m),
    mask: new Uint16Array(m),
    n: new Uint8Array(m),
    codes: new Array<string>(m),
  };
  for (let i = 0; i < m; i++) {
    const s = lines[i];
    const a = s.indexOf(';');
    const b = s.indexOf(';', a + 1);
    const c = s.indexOf(';', b + 1);
    const code = s.slice(c + 1);
    const sec = Number(s.slice(0, a));
    t.sec[i] = sec;
    t.lvl[i] = Number(s.slice(a + 1, b));
    t.mask[i] = Number(s.slice(b + 1, c));
    t.n[i] = Number(code.slice(0, code.indexOf('|')));
    t.codes[i] = code;
  }
  table = t;
  return t;
}

export function libraryCount(): number {
  return load().codes.length;
}

export interface LibEntry {
  id: number;
  /** номер 1…10000 */
  num: number;
  section: Section;
  level: number;
  mask: number;
  n: number;
}

export function entryAt(i: number): LibEntry {
  const t = load();
  return { id: LIB_FIRST + i, num: i + 1, section: SECTIONS[t.sec[i]], level: t.lvl[i], mask: t.mask[i], n: t.n[i] };
}

export interface LibFilter {
  /** индекс раздела или -1 */
  section: number;
  /** уровень 1…5 или 0 */
  level: number;
  /** нужные особенности (маска MASK) */
  need: number;
  /** введённые цифры: ищем по началу номера */
  query: string;
}

/** Индексы упражнений, подходящих под фильтр, в порядке библиотеки */
export function filterLibrary(f: LibFilter): number[] {
  const t = load();
  const q = f.query.replace(/\D/g, '');
  const out: number[] = [];
  for (let i = 0; i < t.codes.length; i++) {
    if (f.section >= 0 && t.sec[i] !== f.section) continue;
    if (f.level && t.lvl[i] !== f.level) continue;
    if (f.need && (t.mask[i] & f.need) !== f.need) continue;
    if (q && !String(i + 1).startsWith(q)) continue;
    out.push(i);
  }
  return out;
}

export function startTempo(n: number, level: number): number {
  const base = n <= 8 ? 60 : 50;
  return base + (level - 1) * 10;
}

const COUNTING: Record<number, string> = {
  4: 'раз, два, три, четыре',
  8: 'раз и, два и, три и, четыре и',
  12: 'раз-и-а, два-и-а, три-и-а, четыре-и-а',
  16: 'раз-е-и-а, два-е-и-а, три-е-и-а, четыре-е-и-а',
};

function where(n: number, row: string | undefined, test: (c: string) => boolean = (c) => c !== '-'): string {
  if (!row) return '';
  const out: string[] = [];
  for (let i = 0; i < n; i++) if (test(row[i])) out.push(posName(n, i));
  return out.join(', ');
}

function tipFor(sec: Section, c: Cand, level: number): string {
  const { n, rows } = c;
  const cymName = rows.RD ? 'райд' : 'хай-хэт';
  const tempo = startTempo(n, level);
  let lead: string;
  switch (sec.key) {
    case 'read':
      lead = `Играй один малый барабан. Считай вслух: ${COUNTING[n]}. Паузы тоже считай: это тишина на своей доле.`;
      break;
    case 'g8':
    case 'g16':
    case 'trip':
      lead = `Сначала ${cymName} и малый (малый: ${where(n, rows.SD)}), потом добавь бочку: ${where(n, rows.BD)}. Считай: ${COUNTING[n]}.`;
      break;
    case 'ghost':
      lead = `Основные удары малого: ${where(n, rows.SD, (x) => x === 'x')}. Тихие удары: ${where(n, rows.SD, (x) => x === 'g')} — бей низко и едва слышно, палочка почти не поднимается. Бочка: ${where(n, rows.BD)}.`;
      break;
    case 'open':
      lead = `Открытый хай-хэт: ${where(n, rows.HH, (x) => x === 'o')} — отпусти педаль, пусть звенит, и закрой на следующей ноте. Малый: ${where(n, rows.SD)}, бочка: ${where(n, rows.BD)}.`;
      break;
    case 'hands':
      lead = `Одна рука держит ${cymName} ровно, другая играет малый: ${where(n, rows.SD)}. Не ускоряй ровную руку, когда малый отдыхает.`;
      break;
    case 'fill': {
      const fills = ROWS.filter((k) => k === 'SD' || k === 'TM' || k === 'FT')
        .map((k) => (rows[k] ? `${k === 'SD' ? 'малый' : k === 'TM' ? 'том' : 'напольный'}: ${where(n, rows[k])}` : ''))
        .filter(Boolean)
        .join('; ');
      lead = `Грув идёт до заполнения, затем переходи на барабаны (${fills}). На «раз» — крэш с бочкой. Заполнение должно звучать в темпе, без остановки.`;
      break;
    }
    case 'stick':
      lead = `Бей малым только указанной рукой: ${c.st}. Следи, чтобы громкость левой и правой совпадала.`;
      break;
    default:
      lead = `Руки идут по очереди, как написано в строке R/L, и переходят между малым, томом и напольным томом. Смотри на барабан, куда идёшь, а не на руку.`;
  }
  return `${lead} Начни с ${tempo} BPM; когда три раза подряд получилось чисто, прибавь 5.`;
}

const patternCache = new Map<number, Pattern>();

export function getLibraryPattern(id: number): Pattern | undefined {
  if (!isLibraryId(id)) return undefined;
  const hit = patternCache.get(id);
  if (hit) return hit;
  const t = load();
  const i = id - LIB_FIRST;
  if (i >= t.codes.length) return undefined;
  const sec = SECTIONS[t.sec[i]];
  const c = decode(t.codes[i]);
  const p = buildPattern({
    id,
    mod: 0,
    title: sec.label,
    n: c.n,
    tip: tipFor(sec, c, t.lvl[i]),
    rows: c.rows,
    ...(c.st ? { st: c.st } : {}),
  });
  if (patternCache.size > 300) patternCache.clear();
  patternCache.set(id, p);
  return p;
}

/** Для проверок: все упражнения целиком */
export function allLibraryPatterns(): Pattern[] {
  const out: Pattern[] = [];
  for (let i = 0; i < libraryCount(); i++) {
    const p = getLibraryPattern(LIB_FIRST + i);
    if (p) out.push(p);
  }
  return out;
}

export function levelOf(id: number): number {
  return load().lvl[id - LIB_FIRST] ?? 1;
}

export function sectionOf(id: number): Section | undefined {
  const t = load();
  const i = id - LIB_FIRST;
  return i >= 0 && i < t.codes.length ? SECTIONS[t.sec[i]] : undefined;
}

/** Сколько упражнений библиотеки отмечено выученными */
export function learnedInLibrary(learned: Set<number>): number {
  let k = 0;
  learned.forEach((id) => {
    if (isLibraryId(id)) k++;
  });
  return k;
}

export const LIBRARY_SIZE_HINT = LIB_SIZE;
