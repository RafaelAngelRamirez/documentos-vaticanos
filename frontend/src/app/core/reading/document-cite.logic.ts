/**
 * Magisterial confrontations written in the paragraph («DV 8,3», «DS 179»,
 * «ibíd., 1501-1504»). The corpus string is not rewritten. A link exists
 * only when that paragraph number is already in the offline pack.
 * A gap (DS 179) stays plain text and still names the source for a later ibíd.
 * PG is not a code here: in the text it is Patrologia Graeca.
 */

import { parseDocumentUnitSpans } from './resolve-cited-passage.logic';
import {
  DOCUMENT_CITE_CODES,
  DOCUMENT_NUMBER_BOOKS,
  type DocumentNumberBook,
} from './document-locators';

export interface DocumentCiteSpan {
  start: number;
  end: number;
  /** Slice the reader sees, including a cf./cfr. lead. */
  label: string;
  code: string;
  documentId: string;
  /** First paragraph of the cite that exists offline. */
  paragraph: number;
  inherited: boolean;
}

export type DocumentCiteMissReason =
  | 'gap'
  | 'outside'
  | 'edition'
  | 'wide'
  | 'bracket'
  | 'no-source'
  | 'after-other';

export interface DocumentCiteMiss {
  start: number;
  end: number;
  label: string;
  code: string | null;
  documentId: string | null;
  reason: DocumentCiteMissReason;
}

export interface TextRange {
  start: number;
  end: number;
}

interface CodeBook {
  code: string;
  documentId: string;
  book: DocumentNumberBook;
}

const CODE_BOOKS: CodeBook[] = DOCUMENT_CITE_CODES.map(([code, documentId]) => ({
  code,
  documentId,
  book: DOCUMENT_NUMBER_BOOKS[documentId],
})).filter((row): row is CodeBook => Boolean(row.book));

const CODE_PATTERN = new RegExp(
  `\\b(${CODE_BOOKS.map((row) => row.code).join('|')})\\s*[,:.]?\\s+(?=\\d)`,
  'g',
);

const IBID_PATTERN = /\bib[ií]d(?:em)?\.?\s*,?\s*(?=\d)/gi;

const MAX_RUN = 80;

/** A comma tail above this is a page or column, not a subsection (`8,3`). */
const SUBSECTION_LIMIT = 15;

function hasNumber(book: DocumentNumberBook, n: number): boolean {
  const list = book.numbers;
  let lo = 0;
  let hi = list.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const value = list[mid];
    if (value === n) return true;
    if (value < n) lo = mid + 1;
    else hi = mid - 1;
  }
  return false;
}

function place(book: DocumentNumberBook, n: number): 'hit' | 'gap' | 'outside' {
  if (n < book.min || n > book.max) return 'outside';
  return hasNumber(book, n) ? 'hit' : 'gap';
}

function bookFor(code: string): CodeBook | null {
  return CODE_BOOKS.find((row) => row.code === code) ?? null;
}

function withCiteLead(text: string, at: number): number {
  const from = Math.max(0, at - 24);
  const window = text.slice(from, at);
  const lead = window.match(/(?:cf|cfr|ver|véase|vease)\.?\s*$/iu);
  if (!lead || lead.index == null) return at;
  const abs = from + lead.index;
  const prev = abs > 0 ? text[abs - 1] : '';
  if (prev && /[\p{L}\p{N}]/u.test(prev)) return at;
  return abs;
}

function insideSquare(text: string, index: number): boolean {
  const open = text.lastIndexOf('[', index);
  if (open < 0) return false;
  const close = text.lastIndexOf(']', index);
  return close < open;
}

function insideRange(ranges: readonly TextRange[], index: number): boolean {
  return ranges.some((range) => index >= range.start && index < range.end);
}

/** Locator from the first digit up to the next word. */
function readSpec(text: string, numberAt: number): { spec: string; end: number } | null {
  const slice = text.slice(numberAt, numberAt + 80);
  const match = slice.match(/^[\d\s,.;:/\u2012\u2013\u2014\u2212+-]+/);
  if (!match) return null;
  const spec = match[0].replace(/[\s,.;:/+\u2012\u2013\u2014\u2212-]+$/u, '');
  if (!/^\d/.test(spec)) return null;
  return { spec, end: numberAt + spec.length };
}

/** `8,3` is a subsection. `1, 180` is a page. */
function isEditionSpec(spec: string): boolean {
  const tail = spec.match(/,\s*(\d{1,5})\b/);
  if (!tail) return false;
  return Number(tail[1]) > SUBSECTION_LIMIT;
}

function runsFor(spec: string): { start: number; end: number }[] | null {
  const runs = parseDocumentUnitSpans(`ibíd., ${spec}`);
  if (!runs?.length) return null;
  if (runs.some((run) => run.end - run.start > MAX_RUN)) return null;
  return runs;
}

interface Candidate {
  start: number;
  end: number;
  label: string;
  code: string | null;
  spec: string;
  kind: 'code' | 'ibid';
}

function collectCandidates(text: string): Candidate[] {
  const out: Candidate[] = [];
  CODE_PATTERN.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = CODE_PATTERN.exec(text))) {
    const codeAt = match.index;
    const numberAt = codeAt + match[0].length;
    const spec = readSpec(text, numberAt);
    if (!spec) continue;
    const start = withCiteLead(text, codeAt);
    out.push({
      start,
      end: spec.end,
      label: text.slice(start, spec.end),
      code: match[1],
      spec: spec.spec,
      kind: 'code',
    });
    CODE_PATTERN.lastIndex = spec.end;
  }
  IBID_PATTERN.lastIndex = 0;
  while ((match = IBID_PATTERN.exec(text))) {
    const ibidAt = match.index;
    const numberAt = ibidAt + match[0].length;
    const spec = readSpec(text, numberAt);
    if (!spec) continue;
    const start = withCiteLead(text, ibidAt);
    out.push({
      start,
      end: spec.end,
      label: text.slice(start, spec.end),
      code: null,
      spec: spec.spec,
      kind: 'ibid',
    });
    IBID_PATTERN.lastIndex = spec.end;
  }
  out.sort((a, b) => a.start - b.start || a.end - b.end);
  return out;
}

function classifyNumbers(
  book: DocumentNumberBook,
  runs: readonly { start: number; end: number }[],
): { hits: number[]; sawGap: boolean; sawOutside: boolean } {
  const hits: number[] = [];
  let sawGap = false;
  let sawOutside = false;
  for (const run of runs) {
    for (let n = run.start; n <= run.end; n++) {
      const where = place(book, n);
      if (where === 'hit') hits.push(n);
      else if (where === 'gap') sawGap = true;
      else sawOutside = true;
    }
  }
  return { hits, sawGap, sawOutside };
}

/**
 * Links and the confrontations that stay text.
 * `blockers` are bible or patristic spans: they are not document cites,
 * and an ibíd. after one of them does not inherit an older sigla.
 */
export function scanDocumentCites(
  text: string | null | undefined,
  blockers: readonly TextRange[] = [],
): { links: DocumentCiteSpan[]; misses: DocumentCiteMiss[] } {
  const raw = text || '';
  const links: DocumentCiteSpan[] = [];
  const misses: DocumentCiteMiss[] = [];
  if (!raw) return { links, misses };

  const events: Array<
    | { at: number; kind: 'block' }
    | { at: number; kind: 'cite'; cite: Candidate }
  > = [];
  for (const range of blockers) {
    events.push({ at: range.start, kind: 'block' });
  }
  for (const cite of collectCandidates(raw)) {
    events.push({ at: cite.start, kind: 'cite', cite });
  }
  events.sort((a, b) => a.at - b.at || (a.kind === 'block' ? -1 : 1));

  let source: CodeBook | null = null;
  let blocked = false;
  let cursor = 0;

  const pushMiss = (cite: Candidate, reason: DocumentCiteMissReason, book: CodeBook | null) => {
    misses.push({
      start: cite.start,
      end: cite.end,
      label: cite.label,
      code: book?.code ?? cite.code,
      documentId: book?.documentId ?? null,
      reason,
    });
  };

  for (const event of events) {
    if (event.kind === 'block') {
      source = null;
      blocked = true;
      continue;
    }
    const cite = event.cite;
    if (cite.start < cursor) continue;
    if (insideRange(blockers, cite.start) || insideSquare(raw, cite.start)) {
      if (insideSquare(raw, cite.start)) pushMiss(cite, 'bracket', null);
      continue;
    }
    if (isEditionSpec(cite.spec)) {
      pushMiss(cite, 'edition', cite.code ? bookFor(cite.code) : source);
      continue;
    }
    const runs = runsFor(cite.spec);
    if (!runs) {
      pushMiss(cite, 'wide', cite.code ? bookFor(cite.code) : source);
      continue;
    }

    if (cite.kind === 'code' && cite.code) {
      const book = bookFor(cite.code);
      if (!book) continue;
      const found = classifyNumbers(book.book, runs);
      if (found.hits.length) {
        source = book;
        blocked = false;
        links.push({
          start: cite.start,
          end: cite.end,
          label: cite.label,
          code: book.code,
          documentId: book.documentId,
          paragraph: found.hits[0],
          inherited: false,
        });
        cursor = cite.end;
      } else if (found.sawGap) {
        source = book;
        blocked = false;
        pushMiss(cite, 'gap', book);
        cursor = cite.end;
      } else if (found.sawOutside) {
        pushMiss(cite, 'outside', book);
        cursor = cite.end;
      }
      continue;
    }

    if (!source) {
      pushMiss(cite, blocked ? 'after-other' : 'no-source', null);
      cursor = cite.end;
      continue;
    }
    const found = classifyNumbers(source.book, runs);
    if (found.hits.length) {
      links.push({
        start: cite.start,
        end: cite.end,
        label: cite.label,
        code: source.code,
        documentId: source.documentId,
        paragraph: found.hits[0],
        inherited: true,
      });
      cursor = cite.end;
    } else {
      pushMiss(cite, found.sawGap ? 'gap' : 'outside', source);
      cursor = cite.end;
    }
  }

  return { links, misses };
}

export function findDocumentCiteSpans(
  text: string | null | undefined,
  blockers: readonly TextRange[] = [],
): DocumentCiteSpan[] {
  return scanDocumentCites(text, blockers).links;
}

/**
 * The footnote chip repeats a confrontation already linked in the paragraph.
 * «DV 8» repeats «cf. DV 8,3»: both open paragraph 8.
 */
export function documentFootnoteRepeatsInline(
  descripcion: string | null | undefined,
  inlineLabels: readonly string[],
): boolean {
  const chip = findDocumentCiteSpans(descripcion || '');
  if (!chip.length || !inlineLabels.length) return false;
  const inline = inlineLabels.flatMap((label) => findDocumentCiteSpans(label));
  if (!inline.length) return false;
  return chip.every((cite) =>
    inline.some(
      (shown) =>
        shown.documentId === cite.documentId &&
        shown.paragraph === cite.paragraph,
    ),
  );
}
