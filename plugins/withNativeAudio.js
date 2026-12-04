const fs = require('fs');
const path = require('path');
const {
  withAppBuildGradle,
  withDangerousMod,
} = require('@expo/config-plugins');

const OBOE_VERSION = '1.11.0';

function withNativeMusicMasterAudio(config) {
  config = withAppBuildGradle(config, (mod) => {
    let contents = mod.modResults.contents;

    if (!contents.includes(`com.google.oboe:oboe:${OBOE_VERSION}`)) {
      const dependenciesOpen = contents.search(/\ndependencies\s*\{/);
      if (dependenciesOpen < 0) {
        throw new Error('Native audio plugin: Android dependencies block not found.');
      }
      const lineEnd = contents.indexOf('\n', dependenciesOpen + 1) + 1;
      contents =
        contents.slice(0, lineEnd) +
        `    implementation 'com.google.oboe:oboe:${OBOE_VERSION}'\n` +
        contents.slice(lineEnd);
    }

    if (!/prefab\s+true/.test(contents)) {
      const buildFeatures = contents.match(/buildFeatures\s*\{/);
      if (buildFeatures) {
        const insertAt = buildFeatures.index + buildFeatures[0].length;
        contents =
          contents.slice(0, insertAt) +
          '\n        prefab true' +
          contents.slice(insertAt);
      } else {
        const androidOpen = contents.match(/android\s*\{/);
        if (!androidOpen) {
          throw new Error('Native audio plugin: Android block not found.');
        }
        const insertAt = androidOpen.index + androidOpen[0].length;
        contents =
          contents.slice(0, insertAt) +
          '\n    buildFeatures { prefab true }' +
          contents.slice(insertAt);
      }
    }

    if (!contents.includes('src/main/jni/CMakeLists.txt')) {
      const dependenciesOpen = contents.search(/\ndependencies\s*\{/);
      const androidClose = contents.lastIndexOf('\n}', dependenciesOpen);
      if (dependenciesOpen < 0 || androidClose < 0) {
        throw new Error('Native audio plugin: cannot locate Android block end.');
      }
      contents =
        contents.slice(0, androidClose) +
        '\n    externalNativeBuild {\n' +
        '        cmake {\n' +
        '            path file("src/main/jni/CMakeLists.txt")\n' +
        '        }\n' +
        '    }\n' +
        contents.slice(androidClose);
    }

    mod.modResults.contents = contents;
    return mod;
  });

  return withDangerousMod(config, [
    'android',
    async (mod) => {
      const projectRoot = mod.modRequest.projectRoot;
      const androidRoot = mod.modRequest.platformProjectRoot;
      const jniRoot = path.join(androidRoot, 'app', 'src', 'main', 'jni');
      fs.mkdirSync(jniRoot, {recursive: true});

      const templatePath = path.join(
        projectRoot,
        'node_modules',
        'react-native',
        'ReactAndroid',
        'cmake-utils',
        'default-app-setup',
        'OnLoad.cpp',
      );
      const onLoadPath = path.join(jniRoot, 'OnLoad.cpp');
      // Start from React Native's version-matched loader. Expo may generate
      // its own OnLoad.cpp without the C++ TurboModule provider function.
      let onLoad = fs.readFileSync(templatePath, 'utf8');

      if (!onLoad.includes('#include <NativeMusicMasterAudio.h>')) {
        const autolinkingInclude = /#include\s*[<"]autolinking\.h[>"]/;
        if (!autolinkingInclude.test(onLoad)) {
          throw new Error('Native audio plugin: RN OnLoad.cpp autolinking include was not found.');
        }
        onLoad = onLoad.replace(
          autolinkingInclude,
          (line) => line + '\n#include <NativeMusicMasterAudio.h>',
        );
      }

      if (!onLoad.includes('NativeMusicMasterAudio::kModuleName')) {
        const provider = /(std::shared_ptr<TurboModule>\s+cxxModuleProvider\s*\([\s\S]*?\)\s*\{)/;
        if (!provider.test(onLoad)) {
          throw new Error('Native audio plugin: RN C++ module provider was not found.');
        }
        onLoad = onLoad.replace(
          provider,
          (header) =>
            header +
            '\n  if (name == NativeMusicMasterAudio::kModuleName) {\n' +
            '    return std::make_shared<NativeMusicMasterAudio>(jsInvoker);\n' +
            '  }',
        );
      }

      fs.writeFileSync(onLoadPath, onLoad, 'utf8');

      const cmakeTemplatePath = path.join(
        projectRoot,
        'native',
        'android-audio',
        'CMakeLists.txt',
      );
      fs.copyFileSync(cmakeTemplatePath, path.join(jniRoot, 'CMakeLists.txt'));
      return mod;
    },
  ]);
}

module.exports = withNativeMusicMasterAudio;
