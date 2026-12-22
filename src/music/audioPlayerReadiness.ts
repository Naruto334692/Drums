export interface AudioPlayerReadinessStatus {
  isLoaded?: boolean;
  error?: string | null;
}

export interface AudioPlayerReadinessSubscription {
  remove(): void;
}

export interface AudioPlayerReadinessPort {
  readonly isLoaded: boolean;
  addListener(
    event: 'playbackStatusUpdate',
    listener: (status: AudioPlayerReadinessStatus) => void,
  ): AudioPlayerReadinessSubscription;
}

/**
 * Wait until Expo Audio reports that the lesson WAV is loaded.
 *
 * Some native event emitters can invoke the listener synchronously from
 * addListener(). The returned subscription does not exist until addListener()
 * returns, so cleanup must handle that race before starting the timeout.
 */
export function waitForAudioPlayerReady(
  player: AudioPlayerReadinessPort,
  timeoutMs = 10_000,
  signal?: AbortSignal,
): Promise<void> {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    return Promise.reject(new RangeError('Тайм-аут загрузки аудио должен быть положительным.'));
  }
  if (signal?.aborted) {
    return Promise.reject(new Error('Загрузка аудио отменена'));
  }

  try {
    if (player.isLoaded) return Promise.resolve();
  } catch (error) {
    return Promise.reject(error instanceof Error ? error : new Error(String(error)));
  }

  return new Promise<void>((resolve, reject) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let subscription: AudioPlayerReadinessSubscription | null = null;
    let abortListenerAttached = false;

    const removeSubscription = () => {
      const current = subscription;
      subscription = null;
      if (!current) return;
      try {
        current.remove();
      } catch {
        // A native subscription may already have been removed during teardown.
      }
    };

    const onAbort = () => finish(new Error('Загрузка аудио отменена'));

    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      removeSubscription();
      if (abortListenerAttached) {
        signal?.removeEventListener('abort', onAbort);
        abortListenerAttached = false;
      }
      if (error) reject(error);
      else resolve();
    };

    try {
      const nextSubscription = player.addListener('playbackStatusUpdate', (status) => {
        if (status.error) finish(new Error(status.error));
        else if (status.isLoaded) finish();
      });
      subscription = nextSubscription;

      // A synchronous callback may have settled the promise before the
      // subscription handle was assigned. Remove it now and do not start a timer.
      if (settled) {
        removeSubscription();
        return;
      }

      signal?.addEventListener('abort', onAbort, { once: true });
      abortListenerAttached = signal !== undefined;
      if (signal?.aborted) {
        finish(new Error('Загрузка аудио отменена'));
        return;
      }

      timer = setTimeout(
        () => finish(new Error('Истекло время ожидания загрузки аудио урока')),
        timeoutMs,
      );

      // Re-check after subscription: the source may have loaded while the
      // listener was being attached without delivering a status event.
      try {
        if (player.isLoaded) finish();
      } catch (error) {
        finish(error instanceof Error ? error : new Error(String(error)));
      }
    } catch (error) {
      finish(error instanceof Error ? error : new Error(String(error)));
    }
  });
}
