/**
 * Capa 1 offline sobre el índice dvix.
 * Parser de consulta, modo estudio, citas, alias, typos visibles,
 * entidades e intersección. Sin IA, sin red, sin reescribir el corpus.
 */

import {
  DOCUMENT_CITE_CODES,
  DOCUMENT_NUMBER_BOOKS,
} from '../reading/document-locators';
import {
  parseBibleCites,
  bookSlugForCode,
} from '../liturgia/bible-cite.logic';
import { foldToken, tokenizeFolded, parseSearchInput } from './semantic-search.logic';
import {
  bm25,
  collectCandidates,
  corpusDf,
  defaultEnabledShelves,
  expandQueryTerms,
  idf,
  type ShelfPackage,
} from './shelf-search.logic';

export const STUDY_MARKERS: readonly string[] = [
  'analisis',
  'estudio',
  'comentario',
  'meditacion',
  'reflexion',
  'sintesis',
];

export interface TheologicalEntity {
  id: string;
  label: string;
  aliases: readonly string[];
  terms: readonly string[];
}

export const THEOLOGICAL_ENTITIES: readonly TheologicalEntity[] = [
  {
    id: 'abraham',
    label: 'Abraham',
    aliases: ['abraham', 'abrahan', 'abraham', 'abram', 'abraham el patriarca'],
    terms: ['abraham', 'abrahan', 'abram'],
  },
  {
    id: 'juan-bautista',
    label: 'Juan el Bautista',
    aliases: [
      'juan el bautista',
      'juan bautista',
      'el bautista',
      'el precursor',
      'precursor',
      'bautista',
    ],
    terms: ['bautista', 'precursor'],
  },
  {
    id: 'moises',
    label: 'Moisés',
    aliases: ['moises', 'moises'],
    terms: ['moises'],
  },
  {
    id: 'david',
    label: 'David',
    aliases: ['david', 'el rey david', 'rey david'],
    terms: ['david'],
  },
  {
    id: 'maria',
    label: 'María',
    aliases: ['maria', 'virgen maria', 'santa maria', 'la virgen'],
    terms: ['maria'],
  },
  {
    id: 'jose',
    label: 'José',
    aliases: ['jose', 'san jose'],
    terms: ['jose'],
  },
  {
    id: 'pedro',
    label: 'Pedro',
    aliases: ['pedro', 'simon pedro', 'san pedro'],
    terms: ['pedro'],
  },
  {
    id: 'pablo',
    label: 'Pablo',
    aliases: ['pablo', 'san pablo', 'saulo'],
    terms: ['pablo', 'saulo'],
  },
  {
    id: 'agustin',
    label: 'Agustín',
    aliases: ['agustin', 'san agustin', 'agustin de hipona'],
    terms: ['agustin'],
  },
  {
    id: 'tomas-aquino',
    label: 'Tomás de Aquino',
    aliases: ['tomas de aquino', 'santo tomas', 'tomas aquino'],
    terms: ['tomas', 'aquino'],
  },
];

export interface QueryCorrection {
  from: string;
  to: string;
}

export interface ParsedCitation {
  raw: string;
  documentId: string;
  unitIndex: number | null;
  label: string;
}

export interface HybridQuery {
  raw: string;
  original: string;
  studyMode: boolean;
  searchText: string;
  searchTerms: string[];
  entities: string[];
  citation: ParsedCitation | null;
  corrections: QueryCorrection[];
  reverted: boolean;
}

export interface HybridHit {
  documentId: string;
  unitIndex: number;
  score: number;
  via: 'exacto' | 'alias' | 'typo' | 'lema' | 'cita';
  group: string;
}

export interface HybridResult {
  query: HybridQuery;
  hits: HybridHit[];
  groups: { id: string; label: string; hits: HybridHit[] }[];
  studyMode: boolean;
  searchTerms: string[];
  entities: string[];
  citation: ParsedCitation | null;
  corrections: QueryCorrection[];
  notice: string | null;
}

export interface HybridSearchOpts {
  packages: readonly ShelfPackage[];
  locale?: string;
  shelves?: readonly string[];
  revertCorrections?: boolean;
  bibleCiteMap?: {
    books: Record<string, Record<string, Record<string, number>>>;
  } | null;
  numberedUnits?: Readonly<Record<string, Readonly<Record<string, number>>>>;
}

const CODE_TO_DOC = new Map<string, string>(
  DOCUMENT_CITE_CODES.map(([code, id]) => [code.toUpperCase(), id]),
);
CODE_TO_DOC.set('CCE', 'cic-es');
CODE_TO_DOC.set('CEC', 'cic-es');
CODE_TO_DOC.set('CIC', 'cdc-es');
CODE_TO_DOC.set('CDC', 'cdc-es');

const NUMBERED_CITE =
  /^\s*(CCE|CEC|CIC|CDC|LG|GS|DV|SC|DH|NA|UR|AA|AG|CD|GE|IM|OT|PC|PO)\s*[,:]?\s*(\d{1,4})\s*$/i;

const RARE_DF = 2;

export function foldQuery(raw: string): string {
  return foldToken(String(raw || '')).replace(/\s+/g, ' ').trim();
}

export function detectStudyMode(raw: string): { studyMode: boolean; rest: string } {
  const original = String(raw || '').trim();
  const folded = foldQuery(original);
  if (!folded) return { studyMode: false, rest: '' };
  const tokens = tokenizeFolded(folded);
  if (!tokens.length) return { studyMode: false, rest: original };
  if (STUDY_MARKERS.includes(tokens[0])) {
    const stripped = original.replace(
      /^(análisis|analisis|estudio|comentario|meditación|meditacion|reflexión|reflexion|síntesis|sintesis)\s+(sobre|de|acerca(?:\s+de)?)?\s*/i,
      '',
    );
    return { studyMode: true, rest: stripped.trim() || original };
  }
  return { studyMode: false, rest: original };
}

export function detectEntities(folded: string): TheologicalEntity[] {
  const hay = ` ${folded} `;
  const found: TheologicalEntity[] = [];
  const ranked = [...THEOLOGICAL_ENTITIES].sort(
    (a, b) =>
      Math.max(...b.aliases.map((x) => x.length)) -
      Math.max(...a.aliases.map((x) => x.length)),
  );
  let rest = hay;
  for (const ent of ranked) {
    const aliases = [...ent.aliases].sort((a, b) => b.length - a.length);
    for (const alias of aliases) {
      const needle = ` ${alias} `;
      if (rest.includes(needle)) {
        found.push(ent);
        rest = rest.split(needle).join(' ');
        break;
      }
    }
  }
  return found;
}

function damerau(a: string, b: string): number {
  const al = a.length;
  const bl = b.length;
  if (!al) return bl;
  if (!bl) return al;
  const dp: number[][] = Array.from({ length: al + 1 }, () =>
    Array(bl + 1).fill(0),
  );
  for (let i = 0; i <= al; i++) dp[i][0] = i;
  for (let j = 0; j <= bl; j++) dp[0][j] = j;
  for (let i = 1; i <= al; i++) {
    for (let j = 1; j <= bl; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost,
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        dp[i][j] = Math.min(dp[i][j], dp[i - 2][j - 2] + 1);
      }
    }
  }
  return dp[al][bl];
}

function termDf(packages: readonly ShelfPackage[], term: string): number {
  return corpusDf(packages, term).df;
}

const VOCAB_CACHE = new WeakMap<readonly ShelfPackage[], Map<number, string[]>>();

function vocabularyByLength(
  packages: readonly ShelfPackage[],
): Map<number, string[]> {
  const cached = VOCAB_CACHE.get(packages);
  if (cached) return cached;
  const byLen = new Map<number, string[]>();
  const seen = new Set<string>();
  for (const pkg of packages) {
    for (const term of pkg.terms.keys()) {
      if (term.length < 4 || term.length > 18 || seen.has(term)) continue;
      seen.add(term);
      const list = byLen.get(term.length);
      if (list) list.push(term);
      else byLen.set(term.length, [term]);
    }
  }
  VOCAB_CACHE.set(packages, byLen);
  return byLen;
}

function vocabulary(packages: readonly ShelfPackage[]): string[] {
  const out: string[] = [];
  for (const list of vocabularyByLength(packages).values()) out.push(...list);
  return out;
}

export function suggestCorrection(
  term: string,
  packages: readonly ShelfPackage[],
  vocab?: readonly string[],
): string | null {
  const folded = foldToken(term);
  if (!folded || folded.length < 4) return null;
  const df = termDf(packages, folded);
  if (df > RARE_DF) return null;
  const maxDist = folded.length >= 8 ? 2 : 1;
  const words: string[] = [];
  if (vocab) {
    for (const cand of vocab) {
      if (Math.abs(cand.length - folded.length) <= maxDist) words.push(cand);
    }
  } else {
    const byLen = vocabularyByLength(packages);
    for (let len = folded.length - maxDist; len <= folded.length + maxDist; len++) {
      const list = byLen.get(len);
      if (list) words.push(...list);
    }
  }
  let best: string | null = null;
  let bestDist = 3;
  let bestDf = -1;
  for (const cand of words) {
    const dist = damerau(folded, cand);
    if (dist === 0 || dist > maxDist) continue;
    const cdf = termDf(packages, cand);
    if (cdf <= df) continue;
    if (dist < bestDist || (dist === bestDist && cdf > bestDf)) {
      best = cand;
      bestDist = dist;
      bestDf = cdf;
    }
  }
  return best;
}

export function parseNumberedCitation(raw: string): {
  code: string;
  documentId: string;
  number: number;
} | null {
  const m = String(raw || '').trim().match(NUMBERED_CITE);
  if (!m) return null;
  const code = m[1].toUpperCase();
  const number = Number(m[2]);
  let documentId = CODE_TO_DOC.get(code) || '';
  if (code === 'CIC') {
    documentId = number > 1752 ? 'cic-es' : 'cdc-es';
  }
  if (!documentId) return null;
  const book = DOCUMENT_NUMBER_BOOKS[documentId];
  if (book && (number < book.min || number > book.max) && code !== 'CIC') {
    return null;
  }
  return { code, documentId, number };
}

export function resolveNumberedUnit(
  documentId: string,
  number: number,
  numberedUnits?: HybridSearchOpts['numberedUnits'],
): number | null {
  const table = numberedUnits?.[documentId];
  if (table && table[String(number)] != null) return table[String(number)];
  return null;
}

export function parseCitation(
  raw: string,
  opts: Pick<HybridSearchOpts, 'bibleCiteMap' | 'numberedUnits'> = {},
): ParsedCitation | null {
  const text = String(raw || '').trim();
  if (!text) return null;
  const numbered = parseNumberedCitation(text);
  if (numbered) {
    return {
      raw: text,
      documentId: numbered.documentId,
      unitIndex: resolveNumberedUnit(
        numbered.documentId,
        numbered.number,
        opts.numberedUnits,
      ),
      label: `${numbered.code} ${numbered.number}`,
    };
  }
  const bible = parseBibleCites(text);
  if (!bible?.length) return null;
  const passage = bible[0];
  const slug = bookSlugForCode(passage.code);
  const span = passage.spans[0];
  if (!slug || !span || span.start == null) return null;
  const unit =
    opts.bibleCiteMap?.books?.[slug]?.[String(span.chapter)]?.[String(span.start)];
  return {
    raw: text,
    documentId: 'bible-pueblo-de-dios-es',
    unitIndex: typeof unit === 'number' ? unit : null,
    label: passage.display || text,
  };
}

export function parseHybridQuery(
  raw: string,
  opts: HybridSearchOpts,
): HybridQuery {
  const original = String(raw || '').trim();
  const study = detectStudyMode(original);
  const citation = parseCitation(study.rest || original, opts);
  const parsed = parseSearchInput(study.rest || original);
  let terms = [...(parsed.contentTerms || [])];
  for (const marker of STUDY_MARKERS) {
    terms = terms.filter((t) => t !== marker);
  }
  const corrections: QueryCorrection[] = [];
  if (!opts.revertCorrections && !citation) {
    const vocab = vocabulary(opts.packages);
    terms = terms.map((term) => {
      const entityHit = THEOLOGICAL_ENTITIES.some(
        (ent) => ent.terms.includes(term) || ent.aliases.includes(term),
      );
      if (entityHit) return term;
      const suggested = suggestCorrection(term, opts.packages, vocab);
      if (suggested && suggested !== term) {
        corrections.push({ from: term, to: suggested });
        return suggested;
      }
      return term;
    });
  }
  const foldedCorrected = foldQuery(
    (study.rest || original)
      .split(/\s+/)
      .map((word) => {
        const folded = foldToken(word);
        const hit = corrections.find((c) => c.from === folded);
        return hit ? hit.to : word;
      })
      .join(' '),
  );
  const entities = citation ? [] : detectEntities(foldedCorrected);
  for (const ent of entities) {
    for (const term of ent.terms) {
      if (!terms.includes(term)) terms.push(term);
    }
  }
  return {
    raw: original,
    original,
    studyMode: study.studyMode,
    searchText: study.rest || original,
    searchTerms: terms,
    entities: entities.map((e) => e.id),
    citation,
    corrections,
    reverted: !!opts.revertCorrections,
  };
}

function unitsForTerm(
  packages: readonly ShelfPackage[],
  term: string,
): Set<string> {
  const keys = new Set<string>();
  for (const pkg of packages) {
    const row = pkg.terms.get(term);
    if (!row) continue;
    for (const group of row.groups) {
      const doc = pkg.docs[group.docOrdinal];
      if (!doc) continue;
      for (const unitIndex of group.units) {
        keys.add(`${doc.id}#${unitIndex}`);
      }
    }
  }
  return keys;
}

function proximityBonus(matched: readonly string[], query: readonly string[]): number {
  if (query.length < 2) return 0;
  let hit = 0;
  for (const term of query) if (matched.includes(term)) hit += 1;
  return hit === query.length ? 1.5 : hit > 1 ? 0.4 : 0;
}

export function searchHybrid(raw: string, opts: HybridSearchOpts): HybridResult {
  const locale = opts.locale || 'es';
  const packages = opts.packages || [];
  const shelves =
    opts.shelves ||
    defaultEnabledShelves(packages.map((pkg) => pkg.packageId));
  const query = parseHybridQuery(raw, opts);
  const correctionNotice = query.corrections.length
    ? `Se corrigió ${query.corrections
        .map((c) => `«${c.from}» → «${c.to}»`)
        .join(', ')}. Puedes volver a la consulta original.`
    : null;
  const studyNotice = query.studyMode
    ? 'Modo estudio: «análisis» no es término de búsqueda.'
    : null;
  const notice = [studyNotice, correctionNotice].filter(Boolean).join(' ') || null;

  if (query.citation?.unitIndex != null) {
    const hit: HybridHit = {
      documentId: query.citation.documentId,
      unitIndex: query.citation.unitIndex,
      score: 100,
      via: 'cita',
      group: 'cita',
    };
    return {
      query,
      hits: [hit],
      groups: [{ id: 'cita', label: query.citation.label, hits: [hit] }],
      studyMode: query.studyMode,
      searchTerms: query.searchTerms,
      entities: query.entities,
      citation: query.citation,
      corrections: query.corrections,
      notice,
    };
  }

  const expanded = expandQueryTerms(query.searchTerms, locale);
  const aliasTerms = new Set<string>();
  for (const id of query.entities) {
    const ent = THEOLOGICAL_ENTITIES.find((row) => row.id === id);
    if (!ent) continue;
    for (const term of ent.terms) aliasTerms.add(term);
  }
  const typed = new Set(query.searchTerms);
  const corrected = new Set(query.corrections.map((c) => c.to));
  const candidates = collectCandidates(packages, expanded, shelves);
  const hits: HybridHit[] = [];
  for (const cand of candidates) {
    let score = 0;
    let via: HybridHit['via'] = 'lema';
    const matched: string[] = [];
    for (const match of cand.matches) {
      const stats = corpusDf(packages, match.term);
      const idfVal = idf(stats.n, stats.df);
      let weight = 1;
      if (typed.has(match.term) && !corrected.has(match.term)) {
        weight = 1.4;
        via = 'exacto';
      } else if (corrected.has(match.term)) {
        weight = 0.9;
        if (via !== 'exacto') via = 'typo';
      } else if (aliasTerms.has(match.term)) {
        weight = 1.1;
        if (via !== 'exacto' && via !== 'typo') via = 'alias';
      } else if (match.via === 'lema') {
        weight = 0.75;
      }
      score += weight * bm25(1, 80, 80, idfVal);
      matched.push(match.term);
    }
    score += proximityBonus(matched, query.searchTerms);
    hits.push({
      documentId: cand.documentId,
      unitIndex: cand.unitIndex,
      score,
      via,
      group: 'lexico',
    });
  }
  hits.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const id = a.documentId.localeCompare(b.documentId);
    if (id) return id;
    return a.unitIndex - b.unitIndex;
  });

  const groups: HybridResult['groups'] = [];
  if (query.entities.length >= 2) {
    const sets = query.entities.map((id) => {
      const ent = THEOLOGICAL_ENTITIES.find((row) => row.id === id);
      const keys = new Set<string>();
      for (const term of ent?.terms || []) {
        for (const key of unitsForTerm(packages, term)) keys.add(key);
      }
      return { id, keys };
    });
    const intersection = hits.filter((hit) =>
      sets.every((set) => set.keys.has(`${hit.documentId}#${hit.unitIndex}`)),
    );
    groups.push({
      id: 'interseccion',
      label: 'En común',
      hits: intersection.slice(0, 20),
    });
    for (const set of sets) {
      const ent = THEOLOGICAL_ENTITIES.find((row) => row.id === set.id);
      groups.push({
        id: set.id,
        label: ent?.label || set.id,
        hits: hits
          .filter((hit) => set.keys.has(`${hit.documentId}#${hit.unitIndex}`))
          .slice(0, 20),
      });
    }
    const ordered = [
      ...intersection,
      ...hits.filter(
        (hit) =>
          !intersection.some(
            (row) =>
              row.documentId === hit.documentId && row.unitIndex === hit.unitIndex,
          ),
      ),
    ];
    return {
      query,
      hits: ordered.slice(0, 40),
      groups,
      studyMode: query.studyMode,
      searchTerms: query.searchTerms,
      entities: query.entities,
      citation: query.citation,
      corrections: query.corrections,
      notice,
    };
  }

  return {
    query,
    hits: hits.slice(0, 40),
    groups: [{ id: 'lexico', label: 'Resultados', hits: hits.slice(0, 20) }],
    studyMode: query.studyMode,
    searchTerms: query.searchTerms,
    entities: query.entities,
    citation: query.citation,
    corrections: query.corrections,
    notice,
  };
}

export function buildStudyPackage(result: HybridResult): {
  title: string;
  prompt: string;
  passages: { id: string; documentId: string; unitIndex: number }[];
} {
  const passages = result.hits.slice(0, 8).map((hit) => ({
    id: `${hit.documentId}#${hit.unitIndex}`,
    documentId: hit.documentId,
    unitIndex: hit.unitIndex,
  }));
  const ids = passages.map((p) => `[${p.id}]`).join(' ');
  const prompt = [
    'Estudia solo estos pasajes del corpus local.',
    `Consulta original: ${result.query.original}`,
    `Términos: ${result.searchTerms.join(', ') || '(cita)'}`,
    `Pasajes: ${ids || '(ninguno)'}`,
    'No añadas fuentes externas. Cada afirmación cita un id de esta lista.',
  ].join('\n');
  return {
    title: result.studyMode
      ? `Estudio: ${result.query.searchText}`
      : `Pasajes: ${result.query.original}`,
    prompt,
    passages,
  };
}
