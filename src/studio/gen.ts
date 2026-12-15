/**
 * Звуки для дорожек студии: инструменты из каталога, ритмы барабанов и готовые звуки (ударные, бас, аккорд).
 * Всё создаётся кодом, без звуковых файлов. Каждый источник возвращает «такт или проход», который студия повторяет.
 */
import { renderPatternPcm } from '../lib/synth';
import { getPiece, INSTRUMENTS, metaOf, SECTIONS, totalOf } from '../music/catalog';
import { spellMidi, type InstId, type Score } from '../music/core';
import { renderMusicPcm, TIMBRES, type Timbre } from '../music/audio';
import { bandpass, filterInPlace, fitTo, highpass, lowpass, RATE } from './dsp';

export { INSTRUMENTS, TIMBRES };
export type { InstId, Timbre };

export interface Unit {
  /** Один проход, RATE Гц, моно */
  pcm: Float32Array;
  bars: number;
  beats: number;
}

export interface PieceInfo {
  title: string;
  sub: string;
  tip: string;
  /** Рекомендуемый темп упражнения */
  bpm: number;
  bars: number;
  beats: number;
  level: number;
}

export const PIECES = 10000;

export function pieceInfo(inst: InstId, n: number): PieceInfo | null {
  const p = getPiece(inst, n);
  if (!p) return null;
  return { title: p.title, sub: p.sub, tip: p.tip, bpm: p.bpm, bars: p.score.bars, beats: p.score.beats, level: metaOf(inst, n).level };
}

export function pieceCount(inst: InstId): number {
  return totalOf(inst);
}

export function sectionNames(inst: InstId): string[] {
  return SECTIONS[inst].map((s) => s.label);
}

/** Упражнение каталога как дорожка: один проход в темпе проекта */
export function renderInstrument(inst: InstId, n: number, bpm: number, timbre: Timbre = 'piano'): Unit | null {
  const p = getPiece(inst, n);
  if (!p) return null;
  const pcm = renderMusicPcm(p.score, bpm, timbre);
  const len = Math.round(((p.score.beats * p.score.bars * 60) / bpm) * RATE);
  return { pcm: fitTo(pcm, len), bars: p.score.bars, beats: p.score.beats };
}

// ------------------------------------------------------------------------------------------------ барабаны

export interface Groove {
  id: string;
  name: string;
  /** Сколько долей в такте сетки: 8, 12 или 16 */
  n: number;
  rows: Partial<Record<'HH' | 'RD' | 'SD' | 'TM' | 'FT' | 'BD' | 'CR', string>>;
  /** Подходящий темп */
  bpm: number;
}

export const GROOVES: Groove[] = [
  { id: 'rock8', name: 'Рок, восьмые', n: 16, bpm: 110, rows: { HH: 'x-x-x-x-x-x-x-x-', BD: 'x-------x-x-----', SD: '----x-------x---' } },
  { id: 'rock4', name: 'Рок, простой', n: 8, bpm: 100, rows: { HH: 'xxxxxxxx', BD: 'x---x---', SD: '--x---x-' } },
  { id: 'pop', name: 'Поп', n: 16, bpm: 105, rows: { HH: 'x-x-x-x-x-x-x-x-', BD: 'x-----x-x-x-----', SD: '----x-------x---' } },
  { id: 'disco', name: 'Диско', n: 16, bpm: 118, rows: { HH: 'x-o-x-o-x-o-x-o-', BD: 'x---x---x---x---', SD: '----x-------x---' } },
  { id: 'funk', name: 'Фанк', n: 16, bpm: 98, rows: { HH: 'xxxxxxxxxxxxxxxx', BD: 'x--x--x---x-----', SD: '----x--g-g--x--g' } },
  { id: 'hiphop', name: 'Хип-хоп', n: 16, bpm: 88, rows: { HH: 'x-x-x-x-x-x-x-x-', BD: 'x-----x---x-----', SD: '----x-------x---' } },
  { id: 'shuffle', name: 'Шаффл (триоли)', n: 12, bpm: 100, rows: { HH: 'x-xx-xx-xx-x', BD: 'x-----x-----', SD: '---x-----x--' } },
  { id: 'reggae', name: 'Регги', n: 8, bpm: 80, rows: { HH: 'xxxxxxxx', BD: '----x---', SD: '----x---' } },
  { id: 'ballad', name: 'Баллада', n: 8, bpm: 70, rows: { HH: 'xxxxxxxx', BD: 'x-------', SD: '----x---' } },
  { id: 'metal', name: 'Метал, двойная бочка', n: 16, bpm: 140, rows: { HH: 'x-x-x-x-x-x-x-x-', BD: 'xxxxxxxxxxxxxxxx', SD: '----x-------x---' } },
  { id: 'bossa', name: 'Босса-нова', n: 16, bpm: 120, rows: { HH: 'x-x-x-x-x-x-x-x-', BD: 'x--x--x-x--x--x-', SD: '--x--x--x--x--x-' } },
  { id: 'house', name: 'Хаус, четыре на пол', n: 16, bpm: 124, rows: { HH: '--o---o---o---o-', BD: 'x---x---x---x---', SD: '----x-------x---' } },
  { id: 'dnb', name: 'Драм-н-бейс', n: 16, bpm: 170, rows: { HH: 'xxxxxxxxxxxxxxxx', BD: 'x---------x-----', SD: '----x-------x---' } },
];

export function renderGroove(index: number, bpm: number): Unit {
  const g = GROOVES[Math.max(0, Math.min(GROOVES.length - 1, index))];
  const pcm = renderPatternPcm({ n: g.n, rows: g.rows }, bpm);
  return { pcm: fitTo(pcm, Math.round(((4 * 60) / bpm) * RATE)), bars: 1, beats: 4 };
}

// ------------------------------------------------------------------------------------------------ готовые звуки

function noiseSrc(seed: number): () => number {
  let s = seed | 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 2147483648 - 1;
  };
}

const sec = (t: number) => Math.ceil(t * RATE);

function noiseBuf(seed: number, dur: number, decay: number): Float32Array {
  const r = noiseSrc(seed);
  const n = sec(dur);
  const o = new Float32Array(n);
  for (let i = 0; i < n; i++) o[i] = r() * Math.exp(-i / (RATE * decay));
  return o;
}

function sweep(f0: number, f1: number, dur: number, decay: number, shape: 'sine' | 'tri' = 'sine'): Float32Array {
  const n = sec(dur);
  const o = new Float32Array(n);
  let ph = 0;
  const tau = dur * 0.25;
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    const f = f1 + (f0 - f1) * Math.exp(-t / tau);
    ph += (2 * Math.PI * f) / RATE;
    const v = shape === 'sine' ? Math.sin(ph) : (2 / Math.PI) * Math.asin(Math.sin(ph));
    o[i] = v * Math.exp(-t / decay);
  }
  return o;
}

function addInto(dst: Float32Array, src: Float32Array, gain = 1, at = 0): void {
  for (let i = 0; i < src.length && at + i < dst.length; i++) dst[at + i] += src[i] * gain;
}

const hz = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

/** Пилообразная волна с полосой частот, ограниченной суммой гармоник (без грубого «звона» на высоких нотах) */
function sawVoice(f: number, dur: number, detuneCents: number[]): Float32Array {
  const n = sec(dur);
  const o = new Float32Array(n);
  for (const d of detuneCents) {
    const ff = f * Math.pow(2, d / 1200);
    const harm = Math.max(1, Math.min(40, Math.floor(9000 / ff)));
    const inc = (2 * Math.PI * ff) / RATE;
    let ph = (d + 7) * 0.37;
    for (let i = 0; i < n; i++) {
      let v = 0;
      for (let h = 1; h <= harm; h++) v += Math.sin(ph * h) / h;
      o[i] += v * 0.55 / detuneCents.length;
      ph += inc;
    }
  }
  return o;
}

/** Karplus-Strong: модель щипка струны — физическая модель резонирующей струны. */
function karplusStrong(freq: number, durSec: number, decay = 0.998): Float32Array {
  const n = sec(durSec);
  const period = Math.max(2, Math.round(RATE / freq));
  let s = 0x1337abc;
  const buf = new Float32Array(period);
  for (let i = 0; i < period; i++) {
    s ^= s << 13; s ^= s >>> 17; s ^= s << 5;
    buf[i] = ((s >>> 0) / 2147483648) - 1;
  }
  const out = new Float32Array(n);
  let idx = 0;
  for (let i = 0; i < n; i++) {
    const v = buf[idx];
    out[i] = v;
    const next = idx + 1 >= period ? 0 : idx + 1;
    buf[idx] = (v + buf[next]) * 0.5 * decay;
    idx = next;
  }
  return out;
}

function envAD(x: Float32Array, attack: number, decay: number, hold = 0): Float32Array {
  const a = Math.max(1, sec(attack));
  for (let i = 0; i < x.length; i++) {
    const t = i / RATE;
    const up = i < a ? i / a : 1;
    const down = t < hold ? 1 : Math.exp(-(t - hold) / decay);
    x[i] *= up * down;
  }
  return x;
}

export interface SoundDef {
  id: string;
  name: string;
  /** Звучит на выбранной ноте */
  tonal: boolean;
  /** Рисунок по умолчанию: 16 шестнадцатых в такте */
  steps: string;
  make: (midi: number) => Float32Array;
}

const cache = new Map<string, Float32Array>();
function memo(key: string, f: () => Float32Array): Float32Array {
  let v = cache.get(key);
  if (!v) {
    v = f();
    cache.set(key, v);
  }
  return v;
}

export const SOUNDS: SoundDef[] = [
  {
    id: 'kick',
    name: 'Бочка',
    tonal: false,
    steps: 'x---x---x---x---',
    make: () =>
      memo('kick2', () => {
        // улучшенный удар: питч-свип + tanh-насыщение + шумовой переход
        const n = sec(0.5);
        const o = new Float32Array(n);
        for (let i = 0; i < n; i++) {
          const t = i / RATE;
          const f = 46 + 130 * Math.exp(-t / 0.022) + 55 * Math.exp(-t / 0.004);
          o[i] = Math.tanh(Math.sin(2 * Math.PI * f * t) * 2.5) * Math.exp(-t / 0.17);
        }
        addInto(o, noiseBuf(3, 0.008, 0.002), 0.4);
        return o;
      }),
  },
  {
    id: 'snare',
    name: 'Малый барабан',
    tonal: false,
    steps: '----x-------x---',
    make: () =>
      memo('snare2', () => {
        // улучшенный малый: тело + треск + пружина
        const body = sweep(240, 160, 0.15, 0.04, 'tri');
        const crack = noiseBuf(5, 0.025, 0.01);
        filterInPlace(crack, highpass(2200, 0.7));
        const wire = noiseBuf(5, 0.22, 0.07);
        filterInPlace(wire, highpass(1400, 0.6));
        const o = new Float32Array(Math.max(body.length, wire.length));
        addInto(o, body, 0.55);
        addInto(o, crack, 0.9);
        addInto(o, wire, 0.65);
        return o;
      }),
  },
  {
    id: 'hat',
    name: 'Хэт закрытый',
    tonal: false,
    steps: 'x-x-x-x-x-x-x-x-',
    make: () =>
      memo('hat', () => {
        const n = noiseBuf(7, 0.07, 0.014);
        filterInPlace(n, highpass(7000, 0.7));
        return n.map((v) => v * 0.5);
      }),
  },
  {
    id: 'ohat',
    name: 'Хэт открытый',
    tonal: false,
    steps: '--x---x---x---x-',
    make: () =>
      memo('ohat', () => {
        const n = noiseBuf(9, 0.4, 0.11);
        filterInPlace(n, highpass(6500, 0.7));
        return n.map((v) => v * 0.4);
      }),
  },
  {
    id: 'clap',
    name: 'Хлопок',
    tonal: false,
    steps: '----x-------x---',
    make: () =>
      memo('clap', () => {
        const o = new Float32Array(sec(0.3));
        for (let k = 0; k < 3; k++) {
          const b = noiseBuf(11 + k, 0.03, 0.01);
          filterInPlace(b, bandpass(1300, 0.9));
          addInto(o, b, 1.4, sec(0.011 * k));
        }
        const tail = noiseBuf(21, 0.28, 0.07);
        filterInPlace(tail, bandpass(1200, 0.8));
        addInto(o, tail, 0.8, sec(0.03));
        return o;
      }),
  },
  {
    id: 'tom',
    name: 'Том',
    tonal: false,
    steps: '------x-----x-x-',
    make: () => memo('tom', () => sweep(220, 120, 0.45, 0.16)),
  },
  {
    id: 'cow',
    name: 'Ковбелл',
    tonal: false,
    steps: 'x--x--x---x-x---',
    make: () =>
      memo('cow', () => {
        const n = sec(0.35);
        const o = new Float32Array(n);
        for (let i = 0; i < n; i++) {
          const t = i / RATE;
          const sq = (f: number) => (Math.sin(2 * Math.PI * f * t) >= 0 ? 1 : -1);
          o[i] = (sq(540) + sq(810)) * 0.2 * Math.exp(-t / 0.09);
        }
        filterInPlace(o, bandpass(700, 1.5));
        return o.map((v) => v * 2.2);
      }),
  },
  {
    id: 'shaker',
    name: 'Шейкер',
    tonal: false,
    steps: 'xxxxxxxxxxxxxxxx',
    make: () =>
      memo('shaker', () => {
        const n = noiseBuf(13, 0.09, 0.028);
        filterInPlace(n, bandpass(6500, 0.8));
        // мягкая атака: шейкер «шуршит», а не щёлкает
        for (let i = 0; i < Math.min(n.length, 220); i++) n[i] *= i / 220;
        return n.map((v) => v * 0.7);
      }),
  },
  {
    id: 'sub',
    name: 'Бас 808',
    tonal: true,
    steps: 'x-----x-----x---',
    make: (m) =>
      memo('sub' + m, () => {
        const f = hz(m);
        const n = sec(0.9);
        const o = new Float32Array(n);
        let ph = 0;
        for (let i = 0; i < n; i++) {
          const t = i / RATE;
          const ff = f * (1 + 1.2 * Math.exp(-t / 0.025));
          ph += (2 * Math.PI * ff) / RATE;
          // чуть насыщения добавляет гармоник, чтобы бас был слышен и на маленьком динамике
          o[i] = Math.tanh(1.6 * Math.sin(ph)) * 0.8 * Math.exp(-t / 0.4) * Math.min(1, i / 60);
        }
        return o;
      }),
  },
  {
    id: 'bass',
    name: 'Синтбас',
    tonal: true,
    steps: 'x--x--x-x--x----',
    make: (m) =>
      memo('bass' + m, () => {
        const o = sawVoice(hz(m), 0.32, [-6, 6]);
        filterInPlace(o, lowpass(Math.min(1400, hz(m) * 6), 1.4));
        return envAD(o, 0.004, 0.14, 0.06).map((v) => v * 1.1);
      }),
  },
  {
    id: 'stab',
    name: 'Аккорд-удар',
    tonal: true,
    steps: 'x-----x---x-----',
    make: (m) =>
      memo('stab' + m, () => {
        const o = new Float32Array(sec(0.5));
        for (const st of [0, 4, 7]) addInto(o, sawVoice(hz(m + st), 0.5, [-8, 8]), 0.4);
        filterInPlace(o, lowpass(2600, 0.9));
        return envAD(o, 0.006, 0.12, 0.04);
      }),
  },
  {
    id: 'pluck',
    name: 'Щипок KS (мелодия)',
    tonal: true,
    steps: 'x-x-x--x-x-x----',
    make: (m) =>
      memo('kspluck' + m, () => {
        const f = hz(m);
        // Физическая модель Karplus-Strong — реалистичный щипок струны
        const ks = karplusStrong(f, 0.65, 0.997 - f * 0.000003);
        for (let i = 0; i < ks.length; i++) ks[i] *= 0.7;
        return ks;
      }),
  },
];


/** Каналы и готовые рисунки для многоканального Step Sequencer. */
export const STEP_RACK_CHANNELS = [
  { id: 'kick', name: 'Бочка', sound: 'kick', note: 40, steps: 'x---x---x---x---', gainDb: -3 },
  { id: 'snare', name: 'Малый', sound: 'snare', note: 40, steps: '----x-------x---', gainDb: -5 },
  { id: 'hat', name: 'Закрытый хэт', sound: 'hat', note: 40, steps: 'x-x-x-x-x-x-x-x-', gainDb: -9 },
  { id: 'clap', name: 'Хлопок', sound: 'clap', note: 40, steps: '----x-------x---', gainDb: -8 },
  { id: 'sub', name: 'Бас 808', sound: 'sub', note: 36, steps: 'x-----x-----x---', gainDb: -8 },
] as const;

export const STEP_RACK_PRESETS = [
  { id: 'rock', name: 'Rock', patterns: { kick: 'x---x---x---x---', snare: '----x-------x---', hat: 'x-x-x-x-x-x-x-x-', clap: '----x-------x---', sub: 'x-----x-----x---' } },
  { id: 'trap', name: 'Trap', patterns: { kick: 'x-----x---x-----', snare: '--------x-------', hat: 'x-xx-x-x-x-xx-x-', clap: '--------x-------', sub: 'x-----x---x-----' } },
  { id: 'house', name: 'House', patterns: { kick: 'x---x---x---x---', snare: '----x-------x---', hat: '--x---x---x---x-', clap: '----x-------x---', sub: 'x-----x-----x---' } },
  { id: 'clear', name: 'Очистить', patterns: { kick: '----------------', snare: '----------------', hat: '----------------', clap: '----------------', sub: '----------------' } },
] as const;

/** Возвращает безопасный рисунок ровно из 16 шестнадцатых шагов. */
export function normalizeStepPattern(value: unknown, fallback = '----------------'): string {
  const safeFallback = typeof fallback === 'string' && fallback.length === 16
    ? fallback.replace(/[^x-]/g, '-')
    : '----------------';
  const source = typeof value === 'string' ? value : '';
  return Array.from({ length: 16 }, (_, index) => {
    const char = source[index];
    return char === 'x' || char === '-' ? char : safeFallback[index];
  }).join('');
}


export interface PianoRollNote {
  midi: number;
  /** Позиция в шестнадцатых долях от начала паттерна. */
  step: number;
  /** Длительность в шестнадцатых долях. */
  length: number;
  /** MIDI velocity: 1…127. */
  velocity: number;
  /** Огибающая уровня, начало/конец в процентах. Необязательна для старых проектов. */
  gainStart?: number;
  gainEnd?: number;
  /** Огибающая высоты в полутонах относительно базовой ноты. */
  pitchStart?: number;
  pitchEnd?: number;
}

/** Проверяет MIDI-данные редактора и возвращает независимый, ограниченный набор нот. */
export function normalizePianoRollNotes(value: unknown, barsValue: number): PianoRollNote[] {
  const bars = Number.isFinite(barsValue) ? Math.max(1, Math.min(4, Math.round(barsValue))) : 1;
  const maxSteps = bars * 16;
  if (!Array.isArray(value)) return [];
  const notes: PianoRollNote[] = [];
  const seen = new Set<string>();
  for (const item of value.slice(0, 128)) {
    if (!item || typeof item !== 'object') continue;
    const raw = item as Record<string, unknown>;
    const midiValue = Number(raw.midi);
    const stepValue = Number(raw.step);
    const lengthValue = Number(raw.length);
    const velocityValue = Number(raw.velocity);
    if (![midiValue, stepValue, lengthValue].every(Number.isFinite)) continue;
    const midi = Math.max(24, Math.min(96, Math.round(midiValue)));
    const step = Math.round(stepValue);
    if (step < 0 || step >= maxSteps) continue;
    const length = Math.max(1, Math.min(maxSteps - step, Math.round(lengthValue)));
    const velocity = Number.isFinite(velocityValue)
      ? Math.max(1, Math.min(127, Math.round(velocityValue)))
      : 96;
    const key = midi + ':' + step;
    if (seen.has(key)) continue;
    seen.add(key);
    const note: PianoRollNote = { midi, step, length, velocity };
    for (const field of ['gainStart', 'gainEnd'] as const) {
      const rawValue = raw[field];
      if (typeof rawValue === 'number' && Number.isFinite(rawValue)) {
        note[field] = Math.max(0, Math.min(100, Math.round(rawValue)));
      }
    }
    for (const field of ['pitchStart', 'pitchEnd'] as const) {
      const rawValue = raw[field];
      if (typeof rawValue === 'number' && Number.isFinite(rawValue)) {
        note[field] = Math.round(Math.max(-12, Math.min(12, rawValue)) * 10) / 10;
      }
    }
    notes.push(note);
  }
  return notes.sort((a, b) => a.step - b.step || a.midi - b.midi);
}


/** Перемещает MIDI-ноту по сетке. Перекрытие другой ноты той же высоты запрещено. */
export function movePianoRollNote(
  value: unknown,
  barsValue: number,
  fromMidiValue: number,
  fromStepValue: number,
  toMidiValue: number,
  toStepValue: number,
): PianoRollNote[] {
  const bars = Number.isFinite(barsValue) ? Math.max(1, Math.min(4, Math.round(barsValue))) : 1;
  const maxSteps = bars * 16;
  const notes = normalizePianoRollNotes(value, bars);
  const index = notes.findIndex((note) => note.midi === Math.round(fromMidiValue) && note.step === Math.round(fromStepValue));
  if (index < 0 || !Number.isFinite(toMidiValue) || !Number.isFinite(toStepValue)) return notes;
  const moving = { ...notes[index] };
  moving.midi = Math.max(24, Math.min(96, Math.round(toMidiValue)));
  moving.step = Math.max(0, Math.min(maxSteps - moving.length, Math.round(toStepValue)));
  const collides = notes.some((note, i) =>
    i !== index && note.midi === moving.midi &&
    moving.step < note.step + note.length &&
    moving.step + moving.length > note.step
  );
  if (collides) return notes;
  notes[index] = moving;
  return notes.sort((a, b) => a.step - b.step || a.midi - b.midi);
}

/** Растягивает или укорачивает ноту, не позволяя ей перекрыть следующую ноту той же высоты. */
export function resizePianoRollNote(
  value: unknown,
  barsValue: number,
  midiValue: number,
  stepValue: number,
  lengthValue: number,
): PianoRollNote[] {
  const bars = Number.isFinite(barsValue) ? Math.max(1, Math.min(4, Math.round(barsValue))) : 1;
  const maxSteps = bars * 16;
  const notes = normalizePianoRollNotes(value, bars);
  const index = notes.findIndex((note) => note.midi === Math.round(midiValue) && note.step === Math.round(stepValue));
  if (index < 0 || !Number.isFinite(lengthValue)) return notes;
  const note = notes[index];
  const next = notes
    .filter((other, i) => i !== index && other.midi === note.midi && other.step > note.step)
    .reduce((nearest, other) => Math.min(nearest, other.step), maxSteps);
  note.length = Math.max(1, Math.min(maxSteps - note.step, next - note.step, Math.round(lengthValue)));
  return notes;
}

/** Привязывает начало MIDI-нот к сетке, сохраняя длительность и избегая новых пересечений. */
export function quantizePianoRollNotes(
  value: unknown,
  barsValue: number,
  gridValue: number,
): PianoRollNote[] {
  const bars = Number.isFinite(barsValue) ? Math.max(1, Math.min(4, Math.round(barsValue))) : 1;
  const maxSteps = bars * 16;
  const grid = Number.isFinite(gridValue) ? Math.max(1, Math.min(16, Math.round(gridValue))) : 1;
  const notes = normalizePianoRollNotes(value, bars);
  const placed: PianoRollNote[] = [];
  for (const note of notes) {
    const snapped = Math.max(0, Math.min(maxSteps - note.length, Math.round(note.step / grid) * grid));
    const candidate = { ...note, step: snapped };
    const collides = placed.some((other) =>
      other.midi === candidate.midi &&
      candidate.step < other.step + other.length &&
      candidate.step + candidate.length > other.step
    );
    // Если квантование вызвало конфликт, оставляем исходную позицию этой ноты.
    placed.push(collides ? { ...note } : candidate);
  }
  return placed.sort((a, b) => a.step - b.step || a.midi - b.midi);
}

/** Возвращает независимую копию выбранной ноты для внутреннего буфера Piano Roll. */
export function copyPianoRollNote(
  value: unknown,
  barsValue: number,
  midiValue: number,
  stepValue: number,
): PianoRollNote | null {
  const note = normalizePianoRollNotes(value, barsValue).find(
    (item) => item.midi === Math.round(midiValue) && item.step === Math.round(stepValue)
  );
  return note ? { ...note } : null;
}

/** Вставляет скопированную ноту в выбранный шаг; конфликт и переполнение не меняют исходный набор. */
export function pastePianoRollNote(
  value: unknown,
  barsValue: number,
  clipboardValue: unknown,
  stepValue: number,
): PianoRollNote[] {
  const bars = Number.isFinite(barsValue) ? Math.max(1, Math.min(4, Math.round(barsValue))) : 1;
  const maxSteps = bars * 16;
  const notes = normalizePianoRollNotes(value, bars);
  if (!clipboardValue || typeof clipboardValue !== 'object' || !Number.isFinite(stepValue) || notes.length >= 128) return notes;
  const raw = clipboardValue as Record<string, unknown>;
  const step = Math.round(stepValue);
  if (step < 0 || step >= maxSteps) return notes;
  const note = normalizePianoRollNotes([{ ...raw, step }], bars)[0];
  if (!note) return notes;
  const collides = notes.some((other) =>
    other.midi === note.midi &&
    note.step < other.step + other.length &&
    note.step + note.length > other.step
  );
  if (collides) return notes;
  return [...notes, note].sort((a, b) => a.step - b.step || a.midi - b.midi);
}

/** Рендерит MIDI-ноты Piano Roll в один или несколько тактов 4/4. */
export function renderPianoRoll(
  sourceNotes: unknown,
  barsValue: number,
  bpmValue: number,
  timbreValue: Timbre = 'piano',
  swingValue = 50,
): Unit {
  const bars = Number.isFinite(barsValue) ? Math.max(1, Math.min(4, Math.round(barsValue))) : 1;
  const bpm = Number.isFinite(bpmValue) ? Math.max(40, Math.min(240, bpmValue)) : 100;
  const timbre: Timbre = timbreValue === 'organ' || timbreValue === 'pad' ? timbreValue : 'piano';
  const swing = Number.isFinite(swingValue) ? Math.max(50, Math.min(66, Math.round(swingValue))) : 50;
  // 50% — ровно; 66% — триольное смещение восьмых на две MIDI-тиковые доли.
  const swingTicks = Math.round((swing - 50) / 8);
  const notes = normalizePianoRollNotes(sourceNotes, bars);
  const score: Score = {
    inst: 'sy',
    beats: 4,
    bars,
    key: { sharps: 0, minor: false, label: 'До мажор' },
    evs: notes.map((note) => {
      const pitch = spellMidi(note.midi, false);
      return {
        t: note.step * 3 + (note.step % 4 === 2 ? swingTicks : 0),
        d: note.length * 3,
        n: [{
          m: note.midi, l: pitch.l, a: pitch.a, o: pitch.o, velocity: note.velocity / 127,
          gainStart: note.gainStart, gainEnd: note.gainEnd,
          pitchStart: note.pitchStart, pitchEnd: note.pitchEnd,
        }],
      };
    }),
  };
  const rendered = renderMusicPcm(score, bpm, timbre);
  const expectedSamples = Math.round(((4 * 60 * bars) / bpm) * RATE);
  return { pcm: fitTo(rendered, expectedSamples), bars, beats: 4 };
}

export const NOTE_NAMES = ['До', 'До#', 'Ре', 'Ре#', 'Ми', 'Фа', 'Фа#', 'Соль', 'Соль#', 'Ля', 'Ля#', 'Си'];

/** Звук по шагам: steps — строка из 16 символов, «x» играет звук. Возвращает один такт 4/4 */
export function renderSound(id: string, midi: number, steps: string, bpm: number): Unit {
  const def = SOUNDS.find((s) => s.id === id) ?? SOUNDS[0];
  const one = def.make(midi);
  const bar = Math.round(((4 * 60) / bpm) * RATE);
  const out = new Float32Array(bar);
  const stepLen = bar / 16;
  for (let s = 0; s < 16; s++) {
    if (steps[s] !== 'x') continue;
    const at = Math.round(s * stepLen);
    for (let i = 0; i < one.length; i++) out[(at + i) % bar] += one[i];
  }
  return { pcm: out, bars: 1, beats: 4 };
}

/** Щелчок метронома для записи: сильная доля выше */
export function clickSound(accent: boolean): Float32Array {
  const n = sec(0.04);
  const o = new Float32Array(n);
  const f = accent ? 1900 : 1250;
  for (let i = 0; i < n; i++) o[i] = Math.sin((2 * Math.PI * f * i) / RATE) * Math.exp(-i / (RATE * 0.008)) * 0.6;
  return o;
}
