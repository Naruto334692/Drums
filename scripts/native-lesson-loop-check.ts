import { toNote, type Score } from '../src/music/core';
import { createNativeLessonPluckPlan, type NativeLessonScheduledCommand } from '../src/music/nativeLessonPlan';
import {
  pumpNativeLessonLoop,
  type NativeLessonLoopCursor,
  type NativeLessonLoopQueue,
} from '../src/music/nativeLessonLoop';
import type { NativePluckCommand, NativePluckRelease } from '../src/lib/nativeAudioValidation';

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
  evs: [{ t: 0, d: 12, n: [c4] }, { t: 12, d: 6, n: [a4] }],
};
const plan = createNativeLessonPluckPlan(score, 120, 48000, 2000, 9);
check('creates a full-bar native lesson loop with note releases', plan !== null);

function makeQueue(capacity: number, failAt = -1): {
  queue: NativeLessonLoopQueue;
  scheduled: NativeLessonScheduledCommand[];
  setAvailable: (available: number) => void;
  stopped: () => boolean;
} {
  const scheduled: NativeLessonScheduledCommand[] = [];
  let available = capacity;
  let didStop = false;
  let attempted = 0;
  const accept = (command: NativeLessonScheduledCommand): boolean => {
    attempted += 1;
    if (attempted === failAt) return false;
    scheduled.push(command);
    available -= 1;
    return true;
  };
  return {
    scheduled,
    setAvailable: (value) => { available = value; },
    stopped: () => didStop,
    queue: {
      canSchedulePlucks: (count) => available >= count,
      schedulePluck: (command: NativePluckCommand) => accept({
        type: 'pluck',
        tick: 0,
        durationFrames: 1,
        ...command,
      }),
      schedulePluckRelease: (command: NativePluckRelease) => accept({
        type: 'release',
        tick: 0,
        ...command,
      }),
      stop: () => { didStop = true; },
    },
  };
}

if (plan) {
  const loopFrames = plan.endFrame - plan.startFrame;
  check('uses a two-second 4/4 loop at 120 BPM', loopFrames === 96000);
  check('has one release command per note', plan.commands.length === 4 &&
    plan.commands.filter((c) => c.type === 'release').length === 2);
  check('places first note-off at its notated duration',
    plan.commands[1]?.type === 'release' &&
    plan.commands[1].startFrame === plan.startFrame + 24000);

  const queue = makeQueue(1);
  const first = pumpNativeLessonLoop(
    plan, { loopIndex: 0, commandIndex: 0 }, 1000, 48000, 128, 100000, queue.queue,
  );
  check('queues first note-on and preserves cursor when queue fills',
    first.status === 'queue-full' &&
    first.scheduledCount === 1 &&
    first.cursor.loopIndex === 0 &&
    first.cursor.commandIndex === 1 &&
    queue.scheduled[0]?.type === 'pluck' &&
    queue.scheduled[0]?.startFrame === plan.startFrame);

  queue.setAvailable(2);
  const second = pumpNativeLessonLoop(
    plan, first.cursor, 5000, 48000, 128, 100000, queue.queue,
  );
  check('orders note-off before a simultaneous next note-on',
    second.status === 'queue-full' &&
    second.scheduledCount === 2 &&
    second.cursor.commandIndex === 3 &&
    queue.scheduled[1]?.type === 'release' &&
    queue.scheduled[1]?.startFrame === plan.startFrame + 24000 &&
    queue.scheduled[2]?.type === 'pluck' &&
    queue.scheduled[2]?.startFrame === plan.startFrame + 24000);

  queue.setAvailable(2);
  const third = pumpNativeLessonLoop(
    plan, second.cursor, 15000, 48000, 128, 100000, queue.queue,
  );
  check('refills note-off and next loop note-on on the absolute frame timeline',
    third.status === 'queue-full' &&
    third.scheduledCount === 2 &&
    queue.scheduled[3]?.type === 'release' &&
    queue.scheduled[3]?.startFrame === plan.startFrame + 36000 &&
    queue.scheduled[4]?.type === 'pluck' &&
    queue.scheduled[4]?.startFrame === plan.startFrame + loopFrames &&
    queue.scheduled[4]?.voiceId === 33 &&
    queue.scheduled[0]?.voiceId === 1);

  queue.setAvailable(2);
  const nextCycleRelease = pumpNativeLessonLoop(
    plan, third.cursor, 26000, 48000, 128, 100000, queue.queue,
  );
  check('uses the same loop-scoped voice ID for the next-cycle note-on and note-off',
    nextCycleRelease.status === 'queue-full' &&
    nextCycleRelease.scheduledCount === 2 &&
    queue.scheduled[5]?.type === 'release' &&
    queue.scheduled[5]?.voiceId === 33 &&
    queue.scheduled[6]?.type === 'pluck' &&
    queue.scheduled[6]?.voiceId === 34);

  const lateQueue = makeQueue(4);
  const lateCursor: NativeLessonLoopCursor = { loopIndex: 0, commandIndex: 1 };
  const late = pumpNativeLessonLoop(
    plan, lateCursor, plan.startFrame + 24000, 48000, 256, 50000, lateQueue.queue,
  );
  check('stops native output when a note-off misses its safety lead',
    late.status === 'late' && lateQueue.stopped());

  const fullQueue = makeQueue(0);
  const full = pumpNativeLessonLoop(
    plan, { loopIndex: 0, commandIndex: 0 }, 1000, 48000, 128, 100000, fullQueue.queue,
  );
  check('treats a full queue as transient without losing the cursor',
    full.status === 'queue-full' &&
    full.cursor.loopIndex === 0 &&
    full.cursor.commandIndex === 0 &&
    !fullQueue.stopped());

  const failedQueue = makeQueue(4, 2);
  const failed = pumpNativeLessonLoop(
    plan, { loopIndex: 0, commandIndex: 0 }, 1000, 48000, 128, 100000, failedQueue.queue,
  );
  check('stops native output after an unexpected partial command write',
    failed.status === 'submit-failed' && failedQueue.stopped());

  const invalidQueue = makeQueue(4);
  const invalid = pumpNativeLessonLoop(
    plan, { loopIndex: -1, commandIndex: 0 }, 1000, 48000, 128, 100000, invalidQueue.queue,
  );
  check('rejects invalid cursors before scheduling', invalid.status === 'invalid' &&
    invalidQueue.scheduled.length === 0 && invalidQueue.stopped());

  const rateQueue = makeQueue(4);
  const wrongRate = pumpNativeLessonLoop(
    plan, { loopIndex: 0, commandIndex: 0 }, 1000, 44100, 128, 100000, rateQueue.queue,
  );
  check('rejects sample-rate mismatch without queue writes',
    wrongRate.status === 'invalid' && rateQueue.scheduled.length === 0);
  const duplicateQueue = makeQueue(8);
  const duplicatedPair = {
    ...plan,
    commands: [
      plan.commands[0],
      plan.commands[1],
      plan.commands[0],
      plan.commands[1],
    ],
  };
  const duplicateVoice = pumpNativeLessonLoop(
    duplicatedPair, { loopIndex: 0, commandIndex: 0 }, 1000, 48000, 128, 100000, duplicateQueue.queue,
  );
  check('rejects duplicate note-on/note-off pairs for the same voice ID',
    duplicateVoice.status === 'invalid' &&
    duplicateQueue.scheduled.length === 0 &&
    duplicateQueue.stopped());
}

console.log(failures === 0
  ? 'All native lesson loop pump checks passed.'
  : `Native lesson loop pump checks failed: ${failures}`);
if (failures > 0) process.exitCode = 1;
