import { toNote, type Score } from '../src/music/core';
import { createNativeLessonPluckPlan, type NativeLessonScheduledCommand } from '../src/music/nativeLessonPlan';
import {
  submitNativePluckPlan,
  type NativePluckQueuePort,
} from '../src/music/nativePluckSubmission';
import type {
  NativePluckCommand,
  NativePluckRelease,
} from '../src/lib/nativeAudioValidation';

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
const plan = createNativeLessonPluckPlan(score, 120, 48000, 1024, 17);
check('creates native test plan', plan !== null);

function portFor(options: {
  capacity?: boolean;
  failAt?: number;
} = {}): {
  port: NativePluckQueuePort;
  queued: NativeLessonScheduledCommand[];
  stopped: () => boolean;
  capacityCalls: () => number;
} {
  const queued: NativeLessonScheduledCommand[] = [];
  let didStop = false;
  let capacityChecks = 0;
  const accepted = (command: NativeLessonScheduledCommand): boolean => {
    queued.push(command);
    return options.failAt !== queued.length;
  };
  return {
    queued,
    stopped: () => didStop,
    capacityCalls: () => capacityChecks,
    port: {
      canSchedulePlucks: (count) => {
        capacityChecks += 1;
        return options.capacity !== false && count <= 64;
      },
      schedulePluck: (command: NativePluckCommand) => accepted({
        type: 'pluck',
        tick: 0,
        durationFrames: 1,
        ...command,
      }),
      schedulePluckRelease: (command: NativePluckRelease) => accepted({
        type: 'release',
        tick: 0,
        ...command,
      }),
      stop: () => { didStop = true; },
    },
  };
}

if (plan) {
  const success = portFor();
  check('submits the complete note-on/note-off plan after one preflight',
    submitNativePluckPlan(plan, 48000, success.port) &&
    success.queued.length === plan.commands.length &&
    success.capacityCalls() === 1 &&
    success.queued.filter((c) => c.type === 'pluck').length === plan.events.length &&
    success.queued.filter((c) => c.type === 'release').length === plan.events.length &&
    !success.stopped());

  const full = portFor({ capacity: false });
  check('does not write any notes when the queue is full',
    !submitNativePluckPlan(plan, 48000, full.port) &&
    full.queued.length === 0 &&
    !full.stopped());

  const partial = portFor({ failAt: 2 });
  check('stops native output after an unexpected partial command write',
    !submitNativePluckPlan(plan, 48000, partial.port) &&
    partial.queued.length === 2 &&
    partial.stopped());

  const wrongRate = portFor();
  check('rejects a sample-rate mismatch before queue access',
    !submitNativePluckPlan(plan, 44100, wrongRate.port) &&
    wrongRate.queued.length === 0 &&
    wrongRate.capacityCalls() === 0);

  const outOfOrder = portFor();
  const invalidOrder = { ...plan, commands: [...plan.commands].reverse() };
  check('rejects out-of-order note-on/note-off commands before queue access',
    !submitNativePluckPlan(invalidOrder, 48000, outOfOrder.port) &&
    outOfOrder.queued.length === 0 &&
    outOfOrder.capacityCalls() === 0);

  const invalidRange = portFor();
  const beyondEnd = {
    ...plan,
    commands: plan.commands.map((command, index) =>
      index === 0 ? { ...command, startFrame: plan.endFrame + 1 } : command),
  };
  check('rejects commands outside the exercise frame range',
    !submitNativePluckPlan(beyondEnd, 48000, invalidRange.port) &&
    invalidRange.queued.length === 0);

  const missingRelease = portFor();
  const incomplete = { ...plan, commands: plan.commands.slice(0, -1) };
  check('rejects an incomplete note-on/note-off pair',
    !submitNativePluckPlan(incomplete, 48000, missingRelease.port) &&
    missingRelease.queued.length === 0);
  const duplicatePairPort = portFor();
  const duplicatePair = {
    ...plan,
    commands: [
      plan.commands[0],
      plan.commands[1],
      plan.commands[0],
      plan.commands[1],
    ],
  };
  check('rejects duplicated voice IDs before any queue write',
    !submitNativePluckPlan(duplicatePair, 48000, duplicatePairPort.port) &&
    duplicatePairPort.queued.length === 0 &&
    duplicatePairPort.capacityCalls() === 0);
}

console.log(failures === 0
  ? 'All native pluck submission checks passed.'
  : `Native pluck submission checks failed: ${failures}`);
if (failures > 0) process.exitCode = 1;
