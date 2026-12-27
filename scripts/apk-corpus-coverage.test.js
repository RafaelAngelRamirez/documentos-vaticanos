#!/usr/bin/env node
/**
 * Deterministic coverage, compression and weight checks for the Android ship.
 *   node scripts/apk-corpus-coverage.test.js
 */
'use strict';

const assert = require('assert');
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const {
  PLAY_BASE_LIMIT_BYTES,
  PLAY_BASE_WARN_BYTES,
  ZIP_DEFLATE,
  ZIP_STORED,
  assertShipTree,
  assertArchive,
  listZipEntries,
  reportAabSize,
} = require('./apk-corpus-coverage.js');
const { isPatristicShipDoc } = require('./patristic-pack.js');

const ROOT = path.resolve(__dirname, '..');

function section(name) {
  console.log(`\n== ${name} ==`);
}

function writeDoc(root, id, text) {
  const dir = path.join(root, 'documents', id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'content.json'),
    JSON.stringify([{ consecutivo: '1', contenido: text }]),
  );
  fs.writeFileSync(
    path.join(dir, 'index.json'),
    JSON.stringify({ indice: { dios: [0] }, indice_por_punto: { 0: 1 } }),
  );
}

function writeTree(root, docs) {
  fs.mkdirSync(path.join(root, 'search', 'packages'), { recursive: true });
  fs.writeFileSync(
    path.join(root, 'manifest.json'),
    JSON.stringify({ version: 1, documents: docs }),
  );
  fs.writeFileSync(
    path.join(root, 'search', 'packages', 'es-padres.dvix'),
    Buffer.from('DVIX-padres-fixture'),
  );
}

function zipWithPython(zipPath, files, method) {
  const spec = files.map((f) => ({ name: f.name, path: f.path }));
  const py = `
import json, zipfile, sys
spec = json.loads(sys.argv[1])
method = int(sys.argv[2])
compress = zipfile.ZIP_STORED if method == 0 else zipfile.ZIP_DEFLATED
with zipfile.ZipFile(sys.argv[3], 'w', compression=compress) as z:
    for row in spec:
        z.write(row['path'], row['name'])
`;
  const r = spawnSync(
    'python3',
    ['-c', py, JSON.stringify(spec), String(method), zipPath],
    { encoding: 'utf8' },
  );
  if (r.status !== 0) {
    throw new Error(r.stderr || r.stdout || 'python zip failed');
  }
}

function collectShipFiles(ship, prefix) {
  const files = [];
  const walk = (current, rel) => {
    for (const name of fs.readdirSync(current).sort()) {
      const abs = path.join(current, name);
      const next = rel ? `${rel}/${name}` : name;
      if (fs.statSync(abs).isDirectory()) walk(abs, next);
      else files.push({ name: `${prefix}${next}`, path: abs });
    }
  };
  walk(ship, '');
  return files;
}

function main() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dv-apk-coverage-'));
  try {
    section('canonical ship patristics on this master');
    const canon = path.join(ROOT, 'documentos', 'corpus');
    const man = JSON.parse(
      fs.readFileSync(path.join(canon, 'manifest.json'), 'utf8'),
    );
    const shipPat = (man.documents || []).filter(isPatristicShipDoc);
    assert.strictEqual(
      shipPat.length,
      50,
      `expected 50 ship patristic works, got ${shipPat.length}`,
    );
    const padres = path.join(canon, 'search', 'packages', 'es-padres.dvix');
    assert.ok(fs.existsSync(padres), 'canonical es-padres.dvix');

    section('package scripts keep patristics and drop AI');
    const apk = fs.readFileSync(path.join(ROOT, 'scripts', 'package-apk.sh'), 'utf8');
    const aab = fs.readFileSync(path.join(ROOT, 'scripts', 'package-aab.sh'), 'utf8');
    for (const [label, body] of [
      ['package-apk.sh', apk],
      ['package-aab.sh', aab],
    ]) {
      assert.ok(body.includes('--drop-ai'), `${label} keeps --drop-ai`);
      assert.ok(
        !body.includes('patristic-pack.js'),
        `${label} does not split patristics out of the Android corpus`,
      );
      assert.ok(
        body.includes('apk-corpus-coverage.js'),
        `${label} checks patristic coverage`,
      );
    }
    assert.ok(
      aab.includes('PLAY') || aab.includes('200'),
      'package-aab.sh reports the Play 200 MB cap',
    );
    const web = fs.readFileSync(path.join(ROOT, 'scripts', 'package-web.sh'), 'utf8');
    const electron = fs.readFileSync(
      path.join(ROOT, 'scripts', 'package-electron.sh'),
      'utf8',
    );
    assert.ok(!web.includes('patristic-pack.js'), 'PWA keeps patristics');
    assert.ok(!electron.includes('patristic-pack.js'), 'Electron keeps patristics');

    section('ship tree keeps the works, the dvix, and drops AI');
    const fixtureCanon = path.join(tmp, 'canon');
    const fixtureShip = path.join(tmp, 'ship');
    const docs = [
      {
        id: 'padre-es',
        kind: 'patristic',
        locale: 'es',
        bodyPath: 'documents/padre-es/content.json',
        indexPath: 'documents/padre-es/index.json',
      },
      {
        id: 'padre-ai',
        kind: 'patristic',
        locale: 'en',
        translationProvenance: 'ai',
        bodyPath: 'documents/padre-ai/content.json',
        indexPath: 'documents/padre-ai/index.json',
      },
      {
        id: 'lg-es',
        kind: 'magisterium',
        locale: 'es',
        bodyPath: 'documents/lg-es/content.json',
        indexPath: 'documents/lg-es/index.json',
      },
    ];
    writeTree(fixtureCanon, docs);
    writeDoc(fixtureCanon, 'padre-es', 'En el principio');
    writeDoc(fixtureCanon, 'padre-ai', 'AI text');
    writeDoc(fixtureCanon, 'lg-es', 'Lumen gentium');
    const chunkDir = path.join(fixtureCanon, 'documents', 'padre-es', 'c');
    fs.mkdirSync(chunkDir, { recursive: true });
    fs.writeFileSync(
      path.join(fixtureCanon, 'documents', 'padre-es', 'chunks.json'),
      JSON.stringify({ chunkSize: 500, chunks: 1 }),
    );
    fs.writeFileSync(
      path.join(chunkDir, '0.json'),
      JSON.stringify([{ consecutivo: '1', contenido: 'En el principio' }]),
    );
    fs.cpSync(fixtureCanon, fixtureShip, { recursive: true });
    fs.rmSync(path.join(fixtureShip, 'documents', 'padre-ai'), {
      recursive: true,
      force: true,
    });
    const shipMan = JSON.parse(
      fs.readFileSync(path.join(fixtureShip, 'manifest.json'), 'utf8'),
    );
    shipMan.documents = shipMan.documents.filter((d) => d.id !== 'padre-ai');
    fs.writeFileSync(
      path.join(fixtureShip, 'manifest.json'),
      JSON.stringify(shipMan),
    );
    const ship = assertShipTree(fixtureCanon, fixtureShip);
    assert.strictEqual(ship.documentCount, 1);
    assert.ok(ship.patristic.raw > 0);
    assert.ok(ship.patristic.deflate6 > 0);
    assert.ok(ship.patristic.deflate6 < ship.patristic.raw);

    const missingRoot = path.join(tmp, 'missing');
    fs.cpSync(fixtureShip, missingRoot, { recursive: true });
    fs.rmSync(path.join(missingRoot, 'documents', 'padre-es'), {
      recursive: true,
      force: true,
    });
    const missingMan = JSON.parse(
      fs.readFileSync(path.join(missingRoot, 'manifest.json'), 'utf8'),
    );
    missingMan.documents = missingMan.documents.filter((d) => d.id !== 'padre-es');
    fs.writeFileSync(
      path.join(missingRoot, 'manifest.json'),
      JSON.stringify(missingMan),
    );
    assert.throws(() => assertShipTree(fixtureCanon, missingRoot), /missing/);

    section('deflate is required; stored method 0 is refused');
    const prefix = 'assets/public/assets/corpus/';
    const files = collectShipFiles(fixtureShip, prefix);
    const deflated = path.join(tmp, 'deflated.apk');
    const stored = path.join(tmp, 'stored.apk');
    zipWithPython(deflated, files, ZIP_DEFLATE);
    zipWithPython(stored, files, ZIP_STORED);
    const listed = listZipEntries(deflated);
    assert.ok(listed.some((e) => e.method === ZIP_DEFLATE));
    const ok = assertArchive(fixtureCanon, deflated);
    assert.strictEqual(ok.documentCount, 1);
    assert.ok(ok.patristicCompressed < ok.patristicRaw);
    assert.throws(() => assertArchive(fixtureCanon, stored), /method 0|deflate/);

    section('sourcemaps, extra ABIs and temporaries are refused');
    const mapFile = path.join(tmp, 'main.js.map');
    const soArm = path.join(tmp, 'libfoo-arm.so');
    const so64 = path.join(tmp, 'libfoo-arm64.so');
    const tmpFile = path.join(tmp, 'scratch.tmp');
    fs.writeFileSync(mapFile, '{"version":3}');
    fs.writeFileSync(soArm, 'arm');
    fs.writeFileSync(so64, 'arm64');
    fs.writeFileSync(tmpFile, 'tmp');
    const withMap = path.join(tmp, 'with-map.apk');
    const withArm = path.join(tmp, 'with-arm.apk');
    const withArm64 = path.join(tmp, 'with-arm64.apk');
    const withTmp = path.join(tmp, 'with-tmp.apk');
    zipWithPython(
      withMap,
      files.concat([{ name: 'assets/public/main.js.map', path: mapFile }]),
      ZIP_DEFLATE,
    );
    zipWithPython(
      withArm,
      files.concat([{ name: 'lib/armeabi-v7a/libfoo.so', path: soArm }]),
      ZIP_DEFLATE,
    );
    zipWithPython(
      withArm64,
      files.concat([{ name: 'lib/arm64-v8a/libfoo.so', path: so64 }]),
      ZIP_DEFLATE,
    );
    zipWithPython(
      withTmp,
      files.concat([{ name: 'assets/public/scratch.tmp', path: tmpFile }]),
      ZIP_DEFLATE,
    );
    assert.throws(() => assertArchive(fixtureCanon, withMap), /sourcemap/);
    assert.throws(() => assertArchive(fixtureCanon, withArm), /non-arm64/);
    assert.doesNotThrow(() => assertArchive(fixtureCanon, withArm64));
    assert.throws(() => assertArchive(fixtureCanon, withTmp), /temporary/);

    section('AAB size warning does not fail the process');
    assert.strictEqual(PLAY_BASE_LIMIT_BYTES, 200000000);
    assert.ok(PLAY_BASE_WARN_BYTES < PLAY_BASE_LIMIT_BYTES);
    const fakeAab = path.join(tmp, 'fake.aab');
    fs.writeFileSync(fakeAab, Buffer.alloc(1024, 1));
    const small = reportAabSize(fakeAab);
    assert.strictEqual(small.approachingLimit, false);
    assert.strictEqual(small.overLimit, false);
    const warnAab = path.join(tmp, 'warn.aab');
    const fd = fs.openSync(warnAab, 'w');
    fs.ftruncateSync(fd, PLAY_BASE_WARN_BYTES);
    fs.closeSync(fd);
    const warned = reportAabSize(warnAab);
    assert.strictEqual(warned.approachingLimit, true);
    assert.strictEqual(warned.overLimit, false);

    section('canonical patristic weight stays measurable');
    let raw = 0;
    let def = 0;
    for (const doc of shipPat) {
      const dir = path.join(canon, 'documents', doc.id);
      const walk = (current) => {
        for (const name of fs.readdirSync(current)) {
          const abs = path.join(current, name);
          if (fs.statSync(abs).isDirectory()) walk(abs);
          else {
            const buf = fs.readFileSync(abs);
            raw += buf.length;
            def += zlib.deflateRawSync(buf, { level: 6 }).length;
          }
        }
      };
      walk(dir);
    }
    assert.ok(raw > 100000000, `patristic raw ${raw}`);
    assert.ok(def < raw, 'deflate shrinks patristic works');
    console.log(
      JSON.stringify({
        shipPatristic: shipPat.length,
        raw,
        deflate6: def,
      }),
    );
    console.log('\napk-corpus-coverage.test.js OK');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

main();
