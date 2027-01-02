const fs = require('fs');
const path = require('path');

const root = process.cwd();
const android = path.join(root, 'android');
const gradlePath = path.join(android, 'app', 'build.gradle');
const jni = path.join(android, 'app', 'src', 'main', 'jni');
const cmakePath = path.join(jni, 'CMakeLists.txt');
const onLoadPath = path.join(jni, 'OnLoad.cpp');
const outputPath = path.join(root, 'native', 'android-audio', 'OboeAudioOutput.cpp');
const audioCorePath = path.join(root, 'native', 'audio-core', 'src', 'audio_core.cpp');
const electronicPath = path.join(root, 'src', 'app', 'electronic.tsx');
const piecePlayerPath = path.join(root, 'src', 'lib', 'piecePlayer.ts');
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
const audioCore = read(audioCorePath);
const electronic = read(electronicPath);
const piecePlayer = read(piecePlayerPath);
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
check('Oboe output renders both instrument engines and sends their stereo buffers to the shared limiter',
  output.includes('engine_->renderBlock') &&
  output.includes('synth_->renderBlock') &&
  output.includes('audio::mixStereoWithSoftLimit(') &&
  output.includes('left_.data(), right_.data(), synthLeft_.data(), synthRight_.data()') &&
  output.includes('frames, output)'));
check('Android CMake compiles the shared stereo mixer implementation',
  cmake.includes('native/audio-core/src/audio_core.cpp') &&
  audioCore.includes('bool mixStereoWithSoftLimit('));
check('Oboe requests Android game usage for interactive low-latency audio',
  output.includes('builder.setUsage(oboe::Usage::Game);'));
check('Oboe keeps a two-burst buffer target with device-capacity clamping',
  output.includes('burst * 2') && output.includes('setBufferSizeInFrames(target)') &&
  output.includes('getBufferCapacityInFrames()'));
check('Electronic keyboard does not add a fixed 64-frame note-on delay',
  electronic.includes('const startFrame = current.currentFrame;') &&
  !electronic.includes('current.currentFrame + 64'));
check('Electronic keyboard note-off uses the current rendered frame',
  electronic.includes('startFrame:current.currentFrame,voiceId') &&
  !electronic.includes('current.currentFrame+64'));
check('Lesson playback yields without a fixed 30ms pre-start delay',
  piecePlayer.includes('setTimeout(resolve, 0)') &&
  !piecePlayer.includes('setTimeout(resolve, 30)'));
check('Oboe output exposes sample-frame pluck note-on and note-off',
  output.includes('schedulePluck') && output.includes('schedulePluckRelease') &&
  output.includes('scheduleTone') && output.includes('releaseTone'));
check('Realtime string engine releases matching pluck voices without callback allocation',
  read(path.join(root, 'native', 'audio-core', 'src', 'realtime_engine.cpp')).includes('releasePluckedStringVoice') &&
  read(path.join(root, 'native', 'audio-core', 'src', 'audio_core.cpp')).includes('releaseFramesRemaining'));
check('Turbo Module declares note-on and note-off methods',
  turboHeader.includes('schedulePluckRelease') && turboHeader.includes('scheduleTone') && turboHeader.includes('releaseTone') &&
  turboSource.includes('NativeMusicMasterAudio::schedulePluckRelease') &&
  turboSource.includes('NativeMusicMasterAudio::scheduleTone') &&
  turboSource.includes('NativeMusicMasterAudio::releaseTone'));

check('Codegen contract exposes electronic note commands',
  spec.includes('schedulePluckRelease') && spec.includes('scheduleTone') && spec.includes('releaseTone'));

if (failures > 0) {
  process.exitCode = 1;
} else {
  console.log('Android native audio wiring checks passed.');
}
