/**
 * Jump to a displayed numeral or bible cite. Does not edit corpus text.
 *   bash ../scripts/node-strip-types.sh src/app/core/reading/reader-jump.logic.test.js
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
    pathToFileURL(path.join(__dirname, 'reader-jump.logic.ts')).href
  );
  const { findUnitIndexForJump, normalizeJumpQuery } = mod;

  assert.strictEqual(normalizeJumpQuery('  Nº  56 '), '56');
  assert.strictEqual(normalizeJumpQuery('n. 12'), '12');

  const cic = [
    { consecutivo: '1', contenido: 'Uno' },
    { consecutivo: '2', contenido: 'Dos' },
    { consecutivo: '56', contenido: 'Cincuenta y seis' },
  ];
  assert.strictEqual(findUnitIndexForJump(cic, '56'), 2);
  assert.strictEqual(findUnitIndexForJump(cic, 'Nº 2'), 1);
  assert.strictEqual(findUnitIndexForJump(cic, '999'), null);
  assert.strictEqual(findUnitIndexForJump(cic, ''), null);

  const bible = [
    {
      consecutivo: 'Gn 1, 1',
      biblia: {
        libro: 'Gn',
        capitulo: '1',
        versiculo: 1,
        consecutivo_versiculo: 'Gn 1, 1',
      },
    },
    {
      consecutivo: 'Gn 1, 2',
      biblia: {
        libro: 'Gn',
        capitulo: '1',
        versiculo: 2,
        consecutivo_versiculo: 'Gn 1, 2',
      },
    },
  ];
  assert.strictEqual(findUnitIndexForJump(bible, 'Gn 1, 2'), 1);
  assert.strictEqual(findUnitIndexForJump(bible, 'gn 1, 1'), 0);

  console.log('reader-jump.logic: ok');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
