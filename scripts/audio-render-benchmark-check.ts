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

const timings: Timing[] = [];
const timbre: Timbre = 'piano';

for (const instrument of INSTRUMENTS) {
  const lessonNumber = Math.ceil(totalOf(instrument.id) / 2);
  const piece = getPiece(instrument.id, lessonNumber);
  check(instrument.name + ': representative middle lesson exists', !!piece);
  if (!piece) continue;

  resetAudioCache();

  const cold = measure(() => renderPiece(piece.score, piece.bpm, false, timbre));
  const coldInfo = inspectPcmWav(cold.value.wav);
  check(instrument.name + ': cold render produces valid stereo PCM16 WAV',
    coldInfo.channels === 2 && coldInfo.sampleRate === 32_000 &&
    coldInfo.bitsPerSample === 16 && coldInfo.durationSeconds >= 10);
  timings.push({ label: instrument.id + '-cold', ms: cold.ms });

  const warm = measure(() => renderPiece(piece.score, piece.bpm, false, timbre));
  const warmInfo = inspectPcmWav(warm.value.wav);
  check(instrument.name + ': warm note-cache render preserves WAV format and duration',
    warmInfo.channels === coldInfo.channels &&
    warmInfo.sampleRate === coldInfo.sampleRate &&
    warmInfo.frameCount === coldInfo.frameCount);
  timings.push({ label: instrument.id + '-warm', ms: warm.ms });

  const cachedFirst = measure(() => renderPieceCached(piece.score, piece.bpm, false, timbre));
  const cachedHit = measure(() => renderPieceCached(piece.score, piece.bpm, false, timbre));
  check(instrument.name + ': complete lesson WAV cache returns the same rendered buffer',
    cachedFirst.value === cachedHit.value);
  timings.push({ label: instrument.id + '-wav-cache-hit', ms: cachedHit.ms });

  console.log(
    'RENDER_TIMING',
    JSON.stringify({
      instrument: instrument.id,
      lessonNumber,
      wavBytes: cold.value.wav.byteLength,
      durationSeconds: Number(coldInfo.durationSeconds.toFixed(2)),
      coldRenderMs: Number(cold.ms.toFixed(3)),
      warmNoteCacheMs: Number(warm.ms.toFixed(3)),
      wavCacheHitMs: Number(cachedHit.ms.toFixed(3)),
    }),
  );
}

const coldTimes = timings.filter((item) => item.label.endsWith('-cold')).map((item) => item.ms);
const warmTimes = timings.filter((item) => item.label.endsWith('-warm')).map((item) => item.ms);
const hitTimes = timings.filter((item) => item.label.endsWith('-wav-cache-hit')).map((item) => item.ms);

check('benchmark captured all four instruments', coldTimes.length === 4 && warmTimes.length === 4 && hitTimes.length === 4);
console.log(
  'RENDER_BENCHMARK_SUMMARY',
  JSON.stringify({
    environment: 'GitHub Actions runner (not a physical phone)',
    samples: coldTimes.length,
    coldMedianMs: Number(percentile(coldTimes, 0.5).toFixed(3)),
    coldP95Ms: Number(percentile(coldTimes, 0.95).toFixed(3)),
    warmMedianMs: Number(percentile(warmTimes, 0.5).toFixed(3)),
    wavCacheHitMedianMs: Number(percentile(hitTimes, 0.5).toFixed(3)),
  }),
);
