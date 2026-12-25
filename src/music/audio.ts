/**
 * Звук упражнения без звуковых файлов: ноты расчитываются в один зацикленный WAV вместе с метрономом.
 * Гитары и бас — модель щипка струны (Karplus–Strong с дробной задержкой), синтезатор — пианино, орган и пэд.
 * Тайминг задаётся позициями отсчётов, а не таймерами, поэтому темп ровный. Тайминг подсветки берётся из тех же позиций.
 */
import { midiFreq, PPQ, type Ev, type InstId, type Score } from './core';
import { onsetsOf } from './engrave';

export const SR = 32000;
export type Timbre = 'piano' | 'organ' | 'pad';
export const TIMBRES: { id: Timbre; name: string }[] = [
  { id: 'piano', name: 'Пианино' },
  { id: 'organ', name: 'Орган' },
  { id: 'pad', name: 'Пэд' },
];

export interface Rendered {
  wav: Uint8Array;
  /** Длина одного прохода упражнения в секундах (файл содержит несколько проходов) */
  loopSec: number;
  /** Момент начала каждой ноты внутри прохода, в секундах, в порядке onsetsOf(score) */
  onsets: number[];
}

type Buf = Float32Array;

/** Быстрая замена tanh (ошибка около 2 %): мягкий ограничитель для телефона, где Math.tanh на миллионах отсчётов дорог */
const softClip = (x: number): number => (x > 3 ? 1 : x < -3 ? -1 : (x * (27 + x * x)) / (27 + 9 * x * x));

function noise(seed: number): () => number {
  let s = seed | 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 2147483648 - 1;
  };
}

// ---------------------------------------------------------------------------------------------------------
// Струна
// ---------------------------------------------------------------------------------------------------------

interface PluckOpts {
  freq: number;
  len: number;
  /** время затухания на 60 дБ, с */
  t60: number;
  /** яркость возбуждения 0…1 */
  bright: number;
  rand: () => number;
}

function pluck(o: PluckOpts): Buf {
  const L = SR / o.freq - 0.5;
  let N = Math.floor(L);
  let d = L - N;
  if (d < 0.1) {
    N -= 1;
    d += 1;
  }
  N = Math.max(2, N);
  const a = (1 - d) / (1 + d);
  const rho = Math.pow(0.001, 1 / (o.t60 * o.freq));
  const ring = new Float32Array(N);
  let y = 0;
  let mean = 0;
  for (let i = 0; i < N; i++) {
    y += o.bright * (o.rand() - y);
    ring[i] = y;
    mean += y;
  }
  mean /= N;
  let peak = 1e-6;
  for (let i = 0; i < N; i++) {
    ring[i] -= mean;
    peak = Math.max(peak, Math.abs(ring[i]));
  }
  for (let i = 0; i < N; i++) ring[i] /= peak;
  const out = new Float32Array(o.len);
  let prev = 0;
  let apX = 0;
  let apY = 0;
  // Обрабатываем кольцо целыми проходами: внутри горячего цикла нет
  // ни деления по модулю, ни проверки перехода индекса через границу.
  for (let base = 0; base < o.len; base += N) {
    const count = Math.min(N, o.len - base);
    let outIndex = base;
    for (let i = 0; i < count; i++, outIndex++) {
      const x = ring[i];
      out[outIndex] = x;
      const avg = rho * 0.5 * (x + prev);
      prev = x;
      const ap = a * (avg - apY) + apX;
      apX = avg;
      apY = ap;
      ring[i] = ap;
    }
  }
  return out;
}

/** Чтение буфера с переменной скоростью: подтяжки и слайды. ratio(t) — отношение высоты к исходной */
function resample(buf: Buf, ratio: (t: number) => number, outLen: number): Buf {
  const out = new Float32Array(outLen);
  let ph = 0;
  for (let i = 0; i < outLen; i++) {
    const k = Math.floor(ph);
    if (k + 1 >= buf.length) break;
    const f = ph - k;
    out[i] = buf[k] * (1 - f) + buf[k + 1] * f;
    ph += ratio(i / SR);
  }
  return out;
}

const onePole = (x: Buf, fc: number): void => {
  const a = 1 - Math.exp((-2 * Math.PI * fc) / SR);
  let y = 0;
  for (let i = 0; i < x.length; i++) {
    y += a * (x[i] - y);
    x[i] = y;
  }
};

// ---------------------------------------------------------------------------------------------------------
// Клавишные
// ---------------------------------------------------------------------------------------------------------

/** Набор синусоид рекуррентной формулой: быстро и без вызова sin на каждый отсчёт */
function partials(len: number, parts: { f: number; a: number; tau: number }[], attack: number): Buf {
  const out = new Float32Array(len);
  for (const p of parts) {
    if (p.f >= SR / 2 - 200) continue;
    const w = (2 * Math.PI * p.f) / SR;
    const c = 2 * Math.cos(w);
    let y1 = Math.sin(-w);
    let y0 = 0;
    let amp = p.a;
    const dec = p.tau > 0 ? Math.exp(-1 / (p.tau * SR)) : 1;
    for (let i = 0; i < len; i++) {
      const y = c * y0 - y1;
      y1 = y0;
      y0 = y;
      const att = i < attack ? i / attack : 1;
      out[i] += y * amp * att;
      amp *= dec;
    }
  }
  return out;
}

function pianoNote(freq: number, len: number, rand: () => number): Buf {
  const tau0 = 2.6 * Math.sqrt(261 / freq);
  const B = 0.0004;
  const parts: { f: number; a: number; tau: number }[] = [];
  for (let k = 1; k <= 8; k++) parts.push({ f: k * freq * Math.sqrt(1 + B * k * k), a: 0.7 / Math.pow(k, 1.15), tau: tau0 / (1 + 0.55 * k) });
  const out = partials(len, parts, Math.round(0.003 * SR));
  // стук молоточка: короткий приглушённый шум
  const nl = Math.min(len, Math.round(0.012 * SR));
  let y = 0;
  for (let i = 0; i < nl; i++) {
    y += 0.3 * (rand() - y);
    out[i] += y * 0.18 * (1 - i / nl);
  }
  return out;
}

function organNote(freq: number, len: number): Buf {
  const mult = [1, 2, 3, 4, 6, 8];
  const amps = [0.55, 0.42, 0.3, 0.22, 0.14, 0.1];
  return partials(len, mult.map((m, i) => ({ f: m * freq, a: amps[i], tau: 0 })), Math.round(0.012 * SR));
}

function padNote(freq: number, len: number): Buf {
  const out = new Float32Array(len);
  const dets = [-0.0035, 0.0035, 0.0];
  const att = Math.round(0.09 * SR);
  for (const dt of dets) {
    const inc = (freq * (1 + dt)) / SR;
    let ph = (dt + 1) * 0.37 % 1;
    for (let i = 0; i < len; i++) {
      out[i] += (2 * ph - 1) * 0.2 * (i < att ? i / att : 1);
      ph += inc;
      if (ph >= 1) ph -= 1;
    }
  }
  onePole(out, Math.min(3200, freq * 5));
  return out;
}

// ---------------------------------------------------------------------------------------------------------
// Рендер упражнения
// ---------------------------------------------------------------------------------------------------------

const MIN_SECONDS = 12;
const MIN_RENDER_BPM = 20;
const MAX_RENDER_BPM = 300;
const MAX_RENDER_BARS = 32;
const MAX_RENDER_SECONDS = 120;

function assertRenderBpm(bpm: number): void {
  if (!Number.isFinite(bpm) || bpm < MIN_RENDER_BPM || bpm > MAX_RENDER_BPM) {
    throw new RangeError('Темп рендера должен быть от ' + MIN_RENDER_BPM + ' до ' + MAX_RENDER_BPM + ' BPM: ' + String(bpm));
  }
}

/** Reject malformed or oversized scores before allocating large PCM buffers. */
function assertRenderInput(score: Score, bpm: number, timbre: Timbre): void {
  assertRenderBpm(bpm);
  if (!score || !['gt', 'eg', 'bs', 'sy'].includes(score.inst) ||
      (score.beats !== 3 && score.beats !== 4) ||
      !Number.isInteger(score.bars) || score.bars < 1 || score.bars > MAX_RENDER_BARS ||
      !Array.isArray(score.evs) || score.evs.length === 0 || score.evs.length > 8192 ||
      !['piano', 'organ', 'pad'].includes(timbre)) {
    throw new TypeError('Некорректная партитура или параметры аудиорендера.');
  }
  const totalTicks = score.beats * PPQ * score.bars;
  const loopSeconds = (score.beats * score.bars * 60) / bpm;
  if (!Number.isFinite(loopSeconds) || loopSeconds > MAX_RENDER_SECONDS) {
    throw new RangeError('Слишком длинный аудиоклип: ' + String(loopSeconds) + ' секунд.');
  }
  let hasAudibleNote = false;
  for (const event of score.evs) {
    if (!event || !Number.isInteger(event.t) || !Number.isInteger(event.d) ||
        event.t < 0 || event.d <= 0 || event.t + event.d > totalTicks ||
        !Array.isArray(event.n) || event.n.length > 16) {
      throw new TypeError('В партитуре обнаружено некорректное событие или длительность.');
    }
    for (const note of event.n) {
      if (!note || !Number.isInteger(note.m) || note.m < 0 || note.m > 127) {
        throw new TypeError('В партитуре обнаружена нота с некорректной высотой MIDI.');
      }
      hasAudibleNote = true;
    }
  }
  if (!hasAudibleNote) throw new TypeError('Партитура не содержит ни одной звучащей ноты.');
}

/** Bounded low-level PCM entry point shared with Studio Piano Roll. It intentionally permits empty/silent MIDI grids. */
function assertMusicPcmInput(score: Score, bpm: number, timbre: Timbre): void {
  assertRenderBpm(bpm);
  if (!score || !['gt', 'eg', 'bs', 'sy'].includes(score.inst) ||
      (score.beats !== 3 && score.beats !== 4) ||
      !Number.isInteger(score.bars) || score.bars < 1 || score.bars > MAX_RENDER_BARS ||
      !Array.isArray(score.evs) || score.evs.length > 8192 ||
      !['piano', 'organ', 'pad'].includes(timbre)) {
    throw new TypeError('Некорректные данные PCM-рендера.');
  }
  const totalTicks = score.beats * PPQ * score.bars;
  const loopSeconds = (score.beats * score.bars * 60) / bpm;
  if (!Number.isFinite(loopSeconds) || loopSeconds > MAX_RENDER_SECONDS) {
    throw new RangeError('Слишком длинный PCM-клип: ' + String(loopSeconds) + ' секунд.');
  }
  for (const event of score.evs) {
    if (!event || !Number.isInteger(event.t) || !Number.isInteger(event.d) ||
        event.t < 0 || event.d <= 0 || event.t + event.d > totalTicks + score.beats * PPQ ||
        !Array.isArray(event.n) || event.n.length > 16) {
      throw new TypeError('Некорректное событие PCM-партитуры.');
    }
    for (const note of event.n) {
      if (!note || !Number.isInteger(note.m) || note.m < 0 || note.m > 127) {
        throw new TypeError('Некорректная высота MIDI в PCM-партитуре.');
      }
    }
  }
}

function timing(score: Score, bpm: number): { spt: number; start: (e: Ev) => number; dur: (e: Ev) => number } {
  const spt = 60 / bpm / PPQ;
  const swing = !!score.swing;
  const start = (e: Ev) => (e.t + (swing && e.d === 6 && e.t % PPQ === 6 ? 2 : 0)) * spt;
  const dur = (e: Ev) => (e.d + (swing && e.d === 6 ? (e.t % PPQ === 0 ? 2 : -2) : 0)) * spt;
  return { spt, start, dur };
}

// ---------------------------------------------------------------------------------------------------------
// Кэш звуков нот. Одна и та же нота в упражнении повторяется много раз, а расчёт струны — самая дорогая часть
// (на телефоне JavaScript заметно медленнее, чем на компьютере), поэтому каждая нота считается один раз.
// Все звуки считаются «с начала», поэтому буфер большей длины годится и для более короткой ноты.
// ---------------------------------------------------------------------------------------------------------

const CACHE_LIMIT = 4_000_000; // отсчётов (≈ 16 МБ)
const cache = new Map<string, Buf>();
let cached = 0;

function cachedNote(key: string, len: number, make: (len: number) => Buf): Buf {
  const need = Math.ceil(len / 8192) * 8192;
  const hit = cache.get(key);
  if (hit && hit.length >= len) return hit;
  if (cached + need > CACHE_LIMIT) {
    cache.clear();
    cached = 0;
  }
  const b = make(need);
  if (hit) cached -= hit.length;
  cache.set(key, b);
  cached += b.length;
  return b;
}

const seedOf = (m: number, k: number) => (m * 2654435761 + k * 40503) | 0;

type StringKind = 0 | 1 | 2; // обычная, мягкая (лига), глушение ладонью

function stringRaw(inst: InstId, m: number, kind: StringKind, len: number): Buf {
  const eg = inst === 'eg';
  const bs = inst === 'bs';
  const t60 = kind === 2 ? 0.16 : bs ? 1.6 : eg ? 2.2 : 2.0;
  const bright = kind === 1 ? 0.22 : eg ? 0.5 : bs ? 0.28 : 0.42;
  return pluck({ freq: midiFreq(m), len, t60, bright, rand: noise(seedOf(m, kind + 1)) });
}

/** Окраска звука инструмента: овердрайв и «колонка» у электрогитары, тёмный тон у баса */
function colour(inst: InstId, b: Buf, m: number, kind: StringKind): void {
  if (inst === 'eg') {
    for (let i = 0; i < b.length; i++) b[i] = softClip(b[i] * 3.2) * 0.5;
    onePole(b, kind === 2 ? 2400 : 3400);
  } else if (inst === 'bs') {
    onePole(b, 700);
    const w = (2 * Math.PI * midiFreq(m)) / SR;
    for (let i = 0; i < b.length; i++) b[i] += Math.sin(w * i) * 0.35 * Math.exp(-i / (SR * 0.9));
  } else onePole(b, 5200);
}

function stringNote(inst: InstId, m: number, kind: StringKind, len: number): Buf {
  return cachedNote(`${inst}${kind}:${m}`, len, (n) => {
    const b = stringRaw(inst, m, kind, n);
    colour(inst, b, m, kind);
    return b;
  });
}

function keyNote(timbre: Timbre, m: number, len: number): Buf {
  return cachedNote(`k${timbre}:${m}`, len, (n) => {
    const f = midiFreq(m);
    return timbre === 'piano' ? pianoNote(f, n, noise(seedOf(m, 9))) : timbre === 'organ' ? organNote(f, n) : padNote(f, n);
  });
}

function notePan(inst: InstId, e: Ev, note: Ev['n'][number], index: number, count: number): number {
  if (inst === 'bs') return 0;
  if (inst !== 'sy' && note.s !== undefined) return Math.max(-0.28, Math.min(0.28, ((note.s / 5) * 2 - 1) * (inst === 'eg' ? 0.28 : 0.2)));
  if (inst === 'sy' && e.hand !== undefined) return e.hand === 0 ? 0.12 : -0.12;
  if (count > 1) return ((index / (count - 1)) * 2 - 1) * 0.16;
  return inst === 'sy' ? Math.max(-0.06, Math.min(0.06, (note.m - 60) / 36 * 0.06)) : 0;
}

function renderMusic(score: Score, bpm: number, timbre: Timbre, loopSamples: number): { L: Buf; R: Buf } {
  const { start, dur } = timing(score, bpm);
  const mixL = new Float32Array(loopSamples);
  const mixR = new Float32Array(loopSamples);
  const inst: InstId = score.inst;
  const hasChords = !!score.shapes || score.evs.some((e) => e.chord && !e.slash);
  /** Equal-power pan: сохраняет субъективную громкость при перемещении ноты по стереополю. */
  const add = (
    b: Buf, at: number, len: number, fadeFrom: number, gain: number, pan: number,
    gainCurve?: (progress: number) => number,
  ) => {
    let idx = at % loopSamples;
    const angle = (Math.max(-1, Math.min(1, pan)) + 1) * Math.PI / 4;
    const left = Math.cos(angle), right = Math.sin(angle);
    const span = Math.max(1, len - fadeFrom);
    if (!gainCurve) {
      // Разделяем удержание и затухание: горячий цикл больше не проверяет
      // границу огибающей на каждом отсчёте. Арифметика образца сохранена.
      let i = 0;
      for (; i < len && i < fadeFrom; i++) {
        const sample = b[i] * gain;
        mixL[idx] += sample * left;
        mixR[idx] += sample * right;
        if (++idx === loopSamples) idx = 0;
      }
      for (; i < len; i++) {
        const sample = b[i] * ((gain * (len - i)) / span);
        mixL[idx] += sample * left;
        mixR[idx] += sample * right;
        if (++idx === loopSamples) idx = 0;
      }
      return;
    }
    for (let i = 0; i < len; i++) {
      const envelope = gainCurve(Math.min(1, i / Math.max(1, fadeFrom)));
      const sample = b[i] * (i < fadeFrom ? gain : (gain * (len - i)) / span) * envelope;
      mixL[idx] += sample * left;
      mixR[idx] += sample * right;
      if (++idx === loopSamples) idx = 0;
    }
  };

  let lastSingle: number | null = null;
  for (const e of score.evs) {
    if (!e.n.length) {
      lastSingle = null;
      continue;
    }
    const t0 = start(e);
    const dsec = dur(e);
    const base = Math.round(t0 * SR);
    // порядок звуков в бое: вниз — от низкой струны, вверх — от высокой
    const notes = [...e.n].sort((a, b) => (e.strum === 'U' ? b.m - a.m : a.m - b.m));
    const stringed = inst !== 'sy';
    notes.forEach((n, k) => {
      const velocity = n.velocity !== undefined && Number.isFinite(n.velocity)
        ? Math.max(0, Math.min(1, n.velocity)) : 1;
      const spread = stringed && (e.n.length > 1 || e.slash) ? k * (e.strum ? 0.009 : 0.005) : 0;
      const at = base + Math.round(spread * SR);
      const sound = dsec - spread;
      if (sound <= 0.01) return;
      if (inst === 'sy') {
        const rel = timbre === 'pad' ? 0.28 : timbre === 'organ' ? 0.06 : 0.16;
        const len = Math.round((sound + rel) * SR);
        const pitchStart = typeof n.pitchStart === 'number' && Number.isFinite(n.pitchStart)
          ? Math.max(-12, Math.min(12, n.pitchStart)) : 0;
        const pitchEnd = typeof n.pitchEnd === 'number' && Number.isFinite(n.pitchEnd)
          ? Math.max(-12, Math.min(12, n.pitchEnd)) : 0;
        let b: Buf;
        if (pitchStart !== 0 || pitchEnd !== 0) {
          // Generate extra source samples for downward bends, then resample the note with a linear pitch envelope.
          const highest = Math.max(pitchStart, pitchEnd);
          // The source must cover the fastest playback ratio (up to 2× at +12 semitones).
          const sourceLength = Math.ceil(len * Math.pow(2, Math.max(0, highest) / 12)) + 8;
          const source = keyNote(timbre, n.m, sourceLength);
          b = resample(source, (t) => {
            const progress = Math.min(1, t / Math.max(0.01, sound));
            const semitones = pitchStart + (pitchEnd - pitchStart) * progress;
            return Math.pow(2, semitones / 12);
          }, len);
        } else {
          b = keyNote(timbre, n.m, len);
        }
        const gain = ((timbre === 'piano' ? 0.5 : timbre === 'organ' ? 0.32 : 0.45) * velocity) / Math.sqrt(Math.max(1, e.n.length)) ** 0.6;
        const gainStart = typeof n.gainStart === 'number' && Number.isFinite(n.gainStart)
          ? Math.max(0, Math.min(100, n.gainStart)) : 100;
        const gainEnd = typeof n.gainEnd === 'number' && Number.isFinite(n.gainEnd)
          ? Math.max(0, Math.min(100, n.gainEnd)) : 100;
        const hasGainEnvelope = typeof n.gainStart === 'number' || typeof n.gainEnd === 'number';
        const gainCurve = hasGainEnvelope
          ? (progress: number) => (gainStart + (gainEnd - gainStart) * progress) / 100
          : undefined;
        // у пианино нота отпускается раньше, чем кончается: пока клавиша нажата, звук затухает сам
        add(b, at, len, Math.round(sound * SR), gain, notePan(inst, e, n, k, notes.length), gainCurve);
        return;
      }
      const eg = inst === 'eg';
      const bs = inst === 'bs';
      const kind: StringKind = e.pm ? 2 : e.tech === 'h' || e.tech === 'p' ? 1 : 0;
      const ringMul = hasChords || e.slash ? 2.4 : 1.0;
      const hold = e.pm ? Math.min(sound, 0.22) : Math.min(sound * ringMul + 0.06, bs ? 1.8 : 2.4);
      const rel = e.pm ? 0.03 : 0.07;
      const len = Math.round((hold + rel) * SR);
      const bend = e.bend ?? 0;
      const slide = e.tech === 's' && lastSingle !== null && e.n.length === 1 ? lastSingle - n.m : 0;
      let b: Buf;
      if (bend || slide) {
        // подтяжка и слайд меняют высоту по ходу звука: считаем отдельно, не из кэша
        const raw = stringRaw(inst, n.m, kind, Math.round(len * 1.3) + 8);
        if (bend) {
          const gl = Math.min(0.35 * sound, 0.35);
          const target = Math.pow(2, bend / 12);
          b = resample(raw, (t) => 1 + (target - 1) * Math.min(1, t / Math.max(0.03, gl)), len);
        } else {
          const r0 = Math.pow(2, slide / 12);
          b = resample(raw, (t) => r0 + (1 - r0) * Math.min(1, t / 0.09), len);
        }
        colour(inst, b, n.m, kind);
      } else b = stringNote(inst, n.m, kind, len);
      const per = Math.sqrt(Math.max(1, e.n.length));
      add(b, at, Math.min(len, b.length), Math.round(hold * SR), ((((kind === 1 ? 0.55 : 0.8) * (eg ? 1.4 : 1)) / per) * velocity), notePan(inst, e, n, k, notes.length));
    });
    lastSingle = e.n.length === 1 ? e.n[0].m : null;
  }
  return { L: mixL, R: mixR };
}

function click(accent: boolean): Buf {
  const len = Math.round(0.035 * SR);
  const f = accent ? 1900 : 1250;
  const out = new Float32Array(len);
  for (let i = 0; i < len; i++) out[i] = Math.sin((2 * Math.PI * f * i) / SR) * Math.exp(-i / (SR * 0.007));
  return out;
}

export function renderPiece(score: Score, bpm: number, metronome: boolean, timbre: Timbre = 'piano'): Rendered {
  assertRenderInput(score, bpm, timbre);
  const { start } = timing(score, bpm);
  const beatSamples = (60 / bpm) * SR;
  const bt = score.beats;
  const loopSamples = Math.round(beatSamples * bt * score.bars);
  const loopSec = loopSamples / SR;
  const music = renderMusic(score, bpm, timbre, loopSamples);
  let peak = 1e-6;
  for (let i = 0; i < loopSamples; i++) peak = Math.max(peak, Math.abs(music.L[i]), Math.abs(music.R[i]));
  const g = 0.8 / Math.max(peak, 0.25);
  for (let i = 0; i < loopSamples; i++) { music.L[i] *= g; music.R[i] *= g; }
  if (metronome) {
    const a = click(true);
    const b = click(false);
    for (let k = 0; k < bt * score.bars; k++) {
      const at = Math.round(k * beatSamples);
      const c = k % bt === 0 ? a : b;
      for (let i = 0; i < c.length; i++) {
        const j = (at + i) % loopSamples;
        music.L[j] += c[i] * 0.34 * Math.SQRT1_2;
        music.R[j] += c[i] * 0.34 * Math.SQRT1_2;
      }
    }
  }
  const reps = Math.max(1, Math.ceil(MIN_SECONDS / loopSec));
  const pcm = new Int16Array(loopSamples * 2 * reps);
  for (let i = 0; i < loopSamples; i++) {
    pcm[i * 2] = Math.round(softClip(music.L[i] * 0.9) * 31128);
    pcm[i * 2 + 1] = Math.round(softClip(music.R[i] * 0.9) * 31128);
  }
  for (let r = 1; r < reps; r++) pcm.copyWithin(r * loopSamples * 2, 0, loopSamples * 2);
  const ons = onsetsOf(score).map((t) => {
    const e = score.evs.find((x) => x.t === t && x.n.length) ?? score.evs.find((x) => x.t === t)!;
    return start(e);
  });
  return { wav: encodeWav(pcm, 2), loopSec, onsets: ons };
}

/**
 * Кэш последнего готового урока. Повторный запуск тех же нот с тем же BPM и тембром
 * использует уже рассчитанный WAV вместо повторного синтеза и сведения на JS-потоке.
 * Хранится только один результат, чтобы память не росла при переборе упражнений.
 */
let lastPieceRender: {
  score: Score;
  bpm: number;
  metronome: boolean;
  timbre: Timbre;
  rendered: Rendered;
} | null = null;

export function renderPieceCached(
  score: Score,
  bpm: number,
  metronome: boolean,
  timbre: Timbre = 'piano',
): Rendered {
  assertRenderInput(score, bpm, timbre);
  const cached = lastPieceRender;
  if (
    cached &&
    cached.score === score &&
    cached.bpm === bpm &&
    cached.metronome === metronome &&
    cached.timbre === timbre
  ) return cached.rendered;

  const rendered = renderPiece(score, bpm, metronome, timbre);
  lastPieceRender = { score, bpm, metronome, timbre, rendered };
  return rendered;
}


/**
 * Один проход упражнения без метронома для студии: звуковые данные в частоте SR (32 кГц), пик 0,8.
 * Хвосты нот, которые заходят за конец такта, переходят в начало: проход можно повторять без щелчка.
 */
export function renderMusicPcm(score: Score, bpm: number, timbre: Timbre = 'piano'): Float32Array {
  assertMusicPcmInput(score, bpm, timbre);
  const loopSamples = Math.round((60 / bpm) * SR * score.beats * score.bars);
  const music = renderMusic(score, bpm, timbre, loopSamples);
  let peak = 1e-6;
  for (let i = 0; i < loopSamples; i++) peak = Math.max(peak, Math.abs(music.L[i]), Math.abs(music.R[i]));
  const g = 0.8 / Math.max(peak, 0.25);
  for (let i = 0; i < loopSamples; i++) music.L[i] *= g;
  return music.L;
}

/** Номер ноты, которая звучит в момент pos (секунды от начала прохода) */
export function onsetIndexAt(onsets: number[], pos: number): number {
  let lo = 0;
  let hi = onsets.length - 1;
  let ans = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (onsets[mid] <= pos + 0.01) {
      ans = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return ans;
}

export function encodeWav(pcm: Int16Array, channels: 1 | 2 = 1): Uint8Array {
  const dataBytes = pcm.length * 2;
  const blockAlign = channels * 2;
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
  dv.setUint16(20, 1, true);
  dv.setUint16(22, channels, true);
  dv.setUint32(24, SR, true);
  dv.setUint32(28, SR * blockAlign, true);
  dv.setUint16(32, blockAlign, true);
  dv.setUint16(34, 16, true);
  ascii(36, 'data');
  dv.setUint32(40, dataBytes, true);
  // все платформы приложения (ARM, x86) хранят числа младшим байтом вперёд, как и требует WAV
  out.set(new Uint8Array(pcm.buffer, pcm.byteOffset, dataBytes), 44);
  return out;
}

/** Сбросить кэш звуков (для проверок скорости) */
export function resetAudioCache(): void {
  cache.clear();
  cached = 0;
}
