/** Общие определения библиотеки упражнений: нужны и генератору, и приложению */
import { ROWS } from './build';
import type { RowKey } from './types';

export const LIB_FIRST = 1001;
export const LIB_SIZE = 10000;
export const LIB_LAST = LIB_FIRST + LIB_SIZE - 1;

export function isLibraryId(id: number): boolean {
  return Number.isInteger(id) && id >= LIB_FIRST && id <= LIB_LAST;
}

/** Номер, который видит пользователь: 1…10000 */
export const libNumber = (id: number) => id - LIB_FIRST + 1;

export type Rows = Partial<Record<RowKey, string>>;
export interface Cand {
  n: number;
  rows: Rows;
  st?: string;
}

export type SectionKey = 'read' | 'g8' | 'g16' | 'ghost' | 'open' | 'hands' | 'trip' | 'fill' | 'stick' | 'toms';

export interface Section {
  key: SectionKey;
  label: string;
  /** Что тренирует раздел */
  about: string;
  count: number;
}

export const SECTIONS: Section[] = [
  { key: 'read', label: 'Чтение ритма на малом', about: 'Один малый барабан: учимся считать и попадать в доли, включая паузы.', count: 800 },
  { key: 'g8', label: 'Грув на восьмых', about: 'Хай-хэт или райд, малый на 2 и 4, бочка в разных местах.', count: 700 },
  { key: 'g16', label: 'Грув на шестнадцатых', about: 'Более плотные ритмы: шестнадцатые на хай-хэте и синкопы бочки.', count: 2300 },
  { key: 'ghost', label: 'Тихие ноты', about: 'Грув с тихими (призрачными) ударами малого между основными.', count: 700 },
  { key: 'open', label: 'Открытый хай-хэт', about: 'Грув с открытым хай-хэтом: звенит и закрывается на следующей ноте.', count: 700 },
  { key: 'hands', label: 'Две руки без бочки', about: 'Хай-хэт или райд в одной руке, ритм малого в другой.', count: 600 },
  { key: 'trip', label: 'Триоли и шаффл', about: 'Ритмы на триолях: шаффл, блюз, джазовый райд.', count: 1000 },
  { key: 'fill', label: 'Заполнения', about: 'Грув и заполнение по малому и томам перед крэшем на «раз».', count: 1400 },
  { key: 'stick', label: 'Аппликатура на малом', about: 'Какой рукой бить каждую ноту: R — правой, L — левой.', count: 800 },
  { key: 'toms', label: 'Перемещение по томам', about: 'Руки по очереди бьют малый, том и напольный том.', count: 1000 },
];

export const SECTION_COUNT_TOTAL = SECTIONS.reduce((a, s) => a + s.count, 0);

/** Битовая маска упражнения: какие инструменты и особенности в нём есть (для фильтров) */
export const MASK = { HH: 1, RD: 2, SD: 4, TM: 8, FT: 16, BD: 32, CR: 64, ghost: 128, open: 256, st: 512 } as const;

/** Упражнение одной строкой: n|HH|RD|SD|TM|FT|BD|CR|аппликатура */
export function codeOf(c: Cand): string {
  return `${c.n}|${ROWS.map((k) => c.rows[k] ?? '').join('|')}|${c.st ?? ''}`;
}

export function decode(code: string): Cand {
  const p = code.split('|');
  const rows: Rows = {};
  ROWS.forEach((k, i) => {
    if (p[1 + i]) rows[k] = p[1 + i];
  });
  const st = p[1 + ROWS.length];
  return { n: Number(p[0]), rows, ...(st ? { st } : {}) };
}

export function maskOf(c: Cand): number {
  let m = 0;
  for (const k of ROWS) if (c.rows[k]) m |= MASK[k];
  if (c.rows.SD?.includes('g')) m |= MASK.ghost;
  if (c.rows.HH?.includes('o')) m |= MASK.open;
  if (c.st) m |= MASK.st;
  return m;
}
