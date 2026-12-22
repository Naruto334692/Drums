import { toNote, type Score } from '../src/music/core';
import type { NativePluckCommand, NativePluckRelease } from '../src/lib/nativeAudioValidation';
import { createNativeLessonPluckPlan, type NativeLessonScheduledCommand } from '../src/music/nativeLessonPlan';
import {
  createNativeLessonLoopSession,
  type NativeLessonLoopTimer,
  type NativeLessonLoopSessionState,
} from '../src/music/nativeLessonLoopSession';

let failures = 0;
function check(name: string, value: boolean): void {
  console.log((value ? 'OK   ' : 'FAIL ') + name);
  if (!value) failures += 1;
}

function makeTimer(throwOnSet = false): {
  timer: NativeLessonLoopTimer;
  pendingCount: () => number;
  runNext: () => (() => void) | null;
} {
  let nextId = 0;
  const callbacks = new Map<number, () => void>();
  return {
    timer: {
      set(callback, delayMs) {
        if (throwOnSet) throw new Error('timer unavailable');
        if (!Number.isFinite(delayMs) || delayMs < 1) throw new Error('invalid delay');
        const id = ++nextId;
        callbacks.set(id, callback);
        return id;
      },
      clear(handle) {
        callbacks.delete(Number(handle));
      },
    },
    pendingCount: () => callbacks.size,
    runNext() {
      const first = callbacks.entries().next();
      if (first.done) return null;
      const [id, callback] = first.value;
      callbacks.delete(id);
      callback();
      return callback;
    },
  };
}

function makeQueue(capacity: number, failAt = -1): {
  queue: {
    canSchedulePlucks(count: number): boolean;
    schedulePluck(command: NativePluckCommand): boolean;
    schedulePluckRelease(command: NativePluckRelease): boolean;
    stop(): void;
  };
  scheduled: NativeLessonScheduledCommand[];
  setAvailable: (count: number) => void;
  stopCount: () => number;
} {
  const scheduled: NativeLessonScheduledCommand[] = [];
  let available = capacity;
  let attempts = 0;
  let stops = 0;
  const accept = (command: NativeLessonScheduledCommand): boolean => {
    attempts += 1;
    if (attempts === failAt) return false;
    scheduled.push(command);
    available -= 1;
    return true;
  };
  return {
    scheduled,
    setAvailable: (count) => { available = count; },
    stopCount: () => stops,
    queue: {
      canSchedulePlucks: (count) => available >= count,
      schedulePluck: (command) => accept({ type: 'pluck', tick: 0, durationFrames: 1, ...command }),
      schedulePluckRelease: (command) => accept({ type: 'release', tick: 0, ...command }),
      stop: () => { stops += 1; },
    },
  };
}

const c4 = toNote({ l: 0, a: 0, o: 4 });
const a4 = toNote({ l: 5, a: 0, o: 4 });
const score: Score = {
  inst: 'gt',
  beats: 4,
  bars: 1,
  key: { sharps: 0, minor: false, label: 'До мажор' },
  evs: [{ t: 0, d: 12, n: [c4] }, { t: 12, d: 6, n: [a4] }],
};
const plan = createNativeLessonPluckPlan(score, 120, 48000, 2000, 7);
check('creates a plan for the session controller', plan !== null);

if (plan) {
  const timerHarness = makeTimer();
  const queueHarness = makeQueue(1);
  let frame = 1000;
  let pumpCount = 0;
  const states: Array<{ state: NativeLessonLoopSessionState; failure: string | null }> = [];
  const session = createNativeLessonLoopSession({
    plan,
    sampleRateHz: 48000,
    minimumLeadFrames: 128,
    horizonFrames: 100000,
    pollIntervalMs: 12,
    queue: queueHarness.queue,
    getCurrentFrame: () => frame,
    timer: timerHarness.timer,
    onPump: () => { pumpCount += 1; },
    onStateChange: (state, failure) => states.push({ state, failure }),
  });

  check('starts and immediately fills the queue up to its capacity',
    session.start() &&
    session.getState() === 'running' &&
    session.getLastPumpResult()?.status === 'queue-full' &&
    session.getCursor().commandIndex === 1 &&
    queueHarness.scheduled.length === 1 &&
    timerHarness.pendingCount() === 1);

  queueHarness.setAvailable(2);
  frame = 5000;
  timerHarness.runNext();
  check('retries queue back-pressure without skipping note-off/note-on commands',
    session.getState() === 'running' &&
    session.getLastPumpResult()?.status === 'queue-full' &&
    session.getCursor().commandIndex === 3 &&
    queueHarness.scheduled.length === 3 &&
    queueHarness.scheduled[1]?.type === 'release' &&
    queueHarness.scheduled[2]?.type === 'pluck' &&
    pumpCount === 2 &&
    timerHarness.pendingCount() === 1);

  const staleCallback = timerHarness.runNext();
  const scheduledBeforeStop = queueHarness.scheduled.length;
  session.stop();
  check('stop cancels the scheduled refill and stops native output',
    session.getState() === 'stopped' &&
    timerHarness.pendingCount() === 0 &&
    queueHarness.stopCount() === 1);
  if (staleCallback) staleCallback();
  check('does not reschedule or write commands after cancellation',
    queueHarness.scheduled.length === scheduledBeforeStop &&
    timerHarness.pendingCount() === 0);
  check('cannot start a stopped session a second time', !session.start());
  check('publishes running and stopped lifecycle transitions',
    states.some((entry) => entry.state === 'running') &&
    states.some((entry) => entry.state === 'stopped'));

  const horizonTimer = makeTimer();
  const horizonQueue = makeQueue(1);
  const horizonSession = createNativeLessonLoopSession({
    plan,
    sampleRateHz: 48000,
    minimumLeadFrames: 128,
    horizonFrames: 1000,
    pollIntervalMs: 10,
    queue: horizonQueue.queue,
    getCurrentFrame: () => 1000,
    timer: horizonTimer.timer,
  });
  check('retries an ok pump when the next event is beyond the current horizon',
    horizonSession.start() &&
    horizonSession.getState() === 'running' &&
    horizonSession.getLastPumpResult()?.status === 'ok' &&
    horizonTimer.pendingCount() === 1);
  horizonSession.stop();

  const lateTimer = makeTimer();
  const lateQueue = makeQueue(8);
  const lateSession = createNativeLessonLoopSession({
    plan,
    sampleRateHz: 48000,
    minimumLeadFrames: 128,
    horizonFrames: 100000,
    pollIntervalMs: 10,
    queue: lateQueue.queue,
    getCurrentFrame: () => plan.startFrame + 10,
    timer: lateTimer.timer,
  });
  check('fails closed and stops when the first event has missed its lead time',
    !lateSession.start() &&
    lateSession.getState() === 'failed' &&
    lateSession.getFailure() === 'late' &&
    lateTimer.pendingCount() === 0 &&
    lateQueue.stopCount() >= 1);

  const partialTimer = makeTimer();
  const partialQueue = makeQueue(8, 1);
  const partialSession = createNativeLessonLoopSession({
    plan,
    sampleRateHz: 48000,
    minimumLeadFrames: 128,
    horizonFrames: 100000,
    pollIntervalMs: 10,
    queue: partialQueue.queue,
    getCurrentFrame: () => 1000,
    timer: partialTimer.timer,
  });
  check('fails closed after an unexpected partial native queue write',
    !partialSession.start() &&
    partialSession.getState() === 'failed' &&
    partialSession.getFailure() === 'submit-failed' &&
    partialTimer.pendingCount() === 0 &&
    partialQueue.stopCount() >= 1);

  const brokenTimer = makeTimer(true);
  const timerQueue = makeQueue(0);
  const timerSession = createNativeLessonLoopSession({
    plan,
    sampleRateHz: 48000,
    minimumLeadFrames: 128,
    horizonFrames: 100000,
    pollIntervalMs: 10,
    queue: timerQueue.queue,
    getCurrentFrame: () => 1000,
    timer: brokenTimer.timer,
  });
  check('fails closed if the refill timer cannot be scheduled',
    !timerSession.start() &&
    timerSession.getState() === 'failed' &&
    timerSession.getFailure() === 'timer-failed' &&
    timerQueue.stopCount() >= 1);

  const frameQueue = makeQueue(4);
  const frameSession = createNativeLessonLoopSession({
    plan,
    sampleRateHz: 48000,
    minimumLeadFrames: 128,
    horizonFrames: 100000,
    pollIntervalMs: 10,
    queue: frameQueue.queue,
    getCurrentFrame: () => { throw new Error('frame unavailable'); },
  });
  check('fails closed when the audio frame clock cannot be read',
    !frameSession.start() &&
    frameSession.getState() === 'failed' &&
    frameSession.getFailure() === 'frame-read-failed' &&
    frameQueue.stopCount() >= 1);

  const invalidQueue = makeQueue(4);
  const invalidSession = createNativeLessonLoopSession({
    plan,
    sampleRateHz: 0,
    minimumLeadFrames: 128,
    horizonFrames: 100000,
    pollIntervalMs: 10,
    queue: invalidQueue.queue,
    getCurrentFrame: () => 1000,
  });
  check('rejects invalid session configuration before scheduling',
    !invalidSession.start() &&
    invalidSession.getState() === 'failed' &&
    invalidSession.getFailure() === 'invalid' &&
    invalidQueue.stopCount() >= 1);
}

console.log(failures === 0
  ? 'All native lesson loop session checks passed.'
  : 'Native lesson loop session checks failed: ' + failures);
if (failures > 0) process.exitCode = 1;
