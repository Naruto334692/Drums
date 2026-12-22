import {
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
    ...overrides,
  };
}

{
  const diagnostics = readNativeAudioDiagnostics(null);
  const status = readNativeAudioStatus(undefined);
  check('missing native bridge returns empty metrics and unavailable status',
    diagnostics.estimatedLatencyMs === null &&
    diagnostics.xRunCount === null &&
    !status.available && !status.running);
}

{
  const port = makePort();
  const diagnostics = readNativeAudioDiagnostics(port);
  const status = readNativeAudioStatus(port);
  check('valid latency, xRun and stream status are preserved',
    diagnostics.estimatedLatencyMs === 8.5 &&
    diagnostics.xRunCount === 0 &&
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
