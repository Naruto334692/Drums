'use strict';
const fs = require('node:fs');
const app = fs.readFileSync('src/studio/app.js', 'utf8');
let failures = 0;
function check(name, condition) {
  console.log((condition ? 'OK   ' : 'FAIL ') + name);
  if (!condition) failures++;
}

const durationStart = app.indexOf('function trackDur(t)');
const durationEnd = app.indexOf('function trackEnd(t)', durationStart);
const durationBody = durationStart >= 0 && durationEnd > durationStart
  ? app.slice(durationStart, durationEnd)
  : '';
check('Project duration calculates generated repeats and imported PCM in samples',
  durationBody.includes('var baseSamples = genKind(t)') &&
  durationBody.includes('(t.unit ? t.unit.length : 0) * (t.repeats || 1)') &&
  durationBody.includes(': clipLengthSamples(t);'));
check('Project duration applies pitch-shifted sample length before effect tails',
  durationBody.includes('E.pitchShiftLength(baseSamples, pitchSemitones)') &&
  durationBody.includes('pitchedSamples / RATE') &&
  durationBody.includes('base + effectTailSec(t)'));

const sourceStart = app.indexOf('function srcOf(t)');
const sourceEnd = app.indexOf('function rebuildMix()', sourceStart);
const sourceBody = sourceStart >= 0 && sourceEnd > sourceStart
  ? app.slice(sourceStart, sourceEnd)
  : '';
const pitchStart = sourceBody.indexOf('// Транспозиция');
const pitchEnd = sourceBody.indexOf('// Шумовой гейт', pitchStart);
const pitchBody = pitchStart >= 0 && pitchEnd > pitchStart
  ? sourceBody.slice(pitchStart, pitchEnd)
  : '';
check('Pitch processing rescales full playback length and preserves generated repeats',
  pitchBody.includes('var sourceLengthBeforePitch = L.length') &&
  pitchBody.includes('var playbackLengthBeforePitch = play') &&
  pitchBody.includes('E.scalePlaybackLength(sourceLengthBeforePitch, playbackLengthBeforePitch, L.length, Math.floor(0xffffffff / 4))'));
check('Pitch scaling runs before the post-pitch effects chain',
  pitchStart >= 0 && pitchEnd > pitchStart &&
  pitchStart < sourceBody.indexOf('E.applyGate(') &&
  pitchStart < sourceBody.indexOf('E.applyTrackEqAutomation('));
check('Pitch scaling no longer collapses playback to a single PCM buffer',
  pitchBody.length > 0 && !pitchBody.includes('play = L.length;'));

if (failures) {
  console.error('Studio pitch/sync checks failed: ' + failures);
  process.exitCode = 1;
} else {
  console.log('All studio pitch/sync checks passed.');
}
