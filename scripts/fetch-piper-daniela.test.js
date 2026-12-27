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
