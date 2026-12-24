import { waitForPlaybackProgress, waitForPlaybackStart, type AudioPlaybackSubscription } from '../src/music/audioPlaybackGate';

type Listener = () => void;
function makeEmitter() {
  const listeners = new Set<Listener>();
  return {
    subscribe(listener: Listener): AudioPlaybackSubscription {
      listeners.add(listener);
      return { remove: () => { listeners.delete(listener); } };
    },
    emit() { for (const listener of [...listeners]) listener(); },
    get count() { return listeners.size; },
  };
}

function check(name: string, value: boolean): void {
  console.log((value ? 'OK   ' : 'FAIL ') + name);
  if (!value) throw new Error(name);
}
async function flush(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

async function main(): Promise<void> {
  let playing = true;
  const immediate = makeEmitter();
  await waitForPlaybackStart(() => playing, immediate.subscribe);
  check('already-playing native source resolves without a listener', immediate.count === 0);

  playing = false;
  const start = makeEmitter();
  let resolved = false;
  const pending = waitForPlaybackStart(() => playing, start.subscribe, 1000).then(() => { resolved = true; });
  check('waiting state registers one playback listener', start.count === 1);
  start.emit();
  await flush();
  check('non-playing status does not release the readiness wait', !resolved);
  playing = true;
  start.emit();
  await pending;
  check('playing status resolves the wait', resolved);
  check('listener is removed after successful start', start.count === 0);

  const nativeStartFailure = makeEmitter();
  let nativeStartError: Error | null = null;
  let nativeStartMessage = '';
  const nativeStartWait = waitForPlaybackStart(
    () => false,
    nativeStartFailure.subscribe,
    1000,
    undefined,
    () => nativeStartError,
  ).catch((error: unknown) => {
    nativeStartMessage = error instanceof Error ? error.message : String(error);
  });
  nativeStartError = new Error('native player rejected stereo start');
  nativeStartFailure.emit();
  await nativeStartWait;
  check('native startup errors reject immediately instead of waiting for the startup timeout',
    nativeStartMessage.includes('native player rejected stereo start'));
  check('native startup error removes its playback listener', nativeStartFailure.count === 0);

  const timeout = makeEmitter();
  let timedOut = false;
  try {
    await waitForPlaybackStart(() => false, timeout.subscribe, 15);
  } catch (error) {
    timedOut = error instanceof Error && error.message.includes('5 секунд');
  }
  check('missing native start becomes a clear timeout error', timedOut);
  check('timeout removes the playback listener', timeout.count === 0);

  const abort = new AbortController();
  const abortedEmitter = makeEmitter();
  const aborted = waitForPlaybackStart(() => false, abortedEmitter.subscribe, 1000, abort.signal);
  abort.abort();
  let abortRejected = false;
  try { await aborted; } catch (error) {
    abortRejected = error instanceof Error && error.message.includes('отменён');
  }
  check('navigation cancellation rejects a pending playback-start wait', abortRejected);
  check('cancellation removes the playback listener', abortedEmitter.count === 0);

  const progress = makeEmitter();
  let time = 0;
  let progressResolved = false;
  const progressWait = waitForPlaybackProgress(() => time, progress.subscribe, 1000, 0.02)
    .then(() => { progressResolved = true; });
  check('timeline progress registers a status listener', progress.count === 1);
  progress.emit();
  await flush();
  check('a stationary timeline is not reported as progressing', !progressResolved);
  time = 0.05;
  progress.emit();
  await progressWait;
  check('advancing timeline confirms audio progress', progressResolved);
  check('progress listener is removed after success', progress.count === 0);

  const nativeProgressFailure = makeEmitter();
  let nativeProgressError: Error | null = null;
  let nativeProgressMessage = '';
  const nativeProgressWait = waitForPlaybackProgress(
    () => 0,
    nativeProgressFailure.subscribe,
    1000,
    0.02,
    undefined,
    () => nativeProgressError,
  ).catch((error: unknown) => {
    nativeProgressMessage = error instanceof Error ? error.message : String(error);
  });
  nativeProgressError = new Error('native decoder stopped advancing');
  nativeProgressFailure.emit();
  await nativeProgressWait;
  check('native timeline errors reject immediately instead of waiting for a stall timeout',
    nativeProgressMessage.includes('native decoder stopped advancing'));
  check('native timeline error removes its playback listener', nativeProgressFailure.count === 0);

  const stalled = makeEmitter();
  let stalledError = '';
  try {
    await waitForPlaybackProgress(() => 2, stalled.subscribe, 15, 0.02);
  } catch (error) {
    stalledError = error instanceof Error ? error.message : String(error);
  }
  check('a stationary playback timeline produces a clear timeout', stalledError.includes('позиция аудио не изменилась'));
  check('stalled timeline listener is removed after timeout', stalled.count === 0);

  const wrapped = makeEmitter();
  let wrappedTime = 19.99;
  const loopProgress = waitForPlaybackProgress(() => wrappedTime, wrapped.subscribe, 1000, 0.02);
  wrappedTime = 0.03;
  wrapped.emit();
  await loopProgress;
  check('loop wrap counts as real timeline progress', wrapped.count === 0);

  const progressAbort = new AbortController();
  const progressAbortedEmitter = makeEmitter();
  const progressAborted = waitForPlaybackProgress(() => 0, progressAbortedEmitter.subscribe, 1000, 0.02, progressAbort.signal);
  progressAbort.abort();
  let progressAbortRejected = false;
  try { await progressAborted; } catch { progressAbortRejected = true; }
  check('timeline wait is cancelled on navigation', progressAbortRejected && progressAbortedEmitter.count === 0);

  const alreadyAborted = new AbortController();
  alreadyAborted.abort();
  let subscribed = false;
  try {
    await waitForPlaybackStart(() => false, () => {
      subscribed = true;
      return { remove() {} };
    }, 1000, alreadyAborted.signal);
  } catch { /* expected */ }
  check('already-cancelled playback never subscribes', !subscribed);

  const syncEmitter = {
    subscribe(listener: Listener): AudioPlaybackSubscription {
      listener();
      let removed = false;
      return { remove: () => { removed = true; check('synchronous event listener is cleaned up', removed); } };
    },
  };
  await waitForPlaybackStart(() => true, syncEmitter.subscribe);
  console.log('All playback start gate checks passed.');
}
void main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
