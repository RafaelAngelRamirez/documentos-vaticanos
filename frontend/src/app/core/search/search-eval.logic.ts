/**
 * Métricas del conjunto anotado de búsqueda.
 * recall@k, precision@k y acierto de entidades. Sin Angular ni red.
 *
 * node: bash scripts/node-strip-types.sh scripts/search-eval/run.mjs
 */

export interface EvalCite {
  documentId: string;
  unitIndex: number;
}

export interface EvalQuery {
  id: string;
  q: string;
  kind: string;
  studyMode?: boolean;
  searchTerms?: string[];
  entities?: string[];
  cites?: EvalCite[];
  relevantTerms?: string[];
}

export interface EvalHit {
  documentId: string;
  unitIndex: number;
}

export interface QueryScore {
  id: string;
  recallAt10: number;
  recallAt20: number;
  precisionAt10: number;
  precisionAt20: number;
  entityPrecision: number;
  entityRecall: number;
  skippedRetrieval: boolean;
  entityAnnotated: boolean;
}

export interface EvalSummary {
  queries: number;
  scored: number;
  recallAt10: number;
  recallAt20: number;
  precisionAt10: number;
  precisionAt20: number;
  entityPrecision: number;
  entityRecall: number;
  entityQueries: number;
}

export function citeKey(cite: EvalCite): string {
  return `${cite.documentId}#${cite.unitIndex}`;
}

export function recallAtK(
  relevant: ReadonlySet<string>,
  retrieved: readonly string[],
  k: number,
): number {
  if (relevant.size === 0) return 0;
  let hit = 0;
  const seen = new Set<string>();
  for (const id of retrieved.slice(0, k)) {
    if (seen.has(id)) continue;
    seen.add(id);
    if (relevant.has(id)) hit += 1;
  }
  return hit / relevant.size;
}

export function precisionAtK(
  relevant: ReadonlySet<string>,
  retrieved: readonly string[],
  k: number,
): number {
  if (k <= 0) return 0;
  const top = retrieved.slice(0, k);
  if (!top.length) return 0;
  let hit = 0;
  const seen = new Set<string>();
  for (const id of top) {
    if (seen.has(id)) continue;
    seen.add(id);
    if (relevant.has(id)) hit += 1;
  }
  return hit / k;
}

export function entityScores(
  expected: readonly string[],
  predicted: readonly string[],
): { precision: number; recall: number } {
  const exp = new Set(expected.filter(Boolean));
  const pred = new Set(predicted.filter(Boolean));
  if (exp.size === 0 && pred.size === 0) return { precision: 1, recall: 1 };
  if (exp.size === 0) return { precision: 0, recall: 1 };
  if (pred.size === 0) return { precision: 1, recall: 0 };
  let hit = 0;
  for (const id of pred) if (exp.has(id)) hit += 1;
  return { precision: hit / pred.size, recall: hit / exp.size };
}

export function relevantKeysFromCites(cites: readonly EvalCite[] | undefined): Set<string> {
  const out = new Set<string>();
  for (const cite of cites || []) {
    if (!cite?.documentId || !Number.isInteger(cite.unitIndex)) continue;
    out.add(citeKey(cite));
  }
  return out;
}

export function scoreQuery(
  query: EvalQuery,
  retrieved: readonly EvalHit[],
  predictedEntities: readonly string[],
  relevantOverride?: ReadonlySet<string>,
): QueryScore {
  const retrievedKeys = retrieved.map((hit) => citeKey(hit));
  const cites = relevantKeysFromCites(query.cites);
  const relevant = relevantOverride && relevantOverride.size ? relevantOverride : cites;
  const skippedRetrieval = relevant.size === 0;
  const entities = entityScores(query.entities || [], predictedEntities);
  return {
    id: query.id,
    recallAt10: skippedRetrieval ? 0 : recallAtK(relevant, retrievedKeys, 10),
    recallAt20: skippedRetrieval ? 0 : recallAtK(relevant, retrievedKeys, 20),
    precisionAt10: skippedRetrieval ? 0 : precisionAtK(relevant, retrievedKeys, 10),
    precisionAt20: skippedRetrieval ? 0 : precisionAtK(relevant, retrievedKeys, 20),
    entityPrecision: entities.precision,
    entityRecall: entities.recall,
    skippedRetrieval,
    entityAnnotated: (query.entities || []).length > 0,
  };
}

export function summarizeScores(rows: readonly QueryScore[]): EvalSummary {
  const retrieval = rows.filter((row) => !row.skippedRetrieval);
  const entityRows = rows.filter((row) => row.entityAnnotated);
  const mean = (list: readonly QueryScore[], key: keyof QueryScore): number => {
    if (!list.length) return 0;
    let sum = 0;
    for (const row of list) sum += Number(row[key]) || 0;
    return sum / list.length;
  };
  return {
    queries: rows.length,
    scored: retrieval.length,
    recallAt10: mean(retrieval, 'recallAt10'),
    recallAt20: mean(retrieval, 'recallAt20'),
    precisionAt10: mean(retrieval, 'precisionAt10'),
    precisionAt20: mean(retrieval, 'precisionAt20'),
    entityPrecision: mean(entityRows, 'entityPrecision'),
    entityRecall: mean(entityRows, 'entityRecall'),
    entityQueries: entityRows.length,
  };
}

export function assertQuerySet(payload: {
  count?: number;
  queries?: readonly EvalQuery[];
  requiredQuery?: string;
}): void {
  const queries = payload.queries || [];
  const n = queries.length;
  if (n < 400 || n > 600) {
    throw new Error(`el conjunto tiene ${n} consultas; hace falta 400–600`);
  }
  if (payload.count != null && payload.count !== n) {
    throw new Error(`count ${payload.count} no coincide con ${n} consultas`);
  }
  const required = payload.requiredQuery || 'Analisis sobre abrahm el baustista';
  const found = queries.find((row) => row.q === required);
  if (!found) {
    throw new Error(`falta la consulta obligatoria «${required}»`);
  }
  if (found.studyMode !== true) {
    throw new Error('«análisis» debe anotarse como modo estudio');
  }
  const terms = (found.searchTerms || []).map((t) => t.toLowerCase());
  if (terms.includes('analisis') || terms.includes('análisis')) {
    throw new Error('«análisis» no es término de búsqueda');
  }
}
