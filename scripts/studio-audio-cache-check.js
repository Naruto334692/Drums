'use strict';
const fs = require('node:fs');
const vm = require('node:vm');
const app = fs.readFileSync('src/studio/app.js', 'utf8');
let failures = 0;
function check(name, condition) {
  console.log((condition ? 'OK   ' : 'FAIL ') + name);
  if (!condition) failures++;
}

const factoryStart = app.indexOf('function createTrackAudioCache(maxBytes)');
const factoryEnd = app.indexOf('var trackAudioCache = createTrackAudioCache', factoryStart);
const factorySource = factoryStart >= 0 && factoryEnd > factoryStart
  ? app.slice(factoryStart, factoryEnd)
  : '';
let createTrackAudioCache = null;
try {
  const sandbox = {};
  vm.runInNewContext(factorySource + '\nthis.createTrackAudioCache = createTrackAudioCache;', sandbox, { timeout: 1000 });
  createTrackAudioCache = sandbox.createTrackAudioCache;
} catch (error) {
  console.error('Could not load cache factory:', error && error.message);
}

function pcm(samples, stereo) {
  return {
    L: new Float32Array(samples),
    R: stereo ? new Float32Array(samples) : null,
    play: 1
  };
}
check('Bounded cache factory uses WeakMap metadata and Map PCM entries',
  !!createTrackAudioCache &&
  factorySource.includes('new WeakMap()') &&
  factorySource.includes('new Map()'));
check('The production DSP cache is capped at 48 MiB',
  app.includes('createTrackAudioCache(48 * 1024 * 1024)'));

const keyStart = app.indexOf('function srcCacheKey(t)');
const sourceStart = app.indexOf('function srcOf(t)', keyStart);
const sourceEnd = app.indexOf('function rebuildMix()', sourceStart);
const keyBody = keyStart >= 0 && sourceStart > keyStart ? app.slice(keyStart, sourceStart) : '';
const sourceBody = sourceStart >= 0 && sourceEnd > sourceStart ? app.slice(sourceStart, sourceEnd) : '';
check('Cache identity changes when source PCM references change',
  keyBody.includes('trackSourceId(generated ? t.unit : t.L)') && keyBody.includes('trackSourceId(t.R)'));
check('Generated audio cache includes tempo and repeat count',
  keyBody.includes('generated ? S.bpm : 0') && keyBody.includes('generated ? (t.repeats || 1) : 0'));
check('Cache key includes effect settings, voice cleaning and source automation',
  keyBody.includes('JSON.stringify(t.fx || {})') &&
  keyBody.includes('JSON.stringify(sourceAutomation)') &&
  keyBody.includes('t.clean ? 1 : 0'));
check('Time-based automation invalidates the cache when track offset changes',
  keyBody.includes('hasTimedSourceAutomation ? trackStartSec(t) : 0'));
check('Global mix controls do not invalidate expensive per-track DSP',
  !keyBody.includes('t.gainDb') && !keyBody.includes('t.pan') &&
  !keyBody.includes('t.mute') && !keyBody.includes('t.solo'));
check('srcOf returns cached DSP before allocating or processing PCM',
  sourceBody.indexOf('var cached = trackAudioCache.get(t, cacheKey);') >= 0 &&
  sourceBody.indexOf('if (cached) return cached;') >= 0 &&
  sourceBody.indexOf('if (cached) return cached;') < sourceBody.indexOf('var L, R = null, play;'));
check('Processed PCM is stored under the matching cache key',
  sourceBody.includes('trackAudioCache.set(t, cacheKey, rendered)'));
check('Removing a track explicitly releases its cached PCM',
  /function removeTrack\(id\)[\s\S]*?trackAudioCache\.delete\(removed\)/.test(app));
check('History and project replacement clear cached PCM before replacing track objects',
  app.includes('trackAudioCache.clear();\n    S.tracks=s.tracks.map') &&
  app.includes('trackAudioCache.clear();\n      S.tracks = pending.tracks;') &&
  app.includes('trackAudioCache.clear();\n      S.tracks = staged;'));
check('Voice recording uses direct chunk collection and chunk resampling',
  app.includes('E.collectPcmChunks(r.chunks, r.total, startIdx, Number.MAX_SAFE_INTEGER)') &&
  app.includes('E.resamplePcmChunks(r.chunks, r.total, startIdx, targetLength, Number.MAX_SAFE_INTEGER)') &&
  app.includes('r.chunks.length = 0;'));

if (createTrackAudioCache) {
  let cache = createTrackAudioCache(16);
  const a = {}, b = {};
  const aPcm = pcm(2, false);
  check('Mono cache accounting uses Float32Array byteLength',
    cache.set(a, 'a', aPcm) === true && cache.stats().bytes === 8 && cache.get(a, 'a') === aPcm);

  cache = createTrackAudioCache(16);
  const stereo = pcm(2, true);
  check('Stereo cache accounting includes both channels',
    cache.set(a, 'stereo', stereo) === true && cache.stats().bytes === 16);

  cache = createTrackAudioCache(16);
  cache.set(a, 'old', pcm(2, false));
  check('A changed DSP key invalidates the old cached buffer',
    cache.get(a, 'new') === null && cache.stats().bytes === 0 && cache.stats().entries === 0);

  cache = createTrackAudioCache(16);
  cache.set(a, 'a', pcm(2, false));
  cache.set(b, 'b', pcm(2, false));
  cache.set({}, 'c', pcm(2, false));
  check('LRU eviction keeps total PCM at or below the memory limit',
    cache.stats().bytes === 16 && cache.stats().bytes <= cache.stats().maxBytes && cache.stats().entries === 2);

  cache = createTrackAudioCache(16);
  cache.set(a, 'a', pcm(2, false));
  cache.set(b, 'b', pcm(2, false));
  cache.get(a, 'a');
  const c = {};
  cache.set(c, 'c', pcm(2, false));
  check('A cache hit refreshes LRU order before the next eviction',
    cache.get(a, 'a') !== null && cache.get(b, 'b') === null && cache.get(c, 'c') !== null);

  cache = createTrackAudioCache(16);
  cache.set(a, 'small', pcm(2, false));
  check('A PCM entry larger than the total budget is not retained',
    cache.set(a, 'large', pcm(5, false)) === false &&
    cache.get(a, 'large') === null && cache.stats().bytes === 0);

  cache = createTrackAudioCache(16);
  cache.set(a, 'delete', pcm(2, false));
  check('Deleting one track releases its cache entry immediately',
    cache.delete(a) === true && cache.delete(a) === false &&
    cache.stats().bytes === 0 && cache.stats().entries === 0);

  cache = createTrackAudioCache(16);
  cache.set(a, 'clear-a', pcm(2, false));
  cache.set(b, 'clear-b', pcm(2, false));
  cache.clear();
  check('Clearing a project releases all cached PCM and track metadata',
    cache.stats().bytes === 0 && cache.stats().entries === 0 &&
    cache.get(a, 'clear-a') === null && cache.get(b, 'clear-b') === null);

  cache = createTrackAudioCache(0);
  check('A zero-byte budget safely disables PCM caching',
    cache.set(a, 'disabled', pcm(1, false)) === false &&
    cache.stats().entries === 0 && cache.stats().bytes === 0);
}

if (failures) {
  console.error('Studio audio cache checks failed: ' + failures);
  process.exitCode = 1;
} else {
  console.log('All bounded studio audio cache checks passed.');
}
