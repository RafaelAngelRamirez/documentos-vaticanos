#!/usr/bin/env node
'use strict';

// El overlay de ensure-android-native-sdk.sh enlaza build-tools. Con DV_CI=1,
// ci-skip --need aapt tiene que ver el aapt del SDK original a través de ese enlace.

const assert = require('assert');
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const skip = path.join(__dirname, 'ci-skip.js');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dv-aapt-overlay-'));
const orig = path.join(tmp, 'orig');
const overlay = path.join(tmp, 'overlay');
const aaptDir = path.join(orig, 'build-tools', '35.0.0');
fs.mkdirSync(aaptDir, { recursive: true });
fs.mkdirSync(overlay, { recursive: true });
const aapt = path.join(aaptDir, 'aapt');
fs.writeFileSync(aapt, '#!/bin/sh\nexit 0\n');
fs.chmodSync(aapt, 0o755);
fs.symlinkSync(path.join(orig, 'build-tools'), path.join(overlay, 'build-tools'));

function run(home) {
  return spawnSync(process.execPath, [skip, '--need', 'aapt'], {
    env: { ...process.env, ANDROID_HOME: home, DV_CI: '1' },
    encoding: 'utf8',
  });
}

const viaOverlay = run(overlay);
assert.strictEqual(viaOverlay.status, 0, viaOverlay.stdout + viaOverlay.stderr);
assert.ok(!String(viaOverlay.stdout).includes('fail: aapt'));

const viaOrig = run(orig);
assert.strictEqual(viaOrig.status, 0, viaOrig.stdout + viaOrig.stderr);

const missing = run(path.join(tmp, 'empty'));
assert.strictEqual(missing.status, 1);
assert.strictEqual(String(missing.stdout).trim(), 'fail: aapt');

fs.rmSync(tmp, { recursive: true, force: true });
console.log('ci-skip aapt overlay tests passed');
