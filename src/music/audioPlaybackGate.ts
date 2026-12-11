export interface AudioPlaybackSubscription {
  remove(): void;
}

/**
 * Wait until the native player reports that playback actually started.
 * Loading a source successfully does not, by itself, prove that play() took effect.
 */
export function waitForPlaybackStart(
  isPlaying: () => boolean,
  subscribe: (listener: () => void) => AudioPlaybackSubscription,
  timeoutMs = 5_000,
  signal?: AbortSignal,
): Promise<void> {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    return Promise.reject(new RangeError('Тайм-аут запуска плеера должен быть положительным.'));
  }
  if (signal?.aborted) return Promise.reject(new Error('Запуск аудио отменён.'));
  if (isPlaying()) return Promise.resolve();

  return new Promise<void>((resolve, reject) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let subscription: AudioPlaybackSubscription | null = null;

    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      subscription?.remove();
      signal?.removeEventListener('abort', onAbort);
      if (error) reject(error);
      else resolve();
    };
    const onAbort = () => finish(new Error('Запуск аудио отменён.'));
    const check = () => {
      try {
        if (isPlaying()) finish();
      } catch (error) {
        finish(error instanceof Error ? error : new Error(String(error)));
      }
    };

    timer = setTimeout(
      () => finish(new Error('Плеер не подтвердил начало воспроизведения за 5 секунд.')),
      timeoutMs,
    );
    signal?.addEventListener('abort', onAbort, { once: true });
    try {
      subscription = subscribe(check);
      // Some emitters can deliver synchronously while a listener is being attached.
      if (settled) subscription.remove();
      else check();
    } catch (error) {
      finish(error instanceof Error ? error : new Error(String(error)));
    }
    if (signal?.aborted) onAbort();
  });
}
