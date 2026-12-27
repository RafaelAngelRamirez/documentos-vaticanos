/**
 * Shared cited-passage resolver (day reading + cross-refs).
 * Run: bash scripts/node-strip-types.sh frontend/src/app/core/reading/resolve-cited-passage.logic.test.js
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

function unit(index, book, chapter, verse, text, extra = {}) {
  return {
    index_array: index,
    contenido: text,
    consecutivo: extra.consecutivo,
    biblia: book
      ? { libro: book, capitulo: String(chapter), versiculo: verse }
      : undefined,
  };
}

async function main() {
  const mod = await import(
    pathToFileURL(path.join(__dirname, 'resolve-cited-passage.logic.ts')).href
  );
  const biblePath = path.resolve(
    __dirname,
    '../../../../../documentos/corpus/documents/bible-pueblo-de-dios-es/content.json',
  );
  const bible = JSON.parse(fs.readFileSync(biblePath, 'utf8'));

  assert.strictEqual(mod.isOfflineBibleId('bible-pueblo-de-dios-es'), true);
  assert.strictEqual(mod.isOfflineBibleId('cic-es'), false);
  assert.strictEqual(mod.stripCitePrefix('cf. St 2, 14-26'), 'St 2, 14-26');
  assert.strictEqual(
    mod.stripCitePrefix('opt: Gn 15,1-6; 21,1-3'),
    'Gn 15,1-6; 21,1-3',
  );
  assert.strictEqual(
    mod.stripCitePrefix('optional: Is 55,1-11'),
    'Is 55,1-11',
  );
  assert.strictEqual(
    mod.stripCitePrefix('opt.: Sal 104,1b-2.3-4.24-25.27-28.29b-30;'),
    'Sal 104,1b-2.3-4.24-25.27-28.29b-30',
  );
  const optSal = mod.resolveCitedPassageFromCite(
    'bible-pueblo-de-dios-es',
    'opt.: Sal 104,1b-2.3-4.24-25.27-28.29b-30;',
    bible,
  );
  assert.ok(optSal);
  assert.strictEqual(optSal.verses[0].chapter, 104);
  assert.strictEqual(optSal.verses[0].verse, 1);
  const optDay = mod.resolveCitedPassageFromCite(
    'bible-pueblo-de-dios-es',
    'opt: Gn 15,1-6; 21,1-3',
    bible,
  );
  assert.ok(optDay);
  assert.strictEqual(optDay.verses[0].chapter, 15);
  assert.strictEqual(optDay.verses[0].verse, 1);
  assert.ok(optDay.verses.some((v) => v.chapter === 21 && v.verse === 3));

  // Day reading / lectionary discontinuous.
  const day = mod.resolveCitedPassageFromCite(
    'bible-pueblo-de-dios-es',
    'Ap 3,1-6.14-22',
    bible,
  );
  assert.ok(day);
  assert.deepStrictEqual(
    day.verses.map((v) => v.verse),
    [1, 2, 3, 4, 5, 6, 14, 15, 16, 17, 18, 19, 20, 21, 22],
  );
  assert.strictEqual(day.verses.find((v) => v.verse === 14).spanBreakBefore, true);
  assert.ok(!day.verses.some((v) => v.verse === 7));
  assert.ok(day.speechText.includes('Sardes'));
  assert.ok(!/Filadelfia/.test(day.speechText));

  // Bible cite from a document (label with cf. + continuous range).
  const james = [];
  for (let verse = 14; verse <= 27; verse++) {
    james.push(
      unit(
        34841 + verse,
        'carta de santiago',
        2,
        verse,
        `${verse} texto del versículo ${verse}`,
      ),
    );
  }
  const fromDoc = mod.resolveCitedPassageFromLocalRef(
    'bible-pueblo-de-dios-es',
    34855,
    'cf. St 2, 14-26',
    james,
  );
  assert.ok(fromDoc);
  assert.deepStrictEqual(
    fromDoc.verses.map((v) => v.verse),
    [14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26],
  );
  assert.ok(!fromDoc.verses.some((v) => v.verse === 27));

  // Discontinuous bible cite from a document.
  const dots = [
    unit(1, 'primera carta de san juan', 4, 8, '8 Dios es amor'),
    unit(2, 'primera carta de san juan', 4, 16, '16 Dios es amor'),
    unit(3, 'primera carta de san juan', 4, 9, '9 no citado'),
  ];
  const picked = mod.resolveCitedPassageFromLocalRef(
    'bible-pueblo-de-dios-es',
    1,
    'cf. 1 Jn 4,8.16',
    dots,
  );
  assert.deepStrictEqual(
    picked.verses.map((v) => v.verse),
    [8, 16],
  );
  assert.strictEqual(picked.verses[1].spanBreakBefore, true);

  // Doc-to-doc: a single locator stays that unit.
  const cic = [
    unit(13, null, 0, 0, 'unidad previa', { consecutivo: '13' }),
    unit(14, null, 0, 0, 'unidad de la fe y del conocimiento', {
      consecutivo: '14',
    }),
    unit(15, null, 0, 0, 'unidad siguiente', { consecutivo: '15' }),
  ];
  const docCite = mod.resolveCitedPassageFromLocalRef(
    'cic-es',
    14,
    'CIC 14',
    cic,
  );
  assert.ok(docCite);
  assert.strictEqual(docCite.verses.length, 1);
  assert.strictEqual(docCite.verses[0].index, 14);
  assert.ok(docCite.verses[0].text.includes('unidad de la fe'));
  assert.ok(!docCite.verses[0].text.includes('previa'));
  assert.ok(!docCite.verses[0].text.includes('siguiente'));

  assert.deepStrictEqual(mod.parseDocumentUnitSpans('cf.  CT 20-22; 25', 20), [
    { start: 20, end: 22 },
    { start: 25, end: 25 },
  ]);
  assert.deepStrictEqual(mod.parseDocumentUnitSpans('cf. GS 19-21', 19), [
    { start: 19, end: 21 },
  ]);
  assert.deepStrictEqual(mod.parseDocumentUnitSpans('Cfr. LG. 22-23', 22), [
    { start: 22, end: 23 },
  ]);
  assert.deepStrictEqual(mod.parseDocumentUnitSpans('DS, 1568', 1568), [
    { start: 1568, end: 1568 },
  ]);
  assert.deepStrictEqual(mod.parseDocumentUnitSpans('GS 19,1', 19), [
    { start: 19, end: 19 },
  ]);
  assert.deepStrictEqual(mod.parseDocumentUnitSpans('cf GS 78, 1-2', 78), [
    { start: 78, end: 78 },
  ]);
  assert.deepStrictEqual(mod.parseDocumentUnitSpans('cf LG 40; 48-51', 40), [
    { start: 40, end: 40 },
    { start: 48, end: 51 },
  ]);
  assert.deepStrictEqual(mod.parseDocumentUnitSpans('CD 4,36-37', 4), [
    { start: 4, end: 4 },
  ]);
  assert.deepStrictEqual(
    mod.parseDocumentUnitSpans('LG 42-43; PC 1', 42),
    [{ start: 42, end: 43 }],
  );
  assert.deepStrictEqual(
    mod.parseDocumentUnitSpans('cf Concilio de Trento: DS 1712-13', 1712),
    [{ start: 1712, end: 1713 }],
  );
  assert.deepStrictEqual(mod.parseDocumentUnitSpans('AG 5.6.38', 5), [
    { start: 5, end: 5 },
    { start: 6, end: 6 },
    { start: 38, end: 38 },
  ]);

  const ct = JSON.parse(
    fs.readFileSync(
      path.resolve(__dirname, '../../../../../documentos/corpus/documents/ct-es/content.json'),
      'utf8',
    ),
  );
  const ctCite = mod.resolveCitedPassageFromLocalRef(
    'ct-es',
    19,
    'cf.  CT 20-22; 25',
    ct,
  );
  assert.ok(ctCite);
  assert.deepStrictEqual(
    ctCite.verses.map((v) => v.verse),
    [20, 21, 22, 25],
  );
  assert.deepStrictEqual(
    ctCite.verses.map((v) => v.spanBreakBefore),
    [false, false, false, true],
  );
  assert.ok(ctCite.verses[0].text.includes('finalidad específica'));
  assert.ok(ctCite.verses[1].text.includes('discurso de clausura'));
  assert.ok(ctCite.verses[2].text.includes('ortopraxis'));
  assert.ok(ctCite.verses[3].text.includes('kerygma'));
  assert.ok(!ctCite.verses.some((v) => v.verse === 23 || v.verse === 24));
  assert.ok(!ctCite.speechText.includes('acción litúrgica'));

  const gs = JSON.parse(
    fs.readFileSync(
      path.resolve(__dirname, '../../../../../documentos/corpus/documents/gs-es/content.json'),
      'utf8',
    ),
  );
  const gsCite = mod.resolveCitedPassageFromLocalRef(
    'gs-es',
    18,
    'cf.  GS 19-21',
    gs,
  );
  assert.ok(gsCite);
  assert.deepStrictEqual(
    gsCite.verses.map((v) => v.verse),
    [19, 20, 21],
  );
  assert.ok(gsCite.verses.every((v) => !v.spanBreakBefore));
  assert.ok(gsCite.verses[0].text.includes('unión con Dios'));
  assert.ok(gsCite.verses[1].text.includes('ateísmo moderno'));
  assert.ok(gsCite.verses[2].text.includes('reprobar'));
  assert.ok(!gsCite.speechText.includes('enigma de la vida'));
  assert.ok(!gsCite.speechText.includes('Verbo encarnado'));

  const subsection = mod.resolveCitedPassageFromLocalRef(
    'gs-es',
    18,
    'GS 19,1',
    gs,
  );
  assert.deepStrictEqual(
    subsection.verses.map((v) => v.verse),
    [19],
  );

  console.log('ok resolve-cited-passage');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
