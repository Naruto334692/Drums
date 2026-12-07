'use strict';
const fs = require('node:fs');
const app = fs.readFileSync('src/studio/app.js', 'utf8');
let failures = 0;
function check(name, condition) {
  console.log((condition ? 'OK   ' : 'FAIL ') + name);
  if (!condition) failures++;
}

const keyStart = app.indexOf('function srcCacheKey(t)');
const sourceStart = app.indexOf('function srcOf(t)', keyStart);
const sourceEnd = app.indexOf('function rebuildMix()', sourceStart);
const keyBody = keyStart >= 0 && sourceStart > keyStart
  ? app.slice(keyStart, sourceStart)
  : '';
const sourceBody = sourceStart >= 0 && sourceEnd > sourceStart
  ? app.slice(sourceStart, sourceEnd)
  : '';

check('Per-track DSP cache uses WeakMap and does not retain removed tracks',
  app.includes('var trackAudioCache = new WeakMap()') &&
  app.includes('var trackSourceIds = new WeakMap()'));
check('Cache identity changes when source PCM references change',
  keyBody.includes('trackSourceId(generated ? t.unit : t.L)') &&
  keyBody.includes('trackSourceId(t.R)'));
check('Generated audio cache includes tempo and repeat count',
  keyBody.includes('generated ? S.bpm : 0') &&
  keyBody.includes('generated ? (t.repeats || 1) : 0'));
check('Cache key includes DSP settings, voice cleaning and source automation',
  keyBody.includes('JSON.stringify(t.fx || {})') &&
  keyBody.includes('JSON.stringify(sourceAutomation)') &&
  keyBody.includes('t.clean ? 1 : 0'));
check('Time-based source automation invalidates cache when track offset changes',
  keyBody.includes('hasTimedSourceAutomation ? t.offset : 0'));
check('Global mix controls do not invalidate expensive per-track DSP',
  !keyBody.includes('t.gainDb') &&
  !keyBody.includes('t.pan') &&
  !keyBody.includes('t.mute') &&
  !keyBody.includes('t.solo'));
check('srcOf returns cached DSP before allocating or processing PCM',
  sourceBody.indexOf('if (cached && cached.key === cacheKey) return cached.value;') >= 0 &&
  sourceBody.indexOf('if (cached && cached.key === cacheKey) return cached.value;') <
    sourceBody.indexOf('var L, R = null, play;'));
check('Processed PCM is stored under the matching cache key',
  sourceBody.includes('trackAudioCache.set(t, { key: cacheKey, value: rendered })'));

if (failures) {
  console.error('Studio audio cache checks failed: ' + failures);
  process.exitCode = 1;
} else {
  console.log('All studio audio cache checks passed.');
}
