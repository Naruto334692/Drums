/**
 * Full audit: each target covers all 10,000 generated lessons and renders each lesson WAV.
 * Run via Node after bundling with esbuild: gt | eg | bs | sy | drums.
 * Timings are runner-side, not physical-device audio latency.
 */
import { INSTRUMENTS, PIECES_PER_INST, SECTIONS, getPiece, metaOf, rangeOf, previewOf, totalOf } from '../src/music/catalog';
import { checkBars, sig } from '../src/music/build';
import { midiOf, PPQ, type Score } from '../src/music/core';
import { TUNING_BASS, TUNING_GUITAR } from '../src/music/fretboard';
import { renderPiece, renderPieceCached, renderMusicPcm, resetAudioCache, SR, type Timbre } from '../src/music/audio';
import { inspectPcmWav } from '../src/music/wav';
import { getLibraryPattern, libraryCount, levelOf, LIB_SIZE, LIB_FIRST, startTempo } from '../src/data/library';
import { SECTIONS as DRUM_SECTIONS, SECTION_COUNT_TOTAL } from '../src/data/libsections';
import type { Pattern, RowKey } from '../src/data/types';
import { problemOf } from '../src/data/librarygen';
import { renderLoop, renderLoopCached, SAMPLE_RATE } from '../src/lib/synth';

const target = String(process.argv[2] || '');
if (!['gt', 'eg', 'bs', 'sy', 'drums'].includes(target)) throw new Error('Неверная область аудита: ' + target);
let failures = 0;
let adverseCases = 0;
const firstFailures: string[] = [];
function check(ok: boolean, message: string): void {
  if (ok) return;
  failures++;
  if (firstFailures.length < 30) firstFailures.push(message);
}
function throws(message: string, fn: () => unknown): void {
  adverseCases++;
  let didThrow = false;
  try { fn(); } catch { didThrow = true; }
  check(didThrow, message + ': ожидалась безопасная ошибка');
}

/** Negative-input mutations are applied to each real catalog item, not just one sample. */
function adverseMelodicLessonChecks(score: Score, bpm: number, timbre: Timbre, label: string): void {
  const firstPlayable = score.evs.find((event) => event.n.length > 0);
  if (!firstPlayable) { check(false, label + ': no playable event for adverse checks'); return; }
  const totalTicks = score.beats * PPQ * score.bars;
  throws(label + ': NaN BPM', () => renderPiece(score, Number.NaN, false, timbre));
  throws(label + ': cached out-of-range BPM', () => renderPieceCached(score, 301, false, timbre));
  throws(label + ': empty score', () => renderPiece({ ...score, evs: [] }, bpm, false, timbre));
  throws(label + ': oversized score', () => renderPiece({ ...score, bars: 33 }, bpm, false, timbre));
  const badTiming = score.evs.map((event) => event === firstPlayable ? { ...event, t: totalTicks, d: 1 } : event);
  throws(label + ': event outside score timeline', () => renderPiece({ ...score, evs: badTiming }, bpm, false, timbre));
  const badNotes = score.evs.map((event) => event === firstPlayable
    ? { ...event, n: event.n.map((note, index) => index === 0 ? { ...note, m: 128 } : note) }
    : event);
  throws(label + ': MIDI note above 127', () => renderPiece({ ...score, evs: badNotes }, bpm, false, timbre));
  throws(label + ': unsupported timbre', () => renderPiece(score, bpm, false, 'invalid' as Timbre));
  throws(label + ': invalid PCM BPM', () => renderMusicPcm(score, 301, timbre));
  const badPcmEvents = score.evs.map((event) => event === firstPlayable
    ? { ...event, t: totalTicks + score.beats * PPQ + 1, d: 1 }
    : event);
  throws(label + ': PCM event outside allowed tail', () => renderMusicPcm({ ...score, evs: badPcmEvents }, bpm, timbre));
}

/** Every drum catalog pattern is also mutated and passed through both normal and cached render entry points. */
function adverseDrumPatternChecks(pattern: Pattern, bpm: number, label: string): void {
  const firstRow = Object.entries(pattern.rows)[0];
  const rowKey = (firstRow?.[0] || 'HH') as RowKey;
  const rowValue = firstRow?.[1] || '-'.repeat(pattern.n);
  throws(label + ': NaN BPM', () => renderLoop(pattern, Number.NaN, false));
  throws(label + ': cached out-of-range BPM', () => renderLoopCached(pattern, 301, false));
  throws(label + ': invalid grid size', () => renderLoop({ ...pattern, n: 7 } as unknown as Pattern, bpm, false));
  throws(label + ': malformed row length', () => renderLoop({
    ...pattern, rows: { ...pattern.rows, [rowKey]: rowValue.slice(1) },
  }, bpm, false));
  throws(label + ': invalid row symbol', () => renderLoop({
    ...pattern, rows: { ...pattern.rows, [rowKey]: '?' + rowValue.slice(1) },
  }, bpm, false));
  const silentRows = Object.fromEntries(Object.keys(pattern.rows).map((key) => [key, '-'.repeat(pattern.n)])) as Pattern['rows'];
  throws(label + ': all-silent pattern', () => renderLoop({ ...pattern, rows: silentRows }, bpm, false));
  throws(label + ': open hit on non-HH row', () => renderLoop({
    ...pattern, rows: { ...pattern.rows, SD: 'o'.repeat(pattern.n) },
  }, bpm, false));
  throws(label + ': ghost hit on non-SD row', () => renderLoop({
    ...pattern, rows: { ...pattern.rows, HH: 'g'.repeat(pattern.n) },
  }, bpm, false));
}
function stats(a: number[]) {
  const s = [...a].sort((x, y) => x - y);
  const q = (p: number) => s.length ? s[Math.min(s.length - 1, Math.ceil(p * s.length) - 1)] : 0;
  return { medianMs: +q(0.5).toFixed(3), p95Ms: +q(0.95).toFixed(3), maxMs: +Math.max(0, ...s).toFixed(3) };
}
function signal(wav: Uint8Array, channels: number, minSeconds: number, rate: number, label: string): void {
  const info = inspectPcmWav(wav);
  check(info.channels === channels && info.sampleRate === rate && info.bitsPerSample === 16, label + ': WAV format');
  check(info.durationSeconds >= minSeconds, label + ': WAV too short');
  const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
  const frames = Math.min(info.frameCount, 2048), stride = channels * 2;
  let left = 0, right = 0, squares = 0;
  for (let i = 0; i < frames; i++) {
    const at = Math.floor(i * info.frameCount / frames);
    const l = view.getInt16(44 + at * stride, true);
    left = Math.max(left, Math.abs(l)); squares += l * l;
    if (channels === 2) {
      const r = view.getInt16(44 + at * stride + 2, true);
      right = Math.max(right, Math.abs(r)); squares += r * r;
    }
  }
  check(left > 0 && left < 32767, label + ': silence/clipping left');
  if (channels === 2) check(right > 0 && right < 32767, label + ': silence/clipping right');
  check(Math.sqrt(squares / Math.max(1, frames * channels)) / 32768 > 0.00001, label + ': signal too quiet');
}
function adverseChecks(): void {
  const piece = getPiece('gt', 1)!;
  for (const bpm of [Number.NaN, Number.POSITIVE_INFINITY, 0, -1, 19, 301]) {
    throws('Melodic BPM ' + String(bpm), () => renderPiece(piece.score, bpm, false));
    throws('Melodic cached BPM ' + String(bpm), () => renderPieceCached(piece.score, bpm, false));
  }
  for (const bpm of [20, 300]) signal(renderPiece(piece.score, bpm, true).wav, 2, 12, SR, 'Melodic boundary BPM ' + bpm);
  throws('Empty score', () => renderPiece({ ...piece.score, evs: [] }, 100, false));
  throws('All-rest score', () => renderPiece({ ...piece.score, evs: piece.score.evs.map((e) => ({ ...e, n: [] })) }, 100, false));
  throws('Oversized score', () => renderPiece({ ...piece.score, bars: 999999 }, 100, false));
  throws('Invalid score through cache', () => renderPieceCached({ ...piece.score, evs: [] }, 100, false));
  throws('PCM render with invalid BPM', () => renderMusicPcm(piece.score, 301));
  const drum = getLibraryPattern(LIB_FIRST)!;
  for (const bpm of [Number.NaN, Number.POSITIVE_INFINITY, 0, -1, 19, 301]) {
    throws('Drum BPM ' + String(bpm), () => renderLoop(drum, bpm, false));
    throws('Drum cached BPM ' + String(bpm), () => renderLoopCached(drum, bpm, false));
  }
  for (const bpm of [20, 300]) signal(renderLoop(drum, bpm, true).wav, 1, 20, SAMPLE_RATE, 'Drum boundary BPM ' + bpm);
  throws('Invalid drum grid', () => renderLoop({ ...drum, n: 7 }, 100, false));
  throws('Invalid drum row length', () => renderLoop({ ...drum, rows: { ...drum.rows, HH: 'x' } }, 100, false));
  throws('Unknown drum row', () => renderLoop({ ...drum, rows: { ...drum.rows, UNKNOWN: 'x'.repeat(drum.n) } as never }, 100, false));
  throws('Silent drum pattern', () => renderLoop({ ...drum, rows: { HH: '-'.repeat(drum.n) } }, 100, false));
  throws('Open hit on non-HH row', () => renderLoop({ ...drum, rows: { SD: 'o'.repeat(drum.n) } }, 100, false));
  throws('Ghost hit on non-SD row', () => renderLoop({ ...drum, rows: { HH: 'g'.repeat(drum.n) } }, 100, false));
  check(getPiece('gt', 0) === undefined && getPiece('gt', PIECES_PER_INST + 1) === undefined, 'Catalog accepts out-of-range ID');
  check(getPiece('gt', Number.NaN) === undefined && getPiece('gt', 1.5) === undefined, 'Catalog accepts invalid numeric ID');
  check(getPiece('bad' as never, 1) === undefined && previewOf('bad' as never, 1) === undefined, 'Catalog accepts unknown instrument');
  throws('metaOf fractional ID', () => metaOf('gt', 1.5));
  throws('rangeOf invalid section', () => rangeOf('gt', 999, 0));
  throws('rangeOf invalid level', () => rangeOf('gt', 0, 6));
}

if (target === 'drums') {
  const start = performance.now();
  check(libraryCount() === LIB_SIZE && SECTION_COUNT_TOTAL === LIB_SIZE, 'Drum catalog count is not 10,000');
  const generation: number[] = [], render: number[] = [], cacheHit: number[] = [], sizes: number[] = [];
  const seen = new Map<string, number>();
  let duplicates = 0, rendered = 0;
  for (let n = 1; n <= LIB_SIZE; n++) {
    const id = LIB_FIRST + n - 1, label = 'drums #' + n, t0 = performance.now();
    const p = getLibraryPattern(id);
    generation.push(performance.now() - t0);
    check(!!p, label + ': missing');
    if (!p) continue;
    check(p.id === id && p.title.length > 0 && [4, 8, 12, 16].includes(p.n), label + ': invalid id/title/grid');
    const playabilityIssue = problemOf({ n: p.n, rows: p.rows, ...(p.st ? { st: p.st } : {}) });
    check(playabilityIssue === null, label + ': playability validator — ' + String(playabilityIssue || 'unknown issue'));
    check(levelOf(id) >= 1 && levelOf(id) <= 5, label + ': invalid level');
    const bpm = startTempo(p.n, levelOf(id));
    check(Number.isFinite(bpm) && bpm >= 40 && bpm <= 120, label + ': invalid tempo');
    let hits = 0;
    const valid = new Set(['HH', 'RD', 'SD', 'TM', 'FT', 'BD', 'CR']);
    for (const [key, row] of Object.entries(p.rows)) {
      check(valid.has(key), label + ': unknown drum row ' + key);
      check(typeof row === 'string' && row.length === p.n && /^[xog-]+$/.test(row), label + ': malformed row ' + key);
      if (typeof row === 'string') {
        check(key === 'HH' || !row.includes('o'), label + ': open-hit on wrong row');
        check(key === 'SD' || !row.includes('g'), label + ': ghost-hit on wrong row');
        hits += [...row].filter((c) => c === 'x' || c === 'o' || c === 'g').length;
        const info = p.info.find((x) => x.k === key);
        check(!!info, label + ': missing row info ' + key);
        if (info) {
          check(info.total === [...row].filter((c) => c === 'x' || c === 'o').length, label + ': wrong hit count');
          check(info.ghost === [...row].filter((c) => c === 'g').length, label + ': wrong ghost count');
          check(info.open === [...row].filter((c) => c === 'o').length, label + ': wrong open count');
        }
      }
    }
    check(hits > 0 && p.hits === hits, label + ': empty pattern or incorrect hit count');
    check(p.info.reduce((sum, x) => sum + x.total + x.ghost, 0) === p.hits, label + ': summary mismatch');
    const key = JSON.stringify([p.n, p.rows, p.st || '']), previous = seen.get(key);
    if (previous !== undefined) { duplicates++; check(false, label + ': duplicate of #' + previous); } else seen.set(key, n);
    const metronome = n % 2 === 0, r0 = performance.now();
    try {
      const wav = renderLoopCached(p, bpm, metronome);
      render.push(performance.now() - r0);
      const c0 = performance.now();
      check(renderLoopCached(p, bpm, metronome) === wav, label + ': WAV cache miss');
      cacheHit.push(performance.now() - c0);
      signal(wav.wav, 1, 20, SAMPLE_RATE, label);
      check(wav.barSec > 0 && Number.isInteger(wav.bars) && wav.bars > 0, label + ': invalid loop settings');
      sizes.push(wav.wav.byteLength); rendered++;
    } catch (e) { check(false, label + ': render error — ' + String(e)); }
    adverseDrumPatternChecks(p, bpm, label);
    if (n % 1000 === 0) console.log('PROGRESS drums ' + n + '/' + LIB_SIZE);
  }
  adverseChecks();
  console.log('EXHAUSTIVE_AUDIT_RESULT ' + JSON.stringify({
    target, total: LIB_SIZE, generated: generation.length, renderedWavs: rendered, failures, duplicates, adverseCases,
    generation: stats(generation), renderCold: stats(render), cacheHit: stats(cacheHit),
    averageWavBytes: Math.round(sizes.reduce((a, b) => a + b, 0) / Math.max(1, sizes.length)),
    elapsedMs: +(performance.now() - start).toFixed(1), environment: 'GitHub Actions runner; not physical device',
  }));
} else {
  const inst = target as 'gt' | 'eg' | 'bs' | 'sy';
  const instrument = INSTRUMENTS.find((x) => x.id === inst)!;
  const sections = SECTIONS[inst], tuning = inst === 'bs' ? TUNING_BASS : TUNING_GUITAR;
  check(totalOf(inst) === PIECES_PER_INST && sections.reduce((sum, x) => sum + x.count, 0) === PIECES_PER_INST,
    inst + ': catalog does not contain 10,000 items');
  let expectedFirst = 1;
  for (let i = 0; i < sections.length; i++) {
    const [first, last] = rangeOf(inst, i, 0);
    check(first === expectedFirst && last === expectedFirst + sections[i].count - 1, inst + ': gap in section ranges');
    expectedFirst = last + 1;
  }
  const generation: number[] = [], render: number[] = [], cacheHit: number[] = [], sizes: number[] = [];
  const seen = new Map<string, number>();
  let duplicates = 0, rendered = 0, maxEvents = 0, maxNotes = 0;
  let minBpm = Number.POSITIVE_INFINITY, maxBpm = Number.NEGATIVE_INFINITY;
  const start = performance.now();
  for (let n = 1; n <= PIECES_PER_INST; n++) {
    const label = inst + ' #' + n, t0 = performance.now();
    let p;
    try { p = getPiece(inst, n); } catch (e) { check(false, label + ': generator — ' + String(e)); continue; }
    generation.push(performance.now() - t0);
    check(!!p, label + ': missing');
    if (!p) continue;
    const score = p.score;
    check(p.meta.inst === inst && p.meta.n === n, label + ': bad metadata');
    check(p.meta.section >= 0 && p.meta.section < sections.length && p.meta.level >= 1 && p.meta.level <= 5, label + ': bad section/level');
    check(p.title.length > 0 && p.sub.length > 0 && p.tip.length > 0, label + ': missing exercise description');
    check(Number.isFinite(p.bpm) && p.bpm >= 20 && p.bpm <= 300, label + ': invalid BPM');
    minBpm = Math.min(minBpm, p.bpm); maxBpm = Math.max(maxBpm, p.bpm);
    check(score.inst === inst && (score.beats === 3 || score.beats === 4), label + ': bad instrument/time signature');
    check(Number.isInteger(score.bars) && score.bars > 0 && score.bars <= 32, label + ': bad bar count');
    check(Array.isArray(score.evs) && score.evs.length > 0, label + ': empty score');
    const barError = checkBars(score);
    check(!barError, label + ': ' + String(barError || 'score structure error'));
    maxEvents = Math.max(maxEvents, score.evs.length);
    for (const ev of score.evs) {
      check(Number.isInteger(ev.t) && ev.t >= 0 && Number.isInteger(ev.d) && ev.d > 0, label + ': invalid event timing');
      check(Array.isArray(ev.n), label + ': notes are not an array');
      maxNotes = Math.max(maxNotes, ev.n.length);
      if (inst === 'bs') check(ev.n.length <= 1, label + ': bass chord');
      if (inst !== 'sy') check(ev.n.length <= 6, label + ': too many simultaneous string notes');
      const strings = new Set<number>();
      for (const note of ev.n) {
        check(Number.isInteger(note.m) && note.m >= 0 && note.m <= 127, label + ': MIDI out of range');
        check(Number.isInteger(note.l) && note.l >= 0 && note.l <= 6 && Number.isInteger(note.a) && note.a >= -2 && note.a <= 2,
          label + ': invalid note spelling');
        check(Number.isInteger(note.o) && midiOf(note) === note.m, label + ': note spelling/MIDI mismatch');
        if (note.s !== undefined) {
          check(inst !== 'sy' && Number.isInteger(note.s) && note.s >= 0 && note.s < tuning.length, label + ': bad string');
          check(Number.isInteger(note.f) && note.f! >= 0 && note.f! <= 21 && tuning[note.s] + note.f! === note.m, label + ': bad tab/fret');
          check(!strings.has(note.s), label + ': two notes on one string'); strings.add(note.s);
        } else if (inst !== 'sy') check(false, label + ': string note has no TAB data');
      }
    }
    const signature = sig(score), previous = seen.get(signature);
    if (previous !== undefined) { duplicates++; check(false, label + ': duplicate score of #' + previous); } else seen.set(signature, n);
    resetAudioCache();
    const timbre = inst === 'sy' ? (['piano', 'organ', 'pad'] as const)[n % 3] : 'piano';
    const metronome = n % 2 === 0, r0 = performance.now();
    try {
      const wav = renderPieceCached(score, p.bpm, metronome, timbre);
      render.push(performance.now() - r0);
      const c0 = performance.now();
      check(renderPieceCached(score, p.bpm, metronome, timbre) === wav, label + ': WAV cache miss');
      cacheHit.push(performance.now() - c0);
      const info = inspectPcmWav(wav.wav);
      check(info.channels === 2 && info.sampleRate === SR && info.durationSeconds >= 12, label + ': invalid WAV format/duration');
      check(wav.loopSec > 0 && Math.abs(wav.loopSec - (score.beats * score.bars * 60) / p.bpm) <= 1 / SR, label + ': incorrect loop duration');
      check(wav.onsets.length > 0 && wav.onsets.every((x) => Number.isFinite(x) && x >= 0 && x < wav.loopSec), label + ': invalid note highlight timeline');
      signal(wav.wav, 2, 12, SR, label);
      sizes.push(wav.wav.byteLength); rendered++;
    } catch (e) { check(false, label + ': WAV render — ' + String(e)); }
    adverseMelodicLessonChecks(score, p.bpm, timbre, label);
    if (n % 1000 === 0) console.log('PROGRESS ' + inst + ' ' + n + '/' + PIECES_PER_INST);
  }
  adverseChecks();
  console.log('EXHAUSTIVE_AUDIT_RESULT ' + JSON.stringify({
    target, instrument: instrument.name, total: PIECES_PER_INST, generated: generation.length, renderedWavs: rendered,
    failures, duplicates, adverseCases, generation: stats(generation), renderCold: stats(render), cacheHit: stats(cacheHit),
    averageWavBytes: Math.round(sizes.reduce((a, b) => a + b, 0) / Math.max(1, sizes.length)),
    minBpm: +minBpm.toFixed(2), maxBpm: +maxBpm.toFixed(2), maxEvents, maxNotes,
    elapsedMs: +(performance.now() - start).toFixed(1), environment: 'GitHub Actions runner; not physical device',
  }));
}
if (failures > 0) {
  console.error('EXHAUSTIVE_AUDIT_FAILED ' + failures + ' checks. First failures:\n' + firstFailures.join('\n'));
  process.exitCode = 1;
} else console.log('EXHAUSTIVE_AUDIT_OK ' + target);
