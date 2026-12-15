import { createAudioModeQueue } from '../src/music/audioModeQueue';

type Mode = 'exclusive' | 'mixed';
type Deferred = { mode: Mode; resolve: () => void; reject: (error: Error) => void };

function check(name: string, value: boolean): void {
  console.log((value ? 'OK   ' : 'FAIL ') + name);
  if (!value) throw new Error(name);
}
async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

async function main(): Promise<void> {
  const started: Mode[] = [];
  const deferred: Deferred[] = [];
  const requestMode = createAudioModeQueue<Mode>((mode) => {
    started.push(mode);
    return new Promise<void>((resolve, reject) => deferred.push({ mode, resolve, reject }));
  });

  const first = requestMode('exclusive');
  const same = requestMode('exclusive');
  const second = requestMode('mixed');
  const third = requestMode('exclusive');

  check('identical in-flight requests share one promise', first === same);
  check('a later different mode does not start concurrently', started.length === 0);
  await flushMicrotasks();
  check('only the first native mode change starts initially',
    started.length === 1 && started[0] === 'exclusive');

  deferred[0].resolve();
  await first;
  await flushMicrotasks();
  check('the second mode starts only after the first completes',
    started.length === 2 && started[1] === 'mixed');

  deferred[1].resolve();
  await second;
  await flushMicrotasks();
  check('a later request for the earlier mode remains ordered',
    started.length === 3 && started[2] === 'exclusive');

  deferred[2].resolve();
  await third;

  const recovery: string[] = [];
  const recoveringQueue = createAudioModeQueue<string>((mode) => {
    recovery.push(mode);
    return mode === 'fails' ? Promise.reject(new Error('synthetic failure')) : Promise.resolve();
  });
  const failed = recoveringQueue('fails');
  const afterFailure = recoveringQueue('works');
  let rejected = false;
  try { await failed; } catch { rejected = true; }
  await afterFailure;
  check('failed native mode update is reported to its caller', rejected);
  check('a failed update does not poison the serial queue',
    recovery.join(',') === 'fails,works');

  console.log('All global audio-mode queue checks passed.');
}

void main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
