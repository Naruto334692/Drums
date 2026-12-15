// Проверка звука: высота нот, скорость расчёта, громкость. Сборка и запуск: см. README («Проверки»)
import { getPiece, totalOf } from '../src/music/catalog';
import { renderPiece, resetAudioCache, SR, type Timbre } from '../src/music/audio';
import { midiFreq, PPQ, type Score, type InstId } from '../src/music/core';

function pcmOf(wav: Uint8Array): Float32Array {
  const dv = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
  const channels = dv.getUint16(22, true);
  const n = (wav.length - 44) / (2 * channels);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = dv.getInt16(44 + i * channels * 2, true) / 32768;
  return out;
}
// высота по автокорреляции с параболической интерполяцией
function pitch(x: Float32Array, from: number, len: number, fmin: number, fmax: number): number {
  const lagMin = Math.floor(SR / fmax), lagMax = Math.ceil(SR / fmin);
  let best = 0, bl = lagMin;
  const r: number[] = [];
  for (let lag = lagMin - 1; lag <= lagMax + 1; lag++) {
    let s = 0; for (let i = 0; i < len; i++) s += x[from + i] * x[from + i + lag];
    r[lag] = s;
  }
  for (let lag = lagMin; lag <= lagMax; lag++) if (r[lag] > best && r[lag] >= r[lag - 1] && r[lag] >= r[lag + 1]) { best = r[lag]; bl = lag; }
  const a = r[bl - 1], b = r[bl], c = r[bl + 1];
  const d = (a - 2 * b + c);
  const off = d ? 0.5 * (a - c) / d : 0;
  return SR / (bl + off);
}
const cents = (f: number, ref: number) => 1200 * Math.log2(f / ref);

function single(inst: InstId, m: number, bpm = 60): Score {
  return { inst, beats: 4, bars: 1, key: { sharps: 0, minor: false } as any, evs: [{ t: 0, d: 48, n: [{ m, l: 0, a: 0, o: 4 }] }] } as any;
}
console.log('--- точность высоты ---');
let worst = 0;
for (const [inst, ms] of [['gt', [40, 45, 52, 57, 64, 76]], ['eg', [40, 52, 64, 76]], ['bs', [28, 33, 40, 43, 55]], ['sy', [36, 48, 60, 69, 84, 96]]] as [InstId, number[]][]) {
  for (const m of ms) {
    for (const tb of (inst === 'sy' ? ['piano', 'organ', 'pad'] : ['piano']) as Timbre[]) {
      const r = renderPiece(single(inst, m), 60, false, tb);
      const x = pcmOf(r.wav);
      const f0 = midiFreq(m);
      const start = Math.round(0.12 * SR);
      const len = Math.round(Math.max(0.12, Math.min(0.3, 12 / f0)) * SR);
      const f = pitch(x, start, len, f0 * 0.7, f0 * 1.4);
      const c = cents(f, f0);
      worst = Math.max(worst, Math.abs(c));
      console.log(inst, tb, 'midi', m, f0.toFixed(1), 'Hz →', f.toFixed(1), 'Hz', c.toFixed(1), 'ц', Math.abs(c) > 8 ? '  <<<<<' : '');
    }
  }
}
console.log('худшее отклонение, центов:', worst.toFixed(1));

console.log('--- скорость и громкость ---');
for (const inst of ['gt', 'eg', 'bs', 'sy'] as InstId[]) {
  const tot = totalOf(inst);
  let maxMs = 0, sumMs = 0, cnt = 0, clip = 0, quiet = 0, maxN = 0, maxBytes = 0, nan = 0;
  let worstId = 0;
  for (let n = 1; n <= tot; n += 37) {
    const p = getPiece(inst, n)!;
    for (const bpm of [40, p.bpm]) {
      if (process.argv[2] === 'cold') resetAudioCache();
      const t0 = performance.now();
      const r = renderPiece(p.score, bpm, true, 'piano');
      const ms = performance.now() - t0;
      sumMs += ms; cnt++;
      if (ms > maxMs) { maxMs = ms; worstId = n; }
      maxBytes = Math.max(maxBytes, r.wav.length);
      const x = pcmOf(r.wav);
      let pk = 0, rms = 0;
      for (let i = 0; i < x.length; i++) { pk = Math.max(pk, Math.abs(x[i])); rms += x[i] * x[i]; if (Number.isNaN(x[i])) nan++; }
      rms = Math.sqrt(rms / x.length);
      if (pk > 0.97) clip++;
      if (rms < 0.02) quiet++;
      maxN = Math.max(maxN, r.onsets.length);
    }
  }
  console.log(inst, 'шт', cnt, 'среднее мс', (sumMs / cnt).toFixed(0), 'макс мс', maxMs.toFixed(0), '(№' + worstId + ')', 'макс МБ', (maxBytes / 1048576).toFixed(2), 'клип', clip, 'тихих', quiet, 'NaN', nan);
}
