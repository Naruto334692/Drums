/**
 * Общие части для электрогитары и баса: написание ноты по интервалу, пауэр-аккорды, лиги и подтяжки.
 */
import { LETTER_SEMI, midiOf, scaleNotes, toNote, type Ev, type PNote, type Pitch, type Rng, type Root, type ScaleSpec } from './core';

/** Интервалы от тоники: полутоны и сдвиг по буквам */
export const IV: Record<string, [number, number]> = {
  R: [0, 0], b2: [1, 1], '2': [2, 1], b3: [3, 2], '3': [4, 2], '4': [5, 3], b5: [6, 4], '5': [7, 4], b6: [8, 5], '6': [9, 5], b7: [10, 6], '7': [11, 6], '8': [12, 7],
};

/** Нота высоты m, записанная на заданной букве (знак подбирается) */
export function spellOnLetter(l: number, m: number): Pitch {
  const d = (((m - LETTER_SEMI[l]) % 12) + 12) % 12;
  const a = d > 6 ? d - 12 : d;
  return { l, a, o: (m - LETTER_SEMI[l] - a) / 12 - 1 };
}

export function intervalPitch(root: Root, rootM: number, name: string): Pitch {
  const [semi, st] = IV[name];
  return spellOnLetter((root.l + st) % 7, rootM + semi);
}

/** Пауэр-аккорд: корень на струне s (лад m − строй), квинта на следующей, при oct ещё и октава */
export function powerNotes(root: Root, m: number, s: number, oct: boolean, tuning: number[]): PNote[] {
  const out: PNote[] = [toNote(spellOnLetter(root.l, m), { s, f: m - tuning[s] })];
  if (s + 1 < tuning.length) out.push(toNote(spellOnLetter((root.l + 4) % 7, m + 7), { s: s + 1, f: m + 7 - tuning[s + 1] }));
  if (oct && s + 2 < tuning.length) out.push(toNote(spellOnLetter(root.l, m + 12), { s: s + 2, f: m + 12 - tuning[s + 2] }));
  return out;
}

/** Хаммер, пуллофф, скольжение между соседними нотами на одной струне */
export function addTech(evs: Ev[], rng: Rng, p: { h: number; s?: number; maxStep?: number }): void {
  let prev: Ev | null = null;
  for (const e of evs) {
    if (
      prev &&
      e.n.length === 1 &&
      prev.n.length === 1 &&
      e.n[0].s !== undefined &&
      e.n[0].s === prev.n[0].s &&
      e.t === prev.t + prev.d &&
      !e.tech
    ) {
      const df = e.n[0].f! - prev.n[0].f!;
      const ad = Math.abs(df);
      if (ad >= 1 && ad <= (p.maxStep ?? 4)) {
        if (rng.chance(p.h)) e.tech = df > 0 ? 'h' : 'p';
        else if (p.s && ad >= 2 && rng.chance(p.s)) e.tech = 's';
      }
    }
    prev = e.n.length ? e : null;
  }
}

/** Звуки гаммы по классам высоты */
export function pcsOf(tonic: Root, spec: ScaleSpec): Set<number> {
  const base: Pitch = { l: tonic.l, a: tonic.a, o: 3 };
  return new Set(scaleNotes(base, spec, spec.degs.length, 0).map((p) => ((midiOf(p) % 12) + 12) % 12));
}

/** Подтяжки на длинных нотах: целый тон или полтона, если звук, до которого тянем, есть в гамме */
export function addBends(evs: Ev[], rng: Rng, p: number, ok: Set<number>, max: number, minString = 1): number {
  let n = 0;
  for (const e of evs) {
    if (n >= max) break;
    if (e.n.length !== 1 || e.d < 6 || e.tech || e.n[0].s === undefined || e.n[0].s < minString || (e.n[0].f ?? 0) < 1) continue;
    if (!rng.chance(p)) continue;
    const m = e.n[0].m;
    const full = ok.has((m + 2) % 12);
    const half = ok.has((m + 1) % 12);
    if (!full && !half) continue;
    e.bend = full && (!half || rng.chance(0.7)) ? 2 : 1;
    e.tech = 'b';
    n++;
  }
  return n;
}

/** Описание приёмов, которые действительно есть в упражнении */
export function techLegend(evs: Ev[]): string {
  const has = (t: string) => evs.some((e) => e.tech === t);
  const out: string[] = [];
  if (has('h')) out.push('H — хаммер-он: ударь по ладу пальцем, не трогая струну медиатором');
  if (has('p')) out.push('P — пуллофф: сними палец, слегка потянув струну вниз');
  if (has('s')) out.push('косая линия между цифрами — скольжение пальцем по струне');
  if (has('b')) out.push('стрелка вверх — подтяжка до указанной высоты (½ — полтона, 1 — тон)');
  return out.length ? ` Обозначения в табулатуре: ${out.join('; ')}.` : '';
}

export function hasPm(evs: Ev[]): boolean {
  return evs.some((e) => e.pm);
}
