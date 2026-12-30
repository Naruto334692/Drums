/**
 * Обработка звука для студии: микс дорожек и мастеринг. Только чистые функции над Float32Array, без браузера,
 * поэтому те же функции проверяются в Node (scripts/studio-check.ts) и работают в странице студии.
 *
 * Громкость считается по ITU-R BS.1770-4 (LUFS): K-фильтр, блоки по 400 мс с шагом 100 мс, абсолютный порог
 * −70 LUFS и относительный −10 LU. Пик измеряется с четырёхкратной передискретизацией (истинный пик, dBTP).
 */

export const RATE = 44100;


/** Параметры обработки отдельной дорожки. Диапазоны совпадают с контролами интерфейса. */
export interface TrackFxSettings {
  low: number;
  mid: number;
  high: number;
  comp: number;
  delayMix: number;
  delayTimeMs: number;
  delayFeedback: number;
  reverb: number;
  /** 5-полосный параметрический EQ: 80 Гц, 250 Гц, 1 кГц, 4 кГц, 12 кГц */
  eq5b1: number;
  eq5b2: number;
  eq5b3: number;
  eq5b4: number;
  eq5b5: number;
  /** Шумовой гейт: порог в дБ, −80 = выкл */
  gateThreshold: number;
  /** Хорус: глубина 0–100, 0 = выкл */
  chorusDepth: number;
  /** Дисторшн: насыщение 0–100, 0 = выкл */
  drive: number;
  /** Флэнджер: глубина 0–100, 0 = выкл */
  flangerDepth: number;
  /** Транспозиция в полутонах: −12…+12, 0 = без изменений */
  pitchSemitones: number;
}

export const DEFAULT_TRACK_FX: Readonly<TrackFxSettings> = Object.freeze({
  low: 0, mid: 0, high: 0, comp: 0,
  delayMix: 0, delayTimeMs: 260, delayFeedback: 30, reverb: 0,
  eq5b1: 0, eq5b2: 0, eq5b3: 0, eq5b4: 0, eq5b5: 0,
  gateThreshold: -80,
  chorusDepth: 0,
  drive: 0,
  flangerDepth: 0,
  pitchSemitones: 0,
});

/** Нормализует пользовательские/загруженные настройки, не пропуская NaN и значения вне диапазона. */
export function normalizeTrackFx(input?: Partial<TrackFxSettings> | null): TrackFxSettings {
  const value = (key: keyof TrackFxSettings, min: number, max: number): number => {
    const raw = input?.[key];
    const n = typeof raw === 'number' && Number.isFinite(raw) ? raw : DEFAULT_TRACK_FX[key];
    return Math.max(min, Math.min(max, n));
  };
  return {
    low: value('low', -12, 12),
    mid: value('mid', -12, 12),
    high: value('high', -12, 12),
    comp: value('comp', 0, 100),
    delayMix: value('delayMix', 0, 100),
    delayTimeMs: value('delayTimeMs', 40, 700),
    delayFeedback: value('delayFeedback', 0, 80),
    reverb: value('reverb', 0, 100),
    eq5b1: value('eq5b1', -15, 15),
    eq5b2: value('eq5b2', -15, 15),
    eq5b3: value('eq5b3', -15, 15),
    eq5b4: value('eq5b4', -15, 15),
    eq5b5: value('eq5b5', -15, 15),
    gateThreshold: value('gateThreshold', -80, -10),
    chorusDepth: value('chorusDepth', 0, 100),
    drive: value('drive', 0, 100),
    flangerDepth: value('flangerDepth', 0, 100),
    pitchSemitones: value('pitchSemitones', -12, 12),
  };
}

/** Независимая копия цепочки эффектов — безопасна для пресетов и истории. */
export function copyTrackFx(input?: Partial<TrackFxSettings> | null): TrackFxSettings {
  return normalizeTrackFx(input);
}

// ------------------------------------------------------------------------------------------------ фильтры

export interface Bq {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

const norm = (b0: number, b1: number, b2: number, a0: number, a1: number, a2: number): Bq => ({
  b0: b0 / a0,
  b1: b1 / a0,
  b2: b2 / a0,
  a1: a1 / a0,
  a2: a2 / a0,
});

export function highpass(f: number, q = Math.SQRT1_2, fs = RATE): Bq {
  const w = (2 * Math.PI * f) / fs;
  const c = Math.cos(w);
  const al = Math.sin(w) / (2 * q);
  return norm((1 + c) / 2, -(1 + c), (1 + c) / 2, 1 + al, -2 * c, 1 - al);
}

export function lowpass(f: number, q = Math.SQRT1_2, fs = RATE): Bq {
  const w = (2 * Math.PI * f) / fs;
  const c = Math.cos(w);
  const al = Math.sin(w) / (2 * q);
  return norm((1 - c) / 2, 1 - c, (1 - c) / 2, 1 + al, -2 * c, 1 - al);
}

/** Полосовой фильтр с единичным усилением в центре */
export function bandpass(f: number, q = 1, fs = RATE): Bq {
  const w = (2 * Math.PI * f) / fs;
  const c = Math.cos(w);
  const al = Math.sin(w) / (2 * q);
  return norm(al, 0, -al, 1 + al, -2 * c, 1 - al);
}

export function lowShelf(f: number, gDb: number, q = Math.SQRT1_2, fs = RATE): Bq {
  const A = Math.pow(10, gDb / 40);
  const w = (2 * Math.PI * f) / fs;
  const c = Math.cos(w);
  const t = 2 * Math.sqrt(A) * (Math.sin(w) / (2 * q));
  return norm(
    A * (A + 1 - (A - 1) * c + t),
    2 * A * (A - 1 - (A + 1) * c),
    A * (A + 1 - (A - 1) * c - t),
    A + 1 + (A - 1) * c + t,
    -2 * (A - 1 + (A + 1) * c),
    A + 1 + (A - 1) * c - t,
  );
}

export function highShelf(f: number, gDb: number, q = Math.SQRT1_2, fs = RATE): Bq {
  const A = Math.pow(10, gDb / 40);
  const w = (2 * Math.PI * f) / fs;
  const c = Math.cos(w);
  const t = 2 * Math.sqrt(A) * (Math.sin(w) / (2 * q));
  return norm(
    A * (A + 1 + (A - 1) * c + t),
    -2 * A * (A - 1 + (A + 1) * c),
    A * (A + 1 + (A - 1) * c - t),
    A + 1 - (A - 1) * c + t,
    2 * (A - 1 - (A + 1) * c),
    A + 1 - (A - 1) * c - t,
  );
}

export function peaking(f: number, gDb: number, q = 0.8, fs = RATE): Bq {
  const A = Math.pow(10, gDb / 40);
  const w = (2 * Math.PI * f) / fs;
  const c = Math.cos(w);
  const al = Math.sin(w) / (2 * q);
  return norm(1 + al * A, -2 * c, 1 - al * A, 1 + al / A, -2 * c, 1 - al / A);
}

/** Фильтр «на месте», транспонированная форма 2, состояние в двойной точности */
export function filterInPlace(x: Float32Array, c: Bq): void {
  let z1 = 0;
  let z2 = 0;
  const { b0, b1, b2, a1, a2 } = c;
  for (let i = 0; i < x.length; i++) {
    const v = x[i];
    const y = b0 * v + z1;
    z1 = b1 * v - a1 * y + z2;
    z2 = b2 * v - a2 * y;
    x[i] = y;
  }
}

/** Трёхполосный эквалайзер отдельной дорожки. Изменяет переданные PCM-буферы на месте. */

/** Мягкий компрессор отдельной дорожки. amount 0 отключает обработку, 1..100 задаёт силу. */
export function applyTrackCompressor(
  L: Float32Array,
  R: Float32Array | null,
  amount: number,
  fs = RATE,
): number {
  const a = Math.max(0, Math.min(100, amount)) / 100;
  if (a <= 0 || L.length === 0) return 0;
  const right = R && R.length === L.length ? R : Float32Array.from(L);
  const threshold = -30 + a * 18;
  const ratio = 1 + a * 5;
  return compress(L, right, {
    thr: threshold,
    ratio,
    knee: 6,
    attackMs: 12,
    releaseMs: 120,
  }, fs);
}

/** Компрессор с автоматизацией силы сжатия. Огибающая атаки/восстановления непрерывна. */
export function applyTrackCompressorAutomation(
  L: Float32Array, R: Float32Array | null, points: AutomationPoint[],
  fallbackAmount: number, offsetSec = 0, fs = RATE,
): number {
  const n = L.length;
  if (n === 0) return 0;
  const right = R && R.length === n ? R : Float32Array.from(L);
  const hop = 16, nh = Math.ceil(n / hop);
  const gain = new Float32Array(nh + 1);
  const attack = Math.exp(-hop / ((fs * 12) / 1000));
  const release = Math.exp(-hop / ((fs * 120) / 1000));
  let current = 0, maxReduction = 0;
  for (let h = 0; h < nh; h++) {
    const start = h * hop, end = Math.min(n, start + hop);
    const at = offsetSec + ((start + end) * 0.5) / fs;
    const amount = Math.max(0, Math.min(100, evaluateAutomation(points, at, fallbackAmount))) / 100;
    const threshold = -30 + amount * 18, ratio = 1 + amount * 5, slope = 1 / ratio - 1;
    let peak = 0;
    for (let i = start; i < end; i++) peak = Math.max(peak, Math.abs(L[i]), Math.abs(right[i]));
    const over = (peak > 1e-9 ? 20 * Math.log10(peak) : -180) - threshold;
    let reduction = 0;
    if (2 * over < -6) reduction = 0;
    else if (2 * Math.abs(over) <= 6) reduction = (slope * Math.pow(over + 3, 2)) / 12;
    else reduction = slope * over;
    current = reduction < current
      ? attack * current + (1 - attack) * reduction
      : release * current + (1 - release) * reduction;
    if (current < maxReduction) maxReduction = current;
    gain[h] = Math.pow(10, current / 20);
  }
  gain[nh] = gain[nh - 1] ?? 1;
  for (let i = 0; i < n; i++) {
    const position = i / hop, h = Math.floor(position), fraction = position - h;
    const factor = gain[h] * (1 - fraction) + gain[h + 1] * fraction;
    L[i] *= factor;
    if (R && R.length === n) R[i] *= factor;
  }
  return maxReduction;
}

export function applyTrackEq(
  L: Float32Array,
  R: Float32Array | null,
  settings: { low?: number; mid?: number; high?: number },
  fs = RATE,
): void {
  const low = Math.max(-12, Math.min(12, settings.low ?? 0));
  const mid = Math.max(-12, Math.min(12, settings.mid ?? 0));
  const high = Math.max(-12, Math.min(12, settings.high ?? 0));
  if (low === 0 && mid === 0 && high === 0) return;
  const channels = R ? [L, R] : [L];
  for (const channel of channels) {
    if (low !== 0) filterInPlace(channel, lowShelf(120, low, Math.SQRT1_2, fs));
    if (mid !== 0) filterInPlace(channel, peaking(1000, mid, 0.8, fs));
    if (high !== 0 && fs > 16000) filterInPlace(channel, highShelf(Math.min(8000, fs * 0.4), high, Math.SQRT1_2, fs));
  }
}

/** EQ с автоматизацией. Коэффициенты обновляются блоками по 128 отсчётов;
 * состояние фильтра сохраняется между блоками, чтобы не обрывать его импульсный отклик. */
export function applyTrackEqAutomation(
  L: Float32Array, R: Float32Array | null,
  settings: { low?: number; mid?: number; high?: number },
  automation: { low?: AutomationPoint[]; mid?: AutomationPoint[]; high?: AutomationPoint[] },
  offsetSec = 0, fs = RATE,
): void {
  const bands = [
    { id: 'low' as const, make: (v: number) => lowShelf(120, v, Math.SQRT1_2, fs) },
    { id: 'mid' as const, make: (v: number) => peaking(1000, v, 0.8, fs) },
    { id: 'high' as const, make: (v: number) => highShelf(Math.min(8000, fs * 0.4), v, Math.SQRT1_2, fs) },
  ];
  const channels = R ? [L, R] : [L];
  for (const band of bands) {
    if (band.id === 'high' && fs <= 16000) continue;
    const points = automation[band.id] || [];
    const fallback = Math.max(-12, Math.min(12, settings[band.id] ?? 0));
    if (!points.length && fallback === 0) continue;
    for (const channel of channels) {
      if (!points.length) { filterInPlace(channel, band.make(fallback)); continue; }
      let z1 = 0, z2 = 0;
      const blockSize = 128;
      for (let start = 0; start < channel.length; start += blockSize) {
        const end = Math.min(channel.length, start + blockSize);
        const controlTime = offsetSec + ((start + end) * 0.5) / fs;
        const gain = Math.max(-12, Math.min(12, evaluateAutomation(points, controlTime, fallback)));
        const c = band.make(gain);
        const { b0, b1, b2, a1, a2 } = c;
        for (let i = start; i < end; i++) {
          const input = channel[i], output = b0 * input + z1;
          z1 = b1 * input - a1 * output + z2;
          z2 = b2 * input - a2 * output;
          channel[i] = output;
        }
      }
    }
  }
}


/** Результат стерео-эффекта: PCM с физически отрендеренным хвостом. */
export interface StereoEffectResult {
  L: Float32Array;
  R: Float32Array | null;
  tailSamples: number;
}

/** Стерео ping-pong delay. mix 0..100 %, time 40..700 мс, feedback 0..80 %. */
export function applyTrackDelay(
  L: Float32Array, R: Float32Array | null, mix: number,
  timeMs = 260, feedback = 30, fs = RATE, maxOutputSamples = Number.MAX_SAFE_INTEGER,
): StereoEffectResult {
  const amount = Math.max(0, Math.min(100, mix)) / 100;
  if (amount <= 0 || L.length === 0) return { L, R, tailSamples: 0 };
  const stereo = !!R && R.length === L.length;
  const delaySamples = Math.max(1, Math.round((Math.max(40, Math.min(700, timeMs)) * fs) / 1000));
  const fb = Math.max(0, Math.min(80, feedback)) / 100;
  const echoes = fb > 0.001 ? Math.min(12, Math.ceil(Math.log(0.001) / Math.log(fb))) : 1;
  const tailSamples = Math.max(0, Math.min(Math.round(fs * 8), delaySamples * echoes, maxOutputSamples - L.length));
  if (tailSamples <= 0) return { L, R, tailSamples: 0 };
  const outLength = L.length + tailSamples;
  const outL = new Float32Array(outLength), outR = stereo ? new Float32Array(outLength) : null;
  const ringL = new Float32Array(delaySamples), ringR = stereo ? new Float32Array(delaySamples) : null;
  for (let i = 0; i < outLength; i++) {
    const inputL = i < L.length ? L[i] : 0;
    const inputR = stereo && i < R!.length ? R![i] : 0;
    const delayedL = ringL[i % delaySamples], delayedR = ringR ? ringR[i % delaySamples] : 0;
    ringL[i % delaySamples] = inputL + (stereo ? delayedR : delayedL) * fb;
    if (ringR) ringR[i % delaySamples] = inputR + delayedL * fb;
    outL[i] = inputL + delayedL * amount;
    if (outR) outR[i] = inputR + delayedR * amount;
  }
  return { L: outL, R: outR, tailSamples };
}

/** Schroeder-style reverb: четыре параллельные comb-линии и до 2,5 с затухающего хвоста. */
export function applyTrackReverb(
  L: Float32Array, R: Float32Array | null, amount: number,
  fs = RATE, maxOutputSamples = Number.MAX_SAFE_INTEGER,
): StereoEffectResult {
  const wet = Math.max(0, Math.min(100, amount)) / 100;
  if (wet <= 0 || L.length === 0) return { L, R, tailSamples: 0 };
  const stereo = !!R && R.length === L.length;
  const tailSamples = Math.max(0, Math.min(Math.round(fs * 2.5), maxOutputSamples - L.length));
  if (tailSamples <= 0) return { L, R, tailSamples: 0 };
  const outLength = L.length + tailSamples;
  const outL = new Float32Array(outLength), outR = stereo ? new Float32Array(outLength) : null;
  const makeLines = (times: number[]) => times.map((ms, i) => ({
    data: new Float32Array(Math.max(1, Math.round(ms * fs / 1000))),
    pos: 0, feedback: [0.73, 0.70, 0.68, 0.66][i],
  }));
  const linesL = makeLines([29.7, 37.1, 41.1, 43.7]);
  const linesR = stereo ? makeLines([31.1, 38.3, 42.7, 45.1]) : null;
  const render = (input: Float32Array, output: Float32Array, lines: ReturnType<typeof makeLines>) => {
    for (let i = 0; i < outLength; i++) {
      const dry = i < input.length ? input[i] : 0;
      let sum = 0;
      for (const line of lines) {
        const delayed = line.data[line.pos];
        line.data[line.pos] = dry + delayed * line.feedback;
        line.pos = (line.pos + 1) % line.data.length;
        sum += delayed;
      }
      output[i] = dry + sum * 0.175 * wet;
    }
  };
  render(L, outL, linesL);
  if (outR && R && linesR) render(R, outR, linesR);
  return { L: outL, R: outR, tailSamples };
}

// ------------------------------------------------------------------------------------------------ измерения

/** Преобразует линейный пик в ширину индикатора: 0…100% для диапазона −60…0 dBFS. */
export function meterPercent(peak: number): number {
  if (!Number.isFinite(peak) || peak <= 0) return 0;
  const db = 20 * Math.log10(peak);
  return Math.max(0, Math.min(100, ((db + 60) / 60) * 100));
}

export const toDb = (lin: number): number => (lin > 1e-12 ? 20 * Math.log10(lin) : -Infinity);
export const fromDb = (db: number): number => Math.pow(10, db / 20);

/**
 * K-фильтр из BS.1770: полка +4 дБ от 1,7 кГц и фильтр высоких частот 38 Гц. Коэффициенты считаются для любой частоты
 * дискретизации по той же формуле, что даёт опубликованные в стандарте числа для 48 кГц.
 */
function kFilters(fs: number): [Bq, Bq] {
  const Q = 0.7071752369554196;
  const K = Math.tan((Math.PI * 1681.974450955533) / fs);
  const Vh = Math.pow(10, 3.999843853973347 / 20);
  const Vb = Math.pow(Vh, 0.499666774155);
  const a0 = 1 + K / Q + K * K;
  const shelf: Bq = {
    b0: (Vh + (Vb * K) / Q + K * K) / a0,
    b1: (2 * (K * K - Vh)) / a0,
    b2: (Vh - (Vb * K) / Q + K * K) / a0,
    a1: (2 * (K * K - 1)) / a0,
    a2: (1 - K / Q + K * K) / a0,
  };
  const Kh = Math.tan((Math.PI * 38.13547087602444) / fs);
  const Qh = 0.5003270373238773;
  const d = 1 + Kh / Qh + Kh * Kh;
  const hp: Bq = { b0: 1, b1: -2, b2: 1, a1: (2 * (Kh * Kh - 1)) / d, a2: (1 - Kh / Qh + Kh * Kh) / d };
  return [shelf, hp];
}

/** Энергия каждых 100 мс после K-фильтра, сумма по каналам (средний квадрат) */
function subBlockEnergy(chs: Float32Array[], fs: number): Float64Array {
  const sub = Math.round(fs / 10);
  const n = chs[0].length;
  const cnt = Math.floor(n / sub);
  const e = new Float64Array(cnt);
  const [s, h] = kFilters(fs);
  for (const x of chs) {
    let s1 = 0;
    let s2 = 0;
    let h1 = 0;
    let h2 = 0;
    for (let j = 0; j < cnt; j++) {
      let acc = 0;
      const end = (j + 1) * sub;
      for (let i = j * sub; i < end; i++) {
        const v = x[i];
        const y = s.b0 * v + s1;
        s1 = s.b1 * v - s.a1 * y + s2;
        s2 = s.b2 * v - s.a2 * y;
        const z = h.b0 * y + h1;
        h1 = h.b1 * y - h.a1 * z + h2;
        h2 = h.b2 * y - h.a2 * z;
        acc += z * z;
      }
      e[j] += acc / sub;
    }
  }
  return e;
}

/** Интегральная громкость, LUFS; −Infinity, если звука нет (или он тише порога −70 LUFS) */
export function loudness(chs: Float32Array[], fs = RATE): number {
  const e = subBlockEnergy(chs, fs);
  if (e.length === 0) return -Infinity;
  const blocks: number[] = [];
  if (e.length < 4) blocks.push(e.reduce((a, b) => a + b, 0) / e.length);
  else for (let j = 0; j + 4 <= e.length; j++) blocks.push((e[j] + e[j + 1] + e[j + 2] + e[j + 3]) / 4);
  const lk = (en: number) => -0.691 + 10 * Math.log10(en);
  const abs = blocks.filter((b) => b > 0 && lk(b) > -70);
  if (!abs.length) return -Infinity;
  const mean1 = abs.reduce((a, b) => a + b, 0) / abs.length;
  const thr = lk(mean1) - 10;
  const rel = abs.filter((b) => lk(b) > thr);
  if (!rel.length) return -Infinity;
  return lk(rel.reduce((a, b) => a + b, 0) / rel.length);
}

/** Пик по отсчётам (линейный) */
export function samplePeak(chs: Float32Array[]): number {
  let p = 0;
  for (const x of chs) for (let i = 0; i < x.length; i++) p = Math.max(p, Math.abs(x[i]));
  return p;
}

const TP_TAPS = 8;
const TP_COEF: Float64Array[] = [0.25, 0.5, 0.75].map((f) => {
  const c = new Float64Array(TP_TAPS);
  let sum = 0;
  for (let k = -3; k <= 4; k++) {
    const d = k - f;
    const sinc = Math.sin(Math.PI * d) / (Math.PI * d);
    const win = 0.5 + 0.5 * Math.cos((Math.PI * d) / 4);
    const coefficient = sinc * win;
    c[k + 3] = coefficient;
    sum += coefficient;
  }
  // Нормировка гарантирует единичное усиление на постоянном сигнале (DC),
  // чтобы true-peak не завышал уровень из-за усечения конечного sinc-ядра.
  if (Math.abs(sum) > 1e-12) {
    for (let i = 0; i < TP_TAPS; i++) c[i] /= sum;
  }
  return c;
});

/** Истинный пик (линейный): отсчёты и три точки между ними (передискретизация ×4) */
export function truePeak(chs: Float32Array[]): number {
  const sp = samplePeak(chs);
  if (sp === 0) return 0;
  let tp = sp;
  const gate = sp * 0.5;
  for (const x of chs) {
    const n = x.length;
    for (let i = 0; i < n - 1; i++) {
      // между двумя тихими отсчётами выброса не бывает: считаем только там, где рядом есть громкие
      if (Math.abs(x[i]) < gate && Math.abs(x[i + 1]) < gate) continue;
      const interior = i >= 3 && i + 4 < n;
      for (let p = 0; p < 3; p++) {
        const c = TP_COEF[p];
        let acc = 0;
        if (interior) {
          // На основной части сигнала — быстрый путь без проверки границ для каждого tap.
          for (let k = -3; k <= 4; k++) acc += x[i + k] * c[k + 3];
        } else {
          // На краях продолжаем сигнал крайним отсчётом, а не неявной тишиной.
          // Это предотвращает искусственный импульс для постоянного уровня у начала/конца файла.
          for (let k = -3; k <= 4; k++) {
            const j = Math.max(0, Math.min(n - 1, i + k));
            acc += x[j] * c[k + 3];
          }
        }
        const a = Math.abs(acc);
        if (a > tp) tp = a;
      }
    }
  }
  return tp;
}

export interface Stats {
  /** Интегральная громкость, LUFS (−Infinity для тишины) */
  lufs: number;
  /** Истинный пик, dBTP */
  peak: number;
  /** Разница между пиком и громкостью (PLR), дБ: чем меньше, тем плотнее звук */
  plr: number;
}

export function measure(chs: Float32Array[], fs = RATE): Stats {
  const lufs = loudness(chs, fs);
  const peak = toDb(truePeak(chs));
  return { lufs, peak, plr: Number.isFinite(lufs) && Number.isFinite(peak) ? peak - lufs : NaN };
}

// ------------------------------------------------------------------------------------------------ динамика

/** Компрессор со связанными каналами и мягким коленом; считает усиление раз в 16 отсчётов. Возвращает макс. сжатие, дБ */
export function compress(
  L: Float32Array,
  R: Float32Array,
  o: { thr: number; ratio: number; knee: number; attackMs: number; releaseMs: number },
  fs = RATE,
): number {
  const hop = 16;
  const n = L.length;
  const nh = Math.ceil(n / hop);
  const g = new Float32Array(nh + 1);
  const ca = Math.exp(-hop / ((fs * o.attackMs) / 1000));
  const cr = Math.exp(-hop / ((fs * o.releaseMs) / 1000));
  const slope = 1 / o.ratio - 1;
  let cur = 0;
  let maxGr = 0;
  for (let h = 0; h < nh; h++) {
    let pk = 0;
    const end = Math.min(n, (h + 1) * hop);
    for (let i = h * hop; i < end; i++) {
      const a = Math.abs(L[i]);
      const b = Math.abs(R[i]);
      if (a > pk) pk = a;
      if (b > pk) pk = b;
    }
    const over = (pk > 1e-9 ? 20 * Math.log10(pk) : -180) - o.thr;
    let gr: number;
    if (2 * over < -o.knee) gr = 0;
    else if (2 * Math.abs(over) <= o.knee) gr = (slope * Math.pow(over + o.knee / 2, 2)) / (2 * o.knee);
    else gr = slope * over;
    cur = gr < cur ? ca * cur + (1 - ca) * gr : cr * cur + (1 - cr) * gr;
    if (cur < maxGr) maxGr = cur;
    g[h] = Math.pow(10, cur / 20);
  }
  g[nh] = g[nh - 1] ?? 1;
  for (let i = 0; i < n; i++) {
    const t = i / hop;
    const h = Math.floor(t);
    const f = t - h;
    const k = g[h] * (1 - f) + g[h + 1] * f;
    L[i] *= k;
    R[i] *= k;
  }
  return maxGr;
}

/**
 * Лимитер с упреждением 5 мс: усиление заранее опускается так, что ни один отсчёт не превысит потолок.
 * Каждый отсчёт получает усиление не больше требуемого им: скользящий минимум по окну в N отсчётов, затем
 * среднее по N отсчётам (плавный спуск), затем медленный возврат (60 мс). Возвращает максимальное сжатие, дБ.
 */
export function limit(L: Float32Array, R: Float32Array, ceiling: number, fs = RATE): number {
  const n = L.length;
  if (n === 0) return 0;
  const N = Math.max(8, Math.round(0.005 * fs));
  const req = new Float32Array(n);
  let any = false;
  for (let i = 0; i < n; i++) {
    const p = Math.max(Math.abs(L[i]), Math.abs(R[i]));
    if (p > ceiling) {
      req[i] = ceiling / p;
      any = true;
    } else req[i] = 1;
  }
  if (!any) return 0;
  // скользящий минимум m[j] = min(req[j … j+N−1])
  const m = new Float32Array(n);
  const cap = N + 2;
  const dq = new Int32Array(cap);
  let head = 0;
  let size = 0;
  for (let i = 0; i < n + N - 1; i++) {
    if (i < n) {
      while (size > 0 && req[dq[(head + size - 1) % cap]] >= req[i]) size--;
      dq[(head + size) % cap] = i;
      size++;
    }
    const j = i - N + 1;
    if (j >= 0) {
      while (size > 0 && dq[head] < j) {
        head = (head + 1) % cap;
        size--;
      }
      if (j < n) m[j] = req[dq[head]];
    }
  }
  // сглаживание: G[t] = среднее m[t−N+1 … t]; до начала берётся m[0]
  const G = req; // req больше не нужен
  let sum = 0;
  const m0 = m[0];
  for (let j = -N + 1; j <= 0; j++) sum += j < 0 ? m0 : m[0];
  // sum — сумма окна для t = 0 (N значений)
  for (let t = 0; t < n; t++) {
    if (t > 0) sum += m[t] - (t - N >= 0 ? m[t - N] : m0);
    G[t] = sum / N;
  }
  const rc = Math.exp(-1 / (fs * 0.06));
  let prev = 1;
  let minG = 1;
  for (let t = 0; t < n; t++) {
    const gt = G[t];
    prev = gt < prev ? gt : prev + (gt - prev) * (1 - rc);
    G[t] = prev;
    if (prev < minG) minG = prev;
    L[t] *= prev;
    R[t] *= prev;
  }
  return -toDb(minG);
}

// ------------------------------------------------------------------------------------------------ мастеринг

export interface MasterSettings {
  /** Целевая громкость, LUFS */
  lufs: number;
  /** Потолок истинного пика, dBTP */
  ceiling: number;
  /** Срез низких частот (убирает гул и «бубнёж»), Гц; 0 — выключен */
  hp: number;
  /** Тембр, дБ: низ (полка 100 Гц), середина (колокол 2,5 кГц), верх (полка 8 кГц) */
  low: number;
  mid: number;
  high: number;
  /** Сжатие 0…100 % */
  comp: number;
  /** Ширина стерео, % (100 — как есть, 0 — моно) */
  width: number;
  /** Мягкое адаптивное шумоподавление пауз, 0…100 %; 0 — выключено */
  noiseGate: number;
}

export const DEFAULT_MASTER_SETTINGS: Readonly<MasterSettings> = Object.freeze({
  lufs: -14,
  ceiling: -1,
  hp: 30,
  low: 0,
  mid: 0,
  high: 0,
  comp: 30,
  width: 100,
  noiseGate: 0,
});

/** Безопасная нормализация настроек мастеринга из интерфейса и сохранённых проектов. */
export function normalizeMasterSettings(input?: Partial<MasterSettings> | null): MasterSettings {
  const source: Partial<MasterSettings> = input && typeof input === 'object' ? input : {};
  const bounded = (raw: unknown, fallback: number, min: number, max: number): number => {
    const value = typeof raw === 'number' && Number.isFinite(raw) ? raw : fallback;
    return Math.max(min, Math.min(max, value));
  };
  return {
    lufs: bounded(source.lufs, DEFAULT_MASTER_SETTINGS.lufs, -23, -8),
    ceiling: bounded(source.ceiling, DEFAULT_MASTER_SETTINGS.ceiling, -3, -0.1),
    hp: bounded(source.hp, DEFAULT_MASTER_SETTINGS.hp, 0, 120),
    low: bounded(source.low, DEFAULT_MASTER_SETTINGS.low, -6, 6),
    mid: bounded(source.mid, DEFAULT_MASTER_SETTINGS.mid, -6, 6),
    high: bounded(source.high, DEFAULT_MASTER_SETTINGS.high, -6, 6),
    comp: bounded(source.comp, DEFAULT_MASTER_SETTINGS.comp, 0, 100),
    width: bounded(source.width, DEFAULT_MASTER_SETTINGS.width, 0, 200),
    noiseGate: bounded(source.noiseGate, DEFAULT_MASTER_SETTINGS.noiseGate, 0, 100),
  };
}

export interface MasterPreset {
  id: string;
  name: string;
  hint: string;
  s: MasterSettings;
}

export const MASTER_PRESETS: MasterPreset[] = [
  { id: 'std', name: 'Стандарт', hint: 'Громкость как у стриминговых сервисов', s: { lufs: -14, ceiling: -1, hp: 30, low: 0, mid: 0, high: 0, comp: 30, width: 100, noiseGate: 0 } },
  { id: 'voice', name: 'Голос', hint: 'Подкаст и вокал: разборчиво и ровно', s: { lufs: -16, ceiling: -1, hp: 80, low: -1, mid: 2, high: 1.5, comp: 55, width: 100, noiseGate: 0 } },
  { id: 'warm', name: 'Тёплый', hint: 'Плотный низ, мягкий верх', s: { lufs: -14, ceiling: -1, hp: 30, low: 2, mid: -0.5, high: 1, comp: 35, width: 110, noiseGate: 0 } },
  { id: 'loud', name: 'Громко', hint: 'Максимум плотности, заметное сжатие', s: { lufs: -9, ceiling: -0.5, hp: 35, low: 1.5, mid: 1, high: 3, comp: 60, width: 120, noiseGate: 0 } },
  { id: 'soft', name: 'Мягко', hint: 'Акустика и спокойная музыка', s: { lufs: -16, ceiling: -1, hp: 30, low: 1, mid: 0, high: 0.5, comp: 15, width: 100, noiseGate: 0 } },
];

export interface MasterReport {
  before: Stats;
  after: Stats;
  /** Общий подъём или спад уровня, дБ */
  gainDb: number;
  /** Наибольшее сжатие лимитером, дБ */
  limiterDb: number;
  /** Наибольшее сжатие компрессором, дБ */
  compDb: number;
  /** Цель достигнута с точностью до 0,5 LU */
  reached: boolean;
  /** Пояснения человеческим языком */
  notes: string[];
}

export interface MasterResult {
  L: Float32Array;
  R: Float32Array;
  report: MasterReport;
}

const tick = () => new Promise<void>((r) => setTimeout(r, 0));

/**
 * Мягкий адаптивный гейт для стереомикса. Считает общий уровень каналов в окнах 20 мс,
 * оценивает нижний шумовой фон и плавно ослабляет только участки ниже порога.
 * Это не спектральное удаление шума: для него потребуется FFT-профиль/спектральный процессор.
 */
export function noiseGateStereo(L: Float32Array, R: Float32Array, amount: number, fs = RATE): number {
  const strength = Math.max(0, Math.min(100, amount)) / 100;
  if (strength <= 0 || L.length === 0 || R.length !== L.length) return 0;
  const frame = Math.max(1, Math.round(fs * 0.02));
  const count = Math.ceil(L.length / frame);
  const levels = new Float32Array(count);
  for (let f = 0; f < count; f++) {
    const end = Math.min(L.length, (f + 1) * frame);
    let sum = 0;
    for (let i = f * frame; i < end; i++) sum += (L[i] * L[i] + R[i] * R[i]) * 0.5;
    levels[f] = Math.sqrt(sum / Math.max(1, end - f * frame));
  }
  const sorted = Float32Array.from(levels).sort();
  const floor = sorted[Math.min(count - 1, Math.floor(count * 0.12))];
  const threshold = Math.max(0.001, floor * (2 + strength * 2));
  const minGain = 1 - strength * 0.88;
  const attack = 1 - Math.exp(-1 / (fs * 0.012));
  const release = 1 - Math.exp(-1 / (fs * 0.12));
  let gain = 1;
  let maxReduction = 0;
  for (let i = 0; i < L.length; i++) {
    const f = Math.min(count - 1, Math.floor(i / frame));
    const level = Math.max(levels[f], levels[Math.max(0, f - 1)], levels[Math.min(count - 1, f + 1)]);
    const target = level >= threshold ? 1 : minGain + (1 - minGain) * Math.pow(level / threshold, 2);
    gain += (target - gain) * (target > gain ? attack : release);
    L[i] *= gain;
    R[i] *= gain;
    maxReduction = Math.max(maxReduction, -toDb(gain));
  }
  return maxReduction;
}

/**
 * Мастеринг: срез низких → тембр → ширина → сжатие → подгонка громкости с лимитером → проверка истинного пика.
 * Входные массивы не меняются. Между этапами отдаёт управление странице (onStage вызывается перед каждым этапом).
 */
export async function master(
  inL: Float32Array,
  inR: Float32Array,
  s: MasterSettings,
  onStage?: (name: string, k: number) => void,
  fs = RATE,
): Promise<MasterResult> {
  const settings = normalizeMasterSettings(s);
  const stage = async (name: string, k: number) => {
    onStage?.(name, k);
    await tick();
  };
  const notes: string[] = [];
  await stage('Измеряю исходный звук', 0.05);
  const before = measure([inL, inR], fs);
  const L = Float32Array.from(inL);
  const R = Float32Array.from(inR);
  if (!Number.isFinite(before.lufs)) {
    notes.push('Звук слишком тихий или пустой: громкость не изменена.');
    return { L, R, report: { before, after: before, gainDb: 0, limiterDb: 0, compDb: 0, reached: false, notes } };
  }

  if ((settings.noiseGate || 0) > 0) {
    await stage('Адаптивное шумоподавление пауз', 0.12);
    noiseGateStereo(L, R, settings.noiseGate, fs);
  }

  await stage('Фильтры и тембр', 0.2);
  const chain: Bq[] = [];
  if (settings.hp > 0) chain.push(highpass(settings.hp, Math.SQRT1_2, fs));
  if (Math.abs(settings.low) >= 0.05) chain.push(lowShelf(100, settings.low, Math.SQRT1_2, fs));
  if (Math.abs(settings.mid) >= 0.05) chain.push(peaking(2500, settings.mid, 0.8, fs));
  if (Math.abs(settings.high) >= 0.05) chain.push(highShelf(8000, settings.high, Math.SQRT1_2, fs));
  for (const c of chain) {
    filterInPlace(L, c);
    filterInPlace(R, c);
  }

  if (Math.abs(settings.width - 100) >= 1) {
    await stage('Ширина стерео', 0.35);
    const k = settings.width / 100;
    for (let i = 0; i < L.length; i++) {
      const m = (L[i] + R[i]) / 2;
      const d = ((L[i] - R[i]) / 2) * k;
      L[i] = m + d;
      R[i] = m - d;
    }
  }

  let compDb = 0;
  if (settings.comp >= 1) {
    await stage('Сжатие', 0.5);
    const a = settings.comp / 100;
    // порог привязан к громкости самого звука: сжимаются только пики выше средней громкости
    const lk = loudness([L, R], fs);
    const thr = (Number.isFinite(lk) ? lk : -20) + 4 - 4 * a;
    compDb = -compress(L, R, { thr, ratio: 1.5 + 2.5 * a, knee: 8, attackMs: 15, releaseMs: 160 }, fs);
  }

  await stage('Подгоняю громкость', 0.65);
  const ceilLin = fromDb(settings.ceiling);
  const pre = loudness([L, R], fs);
  let gDb = Number.isFinite(pre) ? settings.lufs - pre : 0;
  gDb = Math.max(-30, Math.min(30, gDb));
  let outL: Float32Array = L;
  let outR: Float32Array = R;
  let limDb = 0;
  let usedG = gDb;
  let after = before;
  const tryGain = (g: number): { l: Float32Array; r: Float32Array; lim: number } => {
    const k = fromDb(g);
    const l = new Float32Array(L.length);
    const r = new Float32Array(R.length);
    for (let i = 0; i < L.length; i++) {
      l[i] = L[i] * k;
      r[i] = R[i] * k;
    }
    // предел по отсчётам чуть ниже потолка: запас на пики между отсчётами
    const lim = limit(l, r, ceilLin * 0.97, fs);
    return { l, r, lim };
  };
  for (let it = 0; it < 4; it++) {
    const t = tryGain(gDb);
    usedG = gDb;
    outL = t.l;
    outR = t.r;
    limDb = t.lim;
    const got = loudness([outL, outR], fs);
    const err = settings.lufs - got;
    if (!Number.isFinite(got) || Math.abs(err) < 0.2) break;
    if (limDb > 9) break; // дальнейший подъём только искажает звук
    gDb += err;
    gDb = Math.max(-30, Math.min(30, gDb));
    await tick();
  }

  await stage('Проверяю пики', 0.9);
  let tp = truePeak([outL, outR]);
  if (tp > ceilLin) {
    const k = ceilLin / tp;
    for (let i = 0; i < outL.length; i++) {
      outL[i] *= k;
      outR[i] *= k;
    }
    tp = truePeak([outL, outR]);
  }
  after = measure([outL, outR], fs);
  const reached = Number.isFinite(after.lufs) && Math.abs(after.lufs - settings.lufs) <= 0.5;
  if (!reached && Number.isFinite(after.lufs)) {
    if (after.lufs < settings.lufs) notes.push(`До ${settings.lufs} LUFS не дотянуть без заметных искажений: получилось ${after.lufs.toFixed(1)}. Поставь цель потише или ослабь пики на дорожках.`);
    else notes.push(`Громкость ${after.lufs.toFixed(1)} LUFS выше цели.`);
  }
  if (limDb > 6) notes.push(`Лимитер сжимает до ${limDb.toFixed(1)} дБ: звук станет плотным и может «пыхтеть».`);
  if (compDb < -6) notes.push(`Компрессор сжимает до ${(-compDb).toFixed(1)} дБ: если звук кажется придушенным, убавь сжатие.`);
  return { L: outL, R: outR, report: { before, after, gainDb: usedG, limiterDb: limDb, compDb: -compDb, reached, notes } };
}

// ------------------------------------------------------------------------------------------------ микс

export interface AutomationPoint {
  /** Абсолютное время точки на временной шкале проекта, секунды */
  time: number;
  /** Значение параметра: dB для gainAutomation, -1…1 для panAutomation */
  value: number;
}

/** Все восемь полос автоматизации дорожки. */
export interface TrackAutomation {
  gain: AutomationPoint[];
  pan: AutomationPoint[];
  delay: AutomationPoint[];
  reverb: AutomationPoint[];
  low: AutomationPoint[];
  mid: AutomationPoint[];
  high: AutomationPoint[];
  comp: AutomationPoint[];
}

/** Создаёт независимую безопасную копию данных автоматизации из проекта или старого формата. */
export function normalizeTrackAutomation(input?: Partial<Record<keyof TrackAutomation, unknown>> | null): TrackAutomation {
  return {
    gain: normalizeAutomationPoints(input?.gain, -40, 6),
    pan: normalizeAutomationPoints(input?.pan, -1, 1),
    delay: normalizeAutomationPoints(input?.delay, 0, 100),
    reverb: normalizeAutomationPoints(input?.reverb, 0, 100),
    low: normalizeAutomationPoints(input?.low, -12, 12),
    mid: normalizeAutomationPoints(input?.mid, -12, 12),
    high: normalizeAutomationPoints(input?.high, -12, 12),
    comp: normalizeAutomationPoints(input?.comp, 0, 100),
  };
}

export function normalizeAutomationPoints(points: unknown, min: number, max: number): AutomationPoint[] {
  if (!Array.isArray(points)) return [];
  const valid = points.filter((p: any) => p && Number.isFinite(p.time) && Number.isFinite(p.value))
    .map((p: any) => ({ time: Math.max(0, p.time), value: Math.max(min, Math.min(max, p.value)) }))
    .sort((a: AutomationPoint, b: AutomationPoint) => a.time - b.time);
  const out: AutomationPoint[] = [];
  for (const p of valid) {
    if (out.length && Math.abs(out[out.length - 1].time - p.time) < 0.001) out[out.length - 1] = p;
    else if (out.length < 200) out.push(p);
  }
  return out;
}

/** Линейная интерполяция огибающей; за пределами точек удерживает крайнее значение. */
export function evaluateAutomation(points: AutomationPoint[], time: number, fallback: number): number {
  if (!points.length) return fallback;
  if (time <= points[0].time) return points[0].value;
  for (let i = 1; i < points.length; i++) {
    if (time <= points[i].time) {
      const a = points[i - 1], b = points[i];
      const span = b.time - a.time;
      return span <= 0 ? b.value : a.value + (b.value - a.value) * ((time - a.time) / span);
    }
  }
  return points[points.length - 1].value;
}

/** Автоматизированное смешивание сухого и полностью обработанного сигнала.
 * Время точек — абсолютное время проекта; хвосты Delay/Reverb сохраняются. */
export function mixAutomationEffect(
  dryL: Float32Array, dryR: Float32Array | null,
  wetL: Float32Array, wetR: Float32Array | null,
  points: AutomationPoint[], fallbackPercent: number, offsetSec = 0, fs = RATE,
): { L: Float32Array; R: Float32Array | null } {
  const L = new Float32Array(wetL.length);
  const stereo = !!wetR && wetR.length === wetL.length;
  const R = stereo ? new Float32Array(wetL.length) : null;
  let cursor = 0;
  for (let i = 0; i < wetL.length; i++) {
    const at = offsetSec + i / fs;
    let amount = fallbackPercent;
    if (points.length) {
      if (at <= points[0].time) { cursor = 0; amount = points[0].value; }
      else {
        while (cursor + 1 < points.length && at > points[cursor + 1].time) cursor++;
        if (cursor + 1 >= points.length) amount = points[points.length - 1].value;
        else {
          const a = points[cursor], b = points[cursor + 1];
          const span = b.time - a.time;
          amount = span <= 0 ? b.value : a.value + (b.value - a.value) * ((at - a.time) / span);
        }
      }
    }
    const mix = Math.max(0, Math.min(100, amount)) / 100;
    const dryLeft = i < dryL.length ? dryL[i] : 0;
    L[i] = dryLeft + ((wetL[i] || 0) - dryLeft) * mix;
    if (R && stereo) {
      const dryRight = dryR && i < dryR.length ? dryR[i] : 0;
      R[i] = dryRight + (wetR![i] - dryRight) * mix;
    }
  }
  return { L, R };
}

export interface MixSrc {
  L: Float32Array;
  /** null — моно: канал раскладывается по панораме */
  R: Float32Array | null;
  /** Линейное усиление */
  gain: number;
  /** −1…1 */
  pan: number;
  /** Сдвиг начала, секунды (может быть отрицательным: начало обрезается) */
  offset: number;
  /** Сколько отсчётов играть; если больше длины записи, запись повторяется по кругу */
  play: number;
  /** Точки абсолютной громкости в dBFS */
  gainAutomation?: AutomationPoint[];
  /** Точки панорамы от -1 (лево) до 1 (право) */
  panAutomation?: AutomationPoint[];
}

function automationAt(points: AutomationPoint[] | undefined, time: number, fallback: number, cursor: { i: number }): number {
  if (!points || points.length === 0) return fallback;
  if (time <= points[0].time) { cursor.i = 0; return points[0].value; }
  while (cursor.i + 1 < points.length && time > points[cursor.i + 1].time) cursor.i++;
  if (cursor.i + 1 >= points.length) return points[points.length - 1].value;
  const a = points[cursor.i], b = points[cursor.i + 1];
  const span = b.time - a.time;
  return span <= 0 ? b.value : a.value + (b.value - a.value) * ((time - a.time) / span);
}

export function mixdown(srcs: MixSrc[], total: number): { L: Float32Array; R: Float32Array } {
  if (!Number.isSafeInteger(total) || total < 0) {
    throw new RangeError('Размер итоговой аранжировки должен быть неотрицательным целым числом.');
  }
  const L = new Float32Array(total);
  const R = new Float32Array(total);
  for (const s of srcs) {
    if (!s || !(s.L instanceof Float32Array)) continue;
    const u = s.L.length;
    const gain = Number.isFinite(s.gain) && s.gain > 0 ? Math.min(64, s.gain) : 0;
    if (u === 0 || gain === 0 || !Number.isFinite(s.offset) ||
        !Number.isFinite(s.play) || s.play <= 0) continue;
    const rawStart = s.offset * RATE;
    if (!Number.isFinite(rawStart) || !Number.isSafeInteger(Math.round(rawStart))) continue;
    const start = Math.round(rawStart);
    const a = Math.max(0, -start);
    const b = Math.min(Math.floor(s.play), total - start);
    if (b <= a) continue;

    const pan = Number.isFinite(s.pan) ? Math.max(-1, Math.min(1, s.pan)) : 0;
    const right = s.R instanceof Float32Array && s.R.length === u ? s.R : null;
    const gainAutomation = Array.isArray(s.gainAutomation)
      ? s.gainAutomation.filter((point) => point && Number.isFinite(point.time) && Number.isFinite(point.value))
        .slice().sort((x, y) => x.time - y.time)
      : [];
    const panAutomation = Array.isArray(s.panAutomation)
      ? s.panAutomation.filter((point) => point && Number.isFinite(point.time) && Number.isFinite(point.value))
        .slice().sort((x, y) => x.time - y.time)
      : [];
    const hasGainAutomation = gainAutomation.length > 0;
    const hasPanAutomation = panAutomation.length > 0;
    let sourceIndex = a % u;
    let destinationIndex = start + a;

    if (!hasGainAutomation && !hasPanAutomation) {
      if (right) {
        const gl = gain * Math.min(1, 1 - pan);
        const gr = gain * Math.min(1, 1 + pan);
        for (let i = a; i < b; i++, destinationIndex++) {
          L[destinationIndex] += s.L[sourceIndex] * gl;
          R[destinationIndex] += right[sourceIndex] * gr;
          if (++sourceIndex === u) sourceIndex = 0;
        }
      } else {
        const th = ((pan + 1) * Math.PI) / 4;
        const gl = gain * Math.cos(th);
        const gr = gain * Math.sin(th);
        for (let i = a; i < b; i++, destinationIndex++) {
          const sample = s.L[sourceIndex];
          L[destinationIndex] += sample * gl;
          R[destinationIndex] += sample * gr;
          if (++sourceIndex === u) sourceIndex = 0;
        }
      }
      continue;
    }

    const gainCursor = { i: 0 }, panCursor = { i: 0 };
    for (let i = a; i < b; i++, destinationIndex++) {
      const at = (start + i) / RATE;
      const gainDb = hasGainAutomation ? automationAt(gainAutomation, at, Number.NaN, gainCursor) : Number.NaN;
      const automatedGain = Number.isFinite(gainDb)
        ? Math.pow(10, Math.max(-120, Math.min(24, gainDb)) / 20)
        : gain;
      const automatedPan = hasPanAutomation ? automationAt(panAutomation, at, pan, panCursor) : pan;
      const safePan = Number.isFinite(automatedPan) ? Math.max(-1, Math.min(1, automatedPan)) : pan;
      if (right) {
        const gl = automatedGain * Math.min(1, 1 - safePan);
        const gr = automatedGain * Math.min(1, 1 + safePan);
        L[destinationIndex] += s.L[sourceIndex] * gl;
        R[destinationIndex] += right[sourceIndex] * gr;
      } else {
        const th = ((safePan + 1) * Math.PI) / 4;
        L[destinationIndex] += s.L[sourceIndex] * automatedGain * Math.cos(th);
        R[destinationIndex] += s.L[sourceIndex] * automatedGain * Math.sin(th);
      }
      if (++sourceIndex === u) sourceIndex = 0;
    }
  }
  return { L, R };
}

/** Опускает уровень по истинному пику (×4), сохраняя запас до 0 dBTP. Возвращает снижение в дБ. */
export function guardPeaks(L: Float32Array, R: Float32Array): number {
  // Межсэмпловый выброс может превышать максимальный PCM-отсчёт и вызвать перегруз
  // при воспроизведении через ЦАП или при последующем преобразовании.
  const peak = truePeak([L, R]);
  if (!Number.isFinite(peak) || peak <= 0.98) return 0;
  const gain = 0.98 / peak;
  for (let i = 0; i < L.length; i++) {
    L[i] *= gain;
    R[i] *= gain;
  }
  return -toDb(gain);
}

// ------------------------------------------------------------------------------------------------ вспомогательное

/**
 * Собирает непрерывный PCM из блоков записи сразу в итоговый буфер.
 * startIndex > 0 отбрасывает начало, startIndex < 0 добавляет тишину перед записью.
 * maxSamples ограничивает результирующий буфер без промежуточной полной копии.
 */
export function collectPcmChunks(
  chunks: readonly Float32Array[],
  totalSamples: number,
  startIndex: number,
  maxSamples: number,
): Float32Array {
  if (!Number.isSafeInteger(totalSamples) || totalSamples < 0 ||
      !Number.isSafeInteger(startIndex) ||
      !Number.isSafeInteger(maxSamples) || maxSamples < 1) {
    throw new RangeError('PCM chunk lengths and offsets must be safe integers.');
  }

  let measuredSamples = 0;
  for (const chunk of chunks) {
    if (!(chunk instanceof Float32Array)) {
      throw new TypeError('PCM chunks must be Float32Array values.');
    }
    measuredSamples += chunk.length;
    if (!Number.isSafeInteger(measuredSamples) || measuredSamples > totalSamples) {
      throw new RangeError('PCM chunk total does not match the declared sample count.');
    }
  }
  if (measuredSamples !== totalSamples) {
    throw new RangeError('PCM chunk total does not match the declared sample count.');
  }

  const skipped = Math.min(totalSamples, Math.max(0, startIndex));
  const padding = Math.max(0, -startIndex);
  const outputLength = Math.min(maxSamples, padding + totalSamples - skipped);
  const output = new Float32Array(outputLength);
  let destination = Math.min(padding, outputLength);
  let remainingSkip = skipped;

  for (const chunk of chunks) {
    if (destination >= outputLength) break;
    if (remainingSkip >= chunk.length) {
      remainingSkip -= chunk.length;
      continue;
    }
    const sourceStart = remainingSkip;
    remainingSkip = 0;
    const count = Math.min(chunk.length - sourceStart, outputLength - destination);
    if (count > 0) {
      output.set(chunk.subarray(sourceStart, sourceStart + count), destination);
      destination += count;
    }
  }
  return output;
}

/**
 * Ресемплирует блоки записи напрямую в один итоговый буфер.
 * Не создаёт дополнительный полный PCM-массив исходной частоты и корректно учитывает
 * положительное смещение (обрезка), отрицательное смещение (начальная тишина) и лимит.
 */
export function resamplePcmChunks(
  chunks: readonly Float32Array[],
  totalSamples: number,
  startIndex: number,
  targetLength: number,
  maxSamples: number,
): Float32Array {
  if (!Number.isSafeInteger(totalSamples) || totalSamples < 0 ||
      !Number.isSafeInteger(startIndex) ||
      !Number.isSafeInteger(targetLength) || targetLength < 0 ||
      !Number.isSafeInteger(maxSamples) || maxSamples < 1) {
    throw new RangeError('PCM resampling lengths and offsets must be safe integers.');
  }

  const starts: number[] = [];
  const ends: number[] = [];
  let measuredSamples = 0;
  for (const chunk of chunks) {
    if (!(chunk instanceof Float32Array)) {
      throw new TypeError('PCM chunks must be Float32Array values.');
    }
    starts.push(measuredSamples);
    measuredSamples += chunk.length;
    if (!Number.isSafeInteger(measuredSamples) || measuredSamples > totalSamples) {
      throw new RangeError('PCM chunk total does not match the declared sample count.');
    }
    ends.push(measuredSamples);
  }
  if (measuredSamples !== totalSamples) {
    throw new RangeError('PCM chunk total does not match the declared sample count.');
  }

  const skipped = Math.min(totalSamples, Math.max(0, startIndex));
  const padding = Math.max(0, -startIndex);
  const virtualLength = padding + totalSamples - skipped;
  const outputLength = Math.min(maxSamples, targetLength);
  const output = new Float32Array(outputLength);
  if (outputLength === 0 || virtualLength === 0 || totalSamples === 0) return output;

  let currentChunk = 0;
  function sourceSample(index: number): number {
    const clamped = Math.max(0, Math.min(totalSamples - 1, index));
    while (currentChunk < chunks.length - 1 && clamped >= ends[currentChunk]) currentChunk++;
    while (currentChunk > 0 && clamped < starts[currentChunk]) currentChunk--;
    const chunk = chunks[currentChunk];
    return chunk && clamped >= starts[currentChunk] && clamped < ends[currentChunk]
      ? chunk[clamped - starts[currentChunk]]
      : 0;
  }
  function virtualSample(index: number): number {
    const clamped = Math.max(0, Math.min(virtualLength - 1, index));
    if (clamped < padding) return 0;
    return sourceSample(skipped + clamped - padding);
  }

  const step = virtualLength / outputLength;
  for (let o = 0; o < outputLength; o++) {
    const position = o * step;
    const i = Math.floor(position);
    const f = position - i;
    const y0 = virtualSample(i - 1);
    const y1 = virtualSample(i);
    const y2 = virtualSample(i + 1);
    const y3 = virtualSample(i + 2);
    output[o] = y1 + 0.5 * f * (
      y2 - y0 + f * (2 * y0 - 5 * y1 + 4 * y2 - y3 + f * (3 * (y1 - y2) + y3 - y0))
    );
  }
  return output;
}

/** Растягивает или сжимает звук до len отсчётов (кубическая интерполяция); wrap — край зациклен */
export function fitTo(x: Float32Array, len: number, wrap = true): Float32Array {
  const n = x.length;
  const out = new Float32Array(len);
  if (n === 0 || len === 0) return out;
  const step = n / len;
  const at = (i: number) => (wrap ? x[((i % n) + n) % n] : x[Math.min(n - 1, Math.max(0, i))]);
  for (let o = 0; o < len; o++) {
    const p = o * step;
    const i = Math.floor(p);
    const f = p - i;
    const y0 = at(i - 1);
    const y1 = at(i);
    const y2 = at(i + 1);
    const y3 = at(i + 2);
    out[o] = y1 + 0.5 * f * (y2 - y0 + f * (2 * y0 - 5 * y1 + 4 * y2 - y3 + f * (3 * (y1 - y2) + y3 - y0)));
  }
  return out;
}

/**
 * Подготавливает канал декодированного файла для студии с минимальными лишними аллокациями.
 * Совместимый по частоте и длительности PCM использует исходный буфер без копии.
 * Для длинной записи копируется только сохраняемый фрагмент, чтобы не удерживать весь исходник.
 */
/**
 * Вырезает точный участок PCM по секундам. Исходные массивы не изменяются.
 * Стереоканалы обязаны иметь одинаковую длину, чтобы не сместить фазу.
 */
export function trimPcm(
  L: Float32Array,
  R: Float32Array | null,
  startSeconds: number,
  endSeconds: number,
  fs = RATE,
): { L: Float32Array; R: Float32Array | null; startSample: number; endSample: number } {
  if (!(L instanceof Float32Array) || L.length === 0 ||
      (R !== null && (!(R instanceof Float32Array) || R.length !== L.length))) {
    throw new TypeError('Аудиоканалы пусты или имеют разную длину.');
  }
  if (!Number.isFinite(fs) || fs <= 0 ||
      !Number.isFinite(startSeconds) || !Number.isFinite(endSeconds)) {
    throw new RangeError('Некорректные границы аудиофрагмента.');
  }
  const startSample = Math.max(0, Math.min(L.length, Math.round(startSeconds * fs)));
  const endSample = Math.max(0, Math.min(L.length, Math.round(endSeconds * fs)));
  if (endSample - startSample < Math.max(1, Math.round(fs * 0.02))) {
    throw new RangeError('Выдели фрагмент не короче 20 миллисекунд.');
  }
  return {
    L: L.slice(startSample, endSample),
    R: R ? R.slice(startSample, endSample) : null,
    startSample,
    endSample,
  };
}

/**
 * Разделяет исходный PCM на две самостоятельные части по точному номеру отсчёта.
 * Входные каналы остаются неизменными; обе стороны стерео всегда используют общий срез.
 */
export function splitPcmAt(
  L: Float32Array,
  R: Float32Array | null,
  splitSample: number,
  fs = RATE,
): {
  left: { L: Float32Array; R: Float32Array | null };
  right: { L: Float32Array; R: Float32Array | null };
  splitSample: number;
} {
  if (!(L instanceof Float32Array) || L.length === 0 ||
      (R !== null && (!(R instanceof Float32Array) || R.length !== L.length))) {
    throw new TypeError('Аудиоканалы пусты или имеют разную длину.');
  }
  if (!Number.isFinite(fs) || fs <= 0 ||
      !Number.isSafeInteger(splitSample) || splitSample <= 0 || splitSample >= L.length) {
    throw new RangeError('Точка разрезания находится за пределами аудиозаписи.');
  }
  const minimumSamples = Math.max(1, Math.round(fs * 0.02));
  if (splitSample < minimumSamples || L.length - splitSample < minimumSamples) {
    throw new RangeError('Каждая часть должна быть не короче 20 миллисекунд.');
  }
  return {
    left: {
      L: L.slice(0, splitSample),
      R: R ? R.slice(0, splitSample) : null,
    },
    right: {
      L: L.slice(splitSample),
      R: R ? R.slice(splitSample) : null,
    },
    splitSample,
  };
}

/**
 * Возвращает размер музыкальной сетки в миллисекундах для текущего BPM.
 * off оставляет свободное перемещение с точностью до 1 мс.
 */
export function timelineSnapMs(bpm: number, grid: string): number {
  if (!Number.isFinite(bpm) || bpm <= 0) {
    throw new RangeError('Темп должен быть положительным числом.');
  }
  const beatMs = 60000 / bpm;
  switch (grid) {
    case 'off': return 1;
    case 'sixteenth': return beatMs / 4;
    case 'eighth': return beatMs / 2;
    case 'quarter': return beatMs;
    case 'half': return beatMs * 2;
    case 'bar': return beatMs * 4;
    default: throw new RangeError('Неизвестный шаг музыкальной сетки.');
  }
}

/**
 * Проверяет неразрушающую область клипа внутри неизменённого исходного PCM.
 * Границы — абсолютные индексы сэмплов исходника, правая граница не включается.
 */
export function normalizeClipRegion(
  sourceSamples: number,
  startSample: number,
  endSample: number,
  fs = RATE,
  minimumDurationMs = 20,
  segmentStartSample = 0,
  segmentEndSample = sourceSamples,
): { startSample: number; endSample: number } {
  if (!Number.isSafeInteger(sourceSamples) || sourceSamples <= 0 ||
      !Number.isSafeInteger(startSample) || !Number.isSafeInteger(endSample) ||
      !Number.isSafeInteger(segmentStartSample) || !Number.isSafeInteger(segmentEndSample) ||
      !Number.isFinite(fs) || fs <= 0 ||
      !Number.isFinite(minimumDurationMs) || minimumDurationMs <= 0) {
    throw new RangeError('Некорректные границы аудиоклипа.');
  }
  const minimumSamples = Math.max(1, Math.round(fs * minimumDurationMs / 1000));
  const isFullSegment = startSample === segmentStartSample && endSample === segmentEndSample;
  if (segmentStartSample < 0 || segmentEndSample > sourceSamples ||
      segmentEndSample <= segmentStartSample ||
      startSample < segmentStartSample || endSample > segmentEndSample ||
      endSample <= startSample ||
      (!isFullSegment && endSample - startSample < minimumSamples)) {
    throw new RangeError('Границы выделения выходят за пределы сегмента или короче 20 миллисекунд.');
  }
  return { startSample, endSample };
}

/**
 * Рассчитывает смещение копии клипа, чтобы она начиналась сразу после видимого фрагмента.
 * Исходные границы сегмента сохраняются; функция возвращает только новое базовое смещение.
 */
export function duplicateClipOffsetMs(
  currentOffsetMs: number,
  startSample: number,
  endSample: number,
  fs = RATE,
): number {
  if (!Number.isFinite(currentOffsetMs) ||
      !Number.isSafeInteger(startSample) || !Number.isSafeInteger(endSample) ||
      startSample < 0 || endSample <= startSample ||
      !Number.isFinite(fs) || fs <= 0) {
    throw new RangeError('Некорректные границы копируемого аудиоклипа.');
  }
  return currentOffsetMs + ((endSample - startSample) / fs) * 1000;
}

/**
 * Перемещает выбранное содержимое внутри неизменённого исходного сегмента (slip edit).
 * Длительность и абсолютная позиция клипа на таймлайне остаются прежними.
 */
export function slipClipRegion(
  startSample: number,
  endSample: number,
  segmentStartSample: number,
  segmentEndSample: number,
  requestedDeltaSamples: number,
  currentOffsetMs: number,
  fs = RATE,
  minOffsetMs = -2000,
  maxOffsetMs = Number.MAX_SAFE_INTEGER,
): { startSample: number; endSample: number; offsetMs: number; appliedDeltaSamples: number } {
  if (![startSample, endSample, segmentStartSample, segmentEndSample, requestedDeltaSamples].every(Number.isSafeInteger) ||
      ![currentOffsetMs, fs, minOffsetMs, maxOffsetMs].every(Number.isFinite) ||
      fs <= 0 || minOffsetMs > maxOffsetMs ||
      segmentStartSample < 0 || segmentEndSample <= segmentStartSample ||
      startSample < segmentStartSample || endSample > segmentEndSample || endSample <= startSample ||
      currentOffsetMs < minOffsetMs - 1e-6 || currentOffsetMs > maxOffsetMs + 1e-6) {
    throw new RangeError('Некорректные границы или сдвиг исходного аудиоклипа.');
  }

  const minimumDeltaBySource = segmentStartSample - startSample;
  const maximumDeltaBySource = segmentEndSample - endSample;
  const minimumDeltaByOffset = Math.ceil(((currentOffsetMs - maxOffsetMs) * fs / 1000) - 1e-7);
  const maximumDeltaByOffset = Math.floor(((currentOffsetMs - minOffsetMs) * fs / 1000) + 1e-7);
  const minimumDelta = Math.max(minimumDeltaBySource, minimumDeltaByOffset);
  const maximumDelta = Math.min(maximumDeltaBySource, maximumDeltaByOffset);
  if (minimumDelta > maximumDelta) {
    throw new RangeError('Нет допустимого диапазона для сдвига содержимого клипа.');
  }

  const appliedDeltaSamples = Math.max(minimumDelta, Math.min(maximumDelta, requestedDeltaSamples));
  return {
    startSample: startSample + appliedDeltaSamples,
    endSample: endSample + appliedDeltaSamples,
    offsetMs: currentOffsetMs - (appliedDeltaSamples / fs) * 1000,
    appliedDeltaSamples,
  };
}

/**
 * Сдвигает аудиоклип по временной шкале с предсказуемым шагом и ограничениями проекта.
 */
export function moveTrackOffset(
  currentOffsetMs: number,
  deltaMs: number,
  minOffsetMs = -2000,
  maxOffsetMs = Number.MAX_SAFE_INTEGER,
  snapMs = 10,
): number {
  if (![currentOffsetMs, deltaMs, minOffsetMs, maxOffsetMs, snapMs].every(Number.isFinite) ||
      minOffsetMs > maxOffsetMs || snapMs <= 0) {
    throw new RangeError('Некорректные параметры перемещения аудиоклипа.');
  }
  const snapped = Math.round((currentOffsetMs + deltaMs) / snapMs) * snapMs;
  return Math.max(minOffsetMs, Math.min(maxOffsetMs, snapped));
}

/**
 * Соединяет два непрерывных PCM-фрагмента без перекодирования и изменения отсчётов.
 * Моно и стерео смешивать нельзя; исходные массивы остаются неизменными.
 */
export function joinPcm(
  leftL: Float32Array,
  leftR: Float32Array | null,
  rightL: Float32Array,
  rightR: Float32Array | null,
  maxSamples = Number.MAX_SAFE_INTEGER,
): { L: Float32Array; R: Float32Array | null } {
  if (!(leftL instanceof Float32Array) || !(rightL instanceof Float32Array) ||
      leftL.length === 0 || rightL.length === 0 ||
      (leftR !== null && (!(leftR instanceof Float32Array) || leftR.length !== leftL.length)) ||
      (rightR !== null && (!(rightR instanceof Float32Array) || rightR.length !== rightL.length))) {
    throw new TypeError('PCM-фрагменты пусты или содержат несогласованные каналы.');
  }
  if ((leftR === null) !== (rightR === null)) {
    throw new TypeError('Нельзя объединять моно- и стереофрагменты.');
  }
  if (!Number.isSafeInteger(maxSamples) || maxSamples <= 0 ||
      leftL.length + rightL.length > maxSamples) {
    throw new RangeError('Объединённый фрагмент превышает допустимую длину проекта.');
  }
  const length = leftL.length + rightL.length;
  const L = new Float32Array(length);
  L.set(leftL, 0);
  L.set(rightL, leftL.length);
  let R: Float32Array | null = null;
  if (leftR && rightR) {
    R = new Float32Array(length);
    R.set(leftR, 0);
    R.set(rightR, leftR.length);
  }
  return { L, R };
}

/**
 * Возвращает усиление огибающей Fade In/Out для прогресса 0..1.
 * curve=50 — равномощная sin/cos-кривая; меньшее значение смягчает начало,
 * большее быстрее поднимает или снижает уровень.
 */
export function evaluateClipFadeGain(progress: number, curve = 50, incoming = true): number {
  const p = Number.isFinite(progress) ? Math.max(0, Math.min(1, progress)) : 0;
  const shape = Number.isFinite(curve) ? Math.max(0, Math.min(100, curve)) : 50;
  if (incoming && p === 0) return 0;
  if (incoming && p === 1) return 1;
  if (!incoming && p === 0) return 1;
  if (!incoming && p === 1) return 0;
  const exponent = Math.pow(2, (50 - shape) / 50);
  const base = incoming ? Math.sin(p * Math.PI / 2) : Math.cos(p * Math.PI / 2);
  return Math.pow(Math.max(0, Math.min(1, base)), exponent);
}

/**
 * Применяет плавные вход и затухание к рабочим PCM-копиям аудиоклипа.
 * Исходные буферы вызывающей стороны не меняются: функция мутирует только переданные рабочие массивы.
 * Каждая огибающая ограничена половиной клипа, чтобы fade-in и fade-out не перекрывались.
 */
export function applyClipFades(
  L: Float32Array,
  R: Float32Array | null,
  fadeInMs = 0,
  fadeOutMs = 0,
  fs = RATE,
  fadeInCurve = 50,
  fadeOutCurve = 50,
): { fadeInSamples: number; fadeOutSamples: number } {
  if (!(L instanceof Float32Array) || L.length === 0 ||
      (R !== null && (!(R instanceof Float32Array) || R.length !== L.length))) {
    throw new TypeError('Аудиоканалы пусты или имеют разную длину.');
  }
  if (!Number.isFinite(fs) || fs <= 0) {
    throw new RangeError('Частота дискретизации должна быть положительной.');
  }

  const maxFadeSamples = Math.floor(L.length / 2);
  const toSamples = (milliseconds: number): number => {
    const safeMs = Number.isFinite(milliseconds) ? Math.max(0, Math.min(3000, milliseconds)) : 0;
    return Math.min(maxFadeSamples, Math.round(safeMs * fs / 1000));
  };
  const fadeInSamples = toSamples(fadeInMs);
  const fadeOutSamples = toSamples(fadeOutMs);
  if (fadeInSamples === 0 && fadeOutSamples === 0) return { fadeInSamples, fadeOutSamples };

  const last = L.length - 1;
  for (let i = 0; i < L.length; i++) {
    let gain = 1;
    if (fadeInSamples > 0 && i < fadeInSamples) {
      const progress = fadeInSamples === 1 ? 0 : i / (fadeInSamples - 1);
      const inGain = fadeInSamples === 1 ? 0 : evaluateClipFadeGain(progress, fadeInCurve, true);
      gain = Math.min(gain, inGain);
    }
    if (fadeOutSamples > 0 && i >= L.length - fadeOutSamples) {
      const relative = i - (L.length - fadeOutSamples);
      const progress = fadeOutSamples === 1 ? 1 : relative / (fadeOutSamples - 1);
      const outGain = fadeOutSamples === 1 ? 0 : evaluateClipFadeGain(progress, fadeOutCurve, false);
      gain = Math.min(gain, outGain);
    }
    if (gain !== 1) {
      L[i] *= gain;
      if (R) R[i] *= gain;
    }
  }
  return { fadeInSamples, fadeOutSamples };
}

/**
 * Рассчитывает безопасный кроссфейд двух соприкасающихся аудиоклипов.
 * Возвращает новое смещение правого клипа и общую длительность равных Fade In/Fade Out.
 * PCM не изменяется; фактические огибающие применяются отдельно к рабочим копиям.
 */
export function planAdjacentCrossfade(
  currentRightOffsetMs: number,
  leftEndMs: number,
  rightStartMs: number,
  leftSamples: number,
  rightSamples: number,
  requestedFadeMs = 100,
  fs = RATE,
  minOffsetMs = -2000,
  maxOffsetMs = Number.MAX_SAFE_INTEGER,
): { rightOffsetMs: number; fadeMs: number; overlapSamples: number } {
  if (![currentRightOffsetMs, leftEndMs, rightStartMs, requestedFadeMs, fs, minOffsetMs, maxOffsetMs].every(Number.isFinite) ||
      !Number.isSafeInteger(leftSamples) || !Number.isSafeInteger(rightSamples) ||
      leftSamples <= 0 || rightSamples <= 0 || fs <= 0 ||
      requestedFadeMs < 20 || requestedFadeMs > 3000 ||
      minOffsetMs > maxOffsetMs ||
      currentRightOffsetMs < minOffsetMs - 1e-6 || currentRightOffsetMs > maxOffsetMs + 1e-6) {
    throw new RangeError('Некорректные параметры кроссфейда.');
  }

  const oneSampleMs = 1000 / fs;
  if (Math.abs(leftEndMs - rightStartMs) > oneSampleMs + 1e-7) {
    throw new RangeError('Клипы должны соприкасаться без временного разрыва.');
  }

  const requestedSamples = Math.round(requestedFadeMs * fs / 1000);
  const maxFadeSamples = Math.floor(Math.min(leftSamples, rightSamples) / 2);
  const minimumFadeSamples = Math.max(1, Math.round(fs * 0.02));
  const overlapSamples = Math.min(requestedSamples, maxFadeSamples);
  if (overlapSamples < minimumFadeSamples) {
    throw new RangeError('Для кроссфейда оба клипа должны быть длиннее 40 мс.');
  }

  const fadeMs = overlapSamples * 1000 / fs;
  const rightOffsetMs = currentRightOffsetMs - fadeMs;
  if (rightOffsetMs < minOffsetMs - 1e-6 || rightOffsetMs > maxOffsetMs + 1e-6) {
    throw new RangeError('Кроссфейд выйдет за допустимые границы временной шкалы.');
  }
  return { rightOffsetMs, fadeMs, overlapSamples };
}

export function prepareImportedAudioChannel(
  source: Float32Array,
  sourceRate: number,
  targetRate: number,
  maxSeconds: number,
): { samples: Float32Array; cut: boolean } {
  if (!(source instanceof Float32Array)) {
    throw new TypeError('Audio channel must be a Float32Array.');
  }
  if (
    !Number.isFinite(sourceRate) || sourceRate <= 0 ||
    !Number.isFinite(targetRate) || targetRate <= 0 ||
    !Number.isFinite(maxSeconds) || maxSeconds <= 0
  ) {
    throw new RangeError('Audio import rates and duration must be positive finite numbers.');
  }

  const maxSamples = Math.floor(maxSeconds * sourceRate);
  if (!Number.isSafeInteger(maxSamples) || maxSamples < 1) {
    throw new RangeError('Audio import sample limit is invalid.');
  }

  const cut = source.length > maxSamples;
  const limited = cut ? source.subarray(0, maxSamples) : source;
  if (sourceRate === targetRate) {
    return { samples: cut ? Float32Array.from(limited) : limited, cut };
  }

  const targetSamples = Math.round((limited.length * targetRate) / sourceRate);
  return { samples: fitTo(limited, targetSamples, false), cut };
}

/** Сжатие огибающей для рисования: наибольший модуль в каждой доле секунды (perSec значений на секунду) */
export function peaksOf(x: Float32Array, perSec = 40, fs = RATE): Float32Array {
  const per = Math.max(1, Math.round(fs / perSec));
  const n = Math.ceil(x.length / per);
  const out = new Float32Array(n);
  for (let j = 0; j < n; j++) {
    let m = 0;
    const end = Math.min(x.length, (j + 1) * per);
    for (let i = j * per; i < end; i++) {
      const a = Math.abs(x[i]);
      if (a > m) m = a;
    }
    out[j] = m;
  }
  return out;
}

/** Чистка голоса: срез гула ниже 80 Гц и мягкий шумоподавитель, который закрывается в паузах */
export function cleanVoice(x: Float32Array, fs = RATE): Float32Array {
  const y = Float32Array.from(x);
  filterInPlace(y, highpass(80, Math.SQRT1_2, fs));
  const fl = Math.round(0.02 * fs);
  const nf = Math.floor(y.length / fl);
  if (nf < 5) return y;
  const rms = new Float32Array(nf);
  for (let f = 0; f < nf; f++) {
    let a = 0;
    for (let i = f * fl; i < (f + 1) * fl; i++) a += y[i] * y[i];
    rms[f] = Math.sqrt(a / fl);
  }
  const sorted = Float32Array.from(rms).sort();
  const floor = sorted[Math.floor(nf * 0.1)];
  const thr = Math.max(floor * 3, 0.002);
  const target = new Float32Array(nf);
  for (let f = 0; f < nf; f++) {
    // берём самый громкий из соседних кадров: затвор открывается чуть раньше слова и закрывается чуть позже
    const r = Math.max(rms[f], rms[Math.max(0, f - 1)], rms[Math.min(nf - 1, f + 1)]);
    target[f] = r >= thr ? 1 : Math.pow(r / thr, 2);
  }
  const ka = 1 - Math.exp(-1 / (fs * 0.008));
  const kr = 1 - Math.exp(-1 / (fs * 0.15));
  let g = 1;
  for (let i = 0; i < y.length; i++) {
    const t = target[Math.min(nf - 1, Math.floor(i / fl))];
    g += (t - g) * (t > g ? ka : kr);
    y[i] *= g;
  }
  return y;
}

let seed = 0x9e3779b9;
const rnd = () => {
  seed ^= seed << 13;
  seed ^= seed >>> 17;
  seed ^= seed << 5;
  return (seed >>> 0) / 4294967296;
};

export interface WavInfoMetadata {
  title?: string;
  artist?: string;
  album?: string;
}

/** RIFF LIST/INFO metadata chunk: INAM=title, IART=artist, IPRD=album. */
function buildWavInfoChunk(metadata?: WavInfoMetadata): Uint8Array {
  if (!metadata) return new Uint8Array(0);
  const encoder = new TextEncoder();
  const fields: Array<{ id: string; value: unknown }> = [
    { id: 'INAM', value: metadata.title },
    { id: 'IART', value: metadata.artist },
    { id: 'IPRD', value: metadata.album },
  ];
  const entries = fields.flatMap(({ id, value }) => {
    if (typeof value !== 'string') return [];
    const normalized = value.replace(/\0/g, ' ').trim().slice(0, 120);
    if (!normalized) return [];
    const bytes = encoder.encode(normalized + '\0');
    return [{ id, bytes, paddedLength: bytes.length + (bytes.length & 1) }];
  });
  if (!entries.length) return new Uint8Array(0);

  const listPayloadBytes = 4 + entries.reduce((sum, entry) => sum + 8 + entry.paddedLength, 0);
  const chunk = new Uint8Array(8 + listPayloadBytes);
  const view = new DataView(chunk.buffer);
  const ascii = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i));
  };
  ascii(0, 'LIST');
  view.setUint32(4, listPayloadBytes, true);
  ascii(8, 'INFO');
  let offset = 12;
  for (const entry of entries) {
    ascii(offset, entry.id);
    view.setUint32(offset + 4, entry.bytes.length, true);
    chunk.set(entry.bytes, offset + 8);
    offset += 8 + entry.paddedLength;
  }
  return chunk;
}

/** Returns the byte length of the optional RIFF LIST/INFO chunk. */
export function wavInfoChunkByteLength(metadata?: WavInfoMetadata): number {
  return buildWavInfoChunk(metadata).length;
}

/** 64-bit-safe layout for PCM16 stereo RIFF/WAVE or RF64/WAVE containers. */
export interface Wav16Layout {
  container: 'RIFF' | 'RF64';
  frameCount: number;
  dataBytes: number;
  infoBytes: number;
  headerBytes: number;
  dataOffset: number;
  riffSize: number;
  totalBytes: number;
}

/**
 * Computes a WAV container layout without allocating audio data.
 * Classic RIFF is kept for files it can represent; larger files switch to RF64.
 */
export function wav16Layout(frameCount: number, infoBytes = 0): Wav16Layout {
  if (!Number.isSafeInteger(frameCount) || frameCount < 0 ||
      !Number.isSafeInteger(infoBytes) || infoBytes < 0) {
    throw new RangeError('WAV sizes must be non-negative safe integers.');
  }
  const dataBytes = frameCount * 4;
  const riffPayloadBytes = 36 + infoBytes + dataBytes;
  if (!Number.isSafeInteger(dataBytes) || !Number.isSafeInteger(riffPayloadBytes)) {
    throw new RangeError('WAV size exceeds JavaScript safe integer precision.');
  }
  const container: Wav16Layout['container'] =
    riffPayloadBytes > 0xFFFFFFFF ? 'RF64' : 'RIFF';
  const headerBytes = container === 'RF64' ? 80 : 44;
  const dataOffset = headerBytes + infoBytes;
  const totalBytes = dataOffset + dataBytes;
  const riffSize = totalBytes - 8;
  if (!Number.isSafeInteger(dataOffset) || !Number.isSafeInteger(totalBytes) ||
      !Number.isSafeInteger(riffSize)) {
    throw new RangeError('WAV size exceeds JavaScript safe integer precision.');
  }
  return { container, frameCount, dataBytes, infoBytes, headerBytes, dataOffset, riffSize, totalBytes };
}

function writeUint64(view: DataView, offset: number, value: number): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError('RF64 size is outside JavaScript safe integer precision.');
  }
  view.setUint32(offset, value % 0x100000000, true);
  view.setUint32(offset + 4, Math.floor(value / 0x100000000), true);
}

function writeWav16Header(
  target: Uint8Array,
  fs: number,
  infoChunk: Uint8Array,
  layout: Wav16Layout,
): void {
  const view = new DataView(target.buffer, target.byteOffset, target.byteLength);
  const ascii = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i));
  };

  let fmtOffset: number;
  let infoOffset: number;
  let dataHeaderOffset: number;
  if (layout.container === 'RF64') {
    ascii(0, 'RF64');
    view.setUint32(4, 0xFFFFFFFF, true);
    ascii(8, 'WAVE');
    ascii(12, 'ds64');
    view.setUint32(16, 28, true);
    writeUint64(view, 20, layout.riffSize);
    writeUint64(view, 28, layout.dataBytes);
    writeUint64(view, 36, layout.frameCount);
    view.setUint32(44, 0, true);
    fmtOffset = 48;
    infoOffset = 72;
    dataHeaderOffset = infoOffset + infoChunk.length;
  } else {
    ascii(0, 'RIFF');
    view.setUint32(4, layout.riffSize, true);
    ascii(8, 'WAVE');
    fmtOffset = 12;
    infoOffset = 36;
    dataHeaderOffset = infoOffset + infoChunk.length;
  }

  ascii(fmtOffset, 'fmt ');
  view.setUint32(fmtOffset + 4, 16, true);
  view.setUint16(fmtOffset + 8, 1, true);
  view.setUint16(fmtOffset + 10, 2, true);
  view.setUint32(fmtOffset + 12, fs, true);
  view.setUint32(fmtOffset + 16, fs * 4, true);
  view.setUint16(fmtOffset + 20, 4, true);
  view.setUint16(fmtOffset + 22, 16, true);

  if (infoChunk.length) target.set(infoChunk, infoOffset);
  ascii(dataHeaderOffset, 'data');
  view.setUint32(
    dataHeaderOffset + 4,
    layout.container === 'RF64' ? 0xFFFFFFFF : layout.dataBytes,
    true,
  );
}

/**
 * Returns only the PCM16 WAV/RF64 header. Useful for validating very large
 * RF64 lengths without allocating the corresponding audio payload.
 */
export function createWav16Header(
  frameCount: number,
  fs = RATE,
  metadata?: WavInfoMetadata,
): Uint8Array {
  if (!Number.isSafeInteger(fs) || fs < 1 || fs > Math.floor(0xFFFFFFFF / 4)) {
    throw new RangeError('WAV sample rate is outside the PCM header range.');
  }
  const infoChunk = buildWavInfoChunk(metadata);
  const layout = wav16Layout(frameCount, infoChunk.length);
  const header = new Uint8Array(layout.dataOffset);
  writeWav16Header(header, fs, infoChunk, layout);
  return header;
}

/**
 * Creates PCM16 stereo in bounded chunks. Files above the classic RIFF size
 * are written as RF64 with a mandatory ds64 chunk instead of being truncated.
 */
export function* encodeWav16Chunks(
  L: Float32Array,
  R: Float32Array,
  fs = RATE,
  chunkBytes = 96 * 1024,
  metadata?: WavInfoMetadata,
): Generator<Uint8Array, void, void> {
  const n = L.length;
  if (R.length !== n) throw new RangeError('Stereo PCM channels must have equal lengths.');
  if (!Number.isSafeInteger(fs) || fs < 1 || fs > Math.floor(0xFFFFFFFF / 4)) {
    throw new RangeError('WAV sample rate is outside the PCM header range.');
  }
  if (!Number.isSafeInteger(chunkBytes) || chunkBytes < 64) {
    throw new RangeError('WAV chunk size must be an integer of at least 64 bytes.');
  }
  const infoChunk = buildWavInfoChunk(metadata);
  const layout = wav16Layout(n, infoChunk.length);
  const dataOffset = layout.dataOffset;
  const maxChunkBytes = Math.floor(chunkBytes / 4) * 4;
  // The initial chunk must contain the complete file header. RF64 headers
  // need more room than classic RIFF; reject undersized chunk configurations
  // rather than silently exceeding the promised per-chunk bound.
  if (dataOffset > maxChunkBytes) {
    throw new RangeError('WAV chunk size is too small for the complete file header.');
  }
  const firstCapacity = Math.floor((maxChunkBytes - dataOffset) / 4);
  const nextCapacity = Math.floor(maxChunkBytes / 4);
  if (nextCapacity < 1) {
    throw new RangeError('WAV chunk size is too small for PCM frames.');
  }

  function writeFrames(target: Uint8Array, startFrame: number, frameCount: number, byteOffset: number): void {
    const view = new DataView(target.buffer, target.byteOffset, target.byteLength);
    let offset = byteOffset;
    for (let i = startFrame; i < startFrame + frameCount; i++) {
      const left = Number.isFinite(L[i]) ? L[i] : 0;
      const right = Number.isFinite(R[i]) ? R[i] : 0;
      const l = Math.round(left * 32767 + (rnd() - rnd()));
      const r = Math.round(right * 32767 + (rnd() - rnd()));
      view.setInt16(offset, l > 32767 ? 32767 : l < -32768 ? -32768 : l, true);
      view.setInt16(offset + 2, r > 32767 ? 32767 : r < -32768 ? -32768 : r, true);
      offset += 4;
    }
  }

  const firstFrames = Math.min(n, firstCapacity);
  const first = new Uint8Array(dataOffset + firstFrames * 4);
  writeWav16Header(first, fs, infoChunk, layout);
  writeFrames(first, 0, firstFrames, dataOffset);
  yield first;

  for (let start = firstFrames; start < n; start += nextCapacity) {
    const frames = Math.min(nextCapacity, n - start);
    const chunk = new Uint8Array(frames * 4);
    writeFrames(chunk, start, frames, 0);
    yield chunk;
  }
}

/** Re-packs RIFF/RF64 chunks to the fixed transfer size expected by the native bridge. */
export function* encodeWav16InfoChunks(
  L: Float32Array,
  R: Float32Array,
  fs: number,
  chunkBytes: number,
  metadata: WavInfoMetadata,
): Generator<Uint8Array, void, void> {
  if (!Number.isSafeInteger(chunkBytes) || chunkBytes < 64) {
    throw new RangeError('WAV chunk size must be an integer of at least 64 bytes.');
  }
  let pending = new Uint8Array(chunkBytes);
  let used = 0;
  for (const source of encodeWav16Chunks(L, R, fs, chunkBytes, metadata)) {
    let sourceOffset = 0;
    while (sourceOffset < source.length) {
      const take = Math.min(chunkBytes - used, source.length - sourceOffset);
      pending.set(source.subarray(sourceOffset, sourceOffset + take), used);
      used += take;
      sourceOffset += take;
      if (used === chunkBytes) {
        yield pending;
        pending = new Uint8Array(chunkBytes);
        used = 0;
      }
    }
  }
  if (used) yield pending.slice(0, used);
}

/** Materializes a small PCM16 stereo WAV/RF64 file into one Uint8Array. */
export function encodeWav16(L: Float32Array, R: Float32Array, fs = RATE, metadata?: WavInfoMetadata): Uint8Array {
  if (R.length !== L.length) throw new RangeError('Stereo PCM channels must have equal lengths.');
  const totalBytes = wav16Layout(L.length, wavInfoChunkByteLength(metadata)).totalBytes;
  const output = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of encodeWav16Chunks(L, R, fs, 96 * 1024, metadata)) {
    output.set(chunk, offset);
    offset += chunk.length;
  }
  return output;
}

// ───────── 5-полосный параметрический EQ ─────────────────────────────────────

export interface Eq5Bands {
  b1: number; // 80 Гц, low shelf
  b2: number; // 250 Гц, пиковый
  b3: number; // 1000 Гц, пиковый
  b4: number; // 4000 Гц, пиковый
  b5: number; // 12000 Гц, high shelf
}

/** Применяет 5-полосный параметрический EQ к стерео-буферу in-place. */
export function applyEq5(L: Float32Array, R: Float32Array, eq: Eq5Bands, fs = RATE): void {
  const chain: Bq[] = [];
  if (Math.abs(eq.b1) >= 0.1) chain.push(lowShelf(80, eq.b1, 0.7, fs));
  if (Math.abs(eq.b2) >= 0.1) chain.push(peaking(250, eq.b2, 0.9, fs));
  if (Math.abs(eq.b3) >= 0.1) chain.push(peaking(1000, eq.b3, 0.9, fs));
  if (Math.abs(eq.b4) >= 0.1) chain.push(peaking(4000, eq.b4, 0.9, fs));
  if (Math.abs(eq.b5) >= 0.1) chain.push(highShelf(12000, eq.b5, 0.7, fs));
  for (const c of chain) {
    filterInPlace(L, c);
    if (R.buffer !== L.buffer) filterInPlace(R, c);
  }
}

// ───────── Шумовой гейт ──────────────────────────────────────────────────────

export interface GateParams {
  threshold: number; // дБ, например −40
}

/** Шумовой гейт: 20 мс окна, RMS, сглаживание атаки 3 мс / спада 120 мс. */
export function applyGate(L: Float32Array, R: Float32Array | null, p: GateParams, fs = RATE): void {
  const fl = Math.round(fs * 0.02);
  const nf = Math.ceil(L.length / fl);
  const thr = Math.pow(10, p.threshold / 20);
  const target = new Float32Array(nf);
  for (let f = 0; f < nf; f++) {
    let sum = 0, cnt = 0;
    for (let i = f * fl; i < Math.min(L.length, (f + 1) * fl); i++) {
      const v = R ? (L[i] + R[i]) * 0.5 : L[i];
      sum += v * v; cnt++;
    }
    const rms = Math.sqrt(sum / Math.max(1, cnt));
    target[f] = rms >= thr ? 1 : Math.pow(rms / Math.max(1e-9, thr), 2);
  }
  const ka = 1 - Math.exp(-1 / (fs * 0.003));
  const kr = 1 - Math.exp(-1 / (fs * 0.12));
  let g = 1;
  for (let i = 0; i < L.length; i++) {
    const t = target[Math.min(nf - 1, Math.floor(i / fl))];
    g += (t - g) * (t > g ? ka : kr);
    L[i] *= g;
    if (R) R[i] *= g;
  }
}

// ───────── Хорус ─────────────────────────────────────────────────────────────

export interface ChorusParams {
  /** 0–100: глубина хоруса */
  depth: number;
}

/**
 * Стерео-хорус на основе двух LFO-модулированных линий задержки.
 * L: 7–14 мс  (LFO 0.9 Гц),  R: 11–22 мс  (LFO 1.2 Гц, сдвиг π).
 * При depth=0 сигнал не изменяется.
 */
export function applyChorus(L: Float32Array, R: Float32Array | null, p: ChorusParams, fs = RATE): void {
  const mix = Math.min(1, p.depth / 100);
  if (mix < 0.001) return;

  const maxDelayMs = 22;
  const bufLen = Math.ceil(fs * maxDelayMs / 1000) + 2;

  // Параметры LFO: [центр мс, глубина мс, скорость Гц, начальная фаза]
  const lfoL: [number, number, number, number] = [10.5, 3.5, 0.9, 0];
  const lfoR: [number, number, number, number] = [16.5, 5.5, 1.2, Math.PI];

  function processChannel(ch: Float32Array, lfo: [number, number, number, number]): void {
    const [cMs, dMs, rate, phase] = lfo;
    const cSmp = cMs * fs / 1000;
    const dSmp = dMs * fs / 1000;
    const dPhase = 2 * Math.PI * rate / fs;
    const buf = new Float32Array(bufLen);
    let writePtr = 0;
    let lfoPhase = phase;
    for (let i = 0; i < ch.length; i++) {
      const delaySmp = cSmp + dSmp * Math.sin(lfoPhase);
      lfoPhase += dPhase;
      buf[writePtr] = ch[i];
      const readPos = writePtr - delaySmp;
      const ri = Math.floor(readPos);
      const frac = readPos - ri;
      const a = buf[((ri % bufLen) + bufLen) % bufLen];
      const b = buf[((ri + 1) % bufLen + bufLen) % bufLen];
      const wet = a + frac * (b - a);
      ch[i] = ch[i] * (1 - mix * 0.5) + wet * mix * 0.5;
      writePtr = (writePtr + 1) % bufLen;
    }
  }

  processChannel(L, lfoL);
  if (R && R.buffer !== L.buffer) processChannel(R, lfoR);
}

// ───────── Дисторшн / сатурация ──────────────────────────────────────────────

export interface DriveParams {
  /** 0–100: сила насыщения */
  drive: number;
}

/**
 * Мягкий клиппинг (гиперболический тангенс) с компенсацией уровня.
 * При drive=0 сигнал не изменяется; при drive=100 — насыщенный перегруз.
 * Автоматически нормализует выход, чтобы громкость не взлетала.
 */
export function applyDrive(L: Float32Array, R: Float32Array | null, p: DriveParams, fs = RATE): void {
  void fs;
  if (p.drive < 0.5) return;
  // gain 1→20 (логарифмическая шкала)
  const gain = Math.pow(20, p.drive / 100);
  const compensate = 1 / Math.tanh(gain); // нормализация
  const process = (ch: Float32Array) => {
    for (let i = 0; i < ch.length; i++) {
      ch[i] = Math.tanh(ch[i] * gain) * compensate;
    }
  };
  process(L);
  if (R && R.buffer !== L.buffer) process(R);
}

// ───────── Флэнджер ──────────────────────────────────────────────────────────

export interface FlangerParams {
  /** 0–100: глубина флэнджера */
  depth: number;
}

/**
 * Флэнджер: LFO-модулированная задержка 0.5–5 мс с обратной связью.
 * L: LFO 0.5 Гц; R (если есть): LFO 0.5 Гц, сдвиг π (стерео-разбивка).
 * depth 0 → тихо; depth 100 → выраженный металлический свист.
 */
export function applyFlanger(L: Float32Array, R: Float32Array | null, p: FlangerParams, fs = RATE): void {
  const mix = Math.min(1, p.depth / 100);
  if (mix < 0.001) return;
  const feedback = mix * 0.65;
  const maxDelay = Math.ceil(fs * 0.005) + 2; // 5 мс макс.

  function processChannel(ch: Float32Array, phase: number): void {
    const buf = new Float32Array(maxDelay);
    let wp = 0;
    const dPhase = 2 * Math.PI * 0.5 / fs; // 0.5 Гц LFO
    let lfoP = phase;
    for (let i = 0; i < ch.length; i++) {
      // деlaySmp: 0.5–4.5 мс
      const delaySmp = (0.5 + 4 * (0.5 + 0.5 * Math.sin(lfoP))) * fs / 1000;
      lfoP += dPhase;
      buf[wp] = ch[i] + (buf[(wp - 1 + maxDelay) % maxDelay]) * feedback;
      const ri = Math.floor(wp - delaySmp);
      const frac = delaySmp - Math.floor(delaySmp);
      const a = buf[((ri % maxDelay) + maxDelay) % maxDelay];
      const b = buf[((ri + 1) % maxDelay + maxDelay) % maxDelay];
      const wet = a + frac * (b - a);
      ch[i] = ch[i] * (1 - mix * 0.5) + wet * mix * 0.5;
      wp = (wp + 1) % maxDelay;
    }
  }

  processChannel(L, 0);
  if (R && R.buffer !== L.buffer) processChannel(R, Math.PI);
}

// ───────── Транспозиция (pitch shift через ресемплинг) ───────────────────────

export interface PitchShiftResult {
  L: Float32Array;
  R: Float32Array | null;
}

/** Рассчитывает длину PCM после транспозиции, не выделяя буфер. */
export function pitchShiftLength(inputSamples: number, semitones: number): number {
  const samples = Number.isFinite(inputSamples) ? Math.max(0, Math.floor(inputSamples)) : 0;
  if (samples === 0) return 0;
  const shift = Number.isFinite(semitones) ? Math.max(-12, Math.min(12, semitones)) : 0;
  if (Math.abs(shift) < 0.05) return samples;
  return Math.max(1, Math.round(samples / Math.pow(2, shift / 12)));
}

/**
 * Пересчитывает длительность воспроизведения после изменения размера исходного буфера.
 * Сохраняет количество циклов для компактных повторяемых дорожек и ограничивает размер проекта.
 */
export function scalePlaybackLength(
  inputBufferSamples: number,
  inputPlaySamples: number,
  outputBufferSamples: number,
  maxSamples = Number.MAX_SAFE_INTEGER,
): number {
  const source = Number.isFinite(inputBufferSamples) ? Math.max(0, Math.floor(inputBufferSamples)) : 0;
  const play = Number.isFinite(inputPlaySamples) ? Math.max(0, Math.floor(inputPlaySamples)) : 0;
  const output = Number.isFinite(outputBufferSamples) ? Math.max(0, Math.floor(outputBufferSamples)) : 0;
  const limit = Number.isFinite(maxSamples) ? Math.max(0, Math.floor(maxSamples)) : Number.MAX_SAFE_INTEGER;
  if (source === 0 || play === 0 || output === 0 || limit === 0) return 0;
  return Math.min(limit, Math.round((play * output) / source));
}

/**
 * Транспозиция на N полутонов через линейную интерполяцию ресемплинга.
 * Возвращает новые буферы другой длины (короче при +, длиннее при −).
 * При semitones=0 возвращает те же буферы без обработки.
 */
export function applyPitchShift(
  L: Float32Array,
  R: Float32Array | null,
  semitones: number,
): PitchShiftResult {
  const shift = Number.isFinite(semitones) ? Math.max(-12, Math.min(12, semitones)) : 0;
  if (Math.abs(shift) < 0.05) return { L, R };
  const ratio = Math.pow(2, shift / 12); // >1 → выше (короче), <1 → ниже (длиннее)
  const outLen = pitchShiftLength(L.length, shift);

  // Оконный sinc-фильтр перед изменением частоты дискретизации подавляет алиасинг
  // при повышении тона. Таблица фаз общая для L/R: коэффициенты не пересчитываются на каждый отсчёт.
  const taps = 25;
  const half = Math.floor(taps / 2);
  const phaseCount = 128;
  const cutoff = Math.min(1, 1 / ratio) * 0.94;
  const kernel = new Float32Array(phaseCount * taps);
  for (let phase = 0; phase < phaseCount; phase++) {
    const fraction = phase / phaseCount;
    let sum = 0;
    for (let tap = 0; tap < taps; tap++) {
      const distance = tap - half - fraction;
      const windowPosition = distance / (half + 1);
      const window = Math.abs(windowPosition) >= 1
        ? 0
        : 0.42 + 0.5 * Math.cos(Math.PI * windowPosition) + 0.08 * Math.cos(2 * Math.PI * windowPosition);
      const x = cutoff * distance;
      const sinc = Math.abs(x) < 1e-8 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x);
      const coefficient = cutoff * sinc * window;
      kernel[phase * taps + tap] = coefficient;
      sum += coefficient;
    }
    if (Math.abs(sum) > 1e-12) {
      for (let tap = 0; tap < taps; tap++) kernel[phase * taps + tap] /= sum;
    }
  }

  function resample(src: Float32Array): Float32Array {
    const out = new Float32Array(outLen);
    if (!src.length || !outLen) return out;
    for (let i = 0; i < outLen; i++) {
      const pos = i * ratio;
      const center = Math.floor(pos);
      const phase = Math.min(phaseCount - 1, Math.floor((pos - center) * phaseCount));
      const kernelOffset = phase * taps;
      let sample = 0;
      for (let tap = 0; tap < taps; tap++) {
        const sourceAt = Math.max(0, Math.min(src.length - 1, center + tap - half));
        sample += src[sourceAt] * kernel[kernelOffset + tap];
      }
      out[i] = sample;
    }
    return out;
  }

  return {
    L: resample(L),
    R: R && R.buffer !== L.buffer ? resample(R) : null,
  };
}
