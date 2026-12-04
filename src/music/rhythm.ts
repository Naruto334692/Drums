/**
 * Ритмические рисунки: половины такта 4/4 (24 тика), доли 3/4, паузы и разбиение на записываемые длительности.
 * Тик: шестнадцатая = 3, восьмая = 6, четверть = 12.
 */
import type { Ev, PNote, Rng } from './core';

/** Длительности, которые умеет писать нотный стан */
export const LEGAL = new Set([3, 6, 9, 12, 18, 24, 36, 48]);

interface Cell {
  ds: number[];
  lv: number;
}

/** Рисунки половины такта 4/4 (24 тика). lv — с какого уровня сложности рисунок встречается */
export const HALF: Cell[] = [
  { ds: [24], lv: 1 },
  { ds: [12, 12], lv: 1 },
  { ds: [12, 6, 6], lv: 2 },
  { ds: [6, 6, 12], lv: 2 },
  { ds: [6, 6, 6, 6], lv: 2 },
  { ds: [18, 6], lv: 3 },
  { ds: [6, 12, 6], lv: 3 },
  { ds: [9, 3, 12], lv: 3 },
  { ds: [9, 3, 6, 6], lv: 3 },
  { ds: [12, 9, 3], lv: 3 },
  { ds: [3, 3, 6, 12], lv: 4 },
  { ds: [12, 3, 3, 6], lv: 4 },
  { ds: [6, 6, 3, 3, 6], lv: 4 },
  { ds: [6, 3, 3, 12], lv: 4 },
  { ds: [3, 3, 3, 3, 6, 6], lv: 4 },
  { ds: [6, 6, 3, 3, 3, 3], lv: 4 },
  { ds: [3, 3, 3, 3, 3, 3, 3, 3], lv: 4 },
  { ds: [3, 3, 6, 6, 6], lv: 4 },
  { ds: [3, 6, 3, 12], lv: 5 },
  { ds: [6, 3, 3, 6, 6], lv: 5 },
  { ds: [9, 3, 9, 3], lv: 5 },
  { ds: [3, 9, 12], lv: 5 },
  { ds: [3, 3, 6, 3, 6, 3], lv: 5 },
  { ds: [3, 6, 3, 6, 6], lv: 5 },
  { ds: [6, 3, 3, 3, 3, 6], lv: 5 },
];

/** Рисунки одной доли (12 тиков) для 3/4 */
const BEAT: Cell[] = [
  { ds: [12], lv: 1 },
  { ds: [6, 6], lv: 2 },
  { ds: [9, 3], lv: 3 },
  { ds: [3, 3, 6], lv: 4 },
  { ds: [6, 3, 3], lv: 4 },
  { ds: [3, 3, 3, 3], lv: 4 },
  { ds: [3, 6, 3], lv: 5 },
];

/** Какой рисунок взять: чем выше уровень, тем чаще новые рисунки, но простые остаются */
function pickCell(rng: Rng, cells: Cell[], level: number): number[] {
  const ok = cells.filter((c) => c.lv <= level);
  // вес: рисунки своего уровня и на уровень ниже в два раза чаще остальных
  const w = ok.map((c) => (c.lv >= level - 1 ? 3 : 1));
  const total = w.reduce((a, b) => a + b, 0);
  let r = rng.next() * total;
  for (let i = 0; i < ok.length; i++) {
    r -= w[i];
    if (r < 0) return ok[i].ds;
  }
  return ok[ok.length - 1].ds;
}

/** Длительности одного такта для данного размера и уровня */
export function barDurations(rng: Rng, beats: 3 | 4, level: number): number[] {
  if (beats === 4) {
    const a = pickCell(rng, HALF, level);
    const b = pickCell(rng, HALF, level);
    // две половины по одному рисунку: на высоких уровнях иногда берём отличающиеся
    return [...a, ...b];
  }
  if (level <= 2 && rng.chance(0.4)) return [24, 12];
  return [...pickCell(rng, BEAT, level), ...pickCell(rng, BEAT, level), ...pickCell(rng, BEAT, level)];
}

/** Разбиение паузы на допустимые длительности, не пересекая линии долей без нужды */
export function restLens(t: number, len: number, beatTicks = 12): number[] {
  const out: number[] = [];
  let pos = t;
  let left = len;
  while (left > 0) {
    let d: number;
    const toBeat = beatTicks - (pos % beatTicks);
    if (pos % beatTicks !== 0 && left >= toBeat) d = toBeat;
    else if (pos % 24 === 0 && left >= 24) d = 24;
    else if (left >= 12 && pos % beatTicks === 0) d = 12;
    else if (left >= 6) d = 6;
    else d = 3;
    if (d > left) d = left >= 3 ? 3 : left;
    out.push(d);
    pos += d;
    left -= d;
  }
  return out;
}

/** Самая длинная допустимая длительность не больше d (для затухающей ноты, которой не хватает места) */
export function legalAtMost(d: number): number {
  let best = 3;
  for (const v of LEGAL) if (v <= d && v > best) best = v;
  return best;
}

export function restEv(t: number, d: number, hand?: 0 | 1): Ev {
  return hand === undefined ? { t, d, n: [] } : { t, d, n: [], hand };
}

/** Событие для записи нот ngroup на промежутке len: нота допустимой длины и затем паузы */
export function soundThenRest(t: number, len: number, n: PNote[], extra?: Partial<Ev>): Ev[] {
  const d = LEGAL.has(len) ? len : legalAtMost(len);
  const out: Ev[] = [{ t, d, n, ...extra }];
  if (len > d) {
    let pos = t + d;
    for (const r of restLens(t + d, len - d)) {
      out.push({ t: pos, d: r, n: [] });
      pos += r;
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------
// Бой
// ---------------------------------------------------------------------------------------------------------

export type Stroke = 'D' | 'U' | '-';

/** Рисунок боя на такт: слоты по восьмым (в 4/4 восемь, в 3/4 шесть) или по шестнадцатым */
export function strumPattern(rng: Rng, level: number, beats: 3 | 4, sixteenth = false): Stroke[] {
  const per = sixteenth ? 4 : 2;
  const n = beats * per;
  const s: Stroke[] = [];
  // уровень 1–2: только удары вниз на долях; дальше добавляются «и» вверх и пропуски
  for (let i = 0; i < n; i++) {
    const down = i % 2 === 0;
    const onBeat = i % per === 0;
    let hit: boolean;
    if (i === 0) hit = true;
    else if (level <= 1) hit = onBeat;
    else if (level === 2) hit = onBeat || (i % per === per / 2 && rng.chance(0.5));
    else if (onBeat) hit = rng.chance(0.78);
    else if (i % per === per / 2) hit = rng.chance(0.6);
    else hit = rng.chance(level >= 5 ? 0.45 : 0.3);
    s.push(hit ? (down ? 'D' : 'U') : '-');
  }
  return s;
}
