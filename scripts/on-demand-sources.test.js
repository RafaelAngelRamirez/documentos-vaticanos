#!/usr/bin/env node
'use strict';

const assert = require('assert');
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const sources = require(path.join(ROOT, 'scripts-descarga/config/sources.json'));
const manifest = require(path.join(ROOT, 'documentos/corpus/manifest.json'));

const shipped = {
  'spiritus-paraclitus': 'spiritus-paraclitus-es',
  'qui-pluribus': 'qui-pluribus-it',
  'nostis-et-nobiscum': 'nostis-et-nobiscum-it',
};

const byId = new Map(sources.sources.map((source) => [source.id, source]));
const manifestIds = new Set((manifest.documents || []).map((doc) => doc.id));

for (const [id, corpusDocId] of Object.entries(shipped)) {
  const source = byId.get(id);
  assert.ok(source, `missing source ${id}`);
  assert.notStrictEqual(source.packaging, 'on-demand', id);
  assert.strictEqual(source.corpusDocId, corpusDocId, id);
  assert.ok(manifestIds.has(corpusDocId), `manifest missing ${corpusDocId}`);
  const body = path.join(ROOT, 'documentos/corpus/documents', corpusDocId, 'content.json');
  assert.ok(fs.existsSync(body), `missing ${body}`);
}

const listed = execFileSync(process.execPath, [path.join(ROOT, 'scripts/ship-exclude-ids.js')], {
  encoding: 'utf8',
})
  .trim()
  .split('\n')
  .filter(Boolean);

for (const corpusDocId of Object.values(shipped)) {
  assert.ok(!listed.includes(corpusDocId), `${corpusDocId} still excluded from ship`);
}

console.log('ship encyclicals ok', Object.values(shipped).join(', '));
