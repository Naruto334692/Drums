/**
 * Раскладка нот: нотный стан (скрипичный, басовый, фортепианный), табулатура, ритмические черты, аккорды над станом.
 * Здесь только вычисления: что и где нарисовать. Рисунок собирает компонент ScoreView.
 *
 * Единицы: S — расстояние между линейками (8). Ось y вниз. Голос одного стана целиком покрывает такт
 * (генераторы это гарантируют), поэтому паузы пишем из самих событий.
 */
import { PPQ, type Ev, type PNote, type Score } from './core';

export const S = 8;
export type Ink = 'fg' | 'muted' | 'line' | 'band' | 'hl' | 'accent' | 'surface';

export type Prim =
  | { t: 'line'; x1: number; y1: number; x2: number; y2: number; w: number; c: Ink }
  | { t: 'rect'; x: number; y: number; w: number; h: number; c: Ink }
  | { t: 'path'; d: string; w: number; c: Ink; fill?: boolean; tf?: string }
  | { t: 'text'; x: number; y: number; s: string; size: number; c: Ink; anchor?: 'start' | 'middle' | 'end'; bold?: boolean; mono?: boolean }
  | { t: 'ell'; x: number; y: number; rx: number; ry: number; rot: number; filled: boolean; c: Ink };

export interface Col {
  sys: number;
  x: number;
  w: number;
}

export interface ScoreLayout {
  W: number;
  H: number;
  prims: Prim[];
  /** Для каждого события-начала (onsets[i]) полоса подсветки */
  cols: Col[];
  /** Вертикальные границы каждой строки нот */
  sys: { y0: number; y1: number }[];
  /** Моменты начала нот (тики), по возрастанию */
  onsets: number[];
  /** Для проверок: число нарисованных нотных головок */
  heads: number;
}

// ---------------------------------------------------------------------------------------------------------
// Вспомогательное
// ---------------------------------------------------------------------------------------------------------

/** Моменты, где что-то начинается (в любом голосе) */
export function onsetsOf(sc: Score): number[] {
  const set = new Set<number>();
  for (const e of sc.evs) set.add(e.t);
  return [...set].sort((a, b) => a - b);
}

/** Номер ноты с начала координат: 7·октава + буква */
const dn = (n: PNote, shift: number) => 7 * (n.o + shift) + n.l;

/** Порядок диезов и бемолей в ключе: буквы */
const SHARP_ORDER = [3, 0, 4, 1, 5, 2, 6];
const FLAT_ORDER = [6, 2, 5, 1, 4, 0, 3];
/** Положение знаков в ключе: диатонический номер ноты для скрипичного и басового ключей */
const KS_SHARP_TREBLE = [38, 35, 39, 36, 33, 37, 34];
const KS_FLAT_TREBLE = [34, 37, 33, 36, 32, 35, 31];
const KS_SHARP_BASS = [24, 21, 25, 22, 19, 23, 20];
const KS_FLAT_BASS = [20, 23, 19, 22, 18, 21, 17];

interface StaffCfg {
  clef: 'treble' | 'bass';
  shift: number;
  hand: 0 | 1;
}

function staffConfigs(sc: Score): { staves: StaffCfg[]; tab: number } {
  const hasTab = sc.evs.some((e) => !e.slash && e.n.length > 0 && e.n[0].s !== undefined);
  if (sc.inst === 'gt' || sc.inst === 'eg') return { staves: [{ clef: 'treble', shift: 1, hand: 0 }], tab: hasTab ? 6 : 0 };
  if (sc.inst === 'bs') return { staves: [{ clef: 'bass', shift: 1, hand: 0 }], tab: hasTab ? 4 : 0 };
  const hands = new Set(sc.evs.map((e) => e.hand ?? 0));
  const staves: StaffCfg[] = [];
  if (hands.has(0)) staves.push({ clef: 'treble', shift: 0, hand: 0 });
  if (hands.has(1)) staves.push({ clef: 'bass', shift: 0, hand: 1 });
  return { staves, tab: 0 };
}

const wOf = (seg: number) => 8 + 1.5 * seg;
const SYSTEM_W = 340;
const HEAD_RX = 5.3;
const HEAD_RY = 3.8;

class Builder {
  prims: Prim[] = [];
  lo = Infinity;
  hi = -Infinity;
  heads = 0;
  private ext(y: number, r = 0) {
    if (y - r < this.lo) this.lo = y - r;
    if (y + r > this.hi) this.hi = y + r;
  }
  line(x1: number, y1: number, x2: number, y2: number, w: number, c: Ink = 'fg') {
    this.prims.push({ t: 'line', x1, y1, x2, y2, w, c });
    this.ext(y1, w / 2);
    this.ext(y2, w / 2);
  }
  rect(x: number, y: number, w: number, h: number, c: Ink = 'fg') {
    this.prims.push({ t: 'rect', x, y, w, h, c });
    this.ext(y);
    this.ext(y + h);
  }
  path(d: string, y0: number, y1: number, w: number, c: Ink = 'fg', fill = false, tf?: string) {
    this.prims.push({ t: 'path', d, w, c, fill, tf });
    this.ext(y0);
    this.ext(y1);
  }
  text(x: number, y: number, s: string, size: number, c: Ink = 'fg', o?: { anchor?: 'start' | 'middle' | 'end'; bold?: boolean; mono?: boolean }) {
    this.prims.push({ t: 'text', x, y, s, size, c, ...o });
    this.ext(y - size * 0.85);
    this.ext(y + size * 0.25);
  }
  ell(x: number, y: number, rx: number, ry: number, rot: number, filled: boolean, c: Ink = 'fg') {
    this.prims.push({ t: 'ell', x, y, rx, ry, rot, filled, c });
    this.ext(y, ry + 1.5);
    this.heads++;
  }
}

// ---------------------------------------------------------------------------------------------------------
// Знаки
// ---------------------------------------------------------------------------------------------------------

function sharpPath(x: number, y: number): string {
  return `M${x - 1.9} ${y - 8}V${y + 7}M${x + 1.9} ${y - 7}V${y + 8}M${x - 4.4} ${y - 1}L${x + 4.4} ${y - 3.6}M${x - 4.4} ${y + 3.6}L${x + 4.4} ${y + 1}`;
}
function flatPath(x: number, y: number): string {
  return `M${x - 2.6} ${y - 11}V${y + 3.5}M${x - 2.6} ${y + 3.5}C${x + 4} ${y - 0.5} ${x + 5.5} ${y - 6} ${x - 2.6} ${y - 3.2}`;
}
function naturalPath(x: number, y: number): string {
  return `M${x - 2.4} ${y - 8}V${y + 4}M${x + 2.4} ${y - 4}V${y + 8}M${x - 2.4} ${y + 1.2}L${x + 2.4} ${y - 0.4}M${x - 2.4} ${y - 3.6}L${x + 2.4} ${y - 5.2}`;
}
function accPath(a: number, x: number, y: number): string {
  if (a > 0) return sharpPath(x, y);
  if (a < 0) return flatPath(x, y);
  return naturalPath(x, y);
}

/** Скрипичный ключ: значок Material Design Icons «music-clef-treble» (Apache-2.0), масштабирован под стан */
const TREBLE_CLEF =
  'M13 11V7.5l2.2-2.21c.8-.79.95-2.05.39-3.03A2.467 2.467 0 0013.45 1c-.21 0-.45.03-.64.09C11.73 1.38 11 2.38 11 3.5v3.24L7.86 9.91a5.946 5.946 0 00-1.25 6.43c.77 1.9 2.45 3.21 4.39 3.55v.61c0 .26-.23.5-.5.5H9v2h1.5c1.35 0 2.5-1.11 2.5-2.5V20c2.03 0 4.16-1.92 4.16-4.75 0-2.3-1.92-4.25-4.16-4.25m0-7.5c0-.23.11-.41.32-.47.22-.06.45.03.56.23a.5.5 0 01-.08.61l-.8.86V3.5m-2 8c-.97.64-1.7 1.74-1.96 2.76l1.96.52v3.05a3.86 3.86 0 01-2.57-2.26c-.59-1.46-.27-3.12.83-4.24L11 9.5v2m2 6.5v-5.06c1.17 0 2.18 1.1 2.18 2.31C15.18 17 13.91 18 13 18Z';

// ---------------------------------------------------------------------------------------------------------
// Основная функция
// ---------------------------------------------------------------------------------------------------------

interface ColInfo {
  t: number;
  /** относительный x внутри такта (центр головки), ширина колонки */
  x: number;
  w: number;
  acc: number;
}

interface BarInfo {
  index: number;
  cols: ColInfo[];
  width: number;
}

export function layoutScore(sc: Score): ScoreLayout {
  const { staves, tab } = staffConfigs(sc);
  const bt = sc.beats * PPQ;
  const onsets = onsetsOf(sc);
  const pm = sc.evs.some((e) => e.pm);
  void pm;

  // Знаки в ключе: ширина слева
  const nKey = Math.abs(sc.key.sharps);
  const left = (first: boolean) => 8 + 40 + nKey * 7.5 + (first ? 16 : 4);

  // --- ширина колонок и тактов ---
  const bars: BarInfo[] = [];
  for (let b = 0; b < sc.bars; b++) {
    const ons = onsets.filter((t) => t >= b * bt && t < (b + 1) * bt);
    const cols: ColInfo[] = ons.map((t, i) => {
      const next = i + 1 < ons.length ? ons[i + 1] : (b + 1) * bt;
      const evsHere = sc.evs.filter((e) => e.t === t);
      // знаки перед нотой требуют места слева; точное число знаков считаем позже, здесь запас на случай хроматики
      const chromatic = evsHere.some((e) => e.n.some((n) => needsAccidentalGuess(n, sc)));
      let w = wOf(next - t) + (chromatic ? 9 : 0);
      const label = evsHere.find((e) => e.chord)?.chord;
      if (label) w = Math.max(w, label.length * 7.6 + 8);
      const finger = evsHere.some((e) => e.n.some((n) => n.fing));
      void finger;
      return { t, x: 0, w, acc: chromatic ? 9 : 0 };
    });
    // выравниваем подписи: расстояние между подписями аккордов не меньше их ширины
    let x = 8;
    cols.forEach((c) => {
      c.x = x + c.acc + HEAD_RX + 1;
      x += c.w;
    });
    bars.push({ index: b, cols, width: x + 4 });
  }

  // --- раскладка по строкам ---
  const systems: { bars: BarInfo[]; stretch: number; first: boolean }[] = [];
  let cur: BarInfo[] = [];
  let used = 0;
  const avail = (first: boolean) => SYSTEM_W - left(first) - 6;
  for (const bar of bars) {
    const first = systems.length === 0;
    const a = avail(first);
    if (cur.length && used + bar.width > a) {
      systems.push({ bars: cur, stretch: 1, first: systems.length === 0 });
      cur = [];
      used = 0;
    }
    cur.push(bar);
    used += bar.width;
  }
  if (cur.length) systems.push({ bars: cur, stretch: 1, first: systems.length === 0 });
  let W = SYSTEM_W;
  systems.forEach((s, i) => {
    const total = s.bars.reduce((a, b) => a + b.width, 0);
    const a = avail(s.first);
    if (total > a) {
      // один тесный такт шире строки: строка становится шире, при показе всё уменьшится
      W = Math.max(W, left(s.first) + total + 6);
      s.stretch = 1;
    } else {
      // растягиваем строку до края, у последней строки не больше чем в 1,35 раза
      s.stretch = i === systems.length - 1 ? Math.min(a / total, 1.35) : a / total;
    }
  });

  const prims: Prim[] = [];
  const cols: Col[] = onsets.map(() => ({ sys: 0, x: 0, w: 0 }));
  const sysBox: { y0: number; y1: number }[] = [];
  let yCursor = 6;
  let heads = 0;

  systems.forEach((system, si) => {
    const b = new Builder();
    const lft = left(system.first);
    // положения колонок
    const barX: number[] = [];
    let x = lft;
    system.bars.forEach((bar) => {
      barX.push(x);
      x += bar.width * system.stretch;
    });
    const xEnd = Math.max(x, W - 6);
    const colX = (bi: number, ci: number) => barX[bi] + system.bars[bi].cols[ci].x * system.stretch;

    // подсветка и границы колонок
    system.bars.forEach((bar, bi) => {
      bar.cols.forEach((c, ci) => {
        const idx = onsets.indexOf(c.t);
        const x0 = barX[bi] + (ci === 0 ? 0 : bar.cols.slice(0, ci).reduce((a, k) => a + k.w, 0) * system.stretch);
        cols[idx] = { sys: si, x: x0, w: c.w * system.stretch };
      });
    });

    // --- станы ---
    const staffTop: number[] = [];
    const staffMax: number[] = [];
    let prevMax = 0;
    staves.forEach((cfg, k) => {
      const top = k === 0 ? 0 : Math.max(staffTop[k - 1] + 4 * S + 5.6 * S, prevMax + 4);
      staffTop.push(top);
      const bottom = top + 4 * S;
      const midDn = cfg.clef === 'treble' ? 34 : 22;
      const botDn = cfg.clef === 'treble' ? 30 : 18;
      const yOf = (d: number) => bottom - ((d - botDn) * S) / 2;
      const saveLo = b.lo;
      const saveHi = b.hi;
      b.hi = -Infinity;
      b.lo = Infinity;
      // линии
      for (let l = 0; l < 5; l++) b.line(0, top + l * S, xEnd, top + l * S, 1, 'muted');
      // ключ
      if (cfg.clef === 'treble') {
        const sc2 = (8 * 7.5) / 22;
        // центр спирали ключа на линии «соль» (вторая снизу)
        b.path(TREBLE_CLEF, top - 1.4 * S, top + 6 * S, 0, 'fg', true, `translate(${6 - 4 * sc2} ${top + 3 * S - 14.6 * sc2}) scale(${sc2})`);
        if (sc.inst === 'gt' || sc.inst === 'eg') b.text(19, bottom + 2.7 * S, '8', 10, 'fg', { anchor: 'middle', bold: true });
      } else {
        const cx = 12;
        const yF = top + S;
        b.ell(cx, yF, 4.1, 3.7, 0, true, 'fg');
        b.heads--;
        b.path(`M${cx - 3.5} ${yF + 0.6}C${cx + 1} ${yF - 4.4} ${cx + 10} ${yF - 1.6} ${cx + 9.4} ${yF + 6.4}C${cx + 8.6} ${yF + 14} ${cx + 1.6} ${yF + 20} ${cx - 6} ${yF + 24.4}`, yF - 6, yF + 25, 2.6, 'fg');
        b.ell(cx + 14.8, yF - 2.6, 1.9, 1.9, 0, true, 'fg');
        b.ell(cx + 14.8, yF + 4.4, 1.9, 1.9, 0, true, 'fg');
        b.heads -= 2;
      }
      // знаки при ключе
      const ksTable = cfg.clef === 'treble' ? (sc.key.sharps > 0 ? KS_SHARP_TREBLE : KS_FLAT_TREBLE) : sc.key.sharps > 0 ? KS_SHARP_BASS : KS_FLAT_BASS;
      for (let i = 0; i < nKey; i++) {
        const kx = 49 + i * 7.5;
        const ky = yOf(ksTable[i]);
        b.path(sc.key.sharps > 0 ? sharpPath(kx, ky) : flatPath(kx, ky), ky - 11, ky + 8, 1.5, 'fg');
      }
      // размер
      if (system.first) {
        const tx = 49 + nKey * 7.5 + 8;
        b.text(tx, top + 1.95 * S, String(sc.beats), 17, 'fg', { anchor: 'middle', bold: true });
        b.text(tx, top + 3.95 * S, '4', 17, 'fg', { anchor: 'middle', bold: true });
      }
      // --- содержимое тактов ---
      const hand = cfg.hand;
      const alt = new Array<number>(7).fill(0);
      const order = sc.key.sharps > 0 ? SHARP_ORDER : FLAT_ORDER;
      for (let i = 0; i < nKey; i++) alt[order[i]] = sc.key.sharps > 0 ? 1 : -1;

      system.bars.forEach((bar, bi) => {
        const evs = sc.evs.filter((e) => (e.hand ?? 0) === hand && e.t >= bar.index * bt && e.t < (bar.index + 1) * bt);
        const barAcc = new Map<number, number>();
        const geo = evs.map((e) => {
          const ci = bar.cols.findIndex((c) => c.t === e.t);
          return { e, cx: colX(bi, ci) };
        });
        drawVoice(b, sc, cfg, geo, top, yOf, midDn, alt, barAcc, bt, bar.index, barX[bi] + bar.width * system.stretch);
      });
      staffMax.push(b.hi);
      prevMax = Math.max(b.hi, bottom);
      b.lo = Math.min(saveLo, b.lo);
      b.hi = Math.max(saveHi, b.hi);
    });

    // Ритмические черты и стрелки боя
    const lastBottom = staffTop[staffTop.length - 1] + 4 * S;
    let belowY = Math.max(staffMax[staffMax.length - 1] ?? lastBottom, lastBottom);

    // --- табулатура ---
    let tabTop = 0;
    const strGap = 7;
    if (tab) {
      tabTop = Math.max(lastBottom + 3 * S, belowY + 12);
      const tabBottom = tabTop + (tab - 1) * strGap;
      for (let s = 0; s < tab; s++) b.line(0, tabTop + s * strGap, xEnd, tabTop + s * strGap, 1, 'muted');
      b.text(10, tabTop + ((tab - 1) * strGap) / 2 - 8.5, 'T', 12, 'fg', { anchor: 'middle', bold: true });
      b.text(10, tabTop + ((tab - 1) * strGap) / 2 + 3.5, 'A', 12, 'fg', { anchor: 'middle', bold: true });
      b.text(10, tabTop + ((tab - 1) * strGap) / 2 + 15.5, 'B', 12, 'fg', { anchor: 'middle', bold: true });
      const tabHand = staves[0].hand;
      system.bars.forEach((bar, bi) => {
        const evs = sc.evs.filter((e) => (e.hand ?? 0) === tabHand && e.t >= bar.index * bt && e.t < (bar.index + 1) * bt);
        drawTab(b, evs, (t) => colX(bi, bar.cols.findIndex((c) => c.t === t)), tabBottom, strGap, sc.evs);
      });
      // тактовые черты табулатуры
      system.bars.forEach((bar, bi) => {
        const xb = barX[bi] + bar.width * system.stretch;
        b.line(xb, tabTop, xb, tabBottom, 1.2, 'fg');
      });
      b.line(0, tabTop, 0, tabBottom, 1.6, 'fg');
      belowY = tabBottom + 6;
    }

    // тактовые черты нотных станов
    const topY = staffTop[0];
    system.bars.forEach((bar, bi) => {
      const xb = barX[bi] + bar.width * system.stretch;
      const last = si === systems.length - 1 && bi === system.bars.length - 1;
      b.line(xb, topY, xb, lastBottom, last ? 1.2 : 1.2, 'fg');
      if (last) {
        b.line(xb - 4, topY, xb - 4, lastBottom, 1, 'fg');
        b.rect(xb - 1.2, topY, 3.4, lastBottom - topY, 'fg');
        if (tab) {
          b.line(xb - 4, tabTop, xb - 4, tabTop + (tab - 1) * strGap, 1, 'fg');
          b.rect(xb - 1.2, tabTop, 3.4, (tab - 1) * strGap, 'fg');
        }
      }
    });
    b.line(0, topY, 0, lastBottom, 1.6, 'fg');
    if (staves.length > 1) {
      // скобка фортепианного стана
      const yM = (topY + lastBottom) / 2;
      b.path(`M5 ${topY}C-4 ${topY + 12} -4 ${yM - 10} -7 ${yM}C-4 ${yM + 10} -4 ${lastBottom - 12} 5 ${lastBottom}`, topY, lastBottom, 2.2, 'fg');
    }

    // стрелки боя
    drawStrum(b, sc, system.bars, bt, (bi, t) => colX(bi, system.bars[bi].cols.findIndex((c) => c.t === t)), belowY - (tab ? 0 : 0) + 4);

    const y0 = (b.lo === Infinity ? 0 : b.lo) - 4;
    const y1 = b.hi + 6;
    const shift = yCursor - y0;
    for (const p of b.prims) prims.push(translate(p, shift));
    sysBox.push({ y0: yCursor, y1: yCursor + (y1 - y0) });
    yCursor += y1 - y0 + 10;
    heads += b.heads;
  });

  return { W, H: yCursor, prims, cols, sys: sysBox, onsets, heads };
}

function translate(p: Prim, dy: number): Prim {
  switch (p.t) {
    case 'line':
      return { ...p, y1: p.y1 + dy, y2: p.y2 + dy };
    case 'rect':
      return { ...p, y: p.y + dy };
    case 'path':
      // путь с готовыми координатами сдвигаем преобразованием
      return { ...p, tf: `translate(0 ${dy}) ${p.tf ?? ''}` };
    case 'text':
      return { ...p, y: p.y + dy };
    case 'ell':
      return { ...p, y: p.y + dy };
  }
}

/** Эвристика на этапе измерения: нужны ли знаки альтерации перед этой нотой (точнее считаем при рисовании) */
function needsAccidentalGuess(n: PNote, sc: Score): boolean {
  const order = sc.key.sharps > 0 ? SHARP_ORDER : FLAT_ORDER;
  const k = Math.abs(sc.key.sharps);
  const inKey = new Array<number>(7).fill(0);
  for (let i = 0; i < k; i++) inKey[order[i]] = sc.key.sharps > 0 ? 1 : -1;
  return n.a !== inKey[n.l];
}

// ---------------------------------------------------------------------------------------------------------
// Голос на стане
// ---------------------------------------------------------------------------------------------------------

interface Geo {
  e: Ev;
  cx: number;
}

interface Head {
  n: PNote;
  y: number;
  /** сдвиг головки в сторону при секунде */
  dx: number;
  step: number;
}

function drawVoice(
  b: Builder,
  sc: Score,
  cfg: StaffCfg,
  geo: Geo[],
  top: number,
  yOf: (d: number) => number,
  midDn: number,
  alt: number[],
  barAcc: Map<number, number>,
  bt: number,
  barIndex: number,
  barEndX: number,
) {
  const bottom = top + 4 * S;
  const botDn = cfg.clef === 'treble' ? 30 : 18;
  const midY = top + 2 * S;
  const barStart = barIndex * bt;

  // Параметры каждого события: головки, направление штиля, длина
  interface Item {
    g: Geo;
    heads: Head[];
    up: boolean;
    kind: 'note' | 'rest' | 'slash';
    beamLevel: number;
    acc?: boolean;
    tipY: number;
    baseY: number;
    stemX: number;
  }
  const items: Item[] = geo.map((g) => {
    const e = g.e;
    if (!e.n.length) return { g, heads: [], up: true, kind: 'rest', beamLevel: 0, tipY: 0, baseY: 0, stemX: g.cx };
    if (e.slash) {
      const heads: Head[] = [{ n: e.n[0], y: midY, dx: 0, step: 4 }];
      return { g, heads, up: true, kind: 'slash', beamLevel: e.d >= 12 ? 0 : e.d >= 4 ? (e.d >= 6 ? 1 : 2) : 2, tipY: 0, baseY: midY, stemX: g.cx + 4.8 };
    }
    const sorted = [...e.n].sort((a, c) => dn(a, cfg.shift) - dn(c, cfg.shift));
    const heads: Head[] = sorted.map((n) => ({ n, y: yOf(dn(n, cfg.shift)), dx: 0, step: dn(n, cfg.shift) - botDn }));
    // секунды: чередуем стороны
    for (let i = 1; i < heads.length; i++) {
      if (heads[i].step - heads[i - 1].step === 1 && heads[i - 1].dx === 0) heads[i].dx = 1;
    }
    const lowDn = Math.min(...heads.map((h) => h.step + botDn));
    const hiDn = Math.max(...heads.map((h) => h.step + botDn));
    const far = Math.abs(hiDn - midDn) >= Math.abs(lowDn - midDn) ? hiDn : lowDn;
    const up = far < midDn || (far === midDn && false);
    const beamLevel = e.d >= 12 && e.d !== 9 ? 0 : e.d === 3 ? 2 : 1;
    return { g, heads, up, kind: 'note', beamLevel, tipY: 0, baseY: 0, stemX: 0 };
  });

  // Балки: группы нот внутри доли
  const groups: Item[][] = [];
  let curG: Item[] = [];
  const flush = () => {
    if (curG.length) groups.push(curG);
    curG = [];
  };
  for (const it of items) {
    const e = it.g.e;
    const inBeat = it.kind !== 'rest' && e.d < 12 && ((e.t - barStart) % 12) + e.d <= 12;
    if (!inBeat) {
      flush();
      continue;
    }
    const beat = Math.floor((e.t - barStart) / 12);
    if (curG.length && Math.floor((curG[0].g.e.t - barStart) / 12) !== beat) flush();
    curG.push(it);
  }
  flush();
  const grouped = new Set<Item>();
  for (const gp of groups) {
    if (gp.length >= 2) {
      // направление для всей группы: по самой дальней от середины ноте
      let sum = 0;
      for (const it of gp) {
        const ys = it.heads.map((h) => h.y);
        sum += (Math.min(...ys) + Math.max(...ys)) / 2 - midY;
      }
      const up = gp.length ? sum > 0 || false : true;
      gp.forEach((it) => {
        it.up = it.kind === 'slash' ? true : up;
        grouped.add(it);
      });
    }
  }

  // Знаки, головки, штили
  const stemLen = 3.4 * S;
  for (const it of items) {
    const { e, cx } = it.g;
    if (it.kind === 'rest') {
      drawRest(b, e, cx, top, barEndX, bt, barStart);
      continue;
    }
    // добавочные линии
    for (const h of it.heads) {
      if (it.kind === 'slash') break;
      const st = h.step;
      if (st <= -2) for (let s = -2; s >= st; s -= 2) b.line(cx - 8.4 + h.dx * 0, yOf(botDn + s), cx + 8.4, yOf(botDn + s), 1.2, 'fg');
      if (st >= 10) for (let s = 10; s <= st; s += 2) b.line(cx - 8.4, yOf(botDn + s), cx + 8.4, yOf(botDn + s), 1.2, 'fg');
    }
    // знаки альтерации
    if (it.kind === 'note') {
      const accs: { h: Head; a: number }[] = [];
      for (const h of [...it.heads].reverse()) {
        const key = h.n.l * 100 + (h.n.o + cfg.shift);
        const cur = barAcc.get(key) ?? alt[h.n.l];
        if (h.n.a !== cur) {
          accs.push({ h, a: h.n.a });
          barAcc.set(key, h.n.a);
        }
      }
      if (accs.length) it.acc = true;
      accs.forEach((ac, i) => {
        const ax = cx - HEAD_RX - 8 - i * 8;
        b.path(accPath(ac.a, ax, ac.h.y), ac.h.y - 11, ac.h.y + 8, 1.4, 'fg');
      });
    }
    // головки
    const hollow = e.d >= 24;
    for (const h of it.heads) {
      const hx = cx + (h.dx ? (it.up ? 2 * HEAD_RX - 0.6 : -2 * HEAD_RX + 0.6) : 0);
      if (it.kind === 'slash') {
        b.path(`M${hx - 5.4} ${h.y + 4.4}L${hx + 5.4} ${h.y - 4.4}`, h.y - 5, h.y + 5, 3.4, 'fg');
        b.heads++;
      } else {
        b.ell(hx, h.y, HEAD_RX, HEAD_RY, -20, !hollow, 'fg');
        if (e.d === 48) {
          // целая нота без штиля: пустая головка (рисуется так же)
        }
      }
      // точка
      if (e.d === 9 || e.d === 18 || e.d === 36) {
        const onLine = h.step % 2 === 0;
        b.ell(hx + 9, h.y - (onLine ? S / 2 : 0), 1.5, 1.5, 0, true, 'fg');
        b.heads--;
      }
    }
    // штиль
    if (e.d < 48 && it.kind !== 'slash') {
      const ys = it.heads.map((h) => h.y);
      const sx = it.up ? cx + HEAD_RX - 0.5 + (it.heads.some((h) => h.dx) ? 0 : 0) : cx - HEAD_RX + 0.5;
      it.stemX = sx;
      it.baseY = it.up ? Math.max(...ys) : Math.min(...ys);
      it.tipY = it.up ? Math.min(...ys) - stemLen : Math.max(...ys) + stemLen;
    } else if (it.kind === 'slash') {
      it.stemX = cx + 5;
      it.baseY = midY - 3;
      it.tipY = midY - 3 - stemLen;
    }
  }

  // Балки: ровная балка на уровне самого дальнего конца штиля группы
  for (const gp of groups) {
    if (gp.length < 2) continue;
    const up = gp[0].up;
    const level = up ? Math.min(...gp.map((i) => i.tipY)) : Math.max(...gp.map((i) => i.tipY));
    gp.forEach((i) => (i.tipY = level));
    const xa = gp[0].stemX - 0.7;
    const xb = gp[gp.length - 1].stemX + 0.7;
    const bh = 3.4;
    const dir = up ? 1 : -1;
    b.rect(xa, up ? level : level - bh, xb - xa, bh, 'fg');
    // вторая балка у шестнадцатых
    gp.forEach((it, i) => {
      if (it.g.e.d !== 3) return;
      const prev = gp[i - 1];
      const next = gp[i + 1];
      const yy = up ? level + dir * 5 : level - bh - dir * 5;
      const nextS = next && next.g.e.d === 3;
      const prevS = prev && prev.g.e.d === 3;
      if (nextS) b.rect(it.stemX - 0.7, yy, next.stemX - it.stemX + 1.4, bh, 'fg');
      else if (!prevS) {
        // одинокая шестнадцатая: засечка в сторону соседа
        const toRight = !!next && !(prev && !next);
        b.rect(toRight ? it.stemX - 0.7 : it.stemX - 6.5, yy, 7.2, bh, 'fg');
      }
    });
  }
  // Штили и флажки
  for (const it of items) {
    if (it.kind === 'rest' || it.g.e.d >= 48) continue;
    b.line(it.stemX, it.baseY, it.stemX, it.tipY, 1.3, 'fg');
    if (!grouped.has(it) && it.g.e.d < 12 && it.g.e.d !== 12) {
      const flags = it.g.e.d === 3 ? 2 : 1;
      for (let f = 0; f < flags; f++) {
        const o = f * 5 * (it.up ? 1 : -1);
        const x = it.stemX;
        const y = it.tipY + o;
        b.path(
          it.up ? `M${x} ${y}C${x + 2} ${y + 6} ${x + 9} ${y + 9} ${x + 7} ${y + 17}` : `M${x} ${y}C${x + 2} ${y - 6} ${x + 9} ${y - 9} ${x + 7} ${y - 17}`,
          Math.min(y, y + (it.up ? 17 : -17)),
          Math.max(y, y + (it.up ? 17 : -17)),
          1.8,
          'fg',
        );
      }
    }
  }

  // Название аккорда, номера пальцев, приёмы
  let pmStart: number | null = null;
  let pmEnd = 0;
  const flushPm = () => {
    if (pmStart === null) return;
    const py = b.lo;
    b.text(pmStart, py - 7, 'P.M.', 10, 'fg', { mono: true, bold: true });
    for (let x = pmStart + 28; x < pmEnd; x += 7) b.line(x, py - 11.4, Math.min(x + 4, pmEnd), py - 11.4, 1, 'muted');
    pmStart = null;
  };
  void bottom;
  for (const it of items) {
    const { e, cx } = it.g;
    if (e.pm && it.kind !== 'rest') {
      if (pmStart === null) pmStart = cx - 6;
      pmEnd = cx + 8;
    } else if (pmStart !== null) flushPm();
  }
  flushPm();
  const labelTop = b.lo;
  // номера пальцев: над станом (правая рука) или под станом (левая); название аккорда ставим ещё выше
  const fingers: { x: number; y: number; s: string }[] = [];
  for (const it of items) {
    if (it.kind !== 'note') continue;
    const f = it.heads.find((h) => h.n.fing !== undefined)?.n.fing;
    if (f === undefined) continue;
    if ((it.g.e.hand ?? 0) === 1) fingers.push({ x: it.g.cx, y: Math.max(b.hi, bottom + 2.2 * S) + 12, s: f });
    else {
      const topEdge = Math.min(...it.heads.map((h) => h.y)) - 5;
      const stemTop = it.up && it.g.e.d < 48 ? it.tipY : topEdge;
      fingers.push({ x: it.g.cx, y: Math.min(top - 6, topEdge - 4, stemTop - 4), s: f });
    }
  }
  const fingTop = fingers.length && (items.find((i) => i.kind === 'note')?.g.e.hand ?? 0) !== 1 ? Math.min(...fingers.map((x) => x.y)) : Infinity;
  const labelY = Math.min(labelTop - 5, fingTop - 14);
  for (const it of items) {
    const { e, cx } = it.g;
    if (e.chord) b.text(cx - HEAD_RX, labelY, e.chord, 13, 'fg', { bold: true });
  }
  for (const f of fingers) b.text(f.x, f.y, f.s, 10.5, 'muted', { anchor: 'middle', mono: true, bold: true });

  // Лиги: хаммер и пуллофф
  for (let i = 1; i < items.length; i++) {
    const it = items[i];
    const pv = items[i - 1];
    if (it.kind !== 'note' || pv.kind !== 'note') continue;
    if (it.g.e.tech === 'h' || it.g.e.tech === 'p') {
      const x1 = pv.g.cx;
      const x2 = it.g.cx;
      const below = pv.up;
      const off = it.acc || pv.acc ? 12 : 7;
      const y1 = below ? Math.max(...pv.heads.map((h) => h.y)) + 7 : Math.min(...pv.heads.map((h) => h.y)) - off;
      const y2 = below ? Math.max(...it.heads.map((h) => h.y)) + 7 : Math.min(...it.heads.map((h) => h.y)) - off;
      const ym = (y1 + y2) / 2 + (below ? 6 : -6);
      b.path(`M${x1 + 1} ${y1}Q${(x1 + x2) / 2} ${ym} ${x2 - 1} ${y2}`, Math.min(y1, y2, ym), Math.max(y1, y2, ym), 1.2, 'fg');
    }
  }
}

function e0(_: unknown): boolean {
  return false;
}

function drawRest(b: Builder, e: Ev, cx: number, top: number, barEndX: number, bt: number, barStart: number) {
  const midY = top + 2 * S;
  const d = e.d;
  const base = d === 9 ? 6 : d === 18 ? 12 : d === 36 ? 24 : d;
  const dotted = d === 9 || d === 18 || d === 36;
  let x = cx;
  if (d === bt) x = (cx + barEndX) / 2 - 8;
  if (d === 48 || d === bt) {
    // целая пауза: висит под четвёртой линейкой
    b.rect(x - 5.4, top + S, 10.8, S / 2, 'fg');
  } else if (base === 24) {
    b.rect(x - 5.4, midY - S / 2, 10.8, S / 2, 'fg');
  } else if (base === 12) {
    const y = midY;
    b.path(`M${x - 2} ${y - 10}L${x + 3} ${y - 4}L${x - 3} ${y + 2}L${x + 2.5} ${y + 7}C${x - 4} ${y + 5} ${x - 5.5} ${y + 10.5} ${x + 1} ${y + 12.5}`, y - 10, y + 12.5, 1.9, 'fg');
  } else {
    const rows = base === 3 ? 2 : 1;
    const y = midY;
    b.path(`M${x + 3} ${y - 5}L${x - 2 - (rows - 1) * 2} ${y + 8 + (rows - 1) * 5}`, y - 5, y + 8 + (rows - 1) * 5, 1.5, 'fg');
    for (let q = 0; q < rows; q++) {
      const oy = y - 5 + q * 5;
      const ox = x + 3 - q * 2;
      b.ell(ox - 3.4, oy + 0.6, 2, 2, 0, true, 'fg');
      b.heads--;
      b.path(`M${ox - 3} ${oy + 1.5}Q${ox} ${oy + 0.2} ${ox + 0.6} ${oy - 1.4}`, oy - 2, oy + 2, 1.4, 'fg');
    }
  }
  if (dotted) b.ell(x + 8, midY - S / 2 + (base === 12 ? 4 : 0), 1.5, 1.5, 0, true, 'fg'), b.heads--;
  void barStart;
}

// ---------------------------------------------------------------------------------------------------------
// Табулатура и бой
// ---------------------------------------------------------------------------------------------------------

function drawTab(b: Builder, evs: Ev[], xOf: (t: number) => number, tabBottom: number, gap: number, all: Ev[]) {
  void all;
  let prev: Ev | null = null;
  for (const e of evs) {
    if (e.slash || !e.n.length) {
      if (!e.slash) prev = null;
      continue;
    }
    const cx = xOf(e.t);
    // приём между предыдущей и этой нотой на одной струне: пишем «h», «p» или косую черту
    for (const n of e.n) {
      if (n.s === undefined) continue;
      const y = tabBottom - n.s * gap;
      const txt = String(n.f);
      const w = 6.4 * txt.length + 2.4;
      b.rect(cx - w / 2, y - 4.6, w, 9.2, 'surface');
      b.text(cx, y + 4, txt, 11.5, 'fg', { anchor: 'middle', bold: true, mono: true });
      if (e.bend) {
        const label = e.bend === 1 ? '½' : e.bend === 2 ? '1' : String(e.bend);
        b.path(`M${cx + 2} ${y - 5}C${cx + 9} ${y - 7} ${cx + 11} ${y - 12} ${cx + 11} ${y - 17}M${cx + 8} ${y - 14}L${cx + 11} ${y - 18}L${cx + 14} ${y - 14}`, y - 19, y - 4, 1.3, 'fg');
        b.text(cx + 11, y - 21, label, 9.5, 'fg', { anchor: 'middle', bold: true });
      }
    }
    if (prev && (e.tech === 'h' || e.tech === 'p' || e.tech === 's') && prev.n.length && e.n.length) {
      const a = prev.n[0];
      const c = e.n[0];
      if (a.s !== undefined && c.s !== undefined && a.s === c.s) {
        const x1 = xOf(prev.t);
        const x2 = cx;
        const y = tabBottom - a.s * gap;
        if (e.tech === 's') {
          b.line(x1 + 7, y + (c.f! > a.f! ? 3 : -3), x2 - 7, y + (c.f! > a.f! ? -3 : 3), 1.3, 'fg');
        } else {
          b.text((x1 + x2) / 2, y - 6.4, e.tech === 'h' ? 'H' : 'P', 8.5, 'muted', { anchor: 'middle', bold: true });
          b.path(`M${x1 + 5} ${y - 5.2}Q${(x1 + x2) / 2} ${y - 11} ${x2 - 5} ${y - 5.2}`, y - 9, y - 5, 1, 'muted');
        }
      }
    }
    prev = e;
  }
}

function drawStrum(b: Builder, sc: Score, bars: BarInfo[], bt: number, xOf: (bi: number, t: number) => number, y0: number) {
  bars.forEach((bar, bi) => {
    for (const e of sc.evs) {
      if (!e.slash || !e.strum || e.t < bar.index * bt || e.t >= (bar.index + 1) * bt) continue;
      const x = xOf(bi, e.t);
      if (e.strum === 'D') b.path(`M${x} ${y0}V${y0 + 12}M${x - 3.4} ${y0 + 8}L${x} ${y0 + 12.4}L${x + 3.4} ${y0 + 8}`, y0, y0 + 13, 1.5, 'fg');
      else b.path(`M${x} ${y0 + 12}V${y0}M${x - 3.4} ${y0 + 4}L${x} ${y0 - 0.4}L${x + 3.4} ${y0 + 4}`, y0 - 1, y0 + 12, 1.5, 'muted');
    }
  });
}
