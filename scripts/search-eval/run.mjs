#!/usr/bin/env node
/**
 * Corre el conjunto anotado contra el índice dvix (Capa 0 / Capa 1).
 *
 *   bash scripts/node-strip-types.sh scripts/search-eval/run.mjs
 *
 * DV_SEARCH_EVAL_LAYER=hybrid usa hybrid-search.logic si existe.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { register } from 'node:module';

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
  pathToFileURL(fileURLToPath(import.meta.url)),
);

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const queriesPath = path.join(root, 'scripts/search-eval/queries.json');
const packagesDir = path.join(root, 'documentos/corpus/search/packages');

const evalLogic = await import(
  pathToFileURL(path.join(root, 'frontend/src/app/core/search/search-eval.logic.ts')).href
);
const shelf = await import(
  pathToFileURL(path.join(root, 'frontend/src/app/core/search/shelf-search.logic.ts')).href
);
const semantic = await import(
  pathToFileURL(path.join(root, 'frontend/src/app/core/search/semantic-search.logic.ts')).href
);

let hybrid = null;
const hybridPath = path.join(root, 'frontend/src/app/core/search/hybrid-search.logic.ts');
if (fs.existsSync(hybridPath)) {
  hybrid = await import(pathToFileURL(hybridPath).href);
}

const payload = JSON.parse(fs.readFileSync(queriesPath, 'utf8'));
evalLogic.assertQuerySet(payload);

function readPkg(name) {
  const file = path.join(packagesDir, name);
  if (!fs.existsSync(file)) throw new Error(`falta ${name}`);
  return new Uint8Array(fs.readFileSync(file));
}

const tDecode0 = performance.now();
const base = shelf.decodeShelfPackage(readPkg('es-base.dvix'));
const padres = shelf.decodeShelfPackage(readPkg('es-padres.dvix'));
const decodeMs = performance.now() - tDecode0;
const packages = [base, padres];
const shelves = shelf.defaultEnabledShelves(['base', 'padres']);

function unitsForTerms(terms) {
  const keys = new Set();
  if (!terms.length) return keys;
  const maps = terms.map((term) => {
    const set = new Set();
    for (const pkg of packages) {
      const row = pkg.terms.get(term);
      if (!row) continue;
      for (const group of row.groups) {
        const doc = pkg.docs[group.docOrdinal];
        if (!doc) continue;
        for (const unitIndex of group.units) set.add(`${doc.id}#${unitIndex}`);
      }
    }
    return set;
  });
  const [first, ...rest] = maps;
  for (const key of first) {
    if (rest.every((set) => set.has(key))) keys.add(key);
  }
  return keys;
}

function currentSearch(raw) {
  const parsed = semantic.parseSearchInput(raw);
  const terms = parsed.contentTerms || [];
  const expanded = shelf.expandQueryTerms(terms, 'es');
  const candidates = shelf.collectCandidates(packages, expanded, shelves);
  const scored = candidates.map((hit) => {
    let score = 0;
    const matched = [];
    for (const match of hit.matches) {
      const stats = shelf.corpusDf(packages, match.term);
      const idfVal = shelf.idf(stats.n, stats.df);
      const weight = match.via === 'lema' ? 0.85 : 1;
      score += weight * shelf.bm25(1, 80, 80, idfVal);
      matched.push(match.term);
    }
    return {
      documentId: hit.documentId,
      unitIndex: hit.unitIndex,
      shelf: hit.shelf,
      official: hit.official,
      ai: hit.ai,
      toc: false,
      score,
      via: 'palabra',
      matchedTerms: matched,
    };
  });
  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const id = String(a.documentId).localeCompare(String(b.documentId));
    if (id) return id;
    return a.unitIndex - b.unitIndex;
  });
  return {
    hits: scored.slice(0, 20).map((hit) => ({
      documentId: hit.documentId,
      unitIndex: hit.unitIndex,
    })),
    entities: [],
    studyMode: false,
    searchTerms: terms,
  };
}

function loadJson(rel) {
  return JSON.parse(
    fs.readFileSync(path.join(root, 'documentos/corpus', rel), 'utf8'),
  );
}

function numberedUnits() {
  const ids = ['cic-es', 'cdc-es', 'lg-es', 'gs-es', 'dv-es', 'sc-es', 'dh-es', 'na-es', 'ur-es'];
  const out = {};
  for (const id of ids) {
    const file = path.join(root, 'documentos/corpus/documents', id, 'content.json');
    if (!fs.existsSync(file)) continue;
    const units = loadJson(`documents/${id}/content.json`);
    const table = {};
    for (let i = 0; i < units.length; i++) {
      const cons = String(units[i]?.consecutivo || '').trim();
      const n = cons.match(/^(\d+)/);
      if (n && table[n[1]] == null) table[n[1]] = i;
    }
    out[id] = table;
  }
  return out;
}

function bibleCiteMap() {
  const units = loadJson('documents/bible-pueblo-de-dios-es/content.json');
  const books = {};
  for (let i = 0; i < units.length; i++) {
    const bib = units[i]?.biblia;
    if (!bib?.libro) continue;
    const libro = String(bib.libro);
    const ch = String(bib.capitulo ?? '');
    const vs = String(bib.versiculo ?? '');
    if (!books[libro]) books[libro] = {};
    if (!books[libro][ch]) books[libro][ch] = {};
    if (books[libro][ch][vs] == null) books[libro][ch][vs] = i;
  }
  return { books };
}

const locators = hybrid
  ? { numberedUnits: numberedUnits(), bibleCiteMap: bibleCiteMap() }
  : null;

function hybridSearch(raw) {
  if (!hybrid?.searchHybrid) return currentSearch(raw);
  const result = hybrid.searchHybrid(raw, {
    packages,
    locale: 'es',
    shelves,
    numberedUnits: locators?.numberedUnits,
    bibleCiteMap: locators?.bibleCiteMap,
  });
  return {
    hits: (result.hits || []).slice(0, 20),
    entities: result.entities || [],
    studyMode: !!result.studyMode,
    searchTerms: result.searchTerms || [],
  };
}

const layer =
  hybrid && process.env.DV_SEARCH_EVAL_LAYER !== 'dvix' ? 'hybrid' : 'dvix';
const search = layer === 'hybrid' ? hybridSearch : currentSearch;

const scores = [];
const latencies = [];
for (const query of payload.queries) {
  const t0 = performance.now();
  const result = search(query.q);
  latencies.push(performance.now() - t0);
  const citeRelevant = evalLogic.relevantKeysFromCites(query.cites);
  let relevant = citeRelevant;
  if (!relevant.size && (query.relevantTerms || []).length) {
    relevant = unitsForTerms(query.relevantTerms);
    if (relevant.size > 200) {
      relevant = new Set([...relevant].slice(0, 200));
    }
  }
  scores.push(
    evalLogic.scoreQuery(query, result.hits || [], result.entities || [], relevant),
  );
}

latencies.sort((a, b) => a - b);
const pct = (p) => latencies[Math.min(latencies.length - 1, Math.floor((p / 100) * latencies.length))];
const summary = evalLogic.summarizeScores(scores);

const report = {
  layer,
  decodeMs: Math.round(decodeMs * 10) / 10,
  latencyMs: {
    p50: Math.round(pct(50) * 100) / 100,
    p95: Math.round(pct(95) * 100) / 100,
    max: Math.round(latencies[latencies.length - 1] * 100) / 100,
  },
  ...summary,
};

const required = payload.queries.find((row) => row.q === payload.requiredQuery);
if (required) {
  const parsed = search(required.q);
  report.required = {
    q: required.q,
    studyModeExpected: true,
    studyModeGot: !!parsed.studyMode,
    searchTermsGot: parsed.searchTerms || [],
    entitiesGot: parsed.entities || [],
  };
}

console.log(JSON.stringify(report, null, 2));

if (process.env.DV_SEARCH_EVAL_GATE === '1') {
  if (layer === 'dvix') {
    if (summary.scored < 200) {
      console.error('pocas consultas con conjunto relevante');
      process.exit(1);
    }
  }
  if (layer === 'hybrid') {
    if (!report.required?.studyModeGot) {
      console.error('la consulta obligatoria no activó modo estudio');
      process.exit(1);
    }
    const terms = (report.required.searchTermsGot || []).map((t) =>
      String(t).toLowerCase(),
    );
    if (terms.includes('analisis') || terms.includes('análisis')) {
      console.error('«análisis» se usó como término de búsqueda');
      process.exit(1);
    }
  }
}

console.error(
  `search-eval ${layer} n=${summary.queries} scored=${summary.scored} R@10=${summary.recallAt10.toFixed(3)} R@20=${summary.recallAt20.toFixed(3)} P@10=${summary.precisionAt10.toFixed(3)} entR=${summary.entityRecall.toFixed(3)} p50=${report.latencyMs.p50}ms`,
);
