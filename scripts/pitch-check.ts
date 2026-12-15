// Проверка определения высоты для тюнера на синтезированных струнах. Сборка и запуск: см. README («Проверки»)
// проверка детектора на звуках, которые рисует наш же синтезатор струн (с реальной смесью гармоник)
import { renderPiece, SR } from '../src/music/audio';
import { midiFreq } from '../src/music/core';
// eslint-disable-next-line
const Pitch = require('../src/tuner/pitch.js');

function pcmOf(wav: Uint8Array): Float32Array {
  const dv = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
  const n = (wav.length - 44) / 2; const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = dv.getInt16(44 + i * 2, true) / 32768;
  return out;
}
// пересчёт частоты дискретизации (линейно) — тюнер получает 44100 или 48000
function resampleTo(x: Float32Array, from: number, to: number, cents = 0): Float32Array {
  const ratio = (from / to) * Math.pow(2, cents / 1200);
  const n = Math.floor((x.length - 2) / ratio);
  const y = new Float32Array(n);
  for (let i = 0; i < n; i++) { const p = i * ratio; const k = Math.floor(p); const f = p - k; y[i] = x[k] * (1 - f) + x[k + 1] * f; }
  return y;
}
const cents = (f: number, ref: number) => 1200 * Math.log2(f / ref);
let worst = 0, fails = 0, total = 0;
const rows: string[] = [];
const cases: [string, 'gt' | 'eg' | 'bs', number[], number, number][] = [
  ['гитара', 'gt', [40, 45, 50, 55, 59, 64], 60, 1400],
  ['электро', 'eg', [40, 45, 50, 55, 59, 64], 60, 1400],
  ['бас', 'bs', [28, 33, 38, 43, 23], 28, 400],
];
for (const [name, inst, ms, fmin, fmax] of cases) {
  for (const m of ms) {
    for (const outSr of [44100, 48000]) {
      for (const off of [0, -25, 18]) {
        const sc: any = { inst, beats: 4, bars: 1, key: { sharps: 0, minor: false, label: '' }, evs: [{ t: 0, d: 48, n: [{ m, l: 0, a: 0, o: 4 }] }] };
        const x = pcmOf(renderPiece(sc, 60, false).wav);
        const y = resampleTo(x, SR, outSr, off);
        const target = midiFreq(m) * Math.pow(2, off / 1200);
        // окна в разных местах звучания: сразу после атаки и позже
        for (const at of [0.15, 0.5, 1.0]) {
          const start = Math.round(at * outSr);
          const frame = y.subarray(start, start + 8192);
          const r = Pitch.detect(frame, outSr, fmin, fmax);
          total++;
          const err = r.freq ? cents(r.freq, target) : NaN;
          if (!r.freq || Math.abs(err) > 3) { fails++; rows.push(`${name} m${m} sr${outSr} off${off} t${at}: ${r.freq ? r.freq.toFixed(2) : 'нет'} Гц (ждали ${target.toFixed(2)}) err ${err.toFixed(1)}ц clarity ${r.clarity.toFixed(2)} rms ${r.rms.toFixed(4)}`); }
          else worst = Math.max(worst, Math.abs(err));
        }
      }
    }
  }
}
console.log('кадров', total, 'ошибок >3 цента или без ответа', fails, 'худшая из верных', worst.toFixed(2), 'ц');
rows.slice(0, 25).forEach((r) => console.log(r));
// тишина и шум
const sil = new Float32Array(8192);
console.log('тишина →', Pitch.detect(sil, 48000, 60, 1400).freq);
const noise = new Float32Array(8192); let s = 1; for (let i = 0; i < noise.length; i++) { s = (s * 1664525 + 1013904223) >>> 0; noise[i] = ((s / 4294967296) - 0.5) * 0.2; }
console.log('шум →', Pitch.detect(noise, 48000, 60, 1400).freq, 'clarity', Pitch.detect(noise, 48000, 60, 1400).clarity.toFixed(2));

// слабая основная частота (как у низких струн на телефонном микрофоне) и шум комнаты
{
  let bad = 0, n = 0;
  for (const f0 of [41.2, 55, 73.4, 82.41, 110, 146.8, 196, 246.9, 329.6, 440, 659]) {
    for (const sr of [44100, 48000]) {
      for (const [a1, noiseLvl] of [[0.15, 0], [0.15, 0.05], [1, 0.1], [0.05, 0.03]] as [number, number][]) {
        const x = new Float32Array(8192); let sd = 7;
        for (let i = 0; i < x.length; i++) {
          let v = 0;
          for (let h = 1; h <= 8; h++) v += (h === 1 ? a1 : 1 / h) * Math.sin((2 * Math.PI * f0 * h * i) / sr + h);
          sd = (sd * 1664525 + 1013904223) >>> 0;
          x[i] = v * 0.12 + ((sd / 4294967296) - 0.5) * noiseLvl;
        }
        const r = Pitch.detect(x, sr, f0 < 60 ? 28 : 60, f0 < 60 ? 400 : 1400);
        n++;
        const e = r.freq ? cents(r.freq, f0) : NaN;
        if (!r.freq || Math.abs(e) > 5) { bad++; console.log('слабая основная', f0, sr, 'a1', a1, 'шум', noiseLvl, '→', r.freq.toFixed(2), 'err', e.toFixed(1), 'clarity', r.clarity.toFixed(2)); }
      }
    }
  }
  console.log('слабая основная/шум: кадров', n, 'ошибок', bad);
}
