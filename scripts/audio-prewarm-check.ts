import { toNote, type Score } from '../src/music/core';
import {
  DEFAULT_PIECE_AUDIO_WARMUP_DELAY_MS,
  schedulePieceAudioWarmup,
  type PieceAudioWarmupRequest,
  type PieceAudioWarmupScheduler,
} from '../src/music/audioPrewarm';

function check(label: string, value: boolean): void {
  console.log((value ? 'OK   ' : 'FAIL ') + label);
  if (!value) throw new Error(label);
}

function makeScheduler(): {
  scheduler: PieceAudioWarmupScheduler;
  tasks: Map<number, () => void>;
  delays: number[];
  cancelled: number[];
  run: (id: number) => void;
} {
  const tasks = new Map<number, () => void>();
  const delays: number[] = [];
  const cancelled: number[] = [];
  let nextId = 0;
  return {
    tasks,
    delays,
    cancelled,
    scheduler: {
      schedule(callback, delayMs) {
        const id = ++nextId;
        tasks.set(id, callback);
        delays.push(delayMs);
        return id;
      },
      cancel(handle) {
        const id = Number(handle);
        cancelled.push(id);
        tasks.delete(id);
      },
    },
    run(id) {
      const callback = tasks.get(id);
      tasks.delete(id);
      callback?.();
    },
  };
}

const score: Score = {
  inst: 'gt',
  beats: 4,
  bars: 1,
  key: { sharps: 0, minor: false, label: 'До мажор' },
  evs: [{ t: 0, d: 24, n: [toNote({ l: 0, a: 0, o: 4 })] }],
};
const request: PieceAudioWarmupRequest = {
  score,
  bpm: 120,
  metronome: false,
  timbre: 'piano',
};

{
  const fake = makeScheduler();
  const rendered: PieceAudioWarmupRequest[] = [];
  schedulePieceAudioWarmup(request, {
    scheduler: fake.scheduler,
    render: (value) => rendered.push(value),
  });
  check('uses a short deferred warmup rather than rendering during screen focus',
    fake.delays[0] === DEFAULT_PIECE_AUDIO_WARMUP_DELAY_MS && rendered.length === 0);
  fake.run(1);
  check('renders the exact visible lesson once the deferred task runs',
    rendered.length === 1 && rendered[0] === request && fake.tasks.size === 0);
}

{
  const fake = makeScheduler();
  let calls = 0;
  const cancel = schedulePieceAudioWarmup(request, {
    scheduler: fake.scheduler,
    render: () => { calls += 1; },
  });
  cancel();
  cancel();
  fake.run(1);
  check('cancellation is idempotent and prevents stale screen warmup',
    calls === 0 && fake.cancelled.length === 1 && fake.tasks.size === 0);
}

{
  const fake = makeScheduler();
  const latestRequest: { current: PieceAudioWarmupRequest } = { current: request };
  const rendered: PieceAudioWarmupRequest[] = [];
  let reads = 0;
  schedulePieceAudioWarmup(request, {
    scheduler: fake.scheduler,
    getRequest: () => { reads += 1; return latestRequest.current; },
    render: (value) => rendered.push(value),
  });
  const updatedRequest: PieceAudioWarmupRequest = {
    ...request,
    bpm: 148,
    metronome: true,
    timbre: 'organ',
  };
  latestRequest.current = updatedRequest;
  check('does not resolve lesson settings before the deferred task runs', reads === 0);
  fake.run(1);
  check('warms the latest tempo, metronome and timbre instead of the stale focus snapshot',
    reads === 1 && rendered.length === 1 && rendered[0] === updatedRequest);
}

{
  const fake = makeScheduler();
  let busy = true;
  let calls = 0;
  schedulePieceAudioWarmup(request, {
    scheduler: fake.scheduler,
    isPlaybackBusy: () => busy,
    render: () => { calls += 1; },
  });
  fake.run(1);
  busy = false;
  check('skips background rendering when playback has already started',
    calls === 0 && fake.tasks.size === 0);
}

{
  const fake = makeScheduler();
  let calls = 0;
  schedulePieceAudioWarmup(request, {
    scheduler: fake.scheduler,
    render: () => {
      calls += 1;
      throw new Error('test render failure');
    },
  });
  let thrown = false;
  try {
    fake.run(1);
  } catch {
    thrown = true;
  }
  check('a background warmup failure does not crash navigation',
    calls === 1 && !thrown);
}

console.log('OK lesson audio warmup: deferral, cancellation, busy guard and failure isolation');
