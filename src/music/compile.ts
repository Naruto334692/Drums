/**
 * Сборка нарисованного в небольшое число объектов. Упражнение состоит из сотен линий, прямоугольников и головок;
 * react-native-svg делает на каждый отдельный элемент, а это заметно тормозит телефон. Поэтому одинаковые по цвету
 * и толщине элементы склеиваются в один контур. Порядок слоёв сохраняется: линии и контуры, белые подложки под
 * цифрами табулатуры, головки нот, затем весь текст.
 */
import type { Ink, Prim } from './engrave';

export type Draw =
  | { k: 'path'; d: string; c: Ink; w: number; fill: boolean; round: boolean; tf?: string }
  | { k: 'text'; x: number; y: number; s: string; size: number; c: Ink; anchor: 'start' | 'middle' | 'end'; bold: boolean; mono: boolean };

const r = (n: number): string => String(Math.round(n * 100) / 100);

interface Group {
  stage: number;
  order: number;
  d: string[];
  proto: Omit<Extract<Draw, { k: 'path' }>, 'd'>;
}

export function compilePrims(prims: Prim[]): Draw[] {
  const groups = new Map<string, Group>();
  const texts: Draw[] = [];
  const put = (key: string, stage: number, proto: Group['proto'], d: string) => {
    let g = groups.get(key);
    if (!g) {
      g = { stage, order: groups.size, d: [], proto };
      groups.set(key, g);
    }
    g.d.push(d);
  };
  for (const p of prims) {
    switch (p.t) {
      case 'line':
        put(`L|${p.c}|${p.w}`, 0, { k: 'path', c: p.c, w: p.w, fill: false, round: false }, `M${r(p.x1)} ${r(p.y1)}L${r(p.x2)} ${r(p.y2)}`);
        break;
      case 'rect':
        put(`R|${p.c}`, p.c === 'surface' ? 1 : 0, { k: 'path', c: p.c, w: 0, fill: true, round: false }, `M${r(p.x)} ${r(p.y)}h${r(p.w)}v${r(p.h)}h${r(-p.w)}z`);
        break;
      case 'path':
        put(`P|${p.c}|${p.w}|${p.fill ? 1 : 0}|${p.tf ?? ''}`, 0, { k: 'path', c: p.c, w: p.w, fill: !!p.fill, round: true, tf: p.tf }, p.d);
        break;
      case 'ell': {
        const th = (p.rot * Math.PI) / 180;
        const dx = p.rx * Math.cos(th);
        const dy = p.rx * Math.sin(th);
        const a = `${r(p.rx)} ${r(p.ry)} ${r(p.rot)} 0 1`;
        put(
          `E|${p.c}|${p.filled ? 1 : 0}`,
          2,
          { k: 'path', c: p.c, w: p.filled ? 0 : 1.6, fill: p.filled, round: true },
          `M${r(p.x - dx)} ${r(p.y - dy)}A${a} ${r(p.x + dx)} ${r(p.y + dy)}A${a} ${r(p.x - dx)} ${r(p.y - dy)}z`,
        );
        break;
      }
      case 'text':
        texts.push({ k: 'text', x: p.x, y: p.y, s: p.s, size: p.size, c: p.c, anchor: p.anchor ?? 'start', bold: !!p.bold, mono: !!p.mono });
        break;
    }
  }
  const sorted = [...groups.values()].sort((a, b) => a.stage - b.stage || a.order - b.order);
  const out: Draw[] = sorted.map((g) => ({ ...g.proto, d: g.d.join('') }));
  return out.concat(texts);
}
