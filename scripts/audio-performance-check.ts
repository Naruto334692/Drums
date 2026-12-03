import { renderPieceCached, type Rendered, type Timbre } from '../src/music/audio';
import type { Score } from '../src/music/core';
import { patterns } from '../src/data/course';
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

const bytes = (rendered: Rendered) => rendered.wav.length;
console.log(
  `OK render cache: lesson ${bytes(pieceFirst.value)} B, first ${pieceFirst.ms.toFixed(1)} ms, cached lookup ${pieceReplay.ms.toFixed(3)} ms`,
);
console.log(
  `OK drum cache: ${bytes(drumFirst.value)} B, first ${drumFirst.ms.toFixed(1)} ms, cached lookup ${drumReplay.ms.toFixed(3)} ms`,
);
