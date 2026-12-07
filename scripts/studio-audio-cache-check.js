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
check('Cache factory uses WeakMap track metadata and Map PCM entries',
  !!createTrackAudioCache &&
  factorySource.includes('new WeakMap()') &&
  factorySource.includes('new Map()') &&
  factorySource.includes('entries.set(id, { value: value, bytes: size })'));
check('The production cache is capped at 48 MiB',
  app.includes('createTrackAudioCache(48 * 1024 * 1024)'));
check('srcOf checks the key before allocating or processing PCM',
  app.includes('var cached = trackAudioCache.get(t, cacheKey);') &&
  app.includes('if (cached) return cached;') &&
  app.indexOf('if (cached) return cached;') < app.indexOf('var L, R = null, play;'));
check('Processed PCM is stored with its source key through the bounded cache',
  app.includes('trackAudioCache.set(t, cacheKey, rendered);'));
const removeStart = app.indexOf('function removeTrack(id)');
const removeEnd = app.indexOf('\n  }', removeStart);
check('Removing a track explicitly releases its cached PCM',
  removeStart >= 0 && removeEnd > removeStart &&
  app.slice(removeStart, removeEnd).includes('trackAudioCache.delete(removed);'));
check('History and project replacement clear cached PCM before replacing track objects',
  app.includes('trackAudioCache.clear();\n    S.tracks=s.tracks.map') &&
  app.includes('trackAudioCache.clear();\n      S.tracks = pending.tracks;') &&
  app.includes('trackAudioCache.clear();\n      S.tracks = staged;'));

if (createTrackAudioCache) {
  let cache = createTrackAudioCache(16);
  const a = {}, b = {};
  const aPcm = pcm(2, false);
  check('Mono cache accounting uses Float32Array byteLength',
    cache.set(a, 'a', aPcm) === true &&
    cache.stats().bytes === 8 &&
    cache.get(a, 'a') === aPcm);

  cache = createTrackAudioCache(16);
  const stereo = pcm(2, true);
  check('Stereo cache accounting includes both channels',
    cache.set(a, 'stereo', stereo) === true &&
    cache.stats().bytes === 16);

  cache = createTrackAudioCache(16);
  cache.set(a, 'old', pcm(2, false));
  check('A changed DSP key invalidates the previous cached buffer',
    cache.get(a, 'new') === null &&
    cache.stats().bytes === 0 &&
    cache.stats().entries === 0);

  cache = createTrackAudioCache(16);
  cache.set(a, 'a', pcm(2, false));
  cache.set(b, 'b', pcm(2, false));
  cache.set({}, 'c', pcm(2, false));
  check('LRU eviction keeps total cached PCM at or below the memory limit',
    cache.stats().bytes <= cache.stats().maxBytes &&
    cache.stats().bytes === 16 &&
    cache.stats().entries === 2);

  cache = createTrackAudioCache(16);
  cache.set(a, 'a', pcm(2, false));
  cache.set(b, 'b', pcm(2, false));
  cache.get(a, 'a');
  const c = {};
  cache.set(c, 'c', pcm(2, false));
  check('A cache hit refreshes LRU order before the next eviction',
    cache.get(a, 'a') !== null &&
    cache.get(b, 'b') === null &&
    cache.get(c, 'c') !== null);

  cache = createTrackAudioCache(16);
  cache.set(a, 'small', pcm(2, false));
  check('A single buffer larger than the budget is not retained',
    cache.set(a, 'large', pcm(5, false)) === false &&
    cache.get(a, 'large') === null &&
    cache.stats().bytes === 0);

  cache = createTrackAudioCache(16);
  cache.set(a, 'delete', pcm(2, false));
  check('Deleting one track releases its cache entry immediately',
    cache.delete(a) === true &&
    cache.delete(a) === false &&
    cache.stats().bytes === 0 &&
    cache.stats().entries === 0);

  cache = createTrackAudioCache(16);
  cache.set(a, 'clear-a', pcm(2, false));
  cache.set(b, 'clear-b', pcm(2, false));
  cache.clear();
  check('Clearing a project releases all cached PCM and resets weak metadata',
    cache.stats().bytes === 0 &&
    cache.stats().entries === 0 &&
    cache.get(a, 'clear-a') === null &&
    cache.get(b, 'clear-b') === null);

  cache = createTrackAudioCache(0);
  check('A zero-byte budget safely disables PCM caching',
    cache.set(a, 'disabled', pcm(1, false)) === false &&
    cache.stats().entries === 0 &&
    cache.stats().bytes === 0);
}

if (failures) {
  console.error('Studio audio cache checks failed: ' + failures);
  process.exitCode = 1;
} else {
  console.log('All bounded studio audio cache checks passed.');
}
