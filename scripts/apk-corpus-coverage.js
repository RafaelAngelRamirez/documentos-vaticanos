#!/usr/bin/env node
/**
 * Ship coverage for the Android corpus: patristic works stay in the APK,
 * AI twins stay out, Padres dvix stays, and those entries are deflated.
 *
 *   node scripts/apk-corpus-coverage.js --canonical documentos/corpus \
 *     --root frontend/android/app/src/main/assets/public/assets/corpus
 *
 *   node scripts/apk-corpus-coverage.js --canonical documentos/corpus \
 *     --apk dist/documentos-vaticanos-debug.apk
 *
 *   node scripts/apk-corpus-coverage.js --aab dist/documentos-vaticanos-release.aab
 *
 * Play base-module download cap is 200 MB. --aab warns at 180 MB and never
 * fails the build for size.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const PLAY_BASE_LIMIT_BYTES = 200 * 1000 * 1000;
const PLAY_BASE_WARN_BYTES = 180 * 1000 * 1000;
const ZIP_STORED = 0;
const ZIP_DEFLATE = 8;

function isPatristicShipDoc(doc) {
  if (!doc || typeof doc !== 'object') return false;
  if (doc.kind !== 'patristic') return false;
  if (doc.translationProvenance === 'ai') return false;
  return typeof doc.id === 'string' && doc.id.length > 0;
}

function isAiDoc(doc) {
  return !!(doc && doc.translationProvenance === 'ai' && typeof doc.id === 'string');
}

function readManifest(root) {
  const manPath = path.join(root, 'manifest.json');
  if (!fs.existsSync(manPath)) {
    throw new Error(`missing manifest.json under ${root}`);
  }
  const man = JSON.parse(fs.readFileSync(manPath, 'utf8'));
  return Array.isArray(man.documents) ? man.documents : [];
}

function walkFiles(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  const walk = (current) => {
    for (const name of fs.readdirSync(current)) {
      const abs = path.join(current, name);
      const st = fs.statSync(abs);
      if (st.isDirectory()) walk(abs);
      else out.push(abs);
    }
  };
  walk(dir);
  return out;
}

function measureFiles(files) {
  let raw = 0;
  let deflate6 = 0;
  for (const file of files) {
    const buf = fs.readFileSync(file);
    raw += buf.length;
    deflate6 += zlib.deflateRawSync(buf, { level: 6 }).length;
  }
  return { files: files.length, raw, deflate6 };
}

/**
 * Minimal ZIP/APK/AAB listing from the central directory.
 * @param {string} zipPath
 */
function listZipEntries(zipPath) {
  const buf = fs.readFileSync(zipPath);
  let eocd = -1;
  for (let i = buf.length - 22; i >= 0; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error(`not a zip: ${zipPath}`);
  const count = buf.readUInt16LE(eocd + 10);
  let offset = buf.readUInt32LE(eocd + 16);
  const entries = [];
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(offset) !== 0x02014b50) {
      throw new Error(`bad central directory in ${zipPath}`);
    }
    const method = buf.readUInt16LE(offset + 10);
    const compressed = buf.readUInt32LE(offset + 20);
    const raw = buf.readUInt32LE(offset + 24);
    const nameLen = buf.readUInt16LE(offset + 28);
    const extraLen = buf.readUInt16LE(offset + 30);
    const commentLen = buf.readUInt16LE(offset + 32);
    const name = buf.slice(offset + 46, offset + 46 + nameLen).toString('utf8');
    entries.push({ name, method, raw, compressed });
    offset += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

function corpusPrefix(entryName) {
  const norm = entryName.replace(/\\/g, '/');
  const marker = '/assets/corpus/';
  const i = norm.indexOf(marker);
  if (i < 0) {
    if (norm.startsWith('assets/corpus/')) return 'assets/corpus/';
    return null;
  }
  return norm.slice(0, i + marker.length);
}

function nativeAbi(entryName) {
  const norm = String(entryName || '').replace(/\\/g, '/');
  const match = norm.match(/(?:^|\/)lib\/([^/]+)\//);
  return match ? match[1] : null;
}

function isTempEntry(entryName) {
  const base = String(entryName || '')
    .replace(/\\/g, '/')
    .split('/')
    .pop();
  if (!base) return false;
  return (
    base.endsWith('.tmp') ||
    base.endsWith('.temp') ||
    base.endsWith('.bak') ||
    base.endsWith('~') ||
    base === '.DS_Store' ||
    base === 'Thumbs.db'
  );
}

function assertShipTree(canonicalRoot, shipRoot) {
  const canonDocs = readManifest(canonicalRoot);
  const shipDocs = readManifest(shipRoot);
  const shipIds = new Set(shipDocs.map((d) => d && d.id).filter(Boolean));
  const expected = canonDocs.filter(isPatristicShipDoc).map((d) => d.id).sort();
  if (!expected.length) {
    throw new Error('canonical corpus lists no ship patristic works');
  }
  const missing = expected.filter((id) => !shipIds.has(id));
  if (missing.length) {
    throw new Error(
      `ship corpus missing ${missing.length} patristic works (first ${missing[0]})`,
    );
  }
  for (const id of expected) {
    const dir = path.join(shipRoot, 'documents', id);
    const content = path.join(dir, 'content.json');
    const chunks = path.join(dir, 'chunks.json');
    const chunkDir = path.join(dir, 'c');
    const index = path.join(dir, 'index.json');
    const hasBody =
      fs.existsSync(content) ||
      (fs.existsSync(chunks) && fs.existsSync(chunkDir));
    if (!hasBody) {
      throw new Error(`ship corpus missing reading pack for ${id}`);
    }
    if (!fs.existsSync(index)) {
      throw new Error(`ship corpus missing index.json for ${id}`);
    }
  }
  const aiLeft = shipDocs.filter(isAiDoc);
  if (aiLeft.length) {
    throw new Error(
      `ship corpus still lists ${aiLeft.length} AI translations (first ${aiLeft[0].id})`,
    );
  }
  const padres = path.join(shipRoot, 'search', 'packages', 'es-padres.dvix');
  if (!fs.existsSync(padres)) {
    throw new Error('ship corpus missing search/packages/es-padres.dvix');
  }
  const patFiles = [];
  for (const id of expected) {
    patFiles.push(...walkFiles(path.join(shipRoot, 'documents', id)));
  }
  return {
    documentCount: expected.length,
    ids: expected,
    padresBytes: fs.statSync(padres).size,
    patristic: measureFiles(patFiles),
    shipDocuments: shipDocs.length,
  };
}

function assertArchive(canonicalRoot, archivePath) {
  const entries = listZipEntries(archivePath);
  const prefixEntry = entries.find((e) => corpusPrefix(e.name));
  if (!prefixEntry) {
    throw new Error(`archive has no assets/corpus: ${archivePath}`);
  }
  const prefix = corpusPrefix(prefixEntry.name);
  const byName = new Map(entries.map((e) => [e.name.replace(/\\/g, '/'), e]));
  const manEntry = byName.get(`${prefix}manifest.json`);
  if (!manEntry) throw new Error(`archive missing ${prefix}manifest.json`);

  const canonDocs = readManifest(canonicalRoot);
  const expected = canonDocs.filter(isPatristicShipDoc).map((d) => d.id).sort();
  const missing = [];
  const stored = [];
  let patRaw = 0;
  let patComp = 0;
  for (const id of expected) {
    const dirPrefix = `${prefix}documents/${id}/`;
    const content = byName.get(`${dirPrefix}content.json`);
    const chunks = byName.get(`${dirPrefix}chunks.json`);
    const idx = byName.get(`${dirPrefix}index.json`);
    const chunkFiles = entries.filter((e) => {
      const name = e.name.replace(/\\/g, '/');
      return name.startsWith(`${dirPrefix}c/`) && name.endsWith('.json');
    });
    const hasBody = !!content || (!!chunks && chunkFiles.length > 0);
    if (!hasBody || !idx) {
      missing.push(id);
      continue;
    }
    const packEntries = entries.filter((e) =>
      e.name.replace(/\\/g, '/').startsWith(dirPrefix),
    );
    for (const entry of packEntries) {
      patRaw += entry.raw;
      patComp += entry.compressed;
      if (entry.method === ZIP_STORED) stored.push(entry.name);
      else if (entry.method !== ZIP_DEFLATE) {
        throw new Error(
          `patristic entry uses zip method ${entry.method}: ${entry.name}`,
        );
      }
    }
  }
  if (missing.length) {
    throw new Error(
      `archive missing ${missing.length} patristic works (first ${missing[0]})`,
    );
  }
  if (stored.length) {
    throw new Error(
      `patristic entries stored without deflate (method 0): ${stored[0]}`,
    );
  }
  const padresName = `${prefix}search/packages/es-padres.dvix`;
  const padres = byName.get(padresName);
  if (!padres) throw new Error(`archive missing ${padresName}`);
  if (padres.method === ZIP_STORED) {
    throw new Error(`es-padres.dvix stored without deflate: ${padresName}`);
  }

  const aiIds = new Set(canonDocs.filter(isAiDoc).map((d) => d.id));
  for (const entry of entries) {
    const name = entry.name.replace(/\\/g, '/');
    const mark = `${prefix}documents/`;
    if (!name.startsWith(mark)) continue;
    const id = name.slice(mark.length).split('/')[0];
    if (aiIds.has(id)) {
      throw new Error(`archive still contains AI translation ${id}`);
    }
  }

  const maps = entries.filter((e) => e.name.endsWith('.map'));
  if (maps.length) {
    throw new Error(`archive contains sourcemap ${maps[0].name}`);
  }

  const extraAbi = entries.filter((e) => {
    const abi = nativeAbi(e.name);
    return abi !== null && abi !== 'arm64-v8a';
  });
  if (extraAbi.length) {
    throw new Error(`archive contains non-arm64 native lib ${extraAbi[0].name}`);
  }

  const temps = entries.filter((e) => isTempEntry(e.name));
  if (temps.length) {
    throw new Error(`archive contains temporary ${temps[0].name}`);
  }

  return {
    archive: archivePath,
    bytes: fs.statSync(archivePath).size,
    entries: entries.length,
    documentCount: expected.length,
    patristicRaw: patRaw,
    patristicCompressed: patComp,
    padresRaw: padres.raw,
    padresCompressed: padres.compressed,
    padresMethod: padres.method,
  };
}

function reportAabSize(aabPath) {
  const bytes = fs.statSync(aabPath).size;
  const report = {
    aab: aabPath,
    bytes,
    playBaseLimitBytes: PLAY_BASE_LIMIT_BYTES,
    playBaseWarnBytes: PLAY_BASE_WARN_BYTES,
    approachingLimit: bytes >= PLAY_BASE_WARN_BYTES,
    overLimit: bytes >= PLAY_BASE_LIMIT_BYTES,
  };
  if (report.overLimit) {
    console.error(
      `WARN: AAB is ${bytes} bytes, at or over the Play base-module 200 MB download cap. Build continues.`,
    );
  } else if (report.approachingLimit) {
    console.error(
      `WARN: AAB is ${bytes} bytes, approaching the Play base-module 200 MB download cap. Build continues.`,
    );
  }
  return report;
}

function argValue(argv, name) {
  const i = argv.indexOf(name);
  if (i < 0) return '';
  return argv[i + 1] || '';
}

function main(argv) {
  if (argv.includes('--help') || argv.includes('-h')) {
    console.log(
      'Usage: node scripts/apk-corpus-coverage.js --canonical <dir> [--root <ship>] [--apk <apk>] [--aab <aab>]',
    );
    return;
  }
  const canonical = argValue(argv, '--canonical');
  const root = argValue(argv, '--root');
  const apk = argValue(argv, '--apk');
  const aab = argValue(argv, '--aab');
  if (!canonical && !aab) {
    throw new Error('need --canonical (and --root or --apk) or --aab');
  }
  const out = {};
  if (root) {
    if (!canonical) throw new Error('--root requires --canonical');
    out.ship = assertShipTree(path.resolve(canonical), path.resolve(root));
  }
  if (apk) {
    if (!canonical) throw new Error('--apk requires --canonical');
    out.apk = assertArchive(path.resolve(canonical), path.resolve(apk));
  }
  if (aab) {
    const aabPath = path.resolve(aab);
    out.aabSize = reportAabSize(aabPath);
    if (canonical) {
      out.aab = assertArchive(path.resolve(canonical), aabPath);
    }
  }
  if (!root && !apk && !aab) {
    throw new Error('need --root, --apk or --aab');
  }
  console.log(JSON.stringify(out));
}

module.exports = {
  PLAY_BASE_LIMIT_BYTES,
  PLAY_BASE_WARN_BYTES,
  ZIP_STORED,
  ZIP_DEFLATE,
  isPatristicShipDoc,
  listZipEntries,
  assertShipTree,
  assertArchive,
  reportAabSize,
  measureFiles,
  nativeAbi,
  isTempEntry,
};

if (require.main === module) {
  try {
    main(process.argv.slice(2));
  } catch (err) {
    console.error(err && err.message ? err.message : err);
    process.exit(1);
  }
}
