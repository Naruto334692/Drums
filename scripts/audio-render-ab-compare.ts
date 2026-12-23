import { getPiece, INSTRUMENTS, totalOf } from '../src/music/catalog';
import { inspectPcmWav } from '../src/music/wav';
import type { Score } from '../src/music/core';
import type { Timbre } from '../src/music/audio';

declare const require: (path: string) => unknown;

type AudioApi = {
  renderPiece(score: Score, bpm: number, metronome: boolean, timbre: Timbre): { wav: Uint8Array };
  resetAudioCache(): void;
};

// These two bundles are compiled from main and the PR source by the workflow.
// Both run in this one Node process, on the same runner and against identical scores.
const baseline = require('/tmp/audio-baseline-audio.cjs') as AudioApi;
const candidate = require('/tmp/audio-candidate-audio.cjs') as AudioApi;

const SAMPLES = 31;
const timbre: Timbre = 'piano';

function check(label: string, value: boolean): void {
  if (!value) throw new Error(label);
}

function forceGc(): void {
  const gc = (globalThis as typeof globalThis & { gc?: () => void }).gc;
  if (!gc) throw new Error('Run this benchmark with node --expose-gc');
  gc();
}

function measure<T>(fn: () => T): { value: T; ms: number } {
  // Keep garbage collection outside the timed interval so one implementation
  // is not penalized merely because the previous render filled the young heap.
  forceGc();
  const started = performance.now();
  const value = fn();
  return { value, ms: performance.now() - started };
}

function percentile(values: number[], p: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1));
  return sorted[index] ?? 0;
}

function bytesEqual(left: Uint8Array, right: Uint8Array): boolean {
  if (left.byteLength !== right.byteLength) return false;
  for (let i = 0; i < left.byteLength; i++) {
    if (left[i] !== right[i]) return false;
  }
  return true;
}

function metrics(base: number[], next: number[]) {
  const baseMedian = percentile(base, 0.5);
  const nextMedian = percentile(next, 0.5);
  return {
    baselineMedianMs: Number(baseMedian.toFixed(3)),
    candidateMedianMs: Number(nextMedian.toFixed(3)),
    medianChangePercent: Number(((nextMedian / baseMedian - 1) * 100).toFixed(2)),
    baselineP95Ms: Number(percentile(base, 0.95).toFixed(3)),
    candidateP95Ms: Number(percentile(next, 0.95).toFixed(3)),
  };
}

const all = {
  baselineCold: [] as number[],
  candidateCold: [] as number[],
  baselineWarm: [] as number[],
  candidateWarm: [] as number[],
};

check('benchmark process exposes explicit garbage collection',
  typeof (globalThis as typeof globalThis & { gc?: () => void }).gc === 'function');

for (const instrument of INSTRUMENTS) {
  const lessonNumber = Math.ceil(totalOf(instrument.id) / 2);
  const piece = getPiece(instrument.id, lessonNumber);
  check(instrument.name + ': representative middle lesson exists', !!piece);
  if (!piece) continue;

  const baseCold: number[] = [];
  const candidateCold: number[] = [];
  const baseWarm: number[] = [];
  const candidateWarm: number[] = [];
  let baseReference: Uint8Array | null = null;
  let candidateReference: Uint8Array | null = null;

  // Pre-JIT both implementations and exercise the note cache before timing.
  // Caches are reset again at the start of every measured cold sample below.
  for (let warmup = 0; warmup < 5; warmup++) {
    baseline.resetAudioCache();
    candidate.resetAudioCache();
    if (warmup % 2 === 0) {
      baseline.renderPiece(piece.score, piece.bpm, false, timbre);
      candidate.renderPiece(piece.score, piece.bpm, false, timbre);
      candidate.renderPiece(piece.score, piece.bpm, false, timbre);
      baseline.renderPiece(piece.score, piece.bpm, false, timbre);
    } else {
      candidate.renderPiece(piece.score, piece.bpm, false, timbre);
      baseline.renderPiece(piece.score, piece.bpm, false, timbre);
      baseline.renderPiece(piece.score, piece.bpm, false, timbre);
      candidate.renderPiece(piece.score, piece.bpm, false, timbre);
    }
  }

  for (let sample = 0; sample < SAMPLES; sample++) {
    baseline.resetAudioCache();
    candidate.resetAudioCache();

    type MeasuredRender = { value: { wav: Uint8Array }; ms: number };
    let bCold: MeasuredRender;
    let cCold: MeasuredRender;
    // Alternate execution order to reduce systematic first/second-run bias.
    if (sample % 2 === 0) {
      bCold = measure(() => baseline.renderPiece(piece.score, piece.bpm, false, timbre));
      cCold = measure(() => candidate.renderPiece(piece.score, piece.bpm, false, timbre));
    } else {
      cCold = measure(() => candidate.renderPiece(piece.score, piece.bpm, false, timbre));
      bCold = measure(() => baseline.renderPiece(piece.score, piece.bpm, false, timbre));
    }
    check(instrument.name + ': cold WAVs are byte-identical across implementations',
      bytesEqual(bCold.value.wav, cCold.value.wav));
    if (baseReference === null) baseReference = bCold.value.wav;
    if (candidateReference === null) candidateReference = cCold.value.wav;
    check(instrument.name + ': baseline output is deterministic', bytesEqual(baseReference, bCold.value.wav));
    check(instrument.name + ': candidate output is deterministic', bytesEqual(candidateReference, cCold.value.wav));

    let bWarm: MeasuredRender;
    let cWarm: MeasuredRender;
    if (sample % 2 === 0) {
      cWarm = measure(() => candidate.renderPiece(piece.score, piece.bpm, false, timbre));
      bWarm = measure(() => baseline.renderPiece(piece.score, piece.bpm, false, timbre));
    } else {
      bWarm = measure(() => baseline.renderPiece(piece.score, piece.bpm, false, timbre));
      cWarm = measure(() => candidate.renderPiece(piece.score, piece.bpm, false, timbre));
    }
    check(instrument.name + ': warm WAVs are byte-identical across implementations',
      bytesEqual(bWarm.value.wav, cWarm.value.wav));

    const wav = inspectPcmWav(bCold.value.wav);
    check(instrument.name + ': output remains stereo PCM16 at 32 kHz',
      wav.channels === 2 && wav.sampleRate === 32_000 && wav.bitsPerSample === 16);

    baseCold.push(bCold.ms);
    candidateCold.push(cCold.ms);
    baseWarm.push(bWarm.ms);
    candidateWarm.push(cWarm.ms);
  }

  all.baselineCold.push(...baseCold);
  all.candidateCold.push(...candidateCold);
  all.baselineWarm.push(...baseWarm);
  all.candidateWarm.push(...candidateWarm);

  console.log('AB_INSTRUMENT', JSON.stringify({
    instrument: instrument.id,
    samples: SAMPLES,
    wavBytes: baseReference?.byteLength ?? 0,
    cold: metrics(baseCold, candidateCold),
    warm: metrics(baseWarm, candidateWarm),
    wavIdentical: true,
  }));
}

// Organ uses the same partial-oscillator path as piano, so measure it separately
// instead of treating the keyboard's piano preset as representative of every timbre.
const keyboardPiece = getPiece('sy', Math.ceil(totalOf('sy') / 2));
check('representative keyboard lesson exists for organ benchmark', !!keyboardPiece);
if (keyboardPiece) {
  const organ: Timbre = 'organ';
  const baseCold: number[] = [];
  const candidateCold: number[] = [];
  const baseWarm: number[] = [];
  const candidateWarm: number[] = [];
  let baseReference: Uint8Array | null = null;
  let candidateReference: Uint8Array | null = null;

  for (let warmup = 0; warmup < 5; warmup++) {
    baseline.resetAudioCache();
    candidate.resetAudioCache();
    if (warmup % 2 === 0) {
      baseline.renderPiece(keyboardPiece.score, keyboardPiece.bpm, false, organ);
      candidate.renderPiece(keyboardPiece.score, keyboardPiece.bpm, false, organ);
      candidate.renderPiece(keyboardPiece.score, keyboardPiece.bpm, false, organ);
      baseline.renderPiece(keyboardPiece.score, keyboardPiece.bpm, false, organ);
    } else {
      candidate.renderPiece(keyboardPiece.score, keyboardPiece.bpm, false, organ);
      baseline.renderPiece(keyboardPiece.score, keyboardPiece.bpm, false, organ);
      baseline.renderPiece(keyboardPiece.score, keyboardPiece.bpm, false, organ);
      candidate.renderPiece(keyboardPiece.score, keyboardPiece.bpm, false, organ);
    }
  }

  for (let sample = 0; sample < SAMPLES; sample++) {
    baseline.resetAudioCache();
    candidate.resetAudioCache();

    type MeasuredOrgan = { value: { wav: Uint8Array }; ms: number };
    let bCold: MeasuredOrgan;
    let cCold: MeasuredOrgan;
    if (sample % 2 === 0) {
      bCold = measure(() => baseline.renderPiece(keyboardPiece.score, keyboardPiece.bpm, false, organ));
      cCold = measure(() => candidate.renderPiece(keyboardPiece.score, keyboardPiece.bpm, false, organ));
    } else {
      cCold = measure(() => candidate.renderPiece(keyboardPiece.score, keyboardPiece.bpm, false, organ));
      bCold = measure(() => baseline.renderPiece(keyboardPiece.score, keyboardPiece.bpm, false, organ));
    }
    check('organ: cold WAVs are byte-identical across implementations',
      bytesEqual(bCold.value.wav, cCold.value.wav));
    if (baseReference === null) baseReference = bCold.value.wav;
    if (candidateReference === null) candidateReference = cCold.value.wav;
    check('organ: baseline output is deterministic', bytesEqual(baseReference, bCold.value.wav));
    check('organ: candidate output is deterministic', bytesEqual(candidateReference, cCold.value.wav));

    let bWarm: MeasuredOrgan;
    let cWarm: MeasuredOrgan;
    if (sample % 2 === 0) {
      cWarm = measure(() => candidate.renderPiece(keyboardPiece.score, keyboardPiece.bpm, false, organ));
      bWarm = measure(() => baseline.renderPiece(keyboardPiece.score, keyboardPiece.bpm, false, organ));
    } else {
      bWarm = measure(() => baseline.renderPiece(keyboardPiece.score, keyboardPiece.bpm, false, organ));
      cWarm = measure(() => candidate.renderPiece(keyboardPiece.score, keyboardPiece.bpm, false, organ));
    }
    check('organ: warm WAVs are byte-identical across implementations',
      bytesEqual(bWarm.value.wav, cWarm.value.wav));

    const wav = inspectPcmWav(bCold.value.wav);
    check('organ: output remains stereo PCM16 at 32 kHz',
      wav.channels === 2 && wav.sampleRate === 32_000 && wav.bitsPerSample === 16);

    baseCold.push(bCold.ms);
    candidateCold.push(cCold.ms);
    baseWarm.push(bWarm.ms);
    candidateWarm.push(cWarm.ms);
  }

  all.baselineCold.push(...baseCold);
  all.candidateCold.push(...candidateCold);
  all.baselineWarm.push(...baseWarm);
  all.candidateWarm.push(...candidateWarm);

  console.log('AB_INSTRUMENT', JSON.stringify({
    instrument: 'sy:organ',
    samples: SAMPLES,
    wavBytes: baseReference?.byteLength ?? 0,
    cold: metrics(baseCold, candidateCold),
    warm: metrics(baseWarm, candidateWarm),
    wavIdentical: true,
  }));
}

check('all instruments and keyboard organ were compared', all.baselineCold.length === (INSTRUMENTS.length + 1) * SAMPLES);
console.log('AB_SUMMARY', JSON.stringify({
  environment: 'one GitHub Actions runner, same Node process, alternating execution order',
  samplesPerInstrument: SAMPLES,
  cold: metrics(all.baselineCold, all.candidateCold),
  warm: metrics(all.baselineWarm, all.candidateWarm),
  allColdAndWarmWavBytesIdentical: true,
}));
