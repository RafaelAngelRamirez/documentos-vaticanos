/**
 * Reader position uses the visible numeral or bible cite, not an empty pack slot.
 *   bash ../scripts/node-strip-types.sh src/app/core/reading/reader-position.logic.test.js
 */
const assert = require('assert');
const path = require('path');
const { pathToFileURL } = require('url');
const { register } = require('node:module');

register(
  'data:text/javascript,' +
    encodeURIComponent(`
      export async function resolve(specifier, context, nextResolve) {
        if (
          (specifier.startsWith('./') || specifier.startsWith('../')) &&
          !/\\.(ts|js|mjs|cjs|json|node)$/i.test(specifier)
        ) {
          try {
            return await nextResolve(specifier + '.ts', context);
          } catch {
            // fall through
          }
        }
        return nextResolve(specifier, context);
      }
    `),
  pathToFileURL(__filename),
);

async function main() {
  const mod = await import(
    pathToFileURL(path.join(__dirname, 'reader-position.logic.ts')).href
  );
  const {
    unitHasReadableBody,
    readingAnchorIndex,
    formatReaderPosition,
    formatReaderRange,
  } = mod;

  const cic = [
    { consecutivo: '73', contenido: 'Dios se ha revelado plenamente' },
    { consecutivo: 'no-encontrado', contenido: '' },
    { consecutivo: 'no-encontrado', contenido: '   ' },
    { consecutivo: 'no-encontrado', contenido: '' },
    { consecutivo: 'no-encontrado', contenido: 'PRIMERA PARTE' },
  ];
  assert.strictEqual(unitHasReadableBody(cic[1]), false);
  assert.strictEqual(readingAnchorIndex(cic, 2), 0);
  assert.strictEqual(
    formatReaderPosition(cic, 2, 5092),
    `Nº 73 de ${(5092).toLocaleString('es')}`,
  );
  assert.strictEqual(formatReaderRange(cic, 0, 5), 'Nº 73');
  assert.strictEqual(
    formatReaderPosition(cic, 4, 5092),
    `PRIMERA PARTE de ${(5092).toLocaleString('es')}`,
  );

  const bible = [
    {
      consecutivo: '0',
      contenido: 'La creación del mundo',
      biblia: {
        libro: 'genesis',
        capitulo: '0',
        versiculo: 0,
        consecutivo_versiculo: 'Gn 0, 0',
      },
    },
    {
      consecutivo: '1',
      contenido: 'Al principio Dios creó el cielo y la tierra.',
      biblia: {
        libro: 'genesis',
        capitulo: '1',
        versiculo: 1,
        consecutivo_versiculo: 'Gn 1, 1',
      },
    },
    {
      consecutivo: '24',
      contenido: 'Y así fue.',
      biblia: {
        libro: 'genesis',
        capitulo: '1',
        versiculo: 24,
        consecutivo_versiculo: 'Gn 1, 24',
      },
    },
  ];
  const bibleTotal = (35645).toLocaleString('es');
  assert.strictEqual(formatReaderPosition(bible, 0, 35645), `Gn 1, 1 de ${bibleTotal}`);
  assert.strictEqual(formatReaderPosition(bible, 1, 35645), `Gn 1, 1 de ${bibleTotal}`);
  assert.strictEqual(formatReaderRange(bible, 0, 3), 'Gn 1, 1–24');

  console.log('reader-position.logic: ok');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
