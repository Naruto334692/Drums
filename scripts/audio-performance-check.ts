import { renderPieceCached, type Rendered, type Timbre } from '../src/music/audio';
import { inspectPcmWav } from '../src/music/wav';
import type { Score } from '../src/music/core';
import { patterns } from '../src/data/course';
import { getPiece, SECTIONS } from '../src/music/catalog';
import { renderLoopCached } from '../src/lib/synth';

const score: Score = {
  inst: 'gt',
  beats: 4,
  bars: 1,
  key: { sharps: 0, minor: false, label: 'До мажор' },
  evs: [
    { t: 0, d: 12, n: [{ m: 40, l: 2, a: 0, o: 2, s: 0, f: 0 }] },
    { t: 12, d: 12, n: [{ m: 64, l: 4, a: 0, o: 4, s: 5, f: 0 }] },
  ],
};

function measure<T>(fn: () => T): { value: T; ms: number } {
  const start = performance.now();
  const value = fn();
  return { value, ms: performance.now() - start };
}

const pieceFirst = measure(() => renderPieceCached(score, 80, true, 'piano'));
const pieceReplay = measure(() => renderPieceCached(score, 80, true, 'piano'));
if (pieceFirst.value !== pieceReplay.value) {
  throw new Error('Повторный запуск урока не использовал готовый WAV из кэша');
}
const pieceChanged = renderPieceCached(score, 81, true, 'piano');
if (pieceChanged === pieceFirst.value) throw new Error('Кэш урока не учитывает изменение BPM');
const pieceTimbreChanged = renderPieceCached(score, 81, true, 'organ');
if (pieceTimbreChanged === pieceChanged) throw new Error('Кэш урока не учитывает изменение тембра');

const pattern = patterns[0];
if (!pattern) throw new Error('Нет образца барабанного ритма для проверки');
const drumFirst = measure(() => renderLoopCached(pattern, 100, true));
const drumReplay = measure(() => renderLoopCached(pattern, 100, true));
if (drumFirst.value !== drumReplay.value) {
  throw new Error('Повторный запуск барабанного ритма не использовал готовый WAV из кэша');
}
const drumChanged = renderLoopCached(pattern, 101, true);
if (drumChanged === drumFirst.value) throw new Error('Кэш барабанов не учитывает изменение BPM');

function inspectSignal(wav: Uint8Array, label: string, expectedChannels: 1 | 2): void {
  const info = inspectPcmWav(wav);
  if (info.channels !== expectedChannels || info.sampleRate !== 32_000) {
    throw new Error(`${label}: unexpected WAV format ${info.channels}ch @${info.sampleRate}Hz`);
  }
  if (info.durationSeconds < 10) {
    throw new Error(`${label}: generated lesson is too short (${info.durationSeconds.toFixed(2)}s)`);
  }

  const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
  let peak = 0;
  let sumSquares = 0;
  const samples = info.dataBytes / 2;
  for (let index = 0; index < samples; index++) {
    const sample = view.getInt16(44 + index * 2, true);
    const magnitude = Math.abs(sample);
    if (magnitude > peak) peak = magnitude;
    const normalized = sample / 32768;
    sumSquares += normalized * normalized;
  }
  const rms = Math.sqrt(sumSquares / samples);
  if (peak < 512 || rms < 0.0005) {
    throw new Error(`${label}: rendered WAV is silent or nearly silent (peak ${peak}, RMS ${rms})`);
  }
  if (peak >= 32767) {
    throw new Error(`${label}: generated samples are clipped`);
  }
  console.log(`OK lesson signal: ${label}, ${info.durationSeconds.toFixed(2)}s, peak ${peak}, RMS ${rms.toFixed(4)}`);
}

inspectSignal(pieceFirst.value.wav, 'melodic instrument lesson', 2);
for (const inst of ['gt', 'eg', 'bs', 'sy'] as const) {
  let firstLesson = 1;
  for (const section of SECTIONS[inst]) {
    const lastLesson = firstLesson + section.count - 1;
    for (const lessonNumber of new Set([firstLesson, lastLesson])) {
      const piece = getPiece(inst, lessonNumber);
      if (!piece || piece.score.inst !== inst) {
        throw new Error(`Missing or mismatched ${inst} lesson #${lessonNumber}`);
      }
      const rendered = renderPieceCached(piece.score, piece.bpm, false, 'piano');
      inspectSignal(rendered.wav, `${inst} lesson #${lessonNumber}`, 2);
    }
    firstLesson = lastLesson + 1;
  }
}
const keyboardLesson = getPiece('sy', 1);
if (!keyboardLesson) throw new Error('Missing keyboard lesson for timbre checks');
for (const timbre of ['piano', 'organ', 'pad'] as const) {
  const rendered = renderPieceCached(keyboardLesson.score, keyboardLesson.bpm, false, timbre);
  inspectSignal(rendered.wav, `keyboard ${timbre} timbre`, 2);
}

inspectSignal(drumFirst.value.wav, 'drum rhythm lesson', 1);

const bytes = (rendered: Rendered) => rendered.wav.length;
console.log(
  `OK render cache: lesson ${bytes(pieceFirst.value)} B, first ${pieceFirst.ms.toFixed(1)} ms, cached lookup ${pieceReplay.ms.toFixed(3)} ms`,
);
console.log(
  `OK drum cache: ${bytes(drumFirst.value)} B, first ${drumFirst.ms.toFixed(1)} ms, cached lookup ${drumReplay.ms.toFixed(3)} ms`,
);
