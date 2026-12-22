import { toNote, type Score } from '../src/music/core';
import type { NativePluckCommand, NativePluckRelease } from '../src/lib/nativeAudioValidation';
import {
  startNativeGuitarLessonPlayback,
  NATIVE_LESSON_REQUESTED_BUFFER_FRAMES,
  NATIVE_LESSON_REQUESTED_SAMPLE_RATE_HZ,
  type NativeLessonAudioPort,
  type NativeLessonAudioStatus,
} from '../src/music/nativeLessonPlayback';
import type { NativeLessonLoopTimer } from '../src/music/nativeLessonLoopSession';

let failures = 0;
function check(name: string, value: boolean): void {
  console.log((value ? 'OK   ' : 'FAIL ') + name);
  if (!value) failures += 1;
}

function makeTimer(throwOnSet = false): {
  timer: NativeLessonLoopTimer;
  pendingCount: () => number;
  lastCallback: () => void;
} {
  const callbacks = new Map<number, () => void>();
  let nextId = 0;
  let last: () => void = () => undefined;
  return {
    timer: {
      set(callback, delayMs) {
        if (throwOnSet) throw new Error('timer unavailable');
        if (delayMs < 1) throw new Error('invalid timer delay');
        const id = ++nextId;
        callbacks.set(id, callback);
        last = callback;
        return id;
      },
      clear(handle) { callbacks.delete(Number(handle)); },
    },
    pendingCount: () => callbacks.size,
    lastCallback: () => last,
  };
}

function makeAudio(options: {
  available?: boolean;
  alreadyRunning?: boolean;
  prepareResult?: boolean;
  prepareThrows?: boolean;
  sampleRateHz?: number;
  bufferFrames?: number;
  currentFrame?: number;
  frameThrows?: boolean;
  failScheduleAt?: number;
} = {}): {
  audio: NativeLessonAudioPort;
  getCalls: () => { prepare: number; stop: number; scheduled: number; status: number };
  scheduled: Array<{ type: 'pluck'; command: NativePluckCommand } | { type: 'release'; command: NativePluckRelease }>;
  setFrame: (frame: number) => void;
} {
  let status: NativeLessonAudioStatus = {
    available: options.available ?? true,
    running: options.alreadyRunning ?? false,
    sampleRateHz: options.sampleRateHz ?? NATIVE_LESSON_REQUESTED_SAMPLE_RATE_HZ,
    bufferFrames: options.bufferFrames ?? 192,
    currentFrame: options.currentFrame ?? 1000,
  };
  let prepareCalls = 0;
  let stopCalls = 0;
  let scheduledCalls = 0;
  let statusCalls = 0;
  const scheduled: Array<{ type: 'pluck'; command: NativePluckCommand } | { type: 'release'; command: NativePluckRelease }> = [];
  const audio: NativeLessonAudioPort = {
    prepare(config) {
      prepareCalls += 1;
      if (options.prepareThrows) throw new Error('prepare failed');
      if (config.sampleRateHz !== NATIVE_LESSON_REQUESTED_SAMPLE_RATE_HZ ||
          config.bufferFrames !== NATIVE_LESSON_REQUESTED_BUFFER_FRAMES) return false;
      if (options.prepareResult === false) return false;
      status = {
        ...status,
        running: true,
        sampleRateHz: options.sampleRateHz ?? config.sampleRateHz,
      };
      return true;
    },
    getStatus() {
      statusCalls += 1;
      if (options.frameThrows && status.running && statusCalls >= 3) throw new Error('frame clock unavailable');
      return status;
    },
    canSchedulePlucks(count) {
      return status.running && count >= 1 && count <= 64 &&
        scheduled.length + count <= 64;
    },
    schedulePluck(command) {
      scheduledCalls += 1;
      if (scheduledCalls === options.failScheduleAt) return false;
      scheduled.push({ type: 'pluck', command });
      return status.running;
    },
    schedulePluckRelease(command) {
      scheduledCalls += 1;
      if (scheduledCalls === options.failScheduleAt) return false;
      scheduled.push({ type: 'release', command });
      return status.running;
    },
    stop() {
      stopCalls += 1;
      status = { ...status, running: false };
    },
  };
  return {
    audio,
    getCalls: () => ({ prepare: prepareCalls, stop: stopCalls, scheduled: scheduledCalls, status: statusCalls }),
    scheduled,
    setFrame: (frame) => { status = { ...status, currentFrame: frame }; },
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
const timer = makeTimer();
const base = {
  platform: 'android',
  enabled: true,
  score,
  bpm: 120,
  metronome: false,
  loopStartIndex: null as number | null,
  loopEndIndex: null as number | null,
  timer: timer.timer,
};

{
  const fake = makeAudio();
  const result = startNativeGuitarLessonPlayback({ ...base, audio: fake.audio });
  check('prepares the requested Android low-latency stream and starts the sample-frame session',
    result.ok &&
    result.session.getState() === 'running' &&
    result.plan.sampleRateHz === NATIVE_LESSON_REQUESTED_SAMPLE_RATE_HZ &&
    result.plan.startFrame === 1000 + Math.max(192 * 4, 1920, 256) * 2 &&
    fake.getCalls().prepare === 1 &&
    fake.scheduled.length === 1 &&
    fake.scheduled[0]?.type === 'pluck' &&
    timer.pendingCount() === 1);
  if (result.ok) result.stop();
  check('explicit stop cancels refills and stops Oboe before WAV fallback',
    fake.getCalls().stop === 1 && timer.pendingCount() === 0);
}

{
  const fake = makeAudio();
  const result = startNativeGuitarLessonPlayback({
    ...base,
    enabled: false,
    audio: fake.audio,
  });
  check('disabled feature flag keeps playback on WAV without touching Oboe',
    !result.ok && result.reason === 'ineligible' &&
    fake.getCalls().prepare === 0 && fake.getCalls().stop === 0);
}

{
  const fake = makeAudio({ alreadyRunning: true });
  const result = startNativeGuitarLessonPlayback({ ...base, audio: fake.audio });
  check('does not interrupt an already-running synth or lesson audio stream',
    !result.ok && result.reason === 'audio-busy' &&
    fake.getCalls().prepare === 0 && fake.getCalls().stop === 0);
}

{
  const fake = makeAudio({ available: false });
  const result = startNativeGuitarLessonPlayback({ ...base, audio: fake.audio });
  check('rejects a missing native bridge before attempting Oboe preparation',
    !result.ok && result.reason === 'audio-unavailable' &&
    fake.getCalls().prepare === 0 && fake.getCalls().stop === 0);
}

{
  const fake = makeAudio({ prepareResult: false });
  const result = startNativeGuitarLessonPlayback({ ...base, audio: fake.audio });
  check('stops native output when preparation returns false',
    !result.ok && result.reason === 'prepare-failed' && fake.getCalls().stop === 1);
}

{
  const fake = makeAudio({ prepareThrows: true });
  const result = startNativeGuitarLessonPlayback({ ...base, audio: fake.audio });
  check('stops native output when preparation throws',
    !result.ok && result.reason === 'prepare-failed' && fake.getCalls().stop === 1);
}

{
  const negotiatedTimer = makeTimer();
  const fake = makeAudio({ sampleRateHz: 44100 });
  const result = startNativeGuitarLessonPlayback({
    ...base,
    timer: negotiatedTimer.timer,
    audio: fake.audio,
  });
  check('accepts a supported 44.1 kHz device rate and plans against the actual rate',
    result.ok && result.plan.sampleRateHz === 44100 &&
    fake.getCalls().prepare === 1 && fake.scheduled.length === 1);
  if (result.ok) result.stop();
  check('stops the 44.1 kHz native session cleanly',
    fake.getCalls().stop === 1 && negotiatedTimer.pendingCount() === 0);
}

{
  const negotiatedTimer = makeTimer();
  const fake = makeAudio({ sampleRateHz: 96000 });
  const result = startNativeGuitarLessonPlayback({
    ...base,
    timer: negotiatedTimer.timer,
    audio: fake.audio,
  });
  check('accepts a supported 96 kHz device rate and plans against the actual rate',
    result.ok && result.plan.sampleRateHz === 96000 &&
    fake.getCalls().prepare === 1 && fake.scheduled.length === 1);
  if (result.ok) result.stop();
  check('stops the 96 kHz native session cleanly',
    fake.getCalls().stop === 1 && negotiatedTimer.pendingCount() === 0);
}

{
  const fake = makeAudio({ sampleRateHz: 7999 });
  const result = startNativeGuitarLessonPlayback({ ...base, audio: fake.audio });
  check('rejects a device rate below the supported Oboe range and stops the stream',
    !result.ok && result.reason === 'sample-rate-unsupported' &&
    fake.getCalls().stop === 1 && fake.scheduled.length === 0);
}

{
  const fake = makeAudio({ bufferFrames: 0 });
  const result = startNativeGuitarLessonPlayback({ ...base, audio: fake.audio });
  check('rejects invalid actual buffer size before queue submission',
    !result.ok && result.reason === 'stream-not-ready' &&
    fake.getCalls().stop === 1 && fake.scheduled.length === 0);
}

{
  const fake = makeAudio({ currentFrame: -1 });
  const result = startNativeGuitarLessonPlayback({ ...base, audio: fake.audio });
  check('rejects an invalid audio frame clock before creating the lesson plan',
    !result.ok && result.reason === 'frame-clock-invalid' &&
    fake.getCalls().stop === 1 && fake.scheduled.length === 0);
}

{
  const fake = makeAudio({ failScheduleAt: 1 });
  const result = startNativeGuitarLessonPlayback({ ...base, audio: fake.audio });
  check('stops Oboe after an unexpected partial command submission',
    !result.ok && result.reason === 'session-failed' &&
    result.sessionFailure === 'submit-failed' &&
    fake.getCalls().stop >= 1);
}

{
  const brokenTimer = makeTimer(true);
  const fake = makeAudio();
  const result = startNativeGuitarLessonPlayback({
    ...base,
    timer: brokenTimer.timer,
    audio: fake.audio,
  });
  check('stops Oboe when the session refill timer cannot be scheduled',
    !result.ok && result.reason === 'session-failed' &&
    result.sessionFailure === 'timer-failed' &&
    fake.getCalls().stop === 1);
}

{
  const fake = makeAudio({ frameThrows: true });
  const result = startNativeGuitarLessonPlayback({ ...base, audio: fake.audio });
  check('stops Oboe when the native frame clock fails during session start',
    !result.ok && result.reason === 'session-failed' &&
    result.sessionFailure === 'frame-read-failed' &&
    fake.getCalls().stop === 1);
}

{
  const fake = makeAudio();
  const staleTimer = makeTimer();
  const result = startNativeGuitarLessonPlayback({
    ...base,
    timer: staleTimer.timer,
    audio: fake.audio,
  });
  const before = fake.scheduled.length;
  staleTimer.lastCallback();
  if (result.ok) result.stop();
  staleTimer.lastCallback();
  check('stale refill callbacks cannot submit commands after stop',
    fake.scheduled.length === before && staleTimer.pendingCount() === 0);
}

{
  const fake = makeAudio();
  const result = startNativeGuitarLessonPlayback({
    ...base,
    platform: 'ios',
    audio: fake.audio,
  });
  check('iOS stays on WAV until an AudioUnit lesson engine is available',
    !result.ok && result.reason === 'ineligible' &&
    fake.getCalls().prepare === 0);
}

{
  const fake = makeAudio();
  const result = startNativeGuitarLessonPlayback({
    ...base,
    metronome: true,
    audio: fake.audio,
  });
  check('metronome lessons stay on the existing WAV path',
    !result.ok && result.reason === 'ineligible' &&
    fake.getCalls().prepare === 0);
}

console.log(failures === 0
  ? 'All native lesson playback adapter checks passed.'
  : 'Native lesson playback adapter checks failed: ' + failures);
if (failures > 0) process.exitCode = 1;
