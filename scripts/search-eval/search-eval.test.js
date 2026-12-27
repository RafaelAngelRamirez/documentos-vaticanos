/**
 * El conjunto anotado tiene 400–600 consultas y la obligatoria.
 *
 *   bash scripts/node-strip-types.sh scripts/search-eval/search-eval.test.js
 */
const assert = require('assert');
const fs = require('fs');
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
          } catch {}
        }
        return nextResolve(specifier, context);
      }
    `),
  pathToFileURL(__filename),
);

const root = path.resolve(__dirname, '../..');

(async () => {
  const evalLogic = await import(
    pathToFileURL(
      path.join(root, 'frontend/src/app/core/search/search-eval.logic.ts'),
    ).href
  );
  const payload = JSON.parse(
    fs.readFileSync(path.join(root, 'scripts/search-eval/queries.json'), 'utf8'),
  );
  evalLogic.assertQuerySet(payload);
  assert.ok(payload.queries.length >= 400 && payload.queries.length <= 600);
  const required = payload.queries.find(
    (row) => row.q === 'Analisis sobre abrahm el baustista',
  );
  assert.ok(required, 'consulta obligatoria');
  assert.strictEqual(required.studyMode, true);
  assert.ok(!required.searchTerms.includes('analisis'));
  assert.ok(required.entities.includes('abraham'));
  assert.ok(required.entities.includes('juan-bautista'));

  const cite = payload.queries.find((row) => row.q === 'Jn 3,16');
  assert.ok(cite && cite.cites[0].documentId === 'bible-pueblo-de-dios-es');
  assert.strictEqual(cite.cites[0].unitIndex, 30680);

  const cce = payload.queries.find((row) => row.q === 'CCE 2270');
  assert.ok(cce && cce.cites[0].documentId === 'cic-es');

  const cic = payload.queries.find((row) => row.q === 'CIC 1055');
  assert.ok(cic && cic.cites[0].documentId === 'cdc-es');

  const lg = payload.queries.find((row) => row.q === 'LG 10');
  assert.ok(lg && lg.cites[0].documentId === 'lg-es');

  const relevant = new Set(['cic-es#1', 'cic-es#2']);
  assert.strictEqual(evalLogic.recallAtK(relevant, ['cic-es#1', 'x#0'], 10), 0.5);
  assert.strictEqual(
    evalLogic.precisionAtK(relevant, ['cic-es#1', 'x#0'], 2),
    0.5,
  );
  const ent = evalLogic.entityScores(['abraham'], ['abraham', 'moises']);
  assert.strictEqual(ent.recall, 1);
  assert.strictEqual(ent.precision, 0.5);

  console.log(
    `search-eval.test.js ok n=${payload.queries.length} required=${required.id}`,
  );
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
