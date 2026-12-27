#!/usr/bin/env node
'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { extract } = require('./extract-zip');

function crc32(buf) {
  let c = ~0;
  for (let i = 0; i < buf.length; i += 1) {
    c ^= buf[i];
    for (let k = 0; k < 8; k += 1) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}

function u16(n) {
  const b = Buffer.alloc(2);
  b.writeUInt16LE(n);
  return b;
}

function u32(n) {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(n >>> 0);
  return b;
}

function zipEntry(name, data, mode, method) {
  const raw = Buffer.isBuffer(data) ? data : Buffer.from(data);
  const payload = method === 8 ? zlib.deflateRawSync(raw) : raw;
  const nameBuf = Buffer.from(name);
  const crc = crc32(raw);
  const local = Buffer.concat([
    u32(0x04034b50),
    u16(20),
    u16(0),
    u16(method),
    u16(0),
    u16(0),
    u32(crc),
    u32(payload.length),
    u32(raw.length),
    u16(nameBuf.length),
    u16(0),
    nameBuf,
    payload,
  ]);
  const central = Buffer.concat([
    u32(0x02014b50),
    u16(3 << 8 | 20),
    u16(20),
    u16(0),
    u16(method),
    u16(0),
    u16(0),
    u32(crc),
    u32(payload.length),
    u32(raw.length),
    u16(nameBuf.length),
    u16(0),
    u16(0),
    u16(0),
    u16(0),
    u32((mode << 16) >>> 0),
    u32(0),
    nameBuf,
  ]);
  return { local, central, raw };
}

function writeZip(file, entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const entry of entries) {
    const built = zipEntry(entry.name, entry.data, entry.mode, entry.method);
    built.central.writeUInt32LE(offset, 42);
    locals.push(built.local);
    centrals.push(built.central);
    offset += built.local.length;
  }
  const cd = Buffer.concat(centrals);
  const eocd = Buffer.concat([
    u32(0x06054b50),
    u16(0),
    u16(0),
    u16(entries.length),
    u16(entries.length),
    u32(cd.length),
    u32(offset),
    u16(0),
  ]);
  fs.writeFileSync(file, Buffer.concat([...locals, cd, eocd]));
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dv-extract-zip-'));
const zipPath = path.join(tmp, 'sample.zip');
const dest = path.join(tmp, 'out');
writeZip(zipPath, [
  { name: 'bin/', data: Buffer.alloc(0), mode: 0o040755, method: 0 },
  { name: 'bin/tool', data: '#!/bin/sh\necho ok\n', mode: 0o100755, method: 8 },
  { name: 'bin/plain', data: 'hola', mode: 0o100644, method: 0 },
  { name: 'bin/tool-link', data: 'tool', mode: 0o120777, method: 0 },
]);

extract(zipPath, dest);

const tool = path.join(dest, 'bin/tool');
const plain = path.join(dest, 'bin/plain');
const link = path.join(dest, 'bin/tool-link');
assert.strictEqual(fs.readFileSync(tool, 'utf8'), '#!/bin/sh\necho ok\n');
assert.strictEqual(fs.statSync(tool).mode & 0o777, 0o755);
assert.strictEqual(fs.readFileSync(plain, 'utf8'), 'hola');
assert.strictEqual(fs.statSync(plain).mode & 0o777, 0o644);
assert.ok(fs.lstatSync(link).isSymbolicLink());
assert.strictEqual(fs.readlinkSync(link), 'tool');
assert.strictEqual(fs.readFileSync(link, 'utf8'), '#!/bin/sh\necho ok\n');

fs.rmSync(tmp, { recursive: true, force: true });
console.log('extract-zip tests passed');
