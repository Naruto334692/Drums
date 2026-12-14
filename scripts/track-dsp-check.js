'use strict';
const fs = require('node:fs');
const DSP = require('../src/track/dsp.js');
const trackAppSource = fs.readFileSync('src/track/app.js', 'utf8');
let failures = 0;
function check(name, condition, detail) {
  console.log((condition ? 'OK   ' : 'FAIL ') + name + (detail ? ' — ' + detail : ''));
  if (!condition) failures++;
}
function maxDifference(a, b) {
  if (a.length !== b.length) return Infinity;
  let max = 0;
  for (let i = 0; i < a.length; i++) {
    const d = Math.abs(a[i] - b[i]);
    if (d > max) max = d;
  }
  return max;
}

const mono = new Float32Array(4096);
mono[128] = 0.75;
check('Worker transfer uses a standalone copy for mono so playback AudioBuffer stays attached',
  trackAppSource.includes('chans.length === 1 ? Float32Array.from(chans[0]) : DSP.toMono(chans)'));
check('analysis Worker object URLs are revoked on success and fallback',
  trackAppSource.includes('URL.revokeObjectURL(workerUrl)') &&
  trackAppSource.includes('releaseWorkerUrl();'));
check('single-channel Float32 input is reused without a second full-size copy',
  DSP.toMono([mono]) === mono);

const left = Float32Array.from([1, 0.5, -0.5]);
const right = Float32Array.from([-1, 0.5, 0.5]);
const stereoMono = DSP.toMono([left, right]);
check('stereo downmix still averages channels correctly',
  stereoMono.length === 3 &&
  stereoMono[0] === 0 &&
  stereoMono[1] === 0.5 &&
  stereoMono[2] === 0);

check('Long-track playback never clamps a late position to the last percussion sample',
  trackAppSource.includes('position >= S.perc.duration - 1 / S.perc.sampleRate') &&
  trackAppSource.includes('var p = createPercussionSource(ctx, S.pGain, t0, pos);'));
check('Percussion loop bounds are enabled only when the loop fits the analyzed buffer',
  trackAppSource.includes('S.loopB <= S.perc.duration') &&
  trackAppSource.includes('source.loopEnd = S.loopB;'));
check('Offline preview uses the same safe percussion source for long tracks',
  trackAppSource.includes('createPercussionSource(oc, gp, 0, startPos);'));

const dspSource = fs.readFileSync('src/track/dsp.js', 'utf8');
const hpssStart = dspSource.indexOf('function hpss(x, opts)');
const hpssEnd = dspSource.indexOf('function hpssChunked', hpssStart);
const hpssBody = dspSource.slice(hpssStart, hpssEnd > hpssStart ? hpssEnd : undefined);
const framePairLoop = hpssBody.indexOf('for (var t2 = 0; t2 < F; t2 += 2)');
check('HPSS FFT scratch arrays are allocated once outside the frame loop',
  framePairLoop > 0 &&
  hpssBody.indexOf('var zr = new Float64Array(N);') >= 0 &&
  hpssBody.indexOf('var zi = new Float64Array(N);') >= 0 &&
  hpssBody.indexOf('var zr = new Float64Array(N);') < framePairLoop &&
  hpssBody.indexOf('var zi = new Float64Array(N);') < framePairLoop);
check('HPSS uses bounded one-minute cores with sufficient overlap',
  DSP.HPSS_CHUNK_SECONDS === 60 &&
  DSP.HPSS_GUARD_FRAMES === 64 &&
  DSP.HPSS_GUARD_FRAMES * DSP.HOP >= 16 * DSP.HOP);

const durationSeconds = 61;
const input = new Float32Array(durationSeconds * DSP.FS);
for (let beat = 0; beat < durationSeconds * 2; beat++) {
  const start = beat * (DSP.FS / 2);
  for (let n = 0; n < 320 && start + n < input.length; n++) {
    input[start + n] += (0.8 * Math.exp(-n / 70) * Math.sin((2 * Math.PI * 95 * n) / DSP.FS));
  }
  for (let n = 0; n < 1000 && start + 5000 + n < input.length; n++) {
    input[start + 5000 + n] += 0.04 * Math.sin((2 * Math.PI * 1700 * n) / DSP.FS);
  }
}
const options = { harmHalf: 16, percHalf: 8 };
const reference = DSP.hpss(input, options);
const progress = [];
const chunked = DSP.hpssChunked(input, {
  harmHalf: 16,
  percHalf: 8,
  report: value => progress.push(value),
});
const difference = maxDifference(reference.perc, chunked.perc);
check('chunked HPSS preserves the percussion signal across segment boundaries',
  Number.isFinite(difference) && difference < 1e-5,
  'max |Δ|=' + difference.toExponential(2));
check('chunked HPSS keeps the full signal length',
  chunked.perc.length === input.length);
check('chunked HPSS reports monotonic progress from 0 to 1',
  progress.length > 2 &&
  progress[0] >= 0 &&
  progress[progress.length - 1] === 1 &&
  progress.every((v, i) => i === 0 || v >= progress[i - 1]));

// Synthetic 123.4 BPM kick/snare-like train verifies the speed-up keeps tempo accurate.
function makeClickTrain(seconds, bpm) {
  const samples = new Float32Array(Math.floor(seconds * DSP.FS));
  const period = DSP.FS * 60 / bpm;
  for (let beat = 0; beat * period < samples.length; beat++) {
    const start = Math.round(beat * period);
    for (let n = 0; n < 1800 && start + n < samples.length; n++) {
      const t = n / DSP.FS;
      samples[start + n] +=
        0.8 * Math.exp(-t / 0.018) * Math.sin(2 * Math.PI * 72 * t) +
        0.16 * Math.exp(-t / 0.006) * Math.sin(2 * Math.PI * 2100 * t);
    }
  }
  return samples;
}
check('tempo autocorrelation uses every other already-smoothed novelty frame',
  DSP.ACF_SAMPLE_STRIDE === 2);
const tempoSignal = makeClickTrain(45, 123.4);
const tempoStarted = Date.now();
const tempoResult = DSP.findTempo(new Float32Array(0), DSP.FS / DSP.HOP, tempoSignal, null);
const tempoMs = Date.now() - tempoStarted;
check('tempo detection stays within 1 BPM on a 123.4 BPM synthetic track',
  !!tempoResult && Math.abs(tempoResult.bpm - 123.4) <= 1,
  tempoResult ? 'detected ' + tempoResult.bpm.toFixed(2) + ' BPM' : 'no tempo detected');
check('tempo detection returns a finite beat offset',
  !!tempoResult && Number.isFinite(tempoResult.offset) &&
  tempoResult.offset >= 0 && tempoResult.offset < 60 / tempoResult.bpm,
  tempoResult ? 'time ' + tempoMs + ' ms' : '');

if (failures) {
  console.error('Track DSP checks failed: ' + failures);
  process.exitCode = 1;
} else {
  console.log('All track DSP checks passed.');
}
