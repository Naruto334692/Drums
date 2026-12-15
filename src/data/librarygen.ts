/**
 * Генератор библиотеки упражнений. В приложение не входит: им запускают scripts/gen-library.ts, он пишет library.json,
 * а приложение читает готовый файл (так телефону не нужно секунды считать при открытии раздела).
 *
 * Каждое упражнение получается из шаблона раздела (рок-грув, заполнение, аппликатура и т. д.) со случайным, но
 * воспроизводимым выбором нот: свой целочисленный датчик даёт один и тот же результат на любом устройстве. Каждый кандидат
 * проходит проверку играбельности (не больше двух рук на одной доле, нет наложения нотных головок); повторы и ритмы
 * основного курса отбрасываются. Внутри раздела упражнения идут от простого к сложному.
 */
import { ROWS } from './build';
import { patterns as course } from './course';
import { codeOf, maskOf, SECTION_COUNT_TOTAL, SECTIONS, type Cand, type Rows, type SectionKey } from './libsections';
import type { RowKey } from './types';

/* ───────────────────────── детерминированный датчик ───────────────────────── */

type Rand = () => number;

/** mulberry32: целочисленный датчик, результат одинаков в любом JavaScript-движке */
function mulberry32(seed: number): Rand {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const int = (r: Rand, n: number) => Math.floor(r() * n);
const pick = <T>(r: Rand, a: readonly T[]): T => a[int(r, a.length)];
const between = (r: Rand, lo: number, hi: number) => lo + int(r, hi - lo + 1);

function shuffled<T>(r: Rand, a: readonly T[]): T[] {
  const x = a.slice();
  for (let i = x.length - 1; i > 0; i--) {
    const j = int(r, i + 1);
    const t = x[i];
    x[i] = x[j];
    x[j] = t;
  }
  return x;
}

/** k разных значений из списка, по возрастанию */
function sample(r: Rand, pool: readonly number[], k: number): number[] {
  return shuffled(r, pool)
    .slice(0, Math.min(k, pool.length))
    .sort((a, b) => a - b);
}

/* ───────────────────────── строки ритма ───────────────────────── */

function mk(n: number, on: readonly number[], ch = 'x', base?: string): string {
  const a = base ? base.split('') : new Array<string>(n).fill('-');
  for (const i of on) a[i] = ch;
  return a.join('');
}

const seq = (from: number, to: number, step = 1): number[] => {
  const out: number[] = [];
  for (let i = from; i < to; i += step) out.push(i);
  return out;
};
const without = (a: readonly number[], ...drop: (readonly number[])[]) => a.filter((x) => !drop.some((d) => d.includes(x)));

function threeInRow(on: readonly number[]): boolean {
  for (let i = 0; i + 2 < on.length; i++) if (on[i + 1] === on[i] + 1 && on[i + 2] === on[i] + 2) return true;
  return false;
}

/* ───────────────────────── проверка играбельности ───────────────────────── */

const HAND_ROWS: RowKey[] = ['HH', 'RD', 'SD', 'TM', 'FT', 'CR'];
// Пары, головки которых стоят на соседних положениях стана и наложились бы друг на друга
const CLASH: [RowKey, RowKey][] = [
  ['TM', 'RD'],
  ['RD', 'HH'],
  ['HH', 'CR'],
  ['RD', 'CR'],
];

/** Возвращает причину отказа или null, если ритм можно играть и записать нотами */
export function problemOf(c: Cand): string | null {
  const { n, rows, st } = c;
  if (n !== 4 && n !== 8 && n !== 12 && n !== 16) return 'сетка';
  let hits = 0;
  for (const k of ROWS) {
    const s = rows[k];
    if (s === undefined) continue;
    if (s.length !== n) return `длина ${k}`;
    if (!/^[-xog]+$/.test(s)) return `символы ${k}`;
    if (k !== 'HH' && s.includes('o')) return 'открытый не на хай-хэте';
    if (k !== 'SD' && s.includes('g')) return 'тихий не на малом';
  }
  for (let i = 0; i < n; i++) {
    const hands = HAND_ROWS.filter((k) => {
      const ch = rows[k]?.[i];
      return ch !== undefined && ch !== '-';
    });
    if (hands.length > 2) return `три руки на ${i}`;
    for (const [a, b] of CLASH) if (hands.includes(a) && hands.includes(b)) return `наложение ${a}/${b} на ${i}`;
    for (const k of ROWS) {
      const ch = rows[k]?.[i];
      if (ch !== undefined && ch !== '-') hits++;
    }
    if (st) {
      if (st.length !== n) return 'длина аппликатуры';
      if (hands.length > 1) return 'аппликатура при двух руках';
      if ((hands.length === 1) !== (st[i] === 'R' || st[i] === 'L')) return `аппликатура на ${i}`;
    }
  }
  if (st && !/^[RL-]+$/.test(st)) return 'символы аппликатуры';
  if (hits < 2) return 'меньше двух ударов';
  return null;
}

/* ───────────────────────── сложность ───────────────────────── */

export function scoreOf(c: Cand): number {
  const per = c.n / 4;
  let s = c.n === 4 ? 0 : c.n === 8 ? 6 : c.n === 12 ? 14 : 12;
  const present = ROWS.filter((k) => c.rows[k]);
  s += (present.length - 1) * 3;
  for (const k of present) {
    const row = c.rows[k] as string;
    const ostinato = k === 'HH' || k === 'RD';
    let last = -9;
    for (let i = 0; i < c.n; i++) {
      const ch = row[i];
      if (ch === '-') continue;
      const sub = i % per;
      let w = sub === 0 ? 0 : c.n === 16 ? (sub === 2 ? 1.5 : 2.5) : c.n === 8 ? 2 : 2.5;
      if (ostinato) w *= 0.25;
      s += w + (k === 'BD' ? 0.9 : 0.5);
      if (ch === 'g') s += 1.5;
      if (ch === 'o') s += 1;
      if (k === 'BD' && i - last === 1) s += 2;
      if (k === 'BD') last = i;
    }
  }
  if (c.st) {
    for (let i = 1; i < c.n; i++) if (c.st[i] === c.st[i - 1]) s += 1.2;
  }
  // Переходы между барабанами руками
  let prev = '';
  for (let i = 0; i < c.n; i++) {
    const k = (['SD', 'TM', 'FT'] as RowKey[]).find((x) => c.rows[x] && c.rows[x]?.[i] !== '-') ?? '';
    if (k && prev && k !== prev && !c.rows.HH && !c.rows.RD) s += 0.8;
    if (k) prev = k;
  }
  return s;
}

/* ───────────────────────── разделы ───────────────────────── */

type Producer = (r: Rand) => Cand | null;

const HAT8 = (n: number) => mk(n, seq(0, n, n / 8 || 1)); // восьмые
const HAT4 = (n: number) => mk(n, seq(0, n, n / 4)); // четверти
const HAT16 = (n: number) => mk(n, seq(0, n)); // все ноты сетки

function groove(n: number, cym: RowKey, cymRow: string, snare: number[], kicks: number[], extra: Rows = {}): Cand {
  const rows: Rows = { [cym]: cymRow, SD: mk(n, snare), BD: mk(n, kicks), ...extra };
  return { n, rows };
}

function produceG8(r: Rand): Cand | null {
  const n = 8;
  const cym = pick(r, [
    ['HH', HAT8(n)],
    ['HH', HAT8(n)],
    ['HH', HAT4(n)],
    ['RD', HAT8(n)],
    ['RD', HAT4(n)],
  ] as [RowKey, string][]);
  const snare = pick(r, [[2, 6], [2, 6], [4], [2, 6, 7]] as number[][]);
  const free = without(seq(0, n), snare);
  const kicks = sample(r, free, between(r, 1, 5));
  return groove(n, cym[0], cym[1], snare, kicks);
}

function produceG16(r: Rand): Cand | null {
  const n = 16;
  const cym = pick(r, [
    ['HH', HAT16(n)],
    ['HH', HAT8(n)],
    ['HH', HAT8(n)],
    ['RD', HAT8(n)],
  ] as [RowKey, string][]);
  const snare = pick(r, [[4, 12], [4, 12], [8]] as number[][]);
  const free = without(seq(1, n), snare);
  const kicks = [0, ...sample(r, free, between(r, 1, 5))];
  if (threeInRow(kicks)) return null;
  return groove(n, cym[0], cym[1], snare, kicks);
}

function produceGhost8(r: Rand): Cand | null {
  const n = 8;
  const cym = pick(r, [
    ['HH', HAT8(n)],
    ['HH', HAT8(n)],
    ['RD', HAT8(n)],
    ['HH', HAT4(n)],
  ] as [RowKey, string][]);
  const main = pick(r, [[2, 6], [2, 6], [4]] as number[][]);
  const ghosts = sample(r, without([1, 3, 5, 7], main), between(r, 1, 3));
  const kicks = sample(r, without(seq(0, n), main, ghosts), between(r, 1, 4));
  const snare = mk(n, ghosts, 'g', mk(n, main));
  return { n, rows: { [cym[0]]: cym[1], SD: snare, BD: mk(n, kicks) } };
}

function produceGhost16(r: Rand): Cand | null {
  const n = 16;
  const cym = pick(r, [
    ['HH', HAT16(n)],
    ['HH', HAT8(n)],
    ['HH', HAT8(n)],
    ['RD', HAT8(n)],
  ] as [RowKey, string][]);
  const main = pick(r, [[4, 12], [4, 12], [8]] as number[][]);
  const offbeat = seq(1, n).filter((i) => i % 4 !== 0);
  const ghosts = sample(r, without(offbeat, main), between(r, 1, 4));
  const kicks = [0, ...sample(r, without(seq(1, n), main, ghosts), between(r, 1, 4))];
  if (threeInRow(kicks)) return null;
  const snare = mk(n, ghosts, 'g', mk(n, main));
  return { n, rows: { [cym[0]]: cym[1], SD: snare, BD: mk(n, kicks) } };
}

function produceOpen8(r: Rand): Cand | null {
  const n = 8;
  const open = sample(r, [1, 3, 5, 7], between(r, 1, 2));
  const hat = mk(n, open, 'o', HAT8(n));
  const main = pick(r, [[2, 6], [2, 6], [4]] as number[][]);
  const kicks = sample(r, without(seq(0, n), main), between(r, 1, 4));
  return { n, rows: { HH: hat, SD: mk(n, main), BD: mk(n, kicks) } };
}

function produceOpen16(r: Rand): Cand | null {
  const n = 16;
  const base = pick(r, [HAT8(n), HAT8(n), HAT16(n)]);
  const open = sample(r, [2, 6, 10, 14], between(r, 1, 3));
  const hat = mk(n, open, 'o', base);
  const main = pick(r, [[4, 12], [4, 12], [8]] as number[][]);
  const kicks = [0, ...sample(r, without(seq(1, n), main), between(r, 1, 4))];
  if (threeInRow(kicks)) return null;
  return { n, rows: { HH: hat, SD: mk(n, main), BD: mk(n, kicks) } };
}

function produceHands(n: number): Producer {
  return (r) => {
    const cym = pick(r, [
      ['HH', HAT8(n)],
      ['HH', n === 8 ? HAT4(n) : HAT16(n)],
      ['RD', HAT8(n)],
    ] as [RowKey, string][]);
    const k = n === 8 ? between(r, 2, 5) : between(r, 3, 7);
    const snare = sample(r, seq(0, n), k);
    return { n, rows: { [cym[0]]: cym[1], SD: mk(n, snare) } };
  };
}

function produceTrip(r: Rand): Cand | null {
  const n = 12;
  const cym = pick(r, [
    ['HH', mk(n, seq(0, n))],
    ['HH', mk(n, [0, 2, 3, 5, 6, 8, 9, 11])],
    ['RD', mk(n, [0, 3, 5, 6, 9, 11])],
    ['RD', mk(n, [0, 3, 6, 9])],
  ] as [RowKey, string][]);
  const snare = pick(r, [[3, 9], [3, 9], [6], [3, 9, 11]] as number[][]);
  const kicks = sample(r, without(seq(0, n), snare), between(r, 1, 4));
  return groove(n, cym[0], cym[1], snare, kicks);
}

/** Грув, заполнение в конце такта, на «раз» крэш с бочкой (такт зациклен, поэтому крэш звучит после заполнения) */
function produceFill(n: number): Producer {
  const per = n / 4;
  return (r) => {
    const start = pick(r, [3 * per, 3 * per, 3 * per, 2 * per, 2 * per, per]);
    const hatStep = n === 8 ? 1 : 2;
    const hat = seq(hatStep, start, hatStep);
    const snare: number[] = start > per ? [per] : [];
    const kicks: number[] = [0];
    if (start > 2 * per) kicks.push(2 * per);
    const extra = sample(r, without(seq(1, start), snare, kicks), between(r, 0, 1));
    kicks.push(...extra);

    const sd: number[] = [...snare];
    const tm: number[] = [];
    const ft: number[] = [];
    let fillHits = 0;
    const used = new Set<string>();
    for (let i = start; i < n; i++) {
      const c = pick(r, ['SD', 'SD', 'SD', 'TM', 'TM', 'TM', 'FT', 'FT', 'FT', 'BD', '-']);
      if (c === '-') continue;
      fillHits++;
      used.add(c);
      if (c === 'SD') sd.push(i);
      else if (c === 'TM') tm.push(i);
      else if (c === 'FT') ft.push(i);
      else kicks.push(i);
    }
    const len = n - start;
    if (fillHits < Math.ceil(len / 2)) return null;
    const hands = ['SD', 'TM', 'FT'].filter((k) => used.has(k)).length;
    if (len >= 3 && hands < 2) return null;
    const rows: Rows = {};
    if (hat.length) rows.HH = mk(n, hat);
    rows.SD = mk(n, sd);
    if (tm.length) rows.TM = mk(n, tm);
    if (ft.length) rows.FT = mk(n, ft);
    rows.BD = mk(n, kicks);
    rows.CR = mk(n, [0]);
    return { n, rows };
  };
}

function stickingOk(st: string): boolean {
  const n = st.length;
  let run = 1;
  let changes = 0;
  let rights = 0;
  for (let i = 0; i < n; i++) {
    if (st[i] === 'R') rights++;
    if (i > 0) {
      if (st[i] === st[i - 1]) {
        run++;
        if (run > 3) return false;
      } else {
        run = 1;
        changes++;
      }
    }
  }
  return changes >= Math.ceil(n / 3) && rights >= n * 0.3 && rights <= n * 0.7;
}

function produceStick(n: number): Producer {
  return (r) => {
    let st = '';
    for (let i = 0; i < n; i++) st += r() < 0.5 ? 'R' : 'L';
    if (!stickingOk(st)) return null;
    return { n, rows: { SD: mk(n, seq(0, n)) }, st };
  };
}

function produceToms(n: number): Producer {
  return (r) => {
    const drums: RowKey[] = [];
    for (let i = 0; i < n; i++) drums.push(pick(r, ['SD', 'TM', 'FT'] as RowKey[]));
    if (new Set(drums).size < 2) return null;
    let run = 1;
    for (let i = 1; i < n; i++) {
      run = drums[i] === drums[i - 1] ? run + 1 : 1;
      if (run > 4) return null;
    }
    const first = r() < 0.5 ? 'R' : 'L';
    const other = first === 'R' ? 'L' : 'R';
    let st = '';
    for (let i = 0; i < n; i++) st += i % 2 === 0 ? first : other;
    const rows: Rows = {};
    for (const k of ['SD', 'TM', 'FT'] as RowKey[]) {
      const on = seq(0, n).filter((i) => drums[i] === k);
      if (on.length) rows[k] = mk(n, on);
    }
    const feet = pick(r, [[], [], [0, n / 2], seq(0, n, n / 4)] as number[][]);
    if (feet.length) rows.BD = mk(n, feet);
    return { n, rows, st };
  };
}

/** Все сочетания: для коротких сеток чтения ритма перебираем всё, а не угадываем */
function allSubsets(n: number, min: number): number[][] {
  const out: number[][] = [];
  for (let m = 1; m < 1 << n; m++) {
    const on: number[] = [];
    for (let i = 0; i < n; i++) if (m & (1 << i)) on.push(i);
    if (on.length >= min) out.push(on);
  }
  return out;
}

function produceRead(n: number, min: number, max: number): Producer {
  return (r) => {
    const on = [0, ...sample(r, seq(1, n), between(r, min - 1, max - 1))];
    return { n, rows: { SD: mk(n, on) } };
  };
}

/** Строки library.json: «раздел;уровень;маска;код». Порядок: раздел за разделом, внутри раздела от простого к сложному. */
export function generateLines(): string[] {
  const seen = new Set<string>();
  for (const p of course) seen.add(codeOf({ n: p.n, rows: p.rows, st: p.st }));
  const bySection: Cand[][] = SECTIONS.map(() => []);

  const add = (si: number, c: Cand): boolean => {
    if (problemOf(c)) return false;
    const k = codeOf(c);
    if (seen.has(k)) return false;
    seen.add(k);
    bySection[si].push(c);
    return true;
  };

  /** Добираем случайными кандидатами до нужного числа */
  const run = (si: number, quota: number, seed: number, produce: Producer) => {
    const r = mulberry32(seed);
    const target = bySection[si].length + quota;
    for (let tries = 0; bySection[si].length < target && tries < quota * 400; tries++) {
      const c = produce(r);
      if (c) add(si, c);
    }
  };

  const idx = (k: SectionKey) => SECTIONS.findIndex((s) => s.key === k);
  const rest = (k: SectionKey) => SECTIONS[idx(k)].count - bySection[idx(k)].length;
  const seedOf = (k: SectionKey, part: number) => 7001 + idx(k) * 1009 + part * 97;

  // Чтение ритма: короткие сетки перебираем целиком, длинные выбираем
  {
    const si = idx('read');
    for (const on of allSubsets(4, 2)) add(si, { n: 4, rows: { SD: mk(4, on) } });
    for (const on of allSubsets(8, 2)) add(si, { n: 8, rows: { SD: mk(8, on) } });
    run(si, 270, seedOf('read', 1), produceRead(12, 3, 9));
    run(si, rest('read'), seedOf('read', 2), produceRead(16, 4, 10));
  }
  run(idx('g8'), rest('g8'), seedOf('g8', 1), produceG8);
  run(idx('g16'), rest('g16'), seedOf('g16', 1), produceG16);
  run(idx('ghost'), 200, seedOf('ghost', 1), produceGhost8);
  run(idx('ghost'), rest('ghost'), seedOf('ghost', 2), produceGhost16);
  run(idx('open'), 250, seedOf('open', 1), produceOpen8);
  run(idx('open'), rest('open'), seedOf('open', 2), produceOpen16);
  run(idx('hands'), 250, seedOf('hands', 1), produceHands(8));
  run(idx('hands'), rest('hands'), seedOf('hands', 2), produceHands(16));
  run(idx('trip'), rest('trip'), seedOf('trip', 1), produceTrip);
  run(idx('fill'), 200, seedOf('fill', 1), produceFill(8));
  run(idx('fill'), rest('fill'), seedOf('fill', 2), produceFill(16));
  run(idx('stick'), 200, seedOf('stick', 1), produceStick(8));
  run(idx('stick'), 250, seedOf('stick', 2), produceStick(12));
  run(idx('stick'), rest('stick'), seedOf('stick', 3), produceStick(16));
  run(idx('toms'), 300, seedOf('toms', 1), produceToms(8));
  run(idx('toms'), 200, seedOf('toms', 2), produceToms(12));
  run(idx('toms'), rest('toms'), seedOf('toms', 3), produceToms(16));

  SECTIONS.forEach((s, si) => {
    if (bySection[si].length !== s.count) throw new Error(`Раздел «${s.label}»: ${bySection[si].length} из ${s.count}`);
  });

  const lines: string[] = [];
  bySection.forEach((list, si) => {
    const scored = list.map((c, i) => ({ c, s: scoreOf(c), i }));
    scored.sort((a, b) => a.s - b.s || a.i - b.i);
    scored.forEach((x, rank) => {
      const lvl = 1 + Math.min(4, Math.floor((rank * 5) / scored.length));
      lines.push(`${si};${lvl};${maskOf(x.c)};${codeOf(x.c)}`);
    });
  });
  if (lines.length !== SECTION_COUNT_TOTAL) throw new Error(`Всего ${lines.length}`);
  return lines;
}
