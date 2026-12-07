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
check('Project duration includes pitch-shifted PCM length',
  durationBody.includes('E.pitchShiftLength(baseSamples, pitchSemitones)'));
check('Project duration scales generated loops before adding effect tails',
  durationBody.includes('t.unit ? t.unit.length : 0') &&
  durationBody.includes('(t.repeats || 1)') &&
  durationBody.includes('base + effectTailSec(t)'));

const sourceStart = app.indexOf('function srcOf(t)');
const sourceEnd = app.indexOf('function rebuildMix()', sourceStart);
const sourceBody = sourceStart >= 0 && sourceEnd > sourceStart
  ? app.slice(sourceStart, sourceEnd)
  : '';
check('Pitch processing rescales the full playback range, preserving generated repeats',
  sourceBody.includes('E.scalePlaybackLength(sourceLengthBeforePitch, play, L.length, MAXSEC * RATE)'));
check('Pitch scaling runs before the post-pitch effects chain',
  sourceBody.indexOf('E.scalePlaybackLength(') >= 0 &&
  sourceBody.indexOf('E.scalePlaybackLength(') < sourceBody.indexOf('// Шумовой гейт'));
const pitchStart = sourceBody.indexOf('// Транспозиция');
const pitchEnd = sourceBody.indexOf('// Шумовой гейт', pitchStart);
const pitchBody = pitchStart >= 0 && pitchEnd > pitchStart
  ? sourceBody.slice(pitchStart, pitchEnd)
  : '';
check('Old one-buffer-only playback assignment is removed from pitch processing',
  pitchBody.length > 0 && !pitchBody.includes('play = L.length;'));

if (failures) {
  console.error('Studio pitch/sync checks failed: ' + failures);
  process.exitCode = 1;
} else {
  console.log('All studio pitch/sync checks passed.');
}
