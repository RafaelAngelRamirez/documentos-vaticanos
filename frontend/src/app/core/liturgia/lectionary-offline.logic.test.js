/**
 * Every packed lectionary cite against the offline Bible.
 * Run: bash scripts/node-strip-types.sh frontend/src/app/core/liturgia/lectionary-offline.logic.test.js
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

/** Pack marks stay on the stored cite; this walk measures bible opening. */
function stripOptionalMark(cite) {
  const raw = String(cite || '').trim();
  const marked = /^(?:optional:|opt\.:|opt:)\s*/i.test(raw);
  if (!marked) return raw;
  return raw.replace(/^(?:optional:|opt\.:|opt:)\s*/i, '').replace(/;\s*$/, '').trim();
}

async function main() {
  const cite = await import(
    pathToFileURL(path.join(__dirname, 'bible-cite.logic.ts')).href
  );
  const resolve = await import(
    pathToFileURL(
      path.join(__dirname, '../reading/resolve-cited-passage.logic.ts'),
    ).href
  );
  const { liturgicalDateOf } = await import(
    pathToFileURL(path.join(__dirname, 'liturgical-date.logic.ts')).href
  );
  const { lecturasForLiturgicalDate } = await import(
    pathToFileURL(path.join(__dirname, 'lecturas-del-dia.logic.ts')).href
  );
  const mapMod = await import(
    pathToFileURL(path.join(__dirname, 'cite-map.logic.ts')).href
  );

  const biblePath = path.resolve(
    __dirname,
    '../../../../../documentos/corpus/documents/bible-pueblo-de-dios-es/content.json',
  );
  const units = JSON.parse(fs.readFileSync(biblePath, 'utf8'));
  const map = mapMod.buildBibleCiteMap(units);
  assert.ok(map);

  const cites = new Set();
  const cursor = new Date(2024, 0, 1);
  const last = new Date(2028, 11, 31);
  while (cursor <= last) {
    const rows = lecturasForLiturgicalDate(liturgicalDateOf(cursor));
    for (const row of rows) {
      if (row?.cite) cites.add(row.cite);
    }
    cursor.setDate(cursor.getDate() + 1);
  }
  assert.ok(cites.size > 1000, `lectionary cites ${cites.size}`);

  const failed = [];
  for (const raw of [...cites].sort()) {
    const label = stripOptionalMark(raw);
    const opened = resolve.resolveCitedPassageFromCite(
      'bible-pueblo-de-dios-es',
      label,
      units,
    );
    if (!opened?.verses.length) {
      failed.push({ cite: raw, why: 'no abre' });
      continue;
    }
    const passages = cite.parseBibleCites(label);
    if (!passages?.length) {
      failed.push({ cite: raw, why: 'parse' });
      continue;
    }
    const indexes = [];
    for (const passage of passages) {
      indexes.push(...mapMod.unitIndexesForPassage(map, passage));
    }
    if (!indexes.length) {
      failed.push({ cite: raw, why: 'cite-map vacío' });
    }
  }
  assert.deepStrictEqual(failed, [], JSON.stringify(failed, null, 2));

  const seven = {
    'Est C:12.14-16.23-25': {
      verses: [12, 14, 15, 16, 23, 24, 25],
      chapter: 4,
      text: 'angustia mortal',
      skip: [13, 17],
    },
    'Sal 138,1-2ab.2cde-3.7c-8': {
      verses: [1, 2, 3, 7, 8],
      chapter: 138,
      text: 'Te doy gracias',
      skip: [4, 5, 6],
    },
    'Dn 13,1-9.15-17.19-30.33-62': {
      verses: [
        1, 2, 3, 4, 5, 6, 7, 8, 9, 15, 16, 17, 19, 20, 21, 22, 23, 24, 25, 26,
        27, 28, 29, 30, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46,
        47, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 58, 59, 60, 61, 62,
      ],
      chapter: 13,
      text: 'Joaquín',
      skip: [10, 14, 18, 31, 32, 63],
    },
    'Dn 3,52.53.54.55.56': {
      verses: [52, 53, 54, 55, 56],
      chapter: 3,
      text: 'Bendito seas, Señor, Dios de nuestros padres',
      skip: [51, 57],
    },
    'Sal 119,57+72.76-77.127-28.129-30': {
      verses: [57, 72, 76, 77, 127, 128, 129, 130],
      chapter: 119,
      text: 'El Señor es mi herencia',
      skip: [58, 71, 73, 78],
    },
    'Flm 9-10.12-17': {
      verses: [9, 10, 12, 13, 14, 15, 16, 17],
      chapter: 0,
      text: 'prisionero a causa de Cristo',
      skip: [8, 11, 18],
    },
    'Judas 17.20-25': {
      verses: [17, 20, 21, 22, 23, 24, 25],
      chapter: 0,
      text: 'acuérdense de lo que predijeron',
      skip: [16, 18, 19],
    },
  };

  for (const [label, expect] of Object.entries(seven)) {
    const opened = resolve.resolveCitedPassageFromCite(
      'bible-pueblo-de-dios-es',
      label,
      units,
    );
    assert.ok(opened, label);
    assert.deepStrictEqual(
      opened.verses.map((v) => v.verse),
      expect.verses,
      label,
    );
    assert.ok(
      opened.verses.every((v) => v.chapter === expect.chapter),
      `${label} chapter`,
    );
    assert.ok(opened.verses[0].text.includes(expect.text), `${label} text`);
    for (const verse of expect.skip) {
      assert.ok(
        !opened.verses.some((v) => v.verse === verse),
        `${label} skip ${verse}`,
      );
    }
    assert.ok(opened.speechText.length > 20, `${label} speech`);
  }

  const hebrewDn3 = cite.collectCitedVerses(
    units,
    cite.parseLectionaryPassage('Dn 3'),
  );
  assert.strictEqual(hebrewDn3.length, 33);
  assert.ok(hebrewDn3[23].text.includes('Nabucodonosor quedó estupefacto'));

  const greekPrayer = resolve.resolveCitedPassageFromCite(
    'bible-pueblo-de-dios-es',
    'Dn 3,25.34-43',
    units,
  );
  assert.ok(greekPrayer);
  assert.deepStrictEqual(
    greekPrayer.verses.map((v) => v.verse),
    [25, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43],
  );
  assert.ok(greekPrayer.verses[0].text.includes('Azarías'));
  assert.ok(!greekPrayer.verses[0].text.includes('cuatro hombres'));

  const greekClose = resolve.resolveCitedPassageFromCite(
    'bible-pueblo-de-dios-es',
    'Dn 3,14-20.91-92.95',
    units,
  );
  assert.ok(greekClose);
  assert.deepStrictEqual(
    greekClose.verses.map((v) => v.verse),
    [14, 15, 16, 17, 18, 19, 20, 91, 92, 95],
  );
  assert.ok(greekClose.verses.find((v) => v.verse === 91).text.includes('estupefacto'));
  assert.ok(greekClose.verses.find((v) => v.verse === 95).text.includes('Bendito sea el Dios'));

  const still = resolve.resolveCitedPassageFromCite(
    'bible-pueblo-de-dios-es',
    'Ap 3,1-6.14-22',
    units,
  );
  assert.deepStrictEqual(
    still.verses.map((v) => v.verse),
    [1, 2, 3, 4, 5, 6, 14, 15, 16, 17, 18, 19, 20, 21, 22],
  );
  const flm = resolve.resolveCitedPassageFromCite(
    'bible-pueblo-de-dios-es',
    'Flm 7-20',
    units,
  );
  assert.deepStrictEqual(
    flm.verses.map((v) => v.verse),
    [7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20],
  );
  const gospel = resolve.resolveCitedPassageFromCite(
    'bible-pueblo-de-dios-es',
    'Lc 2,22-40',
    units,
  );
  assert.strictEqual(gospel.verses[0].verse, 22);
  assert.strictEqual(gospel.verses[gospel.verses.length - 1].verse, 40);

  console.log(`ok lectionary offline (${cites.size} cites)`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
