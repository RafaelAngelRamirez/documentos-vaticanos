#!/usr/bin/env node
'use strict';

// Extrae un zip con Node. Conserva permisos Unix y enlaces simbólicos.
// El runner no garantiza el extractor de zip del host; el build ya exige node.

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const SIG_EOCD = 0x06054b50;
const SIG_CEN = 0x02014b50;
const SIG_LOC = 0x04034b50;
const UNIX_SYMLINK = 0o120000;
const UNIX_DIR = 0o040000;

function fail(message) {
  process.stderr.write(`ERROR: ${message}\n`);
  process.exit(1);
}

function readFully(fd, length, position) {
  const buf = Buffer.alloc(length);
  let offset = 0;
  while (offset < length) {
    const n = fs.readSync(fd, buf, offset, length - offset, position + offset);
    if (n === 0) fail(`zip truncado en ${position + offset}`);
    offset += n;
  }
  return buf;
}

function findEocd(fd, size) {
  const maxComment = 0xffff;
  const scan = Math.min(size, 22 + maxComment);
  const buf = readFully(fd, scan, size - scan);
  for (let i = buf.length - 22; i >= 0; i -= 1) {
    if (buf.readUInt32LE(i) === SIG_EOCD) {
      return {
        entries: buf.readUInt16LE(i + 10),
        cdSize: buf.readUInt32LE(i + 12),
        cdOffset: buf.readUInt32LE(i + 16),
      };
    }
  }
  fail('no se encontró el directorio central del zip');
  return null;
}

function safeJoin(dest, name) {
  const normalized = name.replace(/\\/g, '/');
  if (!normalized || normalized.startsWith('/') || normalized.split('/').includes('..')) {
    fail(`ruta insegura en el zip: ${name}`);
  }
  const target = path.resolve(dest, normalized);
  const root = path.resolve(dest);
  if (target !== root && !target.startsWith(root + path.sep)) {
    fail(`ruta fuera del destino: ${name}`);
  }
  return target;
}

function unixMode(entry) {
  if (entry.createSystem !== 3) return 0;
  return (entry.externalAttr >>> 16) & 0xffff;
}

function readCompressed(fd, entry) {
  const local = readFully(fd, 30, entry.localOffset);
  if (local.readUInt32LE(0) !== SIG_LOC) fail(`cabecera local inválida: ${entry.name}`);
  const nameLen = local.readUInt16LE(26);
  const extraLen = local.readUInt16LE(28);
  const dataOffset = entry.localOffset + 30 + nameLen + extraLen;
  return readFully(fd, entry.compressedSize, dataOffset);
}

function inflate(entry, compressed) {
  if (entry.method === 0) return compressed;
  if (entry.method === 8) return zlib.inflateRawSync(compressed);
  fail(`método zip no soportado ${entry.method} en ${entry.name}`);
  return Buffer.alloc(0);
}

function extract(zipPath, dest) {
  const fd = fs.openSync(zipPath, 'r');
  try {
    const size = fs.fstatSync(fd).size;
    const eocd = findEocd(fd, size);
    if (eocd.cdOffset === 0xffffffff || eocd.cdSize === 0xffffffff || eocd.entries === 0xffff) {
      fail('zip64 no está soportado');
    }
    const cd = readFully(fd, eocd.cdSize, eocd.cdOffset);
    let cursor = 0;
    const entries = [];
    for (let i = 0; i < eocd.entries; i += 1) {
      if (cd.readUInt32LE(cursor) !== SIG_CEN) fail('entrada central inválida');
      const method = cd.readUInt16LE(cursor + 10);
      const compressedSize = cd.readUInt32LE(cursor + 20);
      const uncompressedSize = cd.readUInt32LE(cursor + 24);
      const nameLen = cd.readUInt16LE(cursor + 28);
      const extraLen = cd.readUInt16LE(cursor + 30);
      const commentLen = cd.readUInt16LE(cursor + 32);
      const createSystem = cd.readUInt8(cursor + 5);
      const externalAttr = cd.readUInt32LE(cursor + 38);
      const localOffset = cd.readUInt32LE(cursor + 42);
      const name = cd.slice(cursor + 46, cursor + 46 + nameLen).toString('utf8');
      entries.push({
        name,
        method,
        compressedSize,
        uncompressedSize,
        createSystem,
        externalAttr,
        localOffset,
      });
      cursor += 46 + nameLen + extraLen + commentLen;
    }

    fs.mkdirSync(dest, { recursive: true });
    const links = [];
    for (const entry of entries) {
      const target = safeJoin(dest, entry.name);
      const mode = unixMode(entry);
      const isDir = entry.name.endsWith('/') || (mode & 0o170000) === UNIX_DIR;
      const isLink = (mode & 0o170000) === UNIX_SYMLINK;
      if (isDir) {
        fs.mkdirSync(target, { recursive: true });
        if (mode) fs.chmodSync(target, mode & 0o777);
        continue;
      }
      fs.mkdirSync(path.dirname(target), { recursive: true });
      const data = inflate(entry, readCompressed(fd, entry));
      if (data.length !== entry.uncompressedSize) {
        fail(`tamaño incorrecto al extraer ${entry.name}`);
      }
      if (isLink) {
        links.push({ target, destName: data.toString('utf8'), mode });
        continue;
      }
      fs.writeFileSync(target, data);
      fs.chmodSync(target, mode ? mode & 0o777 : 0o644);
    }
    for (const link of links) {
      try {
        fs.unlinkSync(link.target);
      } catch (err) {
        if (err.code !== 'ENOENT') throw err;
      }
      fs.symlinkSync(link.destName, link.target);
    }
  } finally {
    fs.closeSync(fd);
  }
}

function main(argv) {
  if (argv.length !== 2) {
    process.stderr.write('usage: node scripts/extract-zip.js <zip> <dest>\n');
    process.exit(2);
  }
  extract(argv[0], argv[1]);
}

if (require.main === module) main(process.argv.slice(2));

module.exports = { extract };
