import { toNote, type Score } from '../src/music/core';
import { createNativeLessonPluckPlan } from '../src/music/nativeLessonPlan';
import {
  submitNativePluckPlan,
  type NativePluckQueuePort,
} from '../src/music/nativePluckSubmission';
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
const plan = createNativeLessonPluckPlan(score, 120, 48000, 1024, 17);
check('creates native test plan', plan !== null);

function portFor(options: {
  capacity?: boolean;
  failAt?: number;
} = {}): {
  port: NativePluckQueuePort;
  queued: NativePluckCommand[];
  stopped: () => boolean;
  capacityCalls: () => number;
} {
  const queued: NativePluckCommand[] = [];
  let didStop = false;
  let capacityChecks = 0;
  return {
    queued,
    stopped: () => didStop,
    capacityCalls: () => capacityChecks,
    port: {
      canSchedulePlucks: (count) => {
        capacityChecks += 1;
        return options.capacity !== false && count <= 64;
      },
      schedulePluck: (command) => {
        queued.push(command);
        return options.failAt !== queued.length;
      },
      stop: () => { didStop = true; },
    },
  };
}

if (plan) {
  const success = portFor();
  check('submits the complete plan after one capacity preflight',
    submitNativePluckPlan(plan, 48000, success.port) &&
    success.queued.length === plan.events.length &&
    success.capacityCalls() === 1 &&
    !success.stopped());

  const full = portFor({ capacity: false });
  check('does not write any notes when the queue is full',
    !submitNativePluckPlan(plan, 48000, full.port) &&
    full.queued.length === 0 &&
    !full.stopped());

  const partial = portFor({ failAt: 2 });
  check('stops native output after an unexpected partial-write failure',
    !submitNativePluckPlan(plan, 48000, partial.port) &&
    partial.queued.length === 2 &&
    partial.stopped());

  const wrongRate = portFor();
  check('rejects a sample-rate mismatch before queue access',
    !submitNativePluckPlan(plan, 44100, wrongRate.port) &&
    wrongRate.queued.length === 0 &&
    wrongRate.capacityCalls() === 0);

  const outOfOrder = portFor();
  const invalidOrder = { ...plan, events: [...plan.events].reverse() };
  check('rejects out-of-order events before queue access',
    !submitNativePluckPlan(invalidOrder, 48000, outOfOrder.port) &&
    outOfOrder.queued.length === 0 &&
    outOfOrder.capacityCalls() === 0);

  const invalidRange = portFor();
  const beyondEnd = {
    ...plan,
    events: plan.events.map((event, index) =>
      index === 0 ? { ...event, startFrame: plan.endFrame + 1 } : event),
  };
  check('rejects events outside the exercise frame range',
    !submitNativePluckPlan(beyondEnd, 48000, invalidRange.port) &&
    invalidRange.queued.length === 0);
}

console.log(failures === 0
  ? 'All native pluck submission checks passed.'
  : `Native pluck submission checks failed: ${failures}`);
if (failures > 0) process.exitCode = 1;
