export type RowKey = 'HH' | 'RD' | 'SD' | 'TM' | 'FT' | 'BD' | 'CR';

export interface Video {
  /** Название урока */
  t: string;
  /** Источник */
  s: string;
  /** Тип материала и условия доступа */
  k: string;
  /** Ссылка */
  u: string;
}

export interface Module {
  id: number;
  title: string;
  goal: string;
  how: string;
  videos: Video[];
}

export interface RowInfo {
  k: RowKey;
  name: string;
  total: number;
  ghost: number;
  open: number;
  text: string;
}

export interface Pattern {
  id: number;
  mod: number;
  title: string;
  /** Число нот в такте 4/4: 4, 8, 12 или 16 */
  n: number;
  tip: string;
  /** Строка на каждый инструмент: x = удар, o = открытый, g = тихий, - = пауза */
  rows: Partial<Record<RowKey, string>>;
  /** Аппликатура для рудиментов: R и L */
  st?: string;
  info: RowInfo[];
  hits: number;
}
