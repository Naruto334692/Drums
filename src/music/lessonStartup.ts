/**
 * Prepare the generated lesson source and the process-wide audio session in
 * parallel. The two operations are independent; serializing them adds their
 * latencies together before a player can even be created.
 */
export interface DisposableLessonAudio {
  dispose(): void;
}

export interface LessonStartupStages {
  audio: string;
  session: string;
}

export class LessonStartupPreparationError extends Error {
  readonly stage: string;
  readonly originalError: unknown;

  constructor(stage: string, originalError: unknown) {
    super(originalError instanceof Error ? originalError.message : String(originalError));
    this.name = 'LessonStartupPreparationError';
    this.stage = stage;
    this.originalError = originalError;
  }
}

/**
 * Both callbacks are scheduled before either result is awaited. If session
 * setup fails after the source is prepared, release its cache lease so a
 * failed start cannot pin a WAV file in the bounded cache.
 */
export async function prepareLessonStartup<T extends DisposableLessonAudio>(
  prepareAudio: () => Promise<T>,
  prepareSession: () => Promise<void>,
  stages: LessonStartupStages = {
    audio: 'подготовка WAV',
    session: 'настройка аудиосессии',
  },
): Promise<T> {
  const sessionPromise = Promise.resolve()
    .then(prepareSession)
    .catch((error: unknown) => {
      throw new LessonStartupPreparationError(stages.session, error);
    });

  // Give the session callback one microtask to dispatch its native operation
  // before the synchronous WAV renderer starts occupying the JS thread.
  await Promise.resolve();

  const audioPromise = Promise.resolve()
    .then(prepareAudio)
    .catch((error: unknown) => {
      throw new LessonStartupPreparationError(stages.audio, error);
    });

  const [audioResult, sessionResult] = await Promise.allSettled([
    audioPromise,
    sessionPromise,
  ]);

  if (audioResult.status === 'rejected') {
    throw audioResult.reason;
  }

  if (sessionResult.status === 'rejected') {
    try {
      audioResult.value.dispose();
    } catch {
      // Preserve the audio-session error; cleanup must not mask the cause.
    }
    throw sessionResult.reason;
  }

  return audioResult.value;
}
