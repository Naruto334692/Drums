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
  getError?: () => Error | null,
): Promise<void> {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    return Promise.reject(new RangeError('Тайм-аут запуска плеера должен быть положительным.'));
  }
  if (signal?.aborted) return Promise.reject(new Error('Запуск аудио отменён.'));
  const initialError = getError?.();
  if (initialError) return Promise.reject(initialError);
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
        const nativeError = getError?.();
        if (nativeError) finish(nativeError);
        else if (isPlaying()) finish();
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

/**
 * After a player reports "playing", verify that its timeline actually advances.
 * This catches cases where playback was requested but the native source remains stalled.
 */
export function waitForPlaybackProgress(
  readTime: () => number,
  subscribe: (listener: () => void) => AudioPlaybackSubscription,
  timeoutMs = 3_000,
  minimumDeltaSeconds = 0.02,
  signal?: AbortSignal,
  getError?: () => Error | null,
): Promise<void> {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0 ||
      !Number.isFinite(minimumDeltaSeconds) || minimumDeltaSeconds <= 0) {
    return Promise.reject(new RangeError('Параметры проверки аудиопотока должны быть положительными.'));
  }
  if (signal?.aborted) return Promise.reject(new Error('Проверка аудиопотока отменена.'));
  const initialError = getError?.();
  if (initialError) return Promise.reject(initialError);
  let initialTime: number;
  try {
    initialTime = readTime();
  } catch (error) {
    return Promise.reject(error instanceof Error ? error : new Error(String(error)));
  }
  if (!Number.isFinite(initialTime) || initialTime < 0) {
    return Promise.reject(new Error('Плеер вернул некорректную позицию аудио.'));
  }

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
    const onAbort = () => finish(new Error('Проверка аудиопотока отменена.'));
    const check = () => {
      try {
        const nativeError = getError?.();
        if (nativeError) {
          finish(nativeError);
          return;
        }
        const currentTime = readTime();
        if (!Number.isFinite(currentTime) || currentTime < 0) {
          finish(new Error('Плеер вернул некорректную позицию аудио.'));
        } else if (Math.abs(currentTime - initialTime) >= minimumDeltaSeconds) {
          // Absolute delta also accepts a legitimate wrap to the start of a loop.
          finish();
        }
      } catch (error) {
        finish(error instanceof Error ? error : new Error(String(error)));
      }
    };

    timer = setTimeout(
      () => finish(new Error('Плеер запущен, но позиция аудио не изменилась за 3 секунды.')),
      timeoutMs,
    );
    signal?.addEventListener('abort', onAbort, { once: true });
    try {
      subscription = subscribe(check);
      if (settled) subscription.remove();
      else check();
    } catch (error) {
      finish(error instanceof Error ? error : new Error(String(error)));
    }
    if (signal?.aborted) onAbort();
  });
}
