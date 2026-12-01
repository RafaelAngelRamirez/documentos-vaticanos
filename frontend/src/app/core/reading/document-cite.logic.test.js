/**
 * Confrontations in the paragraph become a link only when the number exists.
 *   bash scripts/node-strip-types.sh frontend/src/app/core/reading/document-cite.logic.test.js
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
          } catch {}
        }
        return nextResolve(specifier, context);
      }
    `),
  pathToFileURL(__filename),
);

async function main() {
const mod = await import(
  pathToFileURL(path.join(__dirname, 'document-cite.logic.ts')).href
);

const CIC_120 =
  '120 La Tradición apostólica hizo discernir a la Iglesia qué escritos constituyen la lista de los Libros Santos (cf. DV 8,3). Esta lista integral es llamada «canon» de las Escrituras. Comprende para el Antiguo Testamento 46 escritos (45 si se cuentan Jr y Lm como uno solo), y 27 para el Nuevo (cf. Decretum Damasi: DS 179; Concilio de Florencia, año 1442: ibíd.,1334-1336; Concilio de Trento: ibíd., 1501-1504):';

function section(name) {
  console.log(`\n== ${name} ==`);
}

section('Catecismo Nº 120');
const cic = mod.scanDocumentCites(CIC_120);
const labels = cic.links.map((span) => span.label);
assert.deepStrictEqual(labels, [
  'cf. DV 8,3',
  'ibíd.,1334-1336',
  'ibíd., 1501-1504',
]);
assert.strictEqual(cic.links[0].documentId, 'dv-es');
assert.strictEqual(cic.links[0].paragraph, 8);
assert.strictEqual(cic.links[1].inherited, true);
assert.strictEqual(cic.links[1].code, 'DS');
assert.strictEqual(cic.links[1].documentId, 'ds-es');
assert.strictEqual(cic.links[1].paragraph, 1334);
assert.strictEqual(cic.links[2].paragraph, 1501);
const gap = cic.misses.find((miss) => miss.label.includes('DS 179'));
assert.ok(gap);
assert.strictEqual(gap.reason, 'gap');
assert.ok(!cic.links.some((span) => span.label.includes('179')));

section('sigla with a period, and a page that is not a paragraph');
const dcg = mod.findDocumentCiteSpans(
  'El Colegio Apostólico es solidario en el ejercicio de su misión (Cfr. LG. 22-23; AG. 38; CD 2,4).',
);
assert.deepStrictEqual(
  dcg.map((span) => `${span.code} ${span.paragraph}`),
  ['LG 22', 'AG 38', 'CD 2'],
);
assert.strictEqual(dcg[0].documentId, 'lg-es');
assert.strictEqual(dcg[1].documentId, 'ag-es');
assert.strictEqual(dcg[2].documentId, 'cd-es');

const edition = mod.scanDocumentCites(
  '(San Justino, Apologia, 1, 66: CA 1, 180 [PG 6, 428]). cf. CA 25',
);
assert.ok(edition.links.some((span) => span.label === 'cf. CA 25'));
assert.strictEqual(edition.links[0].documentId, 'ca-es');
assert.ok(!edition.links.some((span) => /PG|180/.test(span.label)));
assert.ok(edition.misses.some((miss) => miss.reason === 'edition'));

section('mixed sigla and a long Denzinger run');
const dev = mod.findDocumentCiteSpans('cf. DeV 31');
assert.strictEqual(dev.length, 1);
assert.strictEqual(dev[0].documentId, 'dev-es');
assert.strictEqual(dev[0].paragraph, 31);
const denz = mod.findDocumentCiteSpans('cf. DS 525-541');
assert.strictEqual(denz.length, 1);
assert.strictEqual(denz[0].paragraph, 525);
assert.deepStrictEqual(mod.findDocumentCiteSpans('Lib. 8'), []);

section('a bible cite is not a document sigla');
const bible = mod.findDocumentCiteSpans('cf. Lc 22, 32 y cf. Jn 8, 32');
assert.deepStrictEqual(bible, []);
const afterBible = mod.scanDocumentCites('cf. DV 8. cf. Jn 1, 1; ibíd., 3', [
  { start: 11, end: 22 },
]);
assert.deepStrictEqual(
  afterBible.links.map((span) => span.label),
  ['cf. DV 8'],
);
assert.ok(afterBible.misses.some((miss) => miss.reason === 'after-other'));

section('the chip that repeats the paragraph is not painted again');
assert.strictEqual(
  mod.documentFootnoteRepeatsInline('cf.   DV 8,3', ['cf. DV 8,3']),
  true,
);
assert.strictEqual(
  mod.documentFootnoteRepeatsInline('DV 8', ['cf. DV 8,3']),
  true,
);
assert.strictEqual(
  mod.documentFootnoteRepeatsInline('CD 2', ['CD 2,4']),
  true,
);
assert.strictEqual(
  mod.documentFootnoteRepeatsInline(
    'Cfr. LG. 22-23; AG. 38; CD 2,4',
    ['Cfr. LG. 22-23', 'AG. 38', 'CD 2,4'],
  ),
  true,
);
assert.strictEqual(
  mod.documentFootnoteRepeatsInline('LG 16', ['cf. DV 8,3']),
  false,
);

console.log('\nok document-cite');
}

main();
