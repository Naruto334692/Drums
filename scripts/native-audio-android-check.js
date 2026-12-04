const fs = require('fs');
const path = require('path');

const root = process.cwd();
const android = path.join(root, 'android');
const gradlePath = path.join(android, 'app', 'build.gradle');
const jni = path.join(android, 'app', 'src', 'main', 'jni');
const cmakePath = path.join(jni, 'CMakeLists.txt');
const onLoadPath = path.join(jni, 'OnLoad.cpp');

function check(name, condition) {
  console.log(`${condition ? 'OK   ' : 'FAIL '}${name}`);
  if (!condition) failures += 1;
}

let failures = 0;
const gradle = fs.existsSync(gradlePath) ? fs.readFileSync(gradlePath, 'utf8') : '';
const cmake = fs.existsSync(cmakePath) ? fs.readFileSync(cmakePath, 'utf8') : '';
const onLoad = fs.existsSync(onLoadPath) ? fs.readFileSync(onLoadPath, 'utf8') : '';

check('Expo generated Android app Gradle file exists', gradle.length > 0);
check('Oboe dependency is enabled', gradle.includes('com.google.oboe:oboe:1.11.0'));
check('Android Prefab is enabled for Oboe', /prefab\\s+true/.test(gradle));
check('Android app points to the native audio CMake file', gradle.includes('src/main/jni/CMakeLists.txt'));
check('native audio CMake file exists', cmake.length > 0);
check('CMake links Oboe and shared C++ engine', cmake.includes('oboe::oboe') && cmake.includes('realtime_engine.cpp'));
check('React Native OnLoad registers MusicMasterAudio', onLoad.includes('NativeMusicMasterAudio::kModuleName'));
check('C++ Turbo Module implementation is included', cmake.includes('NativeMusicMasterAudio.cpp'));

if (failures > 0) {
  process.exitCode = 1;
} else {
  console.log('Android native audio wiring checks passed.');
}
