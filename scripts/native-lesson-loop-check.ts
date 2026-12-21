import { toNote, type Score } from '../src/music/core';
import { createNativeLessonPluckPlan } from '../src/music/nativeLessonPlan';
import {
  pumpNativeLessonLoop,
  type NativeLessonLoopCursor,
  type NativeLessonLoopQueue,
} from '../src/music/nativeLessonLoop';
import type { NativePluckCommand } from '../src/lib/nativeAudioValidation';

let failures = 0;
function check(name: string, value: boolean): void {
  console.log(`${value ? 'OK   ' : 'FAIL '}${name}`);
  if (!value) failures += 1;
}
const a4 = toNote({ l: 5, a: 0, o: 4 });
const c4 = toNote({ l: 0, a: 0, o: 4 });
const score: Score = {
  inst: 'gt', beats: 4, bars: 1,
  key: { sharps: 0, minor: false, label: 'До мажор' },
  evs: [{ t: 0, d: 12, n: [c4] }, { t: 12, d: 12, n: [a4] }],
};
const plan = createNativeLessonPluckPlan(score, 120, 48000, 2000, 9);
check('creates a full-bar native lesson loop plan', plan !== null);

function makeQueue(capacity: number, failAt = -1): {
  queue: NativeLessonLoopQueue;
  scheduled: NativePluckCommand[];
  setAvailable: (available: number) => void;
  stopped: () => boolean;
} {
  const scheduled: NativePluckCommand[] = [];
  let available = capacity;
  let didStop = false;
  return {
    scheduled,
    setAvailable: (value) => { available = value; },
    stopped: () => didStop,
    queue: {
      canSchedulePlucks: (count) => available >= count,
      schedulePluck: (command) => {
        if (scheduled.length + 1 === failAt) return false;
        scheduled.push(command);
        available -= 1;
        return true;
      },
      stop: () => { didStop = true; },
    },
  };
}

if (plan) {
  const loopFrames = plan.endFrame - plan.startFrame;
  check('uses a two-second 4/4 loop at 120 BPM', loopFrames === 96000);

  const queue = makeQueue(1);
  const first = pumpNativeLessonLoop(
    plan, { loopIndex: 0, eventIndex: 0 }, 1000, 48000, 128, 100000, queue.queue,
  );
  check('queues the first note and preserves cursor when queue fills',
    first.status === 'queue-full' &&
    first.scheduledCount === 1 &&
    first.cursor.loopIndex === 0 &&
    first.cursor.eventIndex === 1 &&
    queue.scheduled[0]?.startFrame === plan.startFrame);

  queue.setAvailable(2);
  const second = pumpNativeLessonLoop(
    plan, first.cursor, 20000, 48000, 128, 100000, queue.queue,
  );
  check('refills upcoming note and next loop without JS millisecond note timing',
    second.status === 'queue-full' &&
    second.scheduledCount === 2 &&
    queue.scheduled[1]?.startFrame === plan.startFrame + 24000 &&
    queue.scheduled[2]?.startFrame === plan.startFrame + loopFrames);

  const lateQueue = makeQueue(4);
  const lateCursor: NativeLessonLoopCursor = { loopIndex: 0, eventIndex: 1 };
  const late = pumpNativeLessonLoop(
    plan, lateCursor, plan.startFrame + 24000, 48000, 256, 50000, lateQueue.queue,
  );
  check('stops native output when an event misses its safety lead',
    late.status === 'late' && lateQueue.stopped());

  const fullQueue = makeQueue(0);
  const full = pumpNativeLessonLoop(
    plan, { loopIndex: 0, eventIndex: 0 }, 1000, 48000, 128, 100000, fullQueue.queue,
  );
  check('treats a full queue as transient without losing the cursor',
    full.status === 'queue-full' &&
    full.cursor.loopIndex === 0 &&
    full.cursor.eventIndex === 0 &&
    !fullQueue.stopped());

  const failedQueue = makeQueue(4, 2);
  const failed = pumpNativeLessonLoop(
    plan, { loopIndex: 0, eventIndex: 0 }, 1000, 48000, 128, 100000, failedQueue.queue,
  );
  check('stops native output after an unexpected partial queue write',
    failed.status === 'submit-failed' && failedQueue.stopped());

  const invalidQueue = makeQueue(4);
  const invalid = pumpNativeLessonLoop(
    plan, { loopIndex: -1, eventIndex: 0 }, 1000, 48000, 128, 100000, invalidQueue.queue,
  );
  check('rejects invalid cursors before scheduling', invalid.status === 'invalid' &&
    invalidQueue.scheduled.length === 0 && invalidQueue.stopped());

  const rateQueue = makeQueue(4);
  const wrongRate = pumpNativeLessonLoop(
    plan, { loopIndex: 0, eventIndex: 0 }, 1000, 44100, 128, 100000, rateQueue.queue,
  );
  check('rejects sample-rate mismatch without queue writes',
    wrongRate.status === 'invalid' && rateQueue.scheduled.length === 0);
}

console.log(failures === 0
  ? 'All native lesson loop pump checks passed.'
  : `Native lesson loop pump checks failed: ${failures}`);
if (failures > 0) process.exitCode = 1;
