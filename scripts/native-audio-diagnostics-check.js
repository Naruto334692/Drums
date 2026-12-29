const fs = require('fs');
const path = require('path');

const root = process.cwd();
const paths = {
  output: path.join(root, 'native', 'android-audio', 'OboeAudioOutput.cpp'),
  outputHeader: path.join(root, 'native', 'android-audio', 'OboeAudioOutput.h'),
  turboHeader: path.join(root, 'native', 'turbo', 'NativeMusicMasterAudio.h'),
  turboSource: path.join(root, 'native', 'turbo', 'NativeMusicMasterAudio.cpp'),
  spec: path.join(root, 'specs', 'NativeMusicMasterAudio.ts'),
  adapter: path.join(root, 'src', 'lib', 'nativeAudio.ts'),
  diagnostics: path.join(root, 'src', 'lib', 'nativeAudioDiagnostics.ts'),
  screen: path.join(root, 'src', 'app', 'electronic.tsx'),
  smoke: path.join(root, 'scripts', 'android-emulator-audio-smoke.py'),
};

function read(filePath) {
  return fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf8') : '';
}
let failures = 0;
function check(name, condition) {
  console.log(`${condition ? 'OK   ' : 'FAIL '}${name}`);
  if (!condition) failures += 1;
}

const output = read(paths.output);
const outputHeader = read(paths.outputHeader);
const turboHeader = read(paths.turboHeader);
const turboSource = read(paths.turboSource);
const spec = read(paths.spec);
const adapter = read(paths.adapter);
const diagnostics = read(paths.diagnostics);
const screen = read(paths.screen);
const smoke = read(paths.smoke);

const callbackStart = output.indexOf('OboeAudioOutput::onAudioReady');
const callbackEnd = output.indexOf('OboeAudioOutput::onErrorAfterClose', callbackStart);
const callbackBody = callbackStart >= 0 && callbackEnd > callbackStart
  ? output.slice(callbackStart, callbackEnd)
  : '';

check('Oboe exposes estimated output latency and xrun diagnostics',
  outputHeader.includes('estimatedLatencyMs()') &&
  outputHeader.includes('xRunCount()') &&
  output.includes('calculateLatencyMillis()') &&
  output.includes('getXRunCount()'));
check('requested buffer, hardware burst and buffer capacity are recorded after a successful stream start',
  outputHeader.includes('requestedBufferFrames()') &&
  outputHeader.includes('framesPerBurst()') &&
  outputHeader.includes('bufferCapacityFrames()') &&
  output.includes('requestedBufferFrames_.store(requestedBufferFrames') &&
  output.includes('framesPerBurst_.store(burst') &&
  output.includes('bufferCapacityFrames_.store(capacity') &&
  output.includes('getFramesPerBurst()') &&
  output.includes('getBufferCapacityInFrames()') &&
  output.includes('getBufferSizeInFrames()'));
check('latency and xrun queries stay outside the realtime audio callback',
  callbackBody.length > 0 &&
  !callbackBody.includes('calculateLatencyMillis') &&
  !callbackBody.includes('getXRunCount'));
check('callback health counters use relaxed atomic operations and avoid callback locks',
  callbackBody.includes('callbackCount_.fetch_add(1U, std::memory_order_relaxed)') &&
  callbackBody.includes('processedFrames_.fetch_add') &&
  callbackBody.includes('silenceFrames_.fetch_add') &&
  callbackBody.includes('callbackFailureCount_.fetch_add') &&
  !/\b(mutex|sleep|printf|fprintf|cout|ofstream|ifstream|fopen|fread|fwrite)\b/.test(callbackBody));
check('32-bit realtime counters are compile-time guaranteed lock-free and reset per new stream',
  outputHeader.includes('std::atomic<std::uint32_t>::is_always_lock_free') &&
  output.includes('callbackCount_.store(0U, std::memory_order_relaxed)') &&
  output.includes('processedFrames_.store(0U, std::memory_order_relaxed)') &&
  output.includes('silenceFrames_.store(0U, std::memory_order_relaxed)') &&
  output.includes('callbackFailureCount_.store(0U, std::memory_order_relaxed)') &&
  output.includes('streamErrorCount_.store(0U, std::memory_order_relaxed)'));
const errorCallbackStart = output.indexOf('OboeAudioOutput::onErrorAfterClose');
const errorCallbackBody = errorCallbackStart >= 0 ? output.slice(errorCallbackStart) : '';
check('stream error callback increments its counter and clears stale voice state',
  errorCallbackBody.includes('streamErrorCount_.fetch_add(1U, std::memory_order_relaxed)') &&
  errorCallbackBody.includes('activeVoiceCount_.store(0U, std::memory_order_release)') &&
  errorCallbackBody.includes('running_.store(false'));
check('realtime callback contains no allocation, locks, waits, logging or file I/O',
  callbackBody.length > 0 &&
  !/\b(new|malloc|calloc|realloc|free|mutex|sleep|printf|fprintf|cout|ofstream|ifstream|fopen|fread|fwrite)\b/.test(callbackBody));
check('unsupported xrun readings are not reported as zero',
  output.includes('!stream_->isXRunCountSupported()') &&
  output.includes('return count ? count.value() : -1;'));
check('unavailable latency estimates use an explicit sentinel',
  output.includes('if (!estimate) return -1.0;') &&
  output.includes('return std::isfinite(value) && value >= 0.0 ? value : -1.0;'));
check('TurboModule Codegen exposes latency, xrun and callback-health diagnostics',
  ['estimatedLatencyMs', 'xRunCount', 'callbackCount', 'processedFrames', 'silenceFrames', 'callbackFailureCount', 'streamErrorCount']
    .every((name) => turboHeader.includes(name) && turboSource.includes(`NativeMusicMasterAudio::${name}`) && spec.includes(`${name}: () => number`)));
check('TurboModule Codegen exposes requested buffer and effective Oboe configuration',
  ['requestedBufferFrames', 'framesPerBurst', 'bufferCapacityFrames']
    .every((name) => turboHeader.includes(name) && turboSource.includes(`NativeMusicMasterAudio::${name}`) && spec.includes(`${name}: () => number`)));
check('TypeScript adapter delegates optional metrics to the fail-safe diagnostics helper',
  adapter.includes('getNativeAudioDiagnostics') &&
  adapter.includes('readNativeAudioDiagnostics(NativeMusicMasterAudio as NativeAudioDiagnosticsPort | null)') &&
  diagnostics.includes('estimatedLatencyMs: null') &&
  diagnostics.includes('xRunCount: null') &&
  diagnostics.includes('callbackCount: null') &&
  diagnostics.includes('processedFrames: null') &&
  diagnostics.includes('silenceFrames: null') &&
  diagnostics.includes('callbackFailureCount: null') &&
  diagnostics.includes('streamErrorCount: null') &&
  diagnostics.includes('Number.isFinite(value)') &&
  diagnostics.includes('Number.isSafeInteger(value)'));
check('TypeScript status reads optional stream configuration without breaking older bridges',
  diagnostics.includes('requestedBufferFrames?(): number') &&
  diagnostics.includes('framesPerBurst?(): number') &&
  diagnostics.includes('bufferCapacityFrames?(): number') &&
  diagnostics.includes('requestedBufferFrames: number | null') &&
  diagnostics.includes('framesPerBurst: number | null') &&
  diagnostics.includes('bufferCapacityFrames: number | null') &&
  diagnostics.includes('optionalCounter(native.requestedBufferFrames)') &&
  diagnostics.includes('optionalCounter(native.framesPerBurst)') &&
  diagnostics.includes('optionalCounter(native.bufferCapacityFrames)'));
check('invalid native stream status is rejected before it reaches lesson startup',
  adapter.includes('readNativeAudioStatus(NativeMusicMasterAudio as NativeAudioDiagnosticsPort | null)') &&
  diagnostics.includes('Number.isSafeInteger(sampleRateHz)') &&
  diagnostics.includes('Number.isSafeInteger(currentFrame)') &&
  diagnostics.includes('return unavailableStatus();'));
check('electronic keyboard refreshes diagnostics after smoke-test note transitions and periodically in normal mode',
  screen.includes('getNativeAudioDiagnostics()') &&
  screen.includes('setDiagnostics(getNativeAudioDiagnostics())') &&
  screen.includes('callback-health counters once after each note transition') &&
  screen.includes('запрос:') && screen.includes('burst:') && screen.includes('ёмкость:') &&
  smoke.includes('def read_stream_configuration') &&
  smoke.includes('actual_buffer_frames') &&
  smoke.includes('requested_buffer_frames') &&
  smoke.includes('frames_per_burst') &&
  smoke.includes('buffer_capacity_frames') &&
  screen.includes('Оценка задержки Oboe') &&
  screen.includes('срывов буфера') &&
  screen.includes('обработано кадров') &&
  screen.includes('кадров аварийной тишины') &&
  screen.includes('ошибок callback') &&
  screen.includes('ошибок потока'));

if (failures > 0) {
  process.exitCode = 1;
} else {
  console.log('Oboe latency diagnostics checks passed.');
}
