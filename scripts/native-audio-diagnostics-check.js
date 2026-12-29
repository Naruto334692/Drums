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
check('latency and xrun diagnostics stay outside the realtime audio callback',
  callbackBody.length > 0 &&
  !callbackBody.includes('calculateLatencyMillis') &&
  !callbackBody.includes('getXRunCount'));
check('AAudio with xrun support owns the built-in Oboe LatencyTuner',
  output.includes('stream_->getAudioApi() == oboe::AudioApi::AAudio') &&
  output.includes('stream_->isXRunCountSupported()') &&
  output.includes('std::make_unique<oboe::LatencyTuner>') &&
  outputHeader.includes('std::unique_ptr<oboe::LatencyTuner>'));
check('LatencyTuner runs from callback and refreshes the actual stream buffer size',
  callbackBody.includes('tuneBufferFromCallback(audioStream)') &&
  tunerBody.includes('latencyTuner_->tune()') &&
  tunerBody.includes('audioStream->getBufferSizeInFrames()') &&
  tunerBody.includes('bufferFrames_.store(actual'));
check('tuner callback helper performs no allocation, locks, waits, logging or I/O',
  tunerBody.length > 0 &&
  !/\b(new|malloc|calloc|realloc|free|mutex|sleep|printf|fprintf|cout|ofstream|ifstream|fopen|fread|fwrite)\b/.test(tunerBody));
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
const tunerStart = output.indexOf('OboeAudioOutput::tuneBufferFromCallback');
const tunerEnd = output.indexOf('OboeAudioOutput::onAudioReady', tunerStart);
const tunerBody = tunerStart >= 0 && tunerEnd > tunerStart
  ? output.slice(tunerStart, tunerEnd)
  : '';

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
check('TurboModule Codegen exposes buffer tuner availability as a boolean',
  turboHeader.includes('bufferTunerAvailable') &&
  turboSource.includes('NativeMusicMasterAudio::bufferTunerAvailable') &&
  spec.includes('bufferTunerAvailable: () => boolean'));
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
  diagnostics.includes('bufferTunerAvailable: null') &&
  diagnostics.includes('readOptionalBoolean') &&
  diagnostics.includes('Number.isFinite(value)') &&
  diagnostics.includes('Number.isSafeInteger(value)'));
check('invalid native stream status is rejected before it reaches lesson startup',
  adapter.includes('readNativeAudioStatus(NativeMusicMasterAudio as NativeAudioDiagnosticsPort | null)') &&
  diagnostics.includes('Number.isSafeInteger(sampleRateHz)') &&
  diagnostics.includes('Number.isSafeInteger(currentFrame)') &&
  diagnostics.includes('return unavailableStatus();'));
check('electronic keyboard refreshes diagnostics after smoke-test note transitions and periodically in normal mode',
  screen.includes('getNativeAudioDiagnostics()') &&
  screen.includes('setDiagnostics(getNativeAudioDiagnostics())') &&
  screen.includes('callback-health counters once after each note transition') &&
  screen.includes('Оценка задержки Oboe') &&
  screen.includes('срывов буфера') &&
  screen.includes('обработано кадров') &&
  screen.includes('кадров аварийной тишины') &&
  screen.includes('адаптация буфера AAudio') &&
  screen.includes('ошибок callback') &&
  screen.includes('ошибок потока'));

if (failures > 0) {
  process.exitCode = 1;
} else {
  console.log('Oboe latency diagnostics checks passed.');
}
