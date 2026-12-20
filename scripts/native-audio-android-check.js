const fs = require('fs');
const path = require('path');

const root = process.cwd();
const android = path.join(root, 'android');
const gradlePath = path.join(android, 'app', 'build.gradle');
const jni = path.join(android, 'app', 'src', 'main', 'jni');
const cmakePath = path.join(jni, 'CMakeLists.txt');
const onLoadPath = path.join(jni, 'OnLoad.cpp');
const outputPath = path.join(root, 'native', 'android-audio', 'OboeAudioOutput.cpp');
const outputHeaderPath = path.join(root, 'native', 'android-audio', 'OboeAudioOutput.h');
const nativeAdapterPath = path.join(root, 'src', 'lib', 'nativeAudio.ts');
const electronicScreenPath = path.join(root, 'src', 'app', 'electronic.tsx');
const turboHeaderPath = path.join(root, 'native', 'turbo', 'NativeMusicMasterAudio.h');
const turboSourcePath = path.join(root, 'native', 'turbo', 'NativeMusicMasterAudio.cpp');
const specPath = path.join(root, 'specs', 'NativeMusicMasterAudio.ts');

function read(filePath) {
  return fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf8') : '';
}
function check(name, condition) {
  console.log(`${condition ? 'OK   ' : 'FAIL '}${name}`);
  if (!condition) failures += 1;
}

let failures = 0;
const gradle = read(gradlePath);
const cmake = read(cmakePath);
const onLoad = read(onLoadPath);
const output = read(outputPath);
const outputHeader = read(outputHeaderPath);
const nativeAdapter = read(nativeAdapterPath);
const electronicScreen = read(electronicScreenPath);
const turboHeader = read(turboHeaderPath);
const turboSource = read(turboSourcePath);
const spec = read(specPath);

check('Expo generated Android app Gradle file exists', gradle.length > 0);
check('Oboe dependency is enabled', gradle.includes('com.google.oboe:oboe:1.11.0'));
check('Android Prefab is enabled for Oboe', /prefab\s+true/.test(gradle));
check('Android app points to the native audio CMake file', gradle.includes('src/main/jni/CMakeLists.txt'));
check('native audio CMake file exists', cmake.length > 0);
check('CMake links Oboe and shared C++ string engine',
  cmake.includes('oboe::oboe') && cmake.includes('realtime_engine.cpp'));
check('CMake compiles the electronic synth engine', cmake.includes('realtime_synth.cpp'));
check('CMake uses React Native-compatible link signature',
  /target_link_libraries\(\$\{CMAKE_PROJECT_NAME\}\s+oboe::oboe\)/.test(cmake));
check('React Native OnLoad registers MusicMasterAudio',
  onLoad.includes('NativeMusicMasterAudio::kModuleName'));
check('C++ Turbo Module implementation is included',
  cmake.includes('NativeMusicMasterAudio.cpp'));
check('Oboe output owns the electronic synth and renders its buffer',
  output.includes('RealtimeElectronicSynth') &&
  output.includes('synth_->renderBlock') &&
  /left_\s*\[\s*index\s*\]\s*\+\s*synthLeft_\s*\[\s*index\s*\]/.test(output));
check('Oboe output exposes note-on and note-off commands',
  output.includes('scheduleTone') && output.includes('releaseTone'));
check('Turbo Module declares note-on and note-off methods',
  turboHeader.includes('scheduleTone') && turboHeader.includes('releaseTone') &&
  turboSource.includes('NativeMusicMasterAudio::scheduleTone') &&
  turboSource.includes('NativeMusicMasterAudio::releaseTone'));
check('Codegen contract exposes electronic note commands',
  spec.includes('scheduleTone') && spec.includes('releaseTone'));

const callbackStart = output.indexOf('OboeAudioOutput::onAudioReady');
const callbackEnd = output.indexOf('OboeAudioOutput::onErrorAfterClose', callbackStart);
const callbackBody = callbackStart >= 0 && callbackEnd > callbackStart
  ? output.slice(callbackStart, callbackEnd) : '';
check('Oboe exposes latency estimate and xrun diagnostics on the control path',
  outputHeader.includes('estimatedLatencyMs()') && outputHeader.includes('xRunCount()') &&
  output.includes('calculateLatencyMillis()') && output.includes('getXRunCount()'));
check('Oboe latency and xrun queries are not called in the audio callback',
  callbackBody.length > 0 && !callbackBody.includes('calculateLatencyMillis') &&
  !callbackBody.includes('getXRunCount'));
check('xrun counter reports unsupported/error as a sentinel instead of zero',
  output.includes('!stream_->isXRunCountSupported()') &&
  output.includes('return count ? count.value() : -1;'));
check('TurboModule and TypeScript expose optional latency diagnostics',
  turboHeader.includes('estimatedLatencyMs') && turboHeader.includes('xRunCount') &&
  spec.includes('estimatedLatencyMs: () => number') && spec.includes('xRunCount: () => number') &&
  nativeAdapter.includes('getNativeAudioDiagnostics'));
check('electronic keyboard refreshes latency diagnostics outside the audio callback',
  electronicScreen.includes('getNativeAudioDiagnostics()') &&
  electronicScreen.includes('},1000);') &&
  electronicScreen.includes('Оценка задержки Oboe'));

if (failures > 0) {
  process.exitCode = 1;
} else {
  console.log('Android native audio wiring checks passed.');
}
