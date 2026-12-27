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

async function main() {
  const cite = await import(
    pathToFileURL(path.join(__dirname, 'bible-cite.logic.ts')).href
  );
  const resolve = await import(
    pathToFileURL(
      path.join(__dirname, '../reading/resolve-cited-passage.logic.ts'),
    ).href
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

  const { OLM_PACK } = await import(
    pathToFileURL(path.join(__dirname, 'olm-pack.ts')).href
  );
  const { OT_WEEKDAY_GOSPEL, OT_WEEKDAY_YEAR } = await import(
    pathToFileURL(path.join(__dirname, 'ot-weekday-lectionary.ts')).href
  );

  const cites = new Set();
  function walk(node) {
    if (!node) return;
    if (Array.isArray(node)) {
      node.forEach(walk);
      return;
    }
    if (typeof node === 'object') {
      for (const [key, value] of Object.entries(node)) {
        if (key === 'source' || key === 'harvestedAt') continue;
        if (
          typeof value === 'string' &&
          (key === 'first' ||
            key === 'psalm' ||
            key === 'second' ||
            key === 'gospel')
        ) {
          cites.add(value);
        } else {
          walk(value);
        }
      }
    }
  }
  walk(OLM_PACK);
  for (const week of OT_WEEKDAY_GOSPEL) {
    for (const gospel of week) cites.add(gospel);
  }
  for (const year of Object.values(OT_WEEKDAY_YEAR)) {
    for (const week of year) {
      for (const row of week) {
        if (row?.first) cites.add(row.first);
        if (row?.psalm) cites.add(row.psalm);
      }
    }
  }
  assert.strictEqual(cites.size, 1537, `packed cites ${cites.size}`);

  /** This edition has no unit for these cited verses. */
  const absent = new Set(['Si 15,21', 'Mc 9,44', 'Mc 9,46', 'Tb 7,17']);
  const lastVerse = new Map();
  for (const unit of units) {
    const libro = unit?.biblia?.libro;
    const chapter = Number(unit?.biblia?.capitulo);
    const verse = Number(unit?.biblia?.versiculo);
    if (!libro || !Number.isInteger(chapter) || !Number.isInteger(verse)) continue;
    const key = `${libro}:${chapter}`;
    lastVerse.set(key, Math.max(lastVerse.get(key) || 0, verse));
  }
  function namedVerses(passage) {
    const named = [];
    for (const span of passage.spans) {
      if (span.start == null) {
        const stored = cite.storedBibleAddress(passage, span.chapter, 1);
        const chapter = map.books[stored.slug]?.[String(stored.chapter)]
          ? stored.chapter
          : stored.chapter === 1 && map.books[stored.slug]?.['0']
            ? 0
            : stored.chapter;
        const last = lastVerse.get(`${stored.slug}:${chapter}`) || 0;
        for (let verse = 1; verse <= last; verse++) {
          named.push({ chapter: span.chapter, verse });
        }
        continue;
      }
      if (span.chapterEnd != null && span.verseEnd != null) {
        for (let ch = span.chapter; ch <= span.chapterEnd; ch++) {
          const stored = cite.storedBibleAddress(passage, ch, 1);
          const chapter = map.books[stored.slug]?.[String(stored.chapter)]
            ? stored.chapter
            : stored.chapter === 1 && map.books[stored.slug]?.['0']
              ? 0
              : stored.chapter;
          const last = lastVerse.get(`${stored.slug}:${chapter}`) || 0;
          const from = ch === span.chapter ? span.start : 1;
          const to = ch === span.chapterEnd ? span.verseEnd : last;
          for (let verse = from; verse <= to; verse++) {
            named.push({ chapter: ch, verse });
          }
        }
        continue;
      }
      const end = span.end ?? span.start;
      for (let verse = span.start; verse <= end; verse++) {
        named.push({ chapter: span.chapter, verse });
      }
    }
    return named;
  }

  const failed = [];
  for (const raw of [...cites].sort()) {
    const label = cite.stripLectionaryCiteLead(raw);
    const passages = cite.parseBibleCites(label);
    if (!passages?.length) {
      failed.push({ cite: raw, why: 'parse' });
      continue;
    }
    const indexes = [];
    let stamped = units;
    for (const passage of passages) {
      indexes.push(...mapMod.unitIndexesForPassage(map, passage));
      stamped = mapMod.addressUnitsFromCiteMap(stamped, map, passage);
    }
    if (!indexes.length) {
      failed.push({ cite: raw, why: 'cite-map vacío' });
      continue;
    }
    const opened = resolve.resolveCitedPassageFromCite(
      'bible-pueblo-de-dios-es',
      label,
      stamped,
    );
    if (!opened?.verses.length) {
      failed.push({ cite: raw, why: 'no abre' });
      continue;
    }
    const got = new Set(opened.verses.map((verse) => verse.index));
    const missingIndex = indexes.filter((index) => !got.has(index));
    if (missingIndex.length || got.size !== indexes.length) {
      failed.push({
        cite: raw,
        why: `falta versículo (${missingIndex.length || got.size - indexes.length})`,
      });
      continue;
    }
    const openedKeys = new Set(
      opened.verses.map((verse) => {
        const chapter = verse.chapter === 0 ? 1 : verse.chapter;
        return `${chapter}:${verse.verse}`;
      }),
    );
    const missingNamed = [];
    for (const passage of passages) {
      for (const ref of namedVerses(passage)) {
        const key = `${passage.code} ${ref.chapter},${ref.verse}`;
        if (absent.has(key)) continue;
        if (!openedKeys.has(`${ref.chapter}:${ref.verse}`)) missingNamed.push(key);
      }
    }
    if (missingNamed.length) {
      failed.push({ cite: raw, why: `falta ${missingNamed.join(', ')}` });
    }
  }
  assert.deepStrictEqual(failed, [], JSON.stringify(failed.slice(0, 12), null, 2));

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
  assert.ok(!/^\d/.test(greekClose.verses.find((v) => v.verse === 91).text));
  assert.ok(!/^\d/.test(greekClose.verses.find((v) => v.verse === 92).text));
  assert.ok(!/^\d/.test(greekClose.verses.find((v) => v.verse === 95).text));
  assert.ok(greekClose.verses.find((v) => v.verse === 95).text.includes('Bendito sea el Dios'));

  const ezra = cite.collectCitedVerses(
    units,
    cite.parseLectionaryPassage('Esd 2,67'),
  );
  assert.strictEqual(ezra.length, 1);
  assert.strictEqual(ezra[0].text, '435 camellos y 6.720 asnos.');

  const stampedPrayer = mapMod.addressUnitsFromCiteMap(
    units,
    map,
    cite.parseBibleCites('Dn 3,25.34-43')[0],
  );
  const prayerAfter = resolve.resolveCitedPassageFromCite(
    'bible-pueblo-de-dios-es',
    'Dn 3,25.34-43',
    stampedPrayer,
  );
  assert.ok(prayerAfter.verses[0].text.includes('Azarías'));
  assert.ok(!prayerAfter.verses[0].text.includes('cuatro hombres'));
  const stampedEsther = mapMod.addressUnitsFromCiteMap(
    units,
    map,
    cite.parseBibleCites('Est C:12.14-16.23-25')[0],
  );
  const estherAfter = resolve.resolveCitedPassageFromCite(
    'bible-pueblo-de-dios-es',
    'Est C:12.14-16.23-25',
    stampedEsther,
  );
  assert.ok(estherAfter.verses[0].text.includes('angustia mortal'));
  assert.ok(!estherAfter.verses[0].text.includes('Mardoqueo'));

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
