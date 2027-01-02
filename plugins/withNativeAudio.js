const fs = require('fs');
const path = require('path');
const {
  withAppBuildGradle,
  withDangerousMod,
  withXcodeProject,
} = require('@expo/config-plugins');

const OBOE_VERSION = '1.11.0';

function findMatchingBrace(source, openingBrace) {
  let depth = 0;
  let quote = null;
  let escaped = false;
  let lineComment = false;
  let blockComment = false;

  for (let index = openingBrace; index < source.length; index += 1) {
    const current = source[index];
    const next = source[index + 1];

    if (lineComment) {
      if (current === '\n') lineComment = false;
      continue;
    }
    if (blockComment) {
      if (current === '*' && next === '/') {
        blockComment = false;
        index += 1;
      }
      continue;
    }
    if (quote) {
      if (escaped) escaped = false;
      else if (current === '\\') escaped = true;
      else if (current === quote) quote = null;
      continue;
    }
    if (current === '/' && next === '/') {
      lineComment = true;
      index += 1;
      continue;
    }
    if (current === '/' && next === '*') {
      blockComment = true;
      index += 1;
      continue;
    }
    if (current === "'" || current === '"' || current === '`') {
      quote = current;
      continue;
    }
    if (current === '{') depth += 1;
    if (current === '}' && --depth === 0) return index;
  }
  return -1;
}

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

    const androidMatch = contents.match(/(?:^|\n)\s*android\s*\{/m);
    if (!androidMatch) {
      throw new Error('Native audio plugin: Android block not found.');
    }
    const androidOpen = contents.indexOf('{', androidMatch.index);
    const androidClose = findMatchingBrace(contents, androidOpen);
    if (androidClose < 0) {
      throw new Error('Native audio plugin: Android block braces are unbalanced.');
    }

    const androidBlock = contents.slice(androidOpen + 1, androidClose);
    if (!/buildFeatures\s*\{[\s\S]*?prefab\s+true/.test(androidBlock)) {
      const featuresMatch = androidBlock.match(/buildFeatures\s*\{/);
      if (featuresMatch) {
        const insertAt = androidOpen + 1 + featuresMatch.index + featuresMatch[0].length;
        contents =
          contents.slice(0, insertAt) +
          '\n        prefab true' +
          contents.slice(insertAt);
      } else {
        const insertAt = androidOpen + 1;
        contents =
          contents.slice(0, insertAt) +
          '\n    buildFeatures { prefab true }\n' +
          contents.slice(insertAt);
      }
    }

    const refreshedAndroidMatch = contents.match(/(?:^|\n)\s*android\s*\{/m);
    const refreshedAndroidOpen = contents.indexOf('{', refreshedAndroidMatch.index);
    const refreshedAndroidClose = findMatchingBrace(contents, refreshedAndroidOpen);
    if (refreshedAndroidClose < 0) {
      throw new Error('Native audio plugin: Android block became unbalanced.');
    }
    const refreshedAndroidBlock =
      contents.slice(refreshedAndroidOpen + 1, refreshedAndroidClose);

    if (!/externalNativeBuild\s*\{/.test(refreshedAndroidBlock)) {
      contents =
        contents.slice(0, refreshedAndroidClose) +
        '\n    externalNativeBuild {\n' +
        '        cmake {\n' +
        '            path file("src/main/jni/CMakeLists.txt")\n' +
        '        }\n' +
        '    }\n' +
        contents.slice(refreshedAndroidClose);
    } else if (!refreshedAndroidBlock.includes('src/main/jni/CMakeLists.txt')) {
      throw new Error('Native audio plugin: an externalNativeBuild block exists with a different CMake path.');
    }

    mod.modResults.contents = contents;
    return mod;
  });

  config = withXcodeProject(config, (mod) => {
    const project = mod.modResults;
    const target = project.getFirstTarget().uuid;
    const sources = [
      '../native/audio-core/src/audio_core.cpp',
      '../native/audio-core/src/realtime_engine.cpp',
      '../native/audio-core/src/realtime_synth.cpp',
      '../native/ios-audio/AudioUnitAudioOutput.mm',
      '../native/turbo/NativeMusicMasterAudio.cpp',
      '../native/ios-audio/NativeMusicMasterAudioProvider.mm',
    ];
    for (const source of sources) {
      if (!project.hasFile(source)) {
        project.addSourceFile(source, {target});
      }
    }
    project.addToHeaderSearchPaths('../native/audio-core/include');
    for (const framework of ['AudioToolbox.framework', 'AVFoundation.framework']) {
      if (!project.hasFile(framework)) project.addFramework(framework, {target});
    }
    return mod;
  });

  config = withXcodeProject(config, (mod) => {
    const project = mod.modResults;
    const target = project.getFirstTarget().uuid;
    const nativeSources = [
      '../native/audio-core/src/audio_core.cpp',
      '../native/audio-core/src/realtime_engine.cpp',
      '../native/audio-core/src/realtime_synth.cpp',
      '../native/ios-audio/AudioUnitAudioOutput.mm',
      '../native/turbo/NativeMusicMasterAudio.cpp',
      '../native/ios-audio/NativeMusicMasterAudioProvider.mm',
    ];
    for (const source of nativeSources) {
      if (!project.hasFile(source)) project.addSourceFile(source, {target});
    }
    for (const framework of ['AudioToolbox.framework', 'AVFoundation.framework']) {
      if (!project.hasFile(framework)) project.addFramework(framework);
    }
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
