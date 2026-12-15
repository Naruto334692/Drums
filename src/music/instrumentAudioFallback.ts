/**
 * Shared retry flow for Android instrument lessons.
 * It retries mono only after a stereo creation/readiness failure and only when
 * the caller explicitly permits it (Android, active request, stereo PCM source).
 */
export interface InstrumentMonoFallbackOptions<T> {
  canRetry: () => boolean;
  tryStereo: () => Promise<T>;
  releaseFailedAttempt: () => void;
  tryMono: () => Promise<T>;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function runWithInstrumentMonoFallback<T>(
  options: InstrumentMonoFallbackOptions<T>,
): Promise<T> {
  try {
    return await options.tryStereo();
  } catch (stereoError) {
    if (!options.canRetry()) throw stereoError;

    options.releaseFailedAttempt();
    try {
      return await options.tryMono();
    } catch (monoError) {
      // The mono attempt may also have created a native player or a cache file.
      options.releaseFailedAttempt();
      throw new Error(
        'Стерео WAV не запустился (' + errorMessage(stereoError) +
        '); резервный моно WAV тоже не запустился (' + errorMessage(monoError) + ').',
      );
    }
  }
}
