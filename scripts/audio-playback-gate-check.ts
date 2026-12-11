import { waitForPlaybackStart, type AudioPlaybackSubscription } from '../src/music/audioPlaybackGate';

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
