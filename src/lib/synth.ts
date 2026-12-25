/**
 * Синтезатор ударных без внешних звуковых файлов.
 *
 * Ритм целиком рассчитывается в один зацикленный WAV-файл с метрономом. Тайминг задаётся
 * позициями отсчётов в файле, а не таймерами JavaScript, поэтому темп ровный даже тогда,
 * когда телефон занят другими задачами. Звуки, которые звучат дольше такта (крэш, открытый
 * хай-хэт), переходят через конец файла в его начало, и петля не имеет щелчка на стыке.
 */
import type { Pattern, RowKey } from '../data/types';

export const SAMPLE_RATE = 32000;
const SR = SAMPLE_RATE;

type Buf = Float32Array;

/** Детерминированный генератор шума, чтобы звук был одинаковым при каждом запуске */
function noiseSource(seed: number): () => number {
  let s = seed | 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 2147483648 - 1;
  };
}

interface Coefs {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

function biquad(type: 'hp' | 'bp', freq: number, q: number): Coefs {
  const w0 = (2 * Math.PI * freq) / SR;
  const cosw = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * q);
  let b0: number;
  let b1: number;
  let b2: number;
  if (type === 'hp') {
    b0 = (1 + cosw) / 2;
    b1 = -(1 + cosw);
    b2 = (1 + cosw) / 2;
  } else {
    b0 = alpha;
    b1 = 0;
    b2 = -alpha;
  }
  const a0 = 1 + alpha;
  return { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: (-2 * cosw) / a0, a2: (1 - alpha) / a0 };
}

function applyFilter(x: Buf, c: Coefs): Buf {
  const y = new Float32Array(x.length);
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const xi = x[i];
    const v = c.b0 * xi + c.b1 * x1 + c.b2 * x2 - c.a1 * y1 - c.a2 * y2;
    y[i] = v;
    x2 = x1;
    x1 = xi;
    y2 = y1;
    y1 = v;
  }
  return y;
}

/** Экспоненциальный спад от gain до 0.001 за dur секунд */
function envelope(t: number, dur: number, gain: number): number {
  return gain * Math.exp((Math.log(0.001 / gain) * t) / dur);
}

interface NoiseOpts {
  type: 'hp' | 'bp';
  freq: number;
  q: number;
  dur: number;
  gain: number;
}

function noiseHit(rand: () => number, o: NoiseOpts): Buf {
  const len = Math.ceil((o.dur + 0.03) * SR);
  const raw = new Float32Array(len);
  for (let i = 0; i < len; i++) raw[i] = rand();
  const f = applyFilter(raw, biquad(o.type, o.freq, o.q));
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    f[i] *= t <= o.dur ? envelope(t, o.dur, o.gain) : 0;
  }
  return f;
}

interface ToneOpts {
  f0: number;
  f1: number;
  dur: number;
  gain: number;
  wave: 'sine' | 'triangle' | 'square';
}

function toneHit(o: ToneOpts): Buf {
  const len = Math.ceil((o.dur + 0.03) * SR);
  const out = new Float32Array(len);
  let phase = 0;
  const sweep = o.dur * 0.6;
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    const f = t < sweep ? o.f0 * Math.pow(o.f1 / o.f0, t / sweep) : o.f1;
    phase += (2 * Math.PI * f) / SR;
    let s: number;
    if (o.wave === 'sine') s = Math.sin(phase);
    else if (o.wave === 'square') s = Math.sin(phase) >= 0 ? 1 : -1;
    else s = (2 / Math.PI) * Math.asin(Math.sin(phase));
    out[i] = s * (t <= o.dur ? envelope(t, o.dur, o.gain) : 0);
  }
  return out;
}

function mixBufs(a: Buf, b: Buf): Buf {
  const out = new Float32Array(Math.max(a.length, b.length));
  out.set(a);
  for (let i = 0; i < b.length; i++) out[i] += b[i];
  return out;
}

type VoiceName = RowKey | 'CLICK' | 'CLICK_ACCENT' | 'HH_OPEN';
let voiceCache: Record<VoiceName, Buf> | null = null;

function voices(): Record<VoiceName, Buf> {
  if (voiceCache) return voiceCache;
  const r = noiseSource(12345);
  voiceCache = {
    BD: toneHit({ f0: 160, f1: 45, dur: 0.32, gain: 1.0, wave: 'sine' }),
    SD: mixBufs(
      noiseHit(r, { type: 'hp', freq: 1800, q: 0.7, dur: 0.17, gain: 0.55 }),
      toneHit({ f0: 220, f1: 160, dur: 0.1, gain: 0.45, wave: 'triangle' }),
    ),
    HH: noiseHit(r, { type: 'hp', freq: 7500, q: 0.7, dur: 0.045, gain: 0.28 }),
    HH_OPEN: noiseHit(r, { type: 'hp', freq: 7000, q: 0.7, dur: 0.32, gain: 0.25 }),
    TM: toneHit({ f0: 230, f1: 140, dur: 0.28, gain: 0.7, wave: 'sine' }),
    FT: toneHit({ f0: 150, f1: 85, dur: 0.38, gain: 0.75, wave: 'sine' }),
    CR: noiseHit(r, { type: 'hp', freq: 4500, q: 0.7, dur: 0.9, gain: 0.3 }),
    RD: mixBufs(
      noiseHit(r, { type: 'bp', freq: 9000, q: 1.2, dur: 0.45, gain: 0.22 }),
      toneHit({ f0: 5200, f1: 5000, dur: 0.2, gain: 0.05, wave: 'sine' }),
    ),
    CLICK: toneHit({ f0: 1400, f1: 1300, dur: 0.03, gain: 0.22, wave: 'square' }),
    CLICK_ACCENT: toneHit({ f0: 2000, f1: 1900, dur: 0.03, gain: 0.22, wave: 'square' }),
  };
  return voiceCache;
}

export interface Rendered {
  /** Готовый WAV-файл (моно, 16 бит) */
  wav: Uint8Array;
  /** Точная длина одного такта в секундах (по числу отсчётов в файле) */
  barSec: number;
  bars: number;
}

/** Минимальная длина петли в секундах. Чем длиннее файл, тем реже стык петли. */
const MIN_SECONDS = 20;

function assertLoopRenderInput(p: Pattern, bpm: number): void {
  if (!Number.isFinite(bpm) || bpm < 20 || bpm > 300) {
    throw new RangeError('Темп барабанного рендера должен быть от 20 до 300 BPM: ' + String(bpm));
  }
  if (!p || !Number.isInteger(p.n) || ![4, 8, 12, 16].includes(p.n) ||
      !p.rows || typeof p.rows !== 'object' || Array.isArray(p.rows)) {
    throw new TypeError('Некорректная сетка или строки барабанного упражнения.');
  }
  const validRows = new Set<RowKey>(['HH', 'RD', 'SD', 'TM', 'FT', 'BD', 'CR']);
  let hasHit = false;
  for (const [key, row] of Object.entries(p.rows)) {
    if (!validRows.has(key as RowKey)) {
      throw new TypeError('Неизвестный инструмент в строке барабанного упражнения: ' + key);
    }
    if (typeof row !== 'string' || row.length !== p.n || !/^[xog-]+$/.test(row)) {
      throw new TypeError('Некорректная строка ' + key + ' барабанного упражнения.');
    }
    if (key !== 'HH' && row.includes('o')) {
      throw new TypeError('Открытый удар допустим только в строке HH: ' + key);
    }
    if (key !== 'SD' && row.includes('g')) {
      throw new TypeError('Призрачный удар допустим только в строке SD: ' + key);
    }
    if (/[xog]/.test(row)) hasHit = true;
  }
  if (!hasHit) throw new TypeError('Барабанное упражнение не содержит ни одного удара.');
}

export function renderLoop(p: Pattern, bpm: number, metronome: boolean): Rendered {
  assertLoopRenderInput(p, bpm);
  const v = voices();
  const barSamples = Math.round(((60 / bpm) * 4) * SR);
  const bars = Math.max(1, Math.ceil(MIN_SECONDS / (barSamples / SR)));
  const total = barSamples * bars;
  const mix = new Float32Array(total);
  const stepSamples = barSamples / p.n;
  const perBeat = p.n / 4;

  const add = (buf: Buf, start: number, gain: number) => {
    for (let i = 0; i < buf.length; i++) mix[(start + i) % total] += buf[i] * gain;
  };

  const keys = Object.keys(p.rows) as RowKey[];
  for (let b = 0; b < bars; b++) {
    for (let s = 0; s < p.n; s++) {
      const start = Math.round(b * barSamples + s * stepSamples);
      for (const k of keys) {
        const c = p.rows[k]?.[s];
        if (!c || c === '-') continue;
        if (k === 'HH') add(c === 'o' ? v.HH_OPEN : v.HH, start, 1);
        else if (k === 'SD') add(v.SD, start, c === 'g' ? 0.28 : 1);
        else add(v[k], start, 1);
      }
      if (metronome && s % perBeat === 0) add(s === 0 ? v.CLICK_ACCENT : v.CLICK, start, 1);
    }
  }

  const pcm = new Int16Array(total);
  for (let i = 0; i < total; i++) pcm[i] = Math.round(Math.tanh(mix[i] * 0.8) * 32767 * 0.95);
  return { wav: encodeWav(pcm), barSec: barSamples / SR, bars };
}

/** Одноэлементный кэш готовой петли барабанов для повторного старта без повторного синтеза. */
let lastLoopRender: {
  pattern: Pattern;
  bpm: number;
  metronome: boolean;
  rendered: Rendered;
} | null = null;

export function renderLoopCached(p: Pattern, bpm: number, metronome: boolean): Rendered {
  assertLoopRenderInput(p, bpm);
  const cached = lastLoopRender;
  if (cached && cached.pattern === p && cached.bpm === bpm && cached.metronome === metronome) {
    return cached.rendered;
  }
  const rendered = renderLoop(p, bpm, metronome);
  lastLoopRender = { pattern: p, bpm, metronome, rendered };
  return rendered;
}

function encodeWav(pcm: Int16Array): Uint8Array {
  const dataBytes = pcm.length * 2;
  const out = new Uint8Array(44 + dataBytes);
  const dv = new DataView(out.buffer);
  const ascii = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) dv.setUint8(offset + i, s.charCodeAt(i));
  };
  ascii(0, 'RIFF');
  dv.setUint32(4, 36 + dataBytes, true);
  ascii(8, 'WAVE');
  ascii(12, 'fmt ');
  dv.setUint32(16, 16, true);
  dv.setUint16(20, 1, true); // PCM
  dv.setUint16(22, 1, true); // моно
  dv.setUint32(24, SR, true);
  dv.setUint32(28, SR * 2, true);
  dv.setUint16(32, 2, true);
  dv.setUint16(34, 16, true);
  ascii(36, 'data');
  dv.setUint32(40, dataBytes, true);
  for (let i = 0; i < pcm.length; i++) dv.setInt16(44 + i * 2, pcm[i], true);
  return out;
}

/**
 * Один такт 4/4 для студии: только удары (без метронома) в частоте SAMPLE_RATE. Хвосты крэша и открытого хэта
 * переходят в начало такта, поэтому такт можно повторять без щелчка.
 */
export function renderPatternPcm(p: Pick<Pattern, 'n' | 'rows'>, bpm: number): Float32Array {
  const v = voices();
  const total = Math.round(((60 / bpm) * 4) * SR);
  const mix = new Float32Array(total);
  const stepSamples = total / p.n;
  const keys = Object.keys(p.rows) as RowKey[];
  for (let s = 0; s < p.n; s++) {
    const start = Math.round(s * stepSamples);
    for (const k of keys) {
      const c = p.rows[k]?.[s];
      if (!c || c === '-') continue;
      const buf = k === 'HH' ? (c === 'o' ? v.HH_OPEN : v.HH) : v[k];
      const gain = k === 'SD' && c === 'g' ? 0.28 : 1;
      for (let i = 0; i < buf.length; i++) mix[(start + i) % total] += buf[i] * gain;
    }
  }
  for (let i = 0; i < total; i++) mix[i] = Math.tanh(mix[i] * 0.8) * 0.95;
  return mix;
}
