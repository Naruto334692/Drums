import type { Pattern, RowKey } from '../data/types';

/**
 * Раскладка нотной записи барабанов на нотном стане (ударные, 4/4).
 * Здесь только вычисления: что и где нарисовать. Сам рисунок собирает компонент Staff.
 *
 * Положение нот на стане (как в стандартной записи ударной установки):
 *   бочка: нижний промежуток, напольный том: второй промежуток, малый: третий промежуток,
 *   малый том: четвёртый промежуток, райд: верхняя линейка, хай-хэт: над станом, крэш: добавочная линейка над станом.
 * Два голоса: руки (хай-хэт, малый, томы, тарелки) со штилями вверх, ноги (бочка) со штилями вниз.
 */

export const S = 8; // расстояние между линейками, px

/** Высота ноты в полушагах от нижней линейки (E4 = 0) */
export const STEP: Record<RowKey, number> = { BD: 1, FT: 3, SD: 5, TM: 7, RD: 8, HH: 9, CR: 10 };

export const HANDS: RowKey[] = ['CR', 'HH', 'RD', 'TM', 'SD', 'FT'];
export const FEET: RowKey[] = ['BD'];

export type Ink = 'fg' | 'muted' | 'line' | 'band' | 'hl';

export type Prim =
  | { t: 'line'; x1: number; y1: number; x2: number; y2: number; w: number; c: Ink }
  | { t: 'rect'; x: number; y: number; w: number; h: number; c: Ink }
  | { t: 'path'; d: string; w: number; c: Ink; fill?: boolean }
  | { t: 'text'; x: number; y: number; s: string; size: number; c: Ink; anchor?: 'start' | 'middle' | 'end'; bold?: boolean; mono?: boolean; sans?: boolean }
  | { t: 'head'; k: RowKey; ch: string; x: number; y: number }
  | { t: 'dot'; x: number; y: number; r: number; c: Ink };

export interface StaffLayout {
  W: number;
  H: number;
  prims: Prim[];
  /** Начало первой ноты, ширина колонки и вертикальные границы для подсветки текущей ноты */
  x0: number;
  cw: number;
  hlTop: number;
  hlBottom: number;
  /** Сколько нотных головок нарисовано (для проверок) */
  heads: number;
}

/** Нота в голосе: номер ноты в такте и какие инструменты звучат вместе */
interface Note {
  i: number;
  keys: RowKey[];
  ys: number[];
}

const stepY = (yBottom: number, k: RowKey) => yBottom - (STEP[k] * S) / 2;

function hitAt(p: Pattern, k: RowKey, i: number): string {
  const ch = p.rows[k]?.[i];
  return ch && ch !== '-' ? ch : '';
}

/** Паузы в голосе рук для одной доли: что пропущено в сетке, склеиваем по правилам сетки */
function restsFor(n: number, present: boolean[]): { pos: number; len: number; kind: 'q' | 'e' | 's' }[] {
  const per = present.length;
  if (present.every((v) => !v)) return [{ pos: 0, len: per, kind: 'q' }];
  const out: { pos: number; len: number; kind: 'q' | 'e' | 's' }[] = [];
  for (let p = 0; p < per; p++) {
    if (present[p]) continue;
    if (n === 16 && p % 2 === 0 && p + 1 < per && !present[p + 1]) {
      out.push({ pos: p, len: 2, kind: 'e' });
      p++;
    } else {
      out.push({ pos: p, len: 1, kind: n === 16 ? 's' : n === 4 ? 'q' : 'e' });
    }
  }
  return out;
}

export function layoutStaff(p: Pattern): StaffLayout {
  const n = p.n;
  const per = n / 4;
  const cw = Math.min(80, Math.floor(316 / n));
  const pad = 4;
  const x0 = 64;
  const W = x0 + n * cw + 14;
  const yTop = 6 * S;
  const yBottom = yTop + 4 * S;
  const cx = (i: number) => x0 + i * cw + cw / 2;
  const prims: Prim[] = [];
  let heads = 0;

  // Стан, тактовые черты, ключ и размер
  for (let l = 0; l < 5; l++) prims.push({ t: 'line', x1: pad, y1: yTop + l * S, x2: W - pad, y2: yTop + l * S, w: 1, c: 'muted' });
  prims.push({ t: 'line', x1: pad, y1: yTop, x2: pad, y2: yBottom, w: 1.6, c: 'fg' });
  prims.push({ t: 'line', x1: W - pad - 4, y1: yTop, x2: W - pad - 4, y2: yBottom, w: 1.2, c: 'fg' });
  prims.push({ t: 'rect', x: W - pad - 2, y: yTop, w: 3, h: 4 * S, c: 'fg' });
  prims.push({ t: 'rect', x: pad + 10, y: yTop + 1.1 * S, w: 3.4, h: 1.8 * S, c: 'fg' });
  prims.push({ t: 'rect', x: pad + 17, y: yTop + 1.1 * S, w: 3.4, h: 1.8 * S, c: 'fg' });
  prims.push({ t: 'text', x: 42, y: yTop + 1.9 * S, s: '4', size: 17, c: 'fg', anchor: 'middle', bold: true });
  prims.push({ t: 'text', x: 42, y: yTop + 3.9 * S, s: '4', size: 17, c: 'fg', anchor: 'middle', bold: true });

  type Kind = 'q' | 'e' | 's';
  interface Dur {
    kind: Kind;
    /** Сколько клеток сетки занимает нота до следующего удара или конца доли */
    dur: number;
  }

  const notesOf = (keys: RowKey[]): Note[] => {
    const res: Note[] = [];
    for (let i = 0; i < n; i++) {
      const ks = keys.filter((k) => hitAt(p, k, i));
      if (ks.length) res.push({ i, keys: ks, ys: ks.map((k) => stepY(yBottom, k)) });
    }
    return res;
  };
  const hands = notesOf(HANDS);
  const feet = notesOf(FEET);

  /**
   * Длительность каждой ноты: пишем ту, что укладывается в сетку до следующего удара в голосе.
   * Одинокий удар на доле — четверть, удар на «и» при пустой второй половине — восьмая и так далее.
   * Всё, что не покрыто нотой, дополняется паузами.
   */
  const durationsOf = (notes: Note[]): Map<number, Dur> => {
    const m = new Map<number, Dur>();
    for (let b = 0; b < 4; b++) {
      const inB = notes.filter((x) => Math.floor(x.i / per) === b);
      inB.forEach((nt, j) => {
        const pos = nt.i - b * per;
        const next = inB[j + 1] ? inB[j + 1].i - b * per : per;
        const gap = next - pos;
        let d: Dur;
        if (n === 4) d = { kind: 'q', dur: 1 };
        else if (n === 8) d = gap >= 2 ? { kind: 'q', dur: 2 } : { kind: 'e', dur: 1 };
        else if (n === 16) {
          if (pos === 0 && gap >= 4) d = { kind: 'q', dur: 4 };
          else if (pos % 2 === 0 && gap >= 2) d = { kind: 'e', dur: 2 };
          else d = { kind: 's', dur: 1 };
        } else d = { kind: 'e', dur: 1 }; // триоли: каждая нота восьмая триольная
        m.set(nt.i, d);
      });
    }
    return m;
  };
  const handDur = durationsOf(hands);
  const feetDur = durationsOf(feet);

  // Нотные головки и добавочные линейки
  for (const nt of [...hands, ...feet]) {
    nt.keys.forEach((k, j) => {
      prims.push({ t: 'head', k, ch: hitAt(p, k, nt.i), x: cx(nt.i), y: nt.ys[j] });
      heads++;
      if (STEP[k] >= 10) prims.push({ t: 'line', x1: cx(nt.i) - 9, y1: nt.ys[j], x2: cx(nt.i) + 9, y2: nt.ys[j], w: 1, c: 'muted' });
    });
  }

  /** Штили, балки, флажки и триоли одного голоса */
  const drawVoice = (notes: Note[], durs: Map<number, Dur>, up: boolean) => {
    if (!notes.length) return;
    const lenStem = 3.1 * S;
    const level = up ? Math.min(...notes.flatMap((x) => x.ys)) - lenStem : Math.max(...notes.flatMap((x) => x.ys)) + lenStem;
    const sx = (i: number) => (up ? cx(i) + 5 : cx(i) - 5);
    const beamH = 3.2;
    const dir = up ? 1 : -1; // от конца штиля к нотам

    for (const nt of notes) {
      const from = up ? Math.max(...nt.ys) : Math.min(...nt.ys);
      prims.push({ t: 'line', x1: sx(nt.i), y1: from, x2: sx(nt.i), y2: level, w: 1.3, c: 'fg' });
    }

    for (let b = 0; b < 4; b++) {
      const inBeat = notes.filter((x) => Math.floor(x.i / per) === b);
      if (!inBeat.length) continue;
      const beamable = inBeat.filter((x) => durs.get(x.i)?.kind !== 'q');
      if (beamable.length >= 2) {
        const xa = sx(beamable[0].i) - 0.65;
        const xb = sx(beamable[beamable.length - 1].i) + 0.65;
        prims.push({ t: 'rect', x: xa, y: up ? level : level - beamH, w: xb - xa, h: beamH, c: 'fg' });
        const yy = up ? level + dir * 5 : level - beamH - dir * 5;
        beamable.forEach((nt, idx) => {
          if (durs.get(nt.i)?.kind !== 's') return;
          const next = beamable[idx + 1];
          const prev = beamable[idx - 1];
          const nextS = next && next.i - nt.i === 1 && durs.get(next.i)?.kind === 's';
          const prevS = prev && nt.i - prev.i === 1 && durs.get(prev.i)?.kind === 's';
          if (nextS) {
            prims.push({ t: 'rect', x: sx(nt.i) - 0.65, y: yy, w: sx(next.i) - sx(nt.i) + 1.3, h: beamH, c: 'fg' });
          } else if (!prevS) {
            // шестнадцатая без соседней: короткая засечка в сторону своей доли
            const right = (nt.i % per) % 2 === 0;
            prims.push({ t: 'rect', x: right ? sx(nt.i) - 0.65 : sx(nt.i) - 6.5, y: yy, w: 7.2, h: beamH, c: 'fg' });
          }
        });
      } else if (beamable.length === 1) {
        // Одиночная короткая нота: флажки вместо балки
        const nt = beamable[0];
        const flags = durs.get(nt.i)?.kind === 's' ? 2 : 1;
        for (let f = 0; f < flags; f++) {
          const o = f * 5 * dir;
          const x = sx(nt.i);
          const y = level + o;
          prims.push({
            t: 'path',
            d: up ? `M${x} ${y}C${x + 2} ${y + 6} ${x + 9} ${y + 9} ${x + 7} ${y + 17}` : `M${x} ${y}C${x + 2} ${y - 6} ${x + 9} ${y - 9} ${x + 7} ${y - 17}`,
            w: 1.8,
            c: 'fg',
          });
        }
      }
      // Триоль: скобка и цифра 3 над группой (у ног только цифра)
      if (n === 12) {
        const xa = cx(b * per) - 4;
        const xb = cx(b * per + per - 1) + 8;
        const ty = up ? level - 6 : level + 15;
        if (up) {
          prims.push({ t: 'path', d: `M${xa} ${ty + 4}V${ty}H${(xa + xb) / 2 - 6}M${(xa + xb) / 2 + 6} ${ty}H${xb}V${ty + 4}`, w: 1.1, c: 'fg' });
        }
        prims.push({ t: 'text', x: (xa + xb) / 2, y: up ? ty + 3.6 : ty, s: '3', size: 11, c: 'fg', anchor: 'middle', bold: true });
      }
    }
  };
  drawVoice(hands, handDur, true);
  drawVoice(feet, feetDur, false);

  // Паузы голоса рук (у ног паузы не пишем, так принято в упражнениях)
  const restY = yTop + 1.7 * S;
  for (let b = 0; b < 4; b++) {
    const covered = Array.from({ length: per }, () => false);
    for (const nt of hands) {
      if (Math.floor(nt.i / per) !== b) continue;
      const d = handDur.get(nt.i);
      for (let q = 0; q < (d?.dur ?? 1); q++) covered[nt.i - b * per + q] = true;
    }
    for (const r of restsFor(n, covered)) {
      // центр паузы: середина занятых ею нот сетки (для четвертной паузы на всю долю это середина доли)
      const xx = cx(b * per + r.pos + (r.len - 1) / 2);
      if (r.kind === 'q') {
        prims.push({
          t: 'path',
          d: `M${xx - 2} ${restY - 10}L${xx + 3} ${restY - 4}L${xx - 3} ${restY + 2}L${xx + 2.5} ${restY + 7}C${xx - 4} ${restY + 5} ${xx - 5.5} ${restY + 10.5} ${xx + 1} ${restY + 12.5}`,
          w: 1.9,
          c: 'fg',
        });
      } else {
        const rows = r.kind === 's' ? 2 : 1;
        prims.push({ t: 'path', d: `M${xx + 3} ${restY - 5}L${xx - 2 - (rows - 1) * 2} ${restY + 8 + (rows - 1) * 5}`, w: 1.5, c: 'fg' });
        for (let q = 0; q < rows; q++) {
          const oy = restY - 5 + q * 5;
          const ox = xx + 3 - q * 2;
          prims.push({ t: 'dot', x: ox - 3.4, y: oy + 0.6, r: 2, c: 'fg' });
          prims.push({ t: 'path', d: `M${ox - 3} ${oy + 1.5}Q${ox} ${oy + 0.2} ${ox + 0.6} ${oy - 1.4}`, w: 1.4, c: 'fg' });
        }
      }
    }
  }

  // Счёт под станом и аппликатура
  const countY = yBottom + 4.9 * S;
  for (let i = 0; i < n; i++) {
    const k = i % per;
    let s = '';
    if (k === 0) s = String(i / per + 1);
    else if (n === 8) s = 'и';
    else if (n === 16) s = ['', 'е', 'и', 'а'][k];
    else if (n === 12) s = ['', 'и', 'а'][k];
    if (s) prims.push({ t: 'text', x: cx(i), y: countY, s, size: k === 0 ? 13 : 10, c: k === 0 ? 'fg' : 'muted', anchor: 'middle', mono: true });
  }
  let H = countY + 8;
  if (p.st) {
    const sy = countY + 1.9 * S;
    for (let i = 0; i < n; i++) {
      const ch = p.st[i];
      if (ch && ch !== '-') prims.push({ t: 'text', x: cx(i), y: sy, s: ch, size: 13, c: 'fg', anchor: 'middle', mono: true, bold: true });
    }
    H = sy + 8;
  }

  return { W, H, prims, x0, cw, hlTop: yTop - 5.2 * S, hlBottom: countY + 5, heads };
}

/** Ключ нот: стан с одной нотой каждого инструмента и подписями */
export function layoutKey(): { W: number; H: number; prims: Prim[]; heads: number } {
  const pad = 4;
  const W = 360;
  const yTop = 5 * S;
  const yBottom = yTop + 4 * S;
  const prims: Prim[] = [];
  for (let l = 0; l < 5; l++) prims.push({ t: 'line', x1: pad, y1: yTop + l * S, x2: W - pad, y2: yTop + l * S, w: 1, c: 'muted' });
  prims.push({ t: 'line', x1: pad, y1: yTop, x2: pad, y2: yBottom, w: 1.6, c: 'fg' });
  prims.push({ t: 'rect', x: pad + 10, y: yTop + 1.1 * S, w: 3.4, h: 1.8 * S, c: 'fg' });
  prims.push({ t: 'rect', x: pad + 17, y: yTop + 1.1 * S, w: 3.4, h: 1.8 * S, c: 'fg' });
  const items: { k: RowKey; name: string; ch: string }[] = [
    { k: 'BD', name: 'Бочка', ch: 'x' },
    { k: 'FT', name: 'Том-пол', ch: 'x' },
    { k: 'SD', name: 'Малый', ch: 'x' },
    { k: 'TM', name: 'Том', ch: 'x' },
    { k: 'RD', name: 'Райд', ch: 'x' },
    { k: 'HH', name: 'Хай-хэт', ch: 'x' },
    { k: 'CR', name: 'Крэш', ch: 'x' },
  ];
  const x0 = 50;
  const gap = (W - x0 - 16) / items.length;
  items.forEach((it, idx) => {
    const x = x0 + gap * idx + gap / 2;
    const y = stepY(yBottom, it.k);
    prims.push({ t: 'head', k: it.k, ch: it.ch, x, y });
    if (STEP[it.k] >= 10) prims.push({ t: 'line', x1: x - 9, y1: y, x2: x + 9, y2: y, w: 1, c: 'muted' });
    prims.push({ t: 'text', x, y: yBottom + 3.3 * S, s: it.name, size: 10, c: 'fg', anchor: 'middle', sans: true });
  });
  return { W, H: yBottom + 4.6 * S, prims, heads: items.length };
}
