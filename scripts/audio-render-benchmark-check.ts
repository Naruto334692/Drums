import { getPiece, INSTRUMENTS, totalOf } from '../src/music/catalog';
import { renderPiece, renderPieceCached, resetAudioCache, type Timbre } from '../src/music/audio';
import { inspectPcmWav } from '../src/music/wav';

interface Timing {
  label: string;
  ms: number;
}

function check(label: string, value: boolean): void {
  console.log((value ? 'OK   ' : 'FAIL ') + label);
  if (!value) throw new Error(label);
}

function measure<T>(fn: () => T): { value: T; ms: number } {
  const started = performance.now();
  const value = fn();
  return { value, ms: performance.now() - started };
}

function percentile(values: number[], p: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1));
  return sorted[index] ?? 0;
}

const BENCHMARK_SAMPLES = 7;
const coldTimes: number[] = [];
const warmTimes: number[] = [];
const hitTimes: number[] = [];
const timbre: Timbre = 'piano';

function bytesEqual(left: Uint8Array, right: Uint8Array): boolean {
  if (left.byteLength !== right.byteLength) return false;
  for (let index = 0; index < left.byteLength; index++) {
    if (left[index] !== right[index]) return false;
  }
  return true;
}

for (const instrument of INSTRUMENTS) {
  const lessonNumber = Math.ceil(totalOf(instrument.id) / 2);
  const piece = getPiece(instrument.id, lessonNumber);
  check(instrument.name + ': representative middle lesson exists', !!piece);
  if (!piece) continue;

  const instrumentCold: number[] = [];
  const instrumentWarm: number[] = [];
  let referenceWav: Uint8Array | null = null;
  let referenceFrameCount = 0;
  let wavBytes = 0;
  let durationSeconds = 0;

  for (let sample = 0; sample < BENCHMARK_SAMPLES; sample++) {
    // A cold sample starts with an empty note cache; the following warm sample
    // renders the same lesson against the note buffers just produced.
    resetAudioCache();
    const cold = measure(() => renderPiece(piece.score, piece.bpm, false, timbre));
    const coldInfo = inspectPcmWav(cold.value.wav);
    check(instrument.name + ': cold render produces valid stereo PCM16 WAV',
      coldInfo.channels === 2 && coldInfo.sampleRate === 32_000 &&
      coldInfo.bitsPerSample === 16 && coldInfo.durationSeconds >= 10);
    instrumentCold.push(cold.ms);

    const warm = measure(() => renderPiece(piece.score, piece.bpm, false, timbre));
    const warmInfo = inspectPcmWav(warm.value.wav);
    check(instrument.name + ': warm note-cache render preserves WAV format and duration',
      warmInfo.channels === coldInfo.channels &&
      warmInfo.sampleRate === coldInfo.sampleRate &&
      warmInfo.frameCount === coldInfo.frameCount);
    instrumentWarm.push(warm.ms);

    if (referenceWav === null) {
      referenceWav = cold.value.wav;
      referenceFrameCount = coldInfo.frameCount;
      wavBytes = cold.value.wav.byteLength;
      durationSeconds = coldInfo.durationSeconds;
    }
    check(instrument.name + ': cold render is byte-identical across repeated samples',
      bytesEqual(referenceWav, cold.value.wav));
    check(instrument.name + ': warm note-cache render is byte-identical to cold render',
      bytesEqual(cold.value.wav, warm.value.wav));
  }

  const cachedFirst = measure(() => renderPieceCached(piece.score, piece.bpm, false, timbre));
  const cachedHit = measure(() => renderPieceCached(piece.score, piece.bpm, false, timbre));
  check(instrument.name + ': complete lesson WAV cache returns the same rendered buffer',
    cachedFirst.value === cachedHit.value);

  coldTimes.push(...instrumentCold);
  warmTimes.push(...instrumentWarm);
  hitTimes.push(cachedHit.ms);

  console.log(
    'RENDER_TIMING',
    JSON.stringify({
      instrument: instrument.id,
      lessonNumber,
      samples: BENCHMARK_SAMPLES,
      wavBytes,
      frameCount: referenceFrameCount,
      durationSeconds: Number(durationSeconds.toFixed(2)),
      coldMedianMs: Number(percentile(instrumentCold, 0.5).toFixed(3)),
      coldP95Ms: Number(percentile(instrumentCold, 0.95).toFixed(3)),
      warmMedianMs: Number(percentile(instrumentWarm, 0.5).toFixed(3)),
      warmP95Ms: Number(percentile(instrumentWarm, 0.95).toFixed(3)),
      wavCacheHitMs: Number(cachedHit.ms.toFixed(3)),
    }),
  );
}

check('benchmark captured all four instruments with repeated samples',
  coldTimes.length === INSTRUMENTS.length * BENCHMARK_SAMPLES &&
  warmTimes.length === INSTRUMENTS.length * BENCHMARK_SAMPLES &&
  hitTimes.length === INSTRUMENTS.length);

console.log(
  'RENDER_BENCHMARK_SUMMARY',
  JSON.stringify({
    environment: 'GitHub Actions runner (not a physical phone)',
    samplesPerInstrument: BENCHMARK_SAMPLES,
    totalColdSamples: coldTimes.length,
    totalWarmSamples: warmTimes.length,
    coldMedianMs: Number(percentile(coldTimes, 0.5).toFixed(3)),
    coldP95Ms: Number(percentile(coldTimes, 0.95).toFixed(3)),
    warmMedianMs: Number(percentile(warmTimes, 0.5).toFixed(3)),
    warmP95Ms: Number(percentile(warmTimes, 0.95).toFixed(3)),
    wavCacheHitMedianMs: Number(percentile(hitTimes, 0.5).toFixed(3)),
  }),
);
