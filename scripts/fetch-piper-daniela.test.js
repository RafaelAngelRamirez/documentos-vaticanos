#!/usr/bin/env node
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const script = fs.readFileSync(path.join(__dirname, 'fetch-piper-daniela.sh'), 'utf8');
assert.ok(script.includes('6992629d6fdfcf57cbf19cae34e747a532a390f6'));
assert.ok(script.includes('7ceb1fc0dab349418c5b54a639ae9ee595212d7c9ea422220d8419163d5cc985'));
assert.ok(script.includes('114199011'));
assert.ok(!script.includes('sherpa-onnx'), 'no empaqueta pesos sherpa');
assert.ok(script.includes('rhasspy/piper-voices'), 'baja el ONNX de Hugging Face');
assert.ok(script.includes('a50cb45f355b7af1f6d758c1b360717877ba0a398cc8cbe6d2a7a3a26e225992'));
assert.ok(script.includes('piper_linux_x86_64.tar.gz'));
assert.ok(script.includes('compile_espeak_data'), 'genera espeak-ng-data sin compilador del host');
assert.ok(!script.includes('require_host_tool'), 'no exige gcc, g++ ni make');
assert.ok(!script.includes('CMAKE_C_COMPILER'), 'no compila espeak-ng en el host');
assert.ok(!script.includes('require_host_tool gcc'));
assert.ok(!script.includes('require_host_tool g++'));
assert.ok(!script.includes('require_host_tool make'));

const ensure = fs.readFileSync(path.join(__dirname, 'ensure-android-native-sdk.sh'), 'utf8');
assert.ok(ensure.includes('26.1.10909125'));
assert.ok(ensure.includes('3.22.1'));
assert.ok(ensure.includes('ad73c0370f0b0a87d1671ed2fd5a9ac9acfd1eb5c43a7fbfbd330f85d19dd632'));
assert.ok(ensure.includes('9196644852a978012caf7a4067ba1898debf6cc204c3341562771e31080d6869'));
assert.ok(ensure.includes('.android-sdk'), 'usa un overlay local');
assert.ok(!ensure.includes('sdkmanager'), 'no llama a sdkmanager');
assert.ok(!ensure.includes('android-sdk-license'), 'no acepta licencias');
assert.ok(!ensure.includes('--licenses'), 'no acepta licencias');
assert.ok(ensure.includes('extract-zip.js'), 'extrae los zip con Node');
assert.ok(!ensure.includes('unzip'), 'no exige unzip');

const extract = fs.readFileSync(path.join(__dirname, 'extract-zip.js'), 'utf8');
assert.ok(extract.includes('symlinkSync'), 'restaura enlaces del NDK');
assert.ok(extract.includes('chmodSync'), 'restaura permisos Unix');
assert.ok(!/\bunzip\b/.test(extract), 'el extractor no llama al unzip del host');

const apk = fs.readFileSync(path.join(__dirname, 'package-apk.sh'), 'utf8');
assert.ok(apk.includes('ensure-android-native-sdk.sh'), 'package-apk aprovisiona NDK y CMake');
assert.ok(apk.includes('.android-sdk'), 'package-apk usa el overlay local');
assert.ok(apk.includes('find -L'), 'package-apk sigue el enlace de build-tools del overlay');
const skip = fs.readFileSync(path.join(__dirname, 'ci-skip.js'), 'utf8');
assert.ok(skip.includes("'-L'"), 'ci-skip sigue el enlace de build-tools del overlay');
const aab = fs.readFileSync(path.join(__dirname, 'package-aab.sh'), 'utf8');
assert.ok(aab.includes('ensure-android-native-sdk.sh'), 'package-aab aprovisiona NDK y CMake');
assert.ok(aab.includes('.android-sdk'), 'package-aab usa el overlay local');

const gitignore = fs.readFileSync(path.join(root, '.gitignore'), 'utf8');
assert.ok(gitignore.includes('frontend/android/.tts-cache/'));
assert.ok(gitignore.includes('frontend/android/.android-sdk/'));

const gradle = fs.readFileSync(
  path.join(root, 'frontend/android/app/build.gradle'),
  'utf8',
);
assert.ok(gradle.includes('onnxruntime-android'));
assert.ok(gradle.includes("abiFilters 'arm64-v8a'"));

const manifest = fs.readFileSync(
  path.join(root, 'frontend/android/app/src/main/AndroidManifest.xml'),
  'utf8',
);
assert.ok(manifest.includes('DvTtsMediaService'));

console.log('fetch-piper-daniela tests passed');
