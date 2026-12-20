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
check('latency and xrun queries stay outside the realtime audio callback',
  callbackBody.length > 0 &&
  !callbackBody.includes('calculateLatencyMillis') &&
  !callbackBody.includes('getXRunCount'));
check('realtime callback contains no allocation, locks, waits, logging or file I/O',
  callbackBody.length > 0 &&
  !/\\b(new|malloc|calloc|realloc|free|mutex|sleep|printf|fprintf|cout|ofstream|ifstream|fopen|fread|fwrite)\\b/.test(callbackBody));
check('unsupported xrun readings are not reported as zero',
  output.includes('!stream_->isXRunCountSupported()') &&
  output.includes('return count ? count.value() : -1;'));
check('unavailable latency estimates use an explicit sentinel',
  output.includes('if (!estimate) return -1.0;') &&
  output.includes('return std::isfinite(value) && value >= 0.0 ? value : -1.0;'));
check('TurboModule Codegen exposes both diagnostics',
  turboHeader.includes('estimatedLatencyMs') &&
  turboHeader.includes('xRunCount') &&
  turboSource.includes('NativeMusicMasterAudio::estimatedLatencyMs') &&
  turboSource.includes('NativeMusicMasterAudio::xRunCount') &&
  spec.includes('estimatedLatencyMs: () => number') &&
  spec.includes('xRunCount: () => number'));
check('TypeScript adapter maps unsupported values to null',
  adapter.includes('getNativeAudioDiagnostics') &&
  adapter.includes('estimatedLatencyMs: null') &&
  adapter.includes('xRunCount: null') &&
  adapter.includes('Number.isFinite(latency)') &&
  adapter.includes('Number.isInteger(xruns)'));
check('electronic keyboard refreshes diagnostics periodically',
  screen.includes('getNativeAudioDiagnostics()') &&
  screen.includes('setDiagnostics(getNativeAudioDiagnostics())') &&
  screen.includes('Оценка задержки Oboe') &&
  screen.includes('срывов буфера'));

if (failures > 0) {
  process.exitCode = 1;
} else {
  console.log('Oboe latency diagnostics checks passed.');
}
