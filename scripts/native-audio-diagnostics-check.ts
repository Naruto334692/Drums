import {
  getNativeAudioBufferConstraint,
  readNativeAudioDiagnostics,
  readNativeAudioStatus,
  type NativeAudioDiagnosticsPort,
} from '../src/lib/nativeAudioDiagnostics';

let failures = 0;
function check(name: string, value: boolean): void {
  console.log((value ? 'OK   ' : 'FAIL ') + name);
  if (!value) failures += 1;
}

function makePort(overrides: Partial<NativeAudioDiagnosticsPort> = {}): NativeAudioDiagnosticsPort {
  return {
    isRunning: () => true,
    sampleRateHz: () => 48000,
    bufferFrames: () => 256,
    activeVoiceCount: () => 0,
    currentFrame: () => 123456,
    estimatedLatencyMs: () => 8.5,
    xRunCount: () => 0,
    bufferTunerAvailable: () => true,
    callbackCount: () => 1440,
    processedFrames: () => 368640,
    silenceFrames: () => 0,
    callbackFailureCount: () => 0,
    streamErrorCount: () => 0,
    ...overrides,
  };
}

{
  const diagnostics = readNativeAudioDiagnostics(null);
  const status = readNativeAudioStatus(undefined);
  check('missing native bridge returns empty metrics and unavailable status',
    diagnostics.estimatedLatencyMs === null &&
    diagnostics.xRunCount === null &&
    diagnostics.callbackCount === null &&
    diagnostics.processedFrames === null &&
    diagnostics.silenceFrames === null &&
    diagnostics.callbackFailureCount === null &&
    diagnostics.streamErrorCount === null &&
    diagnostics.bufferTunerAvailable === null &&
    !status.available && !status.running);
}

{
  const port = makePort();
  const diagnostics = readNativeAudioDiagnostics(port);
  const status = readNativeAudioStatus(port);
  check('valid latency, xRun and stream status are preserved',
    diagnostics.estimatedLatencyMs === 8.5 &&
    diagnostics.xRunCount === 0 &&
    diagnostics.callbackCount === 1440 &&
    diagnostics.processedFrames === 368640 &&
    diagnostics.silenceFrames === 0 &&
    diagnostics.callbackFailureCount === 0 &&
    diagnostics.streamErrorCount === 0 &&
    diagnostics.bufferTunerAvailable === true &&
    status.available && status.running &&
    status.sampleRateHz === 48000 &&
    status.bufferFrames === 256 &&
    status.currentFrame === 123456);
}

{
  const diagnostics = readNativeAudioDiagnostics(makePort({
    estimatedLatencyMs: () => Number.NaN,
    xRunCount: () => -1,
  }));
  check('NaN latency and unsupported negative xRun count become null',
    diagnostics.estimatedLatencyMs === null && diagnostics.xRunCount === null);
}

{
  const diagnostics = readNativeAudioDiagnostics(makePort({
    estimatedLatencyMs: () => { throw new Error('latency unavailable'); },
    xRunCount: () => 3,
  }));
  check('one broken optional metric does not hide another valid metric',
    diagnostics.estimatedLatencyMs === null && diagnostics.xRunCount === 3);
}

{
  const diagnostics = readNativeAudioDiagnostics(makePort({
    callbackCount: () => Number.NaN,
    processedFrames: () => -1,
    silenceFrames: () => 64,
    callbackFailureCount: () => 2,
    streamErrorCount: () => 1,
  }));
  check('invalid optional health counters become null without hiding valid counters',
    diagnostics.callbackCount === null &&
    diagnostics.processedFrames === null &&
    diagnostics.silenceFrames === 64 &&
    diagnostics.callbackFailureCount === 2 &&
    diagnostics.streamErrorCount === 1);
}

{
  const legacyPort = makePort();
  delete (legacyPort as Partial<NativeAudioDiagnosticsPort>).callbackCount;
  delete (legacyPort as Partial<NativeAudioDiagnosticsPort>).processedFrames;
  delete (legacyPort as Partial<NativeAudioDiagnosticsPort>).silenceFrames;
  delete (legacyPort as Partial<NativeAudioDiagnosticsPort>).callbackFailureCount;
  delete (legacyPort as Partial<NativeAudioDiagnosticsPort>).streamErrorCount;
  delete (legacyPort as Partial<NativeAudioDiagnosticsPort>).bufferTunerAvailable;
  const diagnostics = readNativeAudioDiagnostics(legacyPort);
  check('older native bridges keep working when new callback counters are absent',
    diagnostics.estimatedLatencyMs === 8.5 && diagnostics.xRunCount === 0 &&
    diagnostics.callbackCount === null && diagnostics.processedFrames === null &&
    diagnostics.silenceFrames === null && diagnostics.callbackFailureCount === null &&
    diagnostics.streamErrorCount === null && diagnostics.bufferTunerAvailable === null);
}

{
  const diagnostics = readNativeAudioDiagnostics(makePort({
    callbackCount: () => { throw new Error('callback counter unavailable'); },
    processedFrames: () => 48000,
    silenceFrames: () => 0,
    callbackFailureCount: () => 0,
    streamErrorCount: () => 1,
  }));
  check('one throwing health counter does not hide the remaining diagnostics',
    diagnostics.callbackCount === null && diagnostics.processedFrames === 48000 &&
    diagnostics.silenceFrames === 0 && diagnostics.callbackFailureCount === 0 &&
    diagnostics.streamErrorCount === 1);
}

{
  const constraint = getNativeAudioBufferConstraint(48000, {
    requestedBufferFrames: 128,
    framesPerBurst: 960,
    bufferTunerAvailable: true,
  });
  check('AAudio tuner explains the two-burst floor and flags a lower requested target',
    constraint.latencyTunerMinimumBufferFrames === 1920 &&
    constraint.latencyTunerMinimumBufferMs === 40 &&
    constraint.requestedBufferBelowTunerMinimum === true);
}

{
  const constraint = getNativeAudioBufferConstraint(48000, {
    requestedBufferFrames: 1920,
    framesPerBurst: 960,
    bufferTunerAvailable: true,
  });
  check('a request at the two-burst floor is not reported as below the minimum',
    constraint.latencyTunerMinimumBufferFrames === 1920 &&
    constraint.requestedBufferBelowTunerMinimum === false);
}

{
  const unavailable = getNativeAudioBufferConstraint(48000, {
    requestedBufferFrames: 128,
    framesPerBurst: 960,
    bufferTunerAvailable: false,
  });
  const invalid = getNativeAudioBufferConstraint(0, {
    requestedBufferFrames: 128,
    framesPerBurst: 960,
    bufferTunerAvailable: true,
  });
  check('missing tuner or invalid sample rate does not invent a buffer floor',
    unavailable.latencyTunerMinimumBufferFrames === null &&
    unavailable.latencyTunerMinimumBufferMs === null &&
    unavailable.requestedBufferBelowTunerMinimum === null &&
    invalid.latencyTunerMinimumBufferFrames === null);
}

{
  const diagnostics = readNativeAudioDiagnostics(makePort({
    bufferTunerAvailable: () => { throw new Error('tuner info unavailable'); },
  }));
  check('unavailable tuner metadata becomes null without breaking other metrics',
    diagnostics.bufferTunerAvailable === null && diagnostics.xRunCount === 0);
}

{
  const status = readNativeAudioStatus(makePort({
    currentFrame: () => -1,
  }));
  check('invalid sample-frame clock fails closed',
    !status.available && !status.running && status.sampleRateHz === 0);
}

{
  const status = readNativeAudioStatus(makePort({
    sampleRateHz: () => 7999,
  }));
  check('running stream below the supported sample-rate range fails closed',
    !status.available && !status.running);
}

{
  const status = readNativeAudioStatus(makePort({
    bufferFrames: () => 4097,
  }));
  check('out-of-range buffer size fails closed',
    !status.available && !status.running);
}

{
  const status = readNativeAudioStatus(makePort({
    isRunning: () => { throw new Error('native bridge failed'); },
  }));
  check('native status getter exception becomes unavailable instead of escaping',
    !status.available && !status.running);
}

{
  const idle = readNativeAudioStatus(makePort({
    isRunning: () => false,
    sampleRateHz: () => 0,
    bufferFrames: () => 0,
  }));
  check('a clean stopped stream may report zero rate and buffer',
    idle.available && !idle.running && idle.sampleRateHz === 0 && idle.bufferFrames === 0);
}

if (failures > 0) {
  console.error(`Native audio diagnostics checks failed: ${failures}`);
  process.exitCode = 1;
} else {
  console.log('All native audio diagnostics checks passed.');
}
