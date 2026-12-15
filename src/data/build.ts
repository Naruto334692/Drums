import type { Pattern, RowInfo, RowKey } from './types';

/** Порядок строк и названия инструментов (те же, что в курсе) */
export const ROWS: RowKey[] = ['HH', 'RD', 'SD', 'TM', 'FT', 'BD', 'CR'];

export const NAMES: Record<RowKey, string> = {
  HH: 'Хай-хэт',
  RD: 'Райд',
  SD: 'Малый',
  TM: 'Том',
  FT: 'Напольный том',
  BD: 'Бочка',
  CR: 'Крэш',
};

const GRID_WORD: Record<number, string> = { 4: 'четверть', 8: 'восьмая', 12: 'триоль', 16: 'шестнадцатая' };

/** Название ноты в такте: 1, 1и, 1е, 1а */
export function posName(n: number, i: number): string {
  const per = n / 4;
  const beat = Math.floor(i / per) + 1;
  const k = i % per;
  if (k === 0) return String(beat);
  if (n === 8) return `${beat}и`;
  if (n === 16) return `${beat}${['', 'е', 'и', 'а'][k]}`;
  if (n === 12) return `${beat}${['', 'и', 'а'][k]}`;
  throw new Error(`Неизвестная сетка ${n}`);
}

function idx(s: string, test: (c: string) => boolean): number[] {
  const out: number[] = [];
  for (let i = 0; i < s.length; i++) if (test(s[i])) out.push(i);
  return out;
}

/** Подсчёт ударов по строкам и текст «когда играть» для подписей */
export function describe(n: number, rows: Partial<Record<RowKey, string>>): RowInfo[] {
  const out: RowInfo[] = [];
  for (const k of ROWS) {
    const s = rows[k];
    if (!s) continue;
    const loud = idx(s, (c) => c === 'x' || c === 'o');
    const ghost = idx(s, (c) => c === 'g');
    const opened = idx(s, (c) => c === 'o');
    const closed = idx(s, (c) => c === 'x');
    const parts: string[] = [];
    if (loud.length) {
      if (loud.length === n && !opened.length) {
        parts.push(`каждая ${GRID_WORD[n]}`);
      } else if (opened.length && !closed.length) {
        parts.push(`открытый: ${opened.map((i) => posName(n, i)).join(', ')}`);
      } else if (opened.length) {
        const nonclosed: number[] = [];
        for (let i = 0; i < n; i++) if (!closed.includes(i)) nonclosed.push(i);
        const ctext =
          closed.length >= n * 0.6 && nonclosed.length <= 3
            ? `все, кроме ${nonclosed.map((i) => posName(n, i)).join(', ')}`
            : closed.map((i) => posName(n, i)).join(', ');
        parts.push(`закрытый: ${ctext}; открытый: ${opened.map((i) => posName(n, i)).join(', ')}`);
      } else {
        parts.push(loud.map((i) => posName(n, i)).join(', '));
      }
    }
    if (ghost.length) parts.push(`тихие: ${ghost.map((i) => posName(n, i)).join(', ')}`);
    out.push({ k, name: NAMES[k], total: loud.length, ghost: ghost.length, open: opened.length, text: parts.join('; ') });
  }
  return out;
}

export type PatternDraft = Omit<Pattern, 'info' | 'hits'>;

/** Достраивает подсчёт ударов по строкам ритма */
export function buildPattern(d: PatternDraft): Pattern {
  const info = describe(d.n, d.rows);
  return { ...d, info, hits: info.reduce((a, r) => a + r.total + r.ghost, 0) };
}
