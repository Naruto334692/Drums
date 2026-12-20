/**
 * Bounded, reference-counted cache for generated lesson audio files.
 *
 * The cache key is the WAV Uint8Array identity: callers must not mutate bytes
 * while they are cached. Concurrent requests for the same buffer share one
 * file write. Eviction never deletes a file while a player still holds a lease.
 */
export interface AudioFileHandle {
  uri: string;
  dispose: () => void;
}

export interface AudioFileCacheOptions<T extends AudioFileHandle> {
  maxEntries?: number;
  maxBytes?: number;
  create: (bytes: Uint8Array) => Promise<T>;
}

interface Entry<T extends AudioFileHandle> {
  key: Uint8Array;
  refs: number;
  lastUsed: number;
  pending: Promise<T> | null;
  stored: T | null;
  evictWhenUnused: boolean;
}

export interface AudioFileCache<T extends AudioFileHandle> {
  acquire: (bytes: Uint8Array) => Promise<AudioFileHandle>;
  clear: () => void;
  stats: () => { entries: number; bytes: number; activeLeases: number };
}

function positiveLimit(value: number | undefined, fallback: number): number {
  return Number.isSafeInteger(value) && (value as number) > 0
    ? (value as number)
    : fallback;
}

export function createAudioFileCache<T extends AudioFileHandle>(
  options: AudioFileCacheOptions<T>,
): AudioFileCache<T> {
  const maxEntries = positiveLimit(options.maxEntries, 3);
  const maxBytes = positiveLimit(options.maxBytes, 12 * 1024 * 1024);
  const entries = new Map<Uint8Array, Entry<T>>();
  let cachedBytes = 0;
  let clock = 0;

  const discard = (entry: Entry<T>): void => {
    if (entries.get(entry.key) !== entry) return;
    entries.delete(entry.key);
    cachedBytes = Math.max(0, cachedBytes - entry.key.byteLength);
    const stored = entry.stored;
    entry.stored = null;
    if (stored) {
      try {
        stored.dispose();
      } catch {
        // Cache cleanup must not interrupt playback teardown.
      }
    }
  };

  const trim = (protectedEntry?: Entry<T>): void => {
    while (entries.size > maxEntries || cachedBytes > maxBytes) {
      let oldest: Entry<T> | null = null;
      for (const entry of entries.values()) {
        if (entry === protectedEntry || entry.evictWhenUnused) continue;
        if (!oldest || entry.lastUsed < oldest.lastUsed) oldest = entry;
      }
      if (!oldest) return;
      oldest.evictWhenUnused = true;
      if (oldest.refs === 0 && oldest.pending === null) discard(oldest);
    }
  };

  const acquire = async (key: Uint8Array): Promise<AudioFileHandle> => {
    let entry = entries.get(key);
    if (entry) {
      // Reusing an entry cancels a deferred eviction before the next release.
      entry.evictWhenUnused = false;
      entry.refs += 1;
      entry.lastUsed = ++clock;
    } else {
      entry = {
        key,
        refs: 1,
        lastUsed: ++clock,
        pending: null,
        stored: null,
        evictWhenUnused: false,
      };
      entries.set(key, entry);
      cachedBytes += key.byteLength;

      const current = entry;
      current.pending = Promise.resolve()
        .then(() => options.create(key))
        .then((stored) => {
          current.stored = stored;
          current.pending = null;
          current.lastUsed = ++clock;
          if (current.refs === 0 && current.evictWhenUnused) discard(current);
          return stored;
        })
        .catch((error: unknown) => {
          current.pending = null;
          if (entries.get(key) === current) {
            entries.delete(key);
            cachedBytes = Math.max(0, cachedBytes - key.byteLength);
          }
          throw error;
        });
      trim(current);
    }

    const current = entry;
    try {
      const stored = current.stored ?? await current.pending;
      if (!stored) throw new Error('Созданный файл аудио недоступен');
      let released = false;
      return {
        uri: stored.uri,
        dispose: () => {
          if (released) return;
          released = true;
          current.refs = Math.max(0, current.refs - 1);
          current.lastUsed = ++clock;
          if (current.refs === 0 && current.evictWhenUnused && current.pending === null) {
            discard(current);
          } else {
            trim();
          }
        },
      };
    } catch (error) {
      current.refs = Math.max(0, current.refs - 1);
      throw error;
    }
  };

  const clear = (): void => {
    for (const entry of [...entries.values()]) {
      entry.evictWhenUnused = true;
      if (entry.refs === 0 && entry.pending === null) discard(entry);
    }
  };

  const stats = () => ({
    entries: entries.size,
    bytes: cachedBytes,
    activeLeases: [...entries.values()].reduce((total, entry) => total + entry.refs, 0),
  });

  return { acquire, clear, stats };
}
