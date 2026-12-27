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
assert.ok(script.includes('resolve_cmake'), 'no depende de cmake en el PATH del host');
assert.ok(script.includes('73565c72355c6652e9db149249af36bcab44d9d478c5546fd926e69ad6b43640'));
assert.ok(script.includes('linux-x86_64.tar.gz'));
assert.ok(script.includes('CMAKE_VER="3.22.1"'));
assert.ok(!/^cmake -S /m.test(script), 'cmake del host no se invoca a pelo');

const ensure = fs.readFileSync(path.join(__dirname, 'ensure-android-native-sdk.sh'), 'utf8');
assert.ok(ensure.includes('26.1.10909125'));
assert.ok(ensure.includes('3.22.1'));
assert.ok(ensure.includes('ndk;${NDK_VER}'));

const apk = fs.readFileSync(path.join(__dirname, 'package-apk.sh'), 'utf8');
assert.ok(apk.includes('ensure-android-native-sdk.sh'), 'package-apk aprovisiona NDK y CMake');
const aab = fs.readFileSync(path.join(__dirname, 'package-aab.sh'), 'utf8');
assert.ok(aab.includes('ensure-android-native-sdk.sh'), 'package-aab aprovisiona NDK y CMake');

const gitignore = fs.readFileSync(path.join(root, '.gitignore'), 'utf8');
assert.ok(gitignore.includes('frontend/android/app/src/main/assets/tts/*.onnx'));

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
