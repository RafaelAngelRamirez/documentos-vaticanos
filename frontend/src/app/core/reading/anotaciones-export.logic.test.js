/**
 * Local notes export keeps excerpts and omits corpus bodies.
 *   bash ../scripts/node-strip-types.sh src/app/core/reading/anotaciones-export.logic.test.js
 */
const assert = require('assert');
const path = require('path');
const { pathToFileURL } = require('url');

async function main() {
  const mod = await import(
    pathToFileURL(path.join(__dirname, 'anotaciones-export.logic.ts')).href
  );
  const { formatAnotacionesExport, exportOutcomeKey } = mod;

  const text = formatAnotacionesExport([
    {
      kind: 'marcador',
      documentId: 'cic-es',
      unitIndex: 55,
      unitLabel: '56',
    },
    {
      kind: 'nota',
      documentId: 'cic-es',
      unitIndex: 55,
      unitLabel: '56',
      excerpt: 'cf. Lc 22, 32',
      nota: 'Pedro',
    },
  ]);
  assert.ok(text.includes('★ 56 · Nº 55'));
  assert.ok(text.includes('«cf. Lc 22, 32»'));
  assert.ok(text.includes('Pedro'));
  assert.ok(!text.includes('content.json'));
  assert.strictEqual(formatAnotacionesExport([]), '');

  assert.strictEqual(
    exportOutcomeKey({ ok: true, method: 'download' }),
    'reader.export_done',
  );
  assert.strictEqual(
    exportOutcomeKey({ ok: true, method: 'share' }),
    'reader.export_shared',
  );
  assert.strictEqual(
    exportOutcomeKey({ ok: true, method: 'clipboard' }),
    'reader.export_copied',
  );
  assert.strictEqual(
    exportOutcomeKey({ ok: false, reason: 'cancelled' }),
    'reader.export_cancelled',
  );
  assert.strictEqual(
    exportOutcomeKey({ ok: false, reason: 'failed' }),
    'reader.export_failed',
  );

  console.log('anotaciones-export.logic: ok');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
