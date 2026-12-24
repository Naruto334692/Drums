import {
  LessonStartupPreparationError,
  prepareLessonStartup,
  type DisposableLessonAudio,
} from '../src/music/lessonStartup';

function check(name: string, value: boolean): void {
  console.log((value ? 'OK   ' : 'FAIL ') + name);
  if (!value) throw new Error(name);
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function flush(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

async function main(): Promise<void> {
  const audioGate = deferred<DisposableLessonAudio & { uri: string }>();
  const sessionGate = deferred<void>();
  const started: string[] = [];
  let resolved = false;
  const task = prepareLessonStartup(
    async () => {
      started.push('audio');
      return audioGate.promise;
    },
    async () => {
      started.push('session');
      return sessionGate.promise;
    },
  ).then((resource) => {
    resolved = true;
    return resource;
  });

  await flush();
  check('native audio-session setup is dispatched before synchronous WAV rendering starts',
    started[0] === 'session' && started[1] === 'audio');
  audioGate.resolve({ uri: 'file://lesson.wav', dispose() {} });
  await flush();
  check('player preparation waits for audio-session setup even when WAV is ready',
    !resolved);
  sessionGate.resolve();
  const prepared = await task;
  check('parallel preparation returns the WAV lease after both prerequisites succeed',
    prepared.uri === 'file://lesson.wav' && resolved);

  const failingSessionGate = deferred<void>();
  let disposed = 0;
  const cleanupTask = prepareLessonStartup(
    async () => ({
      uri: 'file://must-release.wav',
      dispose() { disposed += 1; },
    }),
    async () => failingSessionGate.promise,
  );
  await flush();
  failingSessionGate.reject(new Error('native audio session unavailable'));
  let sessionFailure: unknown;
  try {
    await cleanupTask;
  } catch (error) {
    sessionFailure = error;
  }
  check('session setup failure releases the already-prepared WAV cache lease',
    disposed === 1);
  check('session setup failure retains its diagnostic stage and original message',
    sessionFailure instanceof LessonStartupPreparationError &&
    sessionFailure.stage === 'настройка аудиосессии' &&
    sessionFailure.message.includes('native audio session unavailable'));

  const audioGateFailure = deferred<DisposableLessonAudio>();
  const pendingSession = deferred<void>();
  let audioFailure: unknown;
  const failedAudioTask = prepareLessonStartup(
    async () => audioGateFailure.promise,
    async () => pendingSession.promise,
  ).catch((error: unknown) => {
    audioFailure = error;
  });
  await flush();
  audioGateFailure.reject(new Error('WAV write failed'));
  await flush();
  check('failed WAV preparation does not leave an unhandled audio-session task',
    audioFailure === undefined);
  pendingSession.resolve();
  await failedAudioTask;
  check('WAV preparation error is reported with its own startup stage',
    audioFailure instanceof LessonStartupPreparationError &&
    audioFailure.stage === 'подготовка WAV' &&
    audioFailure.message.includes('WAV write failed'));

  let cleanupFailureStage = '';
  try {
    await prepareLessonStartup(
      async () => ({
        dispose() { throw new Error('cleanup failed'); },
      }),
      async () => { throw new Error('session failed'); },
    );
  } catch (error) {
    if (error instanceof LessonStartupPreparationError) cleanupFailureStage = error.stage;
  }
  check('cleanup failure does not mask the audio-session failure',
    cleanupFailureStage === 'настройка аудиосессии');

  console.log('All parallel lesson startup checks passed.');
}

void main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
