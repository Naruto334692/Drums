import { createAudioFileCache } from '../src/lib/audioFileCache';

let failures = 0;
function check(name: string, condition: boolean): void {
  console.log(`${condition ? 'OK   ' : 'FAIL '}${name}`);
  if (!condition) failures += 1;
}

async function rejects(promise: Promise<unknown>): Promise<boolean> {
  try {
    await promise;
    return false;
  } catch {
    return true;
  }
}

async function main(): Promise<void> {
  // Concurrent opens of the same rendered buffer must share one disk write.
  {
    let writes = 0;
    let deletions = 0;
    const cache = createAudioFileCache({
      maxEntries: 3,
      maxBytes: 1024,
      create: async () => {
        writes += 1;
        return { uri: 'file://lesson-a.wav', dispose: () => { deletions += 1; } };
      },
    });
    const wav = new Uint8Array(128);
    const [first, second] = await Promise.all([cache.acquire(wav), cache.acquire(wav)]);
    check('concurrent requests share one WAV file write', writes === 1);
    check('concurrent leases point to the same file', first.uri === second.uri);
    first.dispose();
    first.dispose();
    check('disposing one lease twice does not delete a shared file', deletions === 0);
    second.dispose();
    const replay = await cache.acquire(wav);
    check('replay reuses the already persisted file', writes === 1 && replay.uri === first.uri);
    replay.dispose();
    check('file remains cached after the final player releases it', deletions === 0);
    cache.clear();
    check('clear deletes an unleased cached file exactly once', deletions === 1);
  }

  // LRU eviction may mark an in-use file, but must wait for its lease to end.
  {
    let deletionsA = 0;
    let deletionsB = 0;
    const cache = createAudioFileCache({
      maxEntries: 1,
      maxBytes: 1024,
      create: async (bytes) => ({
        uri: bytes[0] === 1 ? 'file://a.wav' : 'file://b.wav',
        dispose: () => { if (bytes[0] === 1) deletionsA += 1; else deletionsB += 1; },
      }),
    });
    const aBytes = new Uint8Array([1, 0, 0]);
    const bBytes = new Uint8Array([2, 0, 0]);
    const a = await cache.acquire(aBytes);
    const b = await cache.acquire(bBytes);
    check('LRU eviction keeps a file while its player lease is active', deletionsA === 0);
    a.dispose();
    check('an evicted file is deleted when its last player releases it', deletionsA === 1);
    b.dispose();
    check('the newest cache entry remains reusable', cache.stats().entries === 1 && deletionsB === 0);
    cache.clear();
    check('clearing after LRU removes the remaining cached file', deletionsB === 1);
  }

  // The byte budget also bounds long lessons whose WAVs exceed the entry limit.
  {
    let deletions = 0;
    const cache = createAudioFileCache({
      maxEntries: 4,
      maxBytes: 4,
      create: async () => ({ uri: 'file://large.wav', dispose: () => { deletions += 1; } }),
    });
    const large = await cache.acquire(new Uint8Array(8));
    check('oversized lesson WAV stays available while its player lease is active', deletions === 0);
    large.dispose();
    check('oversized lesson WAV is evicted after playback ends', deletions === 1 && cache.stats().entries === 0);
  }

  // Explicit clearing must defer deletion until the current player releases.
  {
    let deletions = 0;
    const cache = createAudioFileCache({
      create: async () => ({ uri: 'file://active.wav', dispose: () => { deletions += 1; } }),
    });
    const active = await cache.acquire(new Uint8Array([7]));
    cache.clear();
    check('clear defers deletion while a player is using the file', deletions === 0);
    active.dispose();
    check('deferred clear deletes the file after player teardown', deletions === 1);
  }

  // A failed write must be removed from the cache so a later start can retry.
  {
    let attempts = 0;
    const cache = createAudioFileCache({
      create: async () => {
        attempts += 1;
        if (attempts === 1) throw new Error('simulated file write failure');
        return { uri: 'file://retry.wav', dispose: () => undefined };
      },
    });
    const wav = new Uint8Array([9, 8, 7]);
    check('failed storage write is reported to the caller', await rejects(cache.acquire(wav)));
    check('failed write leaves no stale cache entry', cache.stats().entries === 0 && cache.stats().bytes === 0);
    const retry = await cache.acquire(wav);
    check('same WAV can be stored successfully after a failed attempt', attempts === 2 && retry.uri === 'file://retry.wav');
    retry.dispose();
    cache.clear();
  }

  if (failures > 0) {
    throw new Error(`${failures} lesson audio file-cache check(s) failed`);
  }
  console.log('Lesson audio file-cache checks passed.');
}

void main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
