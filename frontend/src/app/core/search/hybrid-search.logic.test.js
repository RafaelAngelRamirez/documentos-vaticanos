/**
 * Capa 1: modo estudio, citas, alias, typos visibles, entidades.
 *
 * Desde frontend/:
 *   bash ../scripts/node-strip-types.sh src/app/core/search/hybrid-search.logic.test.js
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

const PACKAGES = path.resolve(
  __dirname,
  '../../../../../documentos/corpus/search/packages',
);

(async () => {
  const hybrid = await import(pathToFileURL(path.join(__dirname, 'hybrid-search.logic.ts')).href);
  const shelf = await import(pathToFileURL(path.join(__dirname, 'shelf-search.logic.ts')).href);

  const study = hybrid.detectStudyMode('Analisis sobre abrahm el baustista');
  assert.strictEqual(study.studyMode, true);
  assert.ok(!study.rest.includes('analisis'));

  const numbered = hybrid.parseNumberedCitation('CCE 2270');
  assert.strictEqual(numbered.documentId, 'cic-es');
  assert.strictEqual(numbered.number, 2270);
  const cic = hybrid.parseNumberedCitation('CIC 1055');
  assert.strictEqual(cic.documentId, 'cdc-es');
  const lg = hybrid.parseNumberedCitation('LG 10');
  assert.strictEqual(lg.documentId, 'lg-es');

  const bible = hybrid.parseCitation('Jn 3,16', {
    bibleCiteMap: {
      books: {
        'evangelio segun san juan': { 3: { 16: 30680 } },
      },
    },
  });
  assert.strictEqual(bible.documentId, 'bible-pueblo-de-dios-es');
  assert.strictEqual(bible.unitIndex, 30680);

  const ents = hybrid.detectEntities('abraham y juan el bautista');
  assert.deepStrictEqual(
    ents.map((e) => e.id).sort(),
    ['abraham', 'juan-bautista'],
  );
  const alias = hybrid.detectEntities('abrahan');
  assert.strictEqual(alias[0].id, 'abraham');
  const precursor = hybrid.detectEntities('el precursor');
  assert.strictEqual(precursor[0].id, 'juan-bautista');

  const base = shelf.decodeShelfPackage(
    new Uint8Array(fs.readFileSync(path.join(PACKAGES, 'es-base.dvix'))),
  );
  const padres = shelf.decodeShelfPackage(
    new Uint8Array(fs.readFileSync(path.join(PACKAGES, 'es-padres.dvix'))),
  );
  const opts = {
    packages: [base, padres],
    locale: 'es',
    numberedUnits: {
      'cic-es': { 2270: 4080 },
      'cdc-es': { 1055: 1050 },
      'lg-es': { 10: 9 },
    },
    bibleCiteMap: {
      books: {
        'evangelio segun san juan': { 3: { 16: 30680 } },
      },
    },
  };

  const required = hybrid.searchHybrid('Analisis sobre abrahm el baustista', opts);
  assert.strictEqual(required.studyMode, true);
  assert.ok(!required.searchTerms.includes('analisis'));
  assert.ok(required.entities.includes('abraham'));
  assert.ok(required.entities.includes('juan-bautista'));
  assert.ok(required.corrections.length >= 1, 'typo visible');
  assert.ok(required.notice && required.notice.includes('consulta original'));
  assert.ok(required.notice && required.notice.includes('análisis'));

  const reverted = hybrid.searchHybrid('abrahm', {
    ...opts,
    revertCorrections: true,
  });
  assert.strictEqual(reverted.corrections.length, 0);

  const exact = hybrid.searchHybrid('abraham', opts);
  assert.strictEqual(exact.corrections.length, 0, 'no corrige un término existente');

  const cite = hybrid.searchHybrid('Jn 3,16', opts);
  assert.strictEqual(cite.hits[0].documentId, 'bible-pueblo-de-dios-es');
  assert.strictEqual(cite.hits[0].unitIndex, 30680);
  assert.strictEqual(cite.hits[0].via, 'cita');

  const cce = hybrid.searchHybrid('CCE 2270', opts);
  assert.strictEqual(cce.hits[0].unitIndex, 4080);

  const multi = hybrid.searchHybrid('Abraham y Moisés', opts);
  assert.ok(multi.groups[0].id === 'interseccion');
  assert.ok(multi.groups.length >= 3);

  const pack = hybrid.buildStudyPackage(required);
  assert.ok(pack.prompt.includes('Consulta original'));
  assert.ok(!pack.prompt.includes('http'));

  console.log('hybrid-search.logic.test.js ok');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
