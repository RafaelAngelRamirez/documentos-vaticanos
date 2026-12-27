/**
 * Map lectionary citations (Mt 19,23-30, Ap 3,1-6.14-22) onto bible pack units.
 * A dot is a jump: the verses in the gap are not part of the reading.
 */

import { prepareSpeechText } from '../../services/speech-prep.logic';

export interface ParsedCite {
  code: string;
  chapter: string;
  verse: number;
  display: string;
}

/**
 * One slice of a citation, in reading order.
 * `start == null` is the whole chapter.
 * `chapterEnd` set means the slice runs through that chapter and `verseEnd`.
 */
export interface PassageSpan {
  chapter: number;
  start: number | null;
  end: number | null;
  chapterEnd: number | null;
  verseEnd: number | null;
}

export interface ParsedPassage {
  code: string;
  display: string;
  spans: PassageSpan[];
  /**
   * Cite-map book when the lectionary names a Greek supplement
   * (`Est C:12` → `ester suplementos griegos`). Absent: `bookSlugForCode`.
   */
  slug?: string;
}

/** One cited verse taken from the offline bible, with the gap verses left out. */
export interface CitedVerse {
  index: number;
  chapter: number;
  verse: number;
  text: string;
  /**
   * True on the first verse of a later citation span (dot / semicolon / plus jump).
   * The pasaje UI draws a discreet break before that verse.
   */
  spanBreakBefore: boolean;
}

/** Abbreviations used in the Roman weekday/Sunday lectionary → corpus `biblia.libro`. */
export const LECT_BOOK_SLUG: Record<string, string> = {
  Gn: 'genesis',
  Ex: 'exodo',
  Lv: 'levitico',
  Nm: 'numeros',
  Dt: 'deuteronomio',
  Jos: 'josue',
  Jc: 'jueces',
  Jue: 'jueces',
  Rt: 'rut',
  '1S': 'primer libro de samuel',
  '2S': 'segundo libro de samuel',
  '1R': 'primer libro de los reyes',
  '2R': 'segundo libro de los reyes',
  '1Cro': 'primer libro de las cronicas',
  '2Cro': 'segundo libro de las cronicas',
  Esd: 'esdras',
  Ne: 'nehemias',
  Tb: 'tobias',
  Jdt: 'judit',
  Est: 'ester',
  '1M': 'primer libro de los macabeos',
  '2M': 'segundo libro de los macabeos',
  Jb: 'job',
  Job: 'job',
  Sal: 'salmos',
  Pr: 'proverbios',
  Qo: 'eclesiastes',
  Ct: 'cantar de los cantares',
  Sb: 'sabiduria',
  Si: 'eclesiastico',
  Eclo: 'eclesiastico',
  Is: 'isaias',
  Jr: 'jeremias',
  Lm: 'lamentaciones',
  Ba: 'baruc',
  Ez: 'ezequiel',
  Dn: 'daniel',
  Os: 'oseas',
  Jl: 'joel',
  Am: 'amos',
  Ab: 'abdias',
  Jon: 'jonas',
  Mi: 'miqueas',
  Na: 'nahum',
  Ha: 'habacuc',
  So: 'sofonias',
  Ag: 'ageo',
  Za: 'zacarias',
  Ml: 'malaquias',
  Mt: 'evangelio segun san mateo',
  Mc: 'evangelio segun san marcos',
  Lc: 'evangelio segun san lucas',
  Jn: 'evangelio segun san juan',
  Hch: 'hechos de los apostoles',
  Rm: 'carta a los romanos',
  '1Co': 'primera carta a los corintios',
  '2Co': 'segunda carta a los corintios',
  Ga: 'carta a los galatas',
  Ef: 'carta a los efesios',
  Flp: 'carta a los filipenses',
  Col: 'carta a los colosenses',
  '1Ts': 'primera carta a los tesalonicenses',
  '2Ts': 'segunda carta a los tesalonicenses',
  '1Tm': 'primera carta a timoteo',
  '2Tm': 'segunda carta a timoteo',
  Tt: 'carta a tito',
  Flm: 'carta a filemon',
  Hb: 'carta a los hebreos',
  St: 'carta de santiago',
  '1P': 'primera carta de san pedro',
  '2P': 'segunda carta de san pedro',
  '1Jn': 'primera carta de san juan',
  '2Jn': 'segunda carta de san juan',
  '3Jn': 'tercera carta de san juan',
  Judas: 'carta de san judas',
  Ap: 'apocalipsis',
};

const CITE_RE = /^([1-3]?[A-Za-zÁÉÍÓÚáéíóúÑñ]+)\s+(.+)$/u;
/** Verse-part letters. The pack stores whole verses; `2cde` still names verse 2. */
const PART = 'a-eA-E';
const CROSS_RE = new RegExp(
  `^(\\d+)[${PART}]*\\s*[\\u2012\\u2013\\u2014\\u2212-]\\s*(\\d+)\\s*,\\s*(\\d+)[${PART}]*$`,
);
const RANGE_RE = new RegExp(
  `^(\\d+)[${PART}]*\\s*[\\u2012\\u2013\\u2014\\u2212-]\\s*(\\d+)[${PART}]*$`,
);
const SINGLE_RE = new RegExp(`^(\\d+)[${PART}]*$`);

/** Single-chapter books stored as chapter 0. A dotted list is verses, not chapters. */
const SINGLE_CHAPTER_CODES = new Set(['Flm', 'Judas', '2Jn', '3Jn', 'Ab']);

/**
 * Greek Esther additions in this pack (`ester suplementos griegos`).
 * A→1, B→3, C→4, D→5, E→8, F→10. Chapter C is Esther's prayer.
 */
const ESTHER_GREEK_CHAPTER: Record<string, number> = {
  A: 1,
  B: 3,
  C: 4,
  D: 5,
  E: 8,
  F: 10,
};

const DANIEL_GREEK_SLUG = 'daniel suplementos griegos';
const ESTHER_GREEK_SLUG = 'ester suplementos griegos';

function verseSpan(chapter: number, start: number, end: number): PassageSpan {
  return { chapter, start, end, chapterEnd: null, verseEnd: null };
}

function wholeChapter(chapter: number): PassageSpan {
  return {
    chapter,
    start: null,
    end: null,
    chapterEnd: null,
    verseEnd: null,
  };
}

/** First verse of the first span. Whole-chapter cites start at verse 1. */
export function parseLectionaryCite(
  raw: string | null | undefined,
): ParsedCite | null {
  const passage = parseLectionaryPassage(raw);
  if (!passage) return null;
  const first = passage.spans[0];
  return {
    code: passage.code,
    chapter: String(first.chapter),
    verse: first.start ?? 1,
    display: passage.display,
  };
}

/**
 * Ranges and jumps. `Ap 3,1-6.14-22` is verses 1–6 and 14–22 of chapter 3.
 * A semicolon starts another chapter of the same book (`Ap 1,1-4;2,1-5`).
 * An en dash runs across chapters (`Mt 9,35–10,1`). A plus joins verses
 * (`Sal 118,1+8-9`). A letter (`12a`, `4cd`) stays on that whole verse.
 * `Flm 7-20` is verses of the single chapter. `Sal 15` is the whole psalm.
 * `Est C:12` is Greek Esther addition C. `Sal 119,127-28` is 127–128.
 */
export function parseLectionaryPassage(
  raw: string | null | undefined,
): ParsedPassage | null {
  const display = (raw || '').trim();
  if (!display) return null;
  const match = loosenBibleCiteLabel(display).match(CITE_RE);
  if (!match) return null;
  const code = match[1];
  const spans: PassageSpan[] = [];
  let slug: string | undefined;
  for (const segment of match[2].split(';')) {
    const part = parseSegment(segment, code);
    if (!part) return null;
    if (part.slug) slug = part.slug;
    spans.push(...part.spans);
  }
  if (!spans.length) return null;
  return slug ? { code, display, spans, slug } : { code, display, spans };
}

function parseSegment(
  segment: string,
  code: string,
): { spans: PassageSpan[]; slug?: string } | null {
  let text = segment.trim();
  if (!text) return null;
  let slug: string | undefined;
  if (code === 'Est') {
    const letter = text.match(/^([A-Fa-f])\s*[:.,]\s*(.*)$/);
    if (letter) {
      const chapter = ESTHER_GREEK_CHAPTER[letter[1].toUpperCase()];
      if (!chapter) return null;
      slug = ESTHER_GREEK_SLUG;
      text = letter[2] ? `${chapter},${letter[2]}` : String(chapter);
    }
  }
  const single = SINGLE_CHAPTER_CODES.has(code);
  if (!text.includes(',') && text.includes(':')) {
    text = text.replace(':', ',');
  }
  // `Jr 2-3. 31` is a chapter list, not verses of chapter 1.
  // Single-chapter books (`Flm 9-10.12-17`) use the same dots as verse jumps.
  if (!single && !text.includes(',') && /\d\s*-\s*\d+\s*\.\s*\d/.test(text)) {
    return null;
  }
  // Period standing in for the chapter/verse comma (`Jn 3.16`, `Mt. 5.13-14`).
  // A dot that follows a comma stays a verse jump (`1-6.14-22`).
  // `Judas 17.20-25` is verses of the single chapter, not chapter 17.
  if (!single && !text.includes(',') && /^\d+\s*\.\s*\d/.test(text)) {
    text = text.replace(/^(\d+)\s*\.\s*/, '$1,');
  }
  if (/^\d+$/.test(text)) {
    const n = Number(text);
    // `Flm 1` and `Ab 1` name the only chapter. A later bare number
    // (`Judas 17` is not this form; the lectionary writes `17.20-25`)
    // is one verse of that chapter.
    if (single && n === 1) return { spans: [wholeChapter(1)], slug };
    if (single) return n >= 1 ? { spans: [verseSpan(1, n, n)], slug } : null;
    return n >= 1 ? { spans: [wholeChapter(n)], slug } : null;
  }
  const comma = text.indexOf(',');
  if (comma === -1) {
    const spans = parseVerseSpec(text, 1);
    return spans ? { spans, slug } : null;
  }
  const chapter = Number(text.slice(0, comma).trim());
  if (!Number.isInteger(chapter) || chapter < 1) return null;
  const spec = text.slice(comma + 1).trim();
  if (!spec) return null;
  const spans = parseVerseSpec(spec, chapter);
  return spans ? { spans, slug } : null;
}

function parseVerseSpec(spec: string, chapter: number): PassageSpan[] | null {
  const bits = spec
    .split('.')
    .map((bit) => bit.trim())
    .filter(Boolean);
  if (!bits.length) return null;
  let current = chapter;
  const spans: PassageSpan[] = [];
  for (const bit of bits) {
    const parsed = parseBit(bit, current);
    if (!parsed) return null;
    spans.push(...parsed);
    const last = parsed[parsed.length - 1];
    current = last.chapterEnd ?? last.chapter;
  }
  return spans;
}

function parseBit(bit: string, chapter: number): PassageSpan[] | null {
  const text = bit.trim();
  if (!text) return null;
  if (text.includes(',')) {
    const cross = text.match(CROSS_RE);
    if (!cross) return null;
    const start = Number(cross[1]);
    const chapterEnd = Number(cross[2]);
    const verseEnd = Number(cross[3]);
    if (chapterEnd < chapter) return null;
    if (chapterEnd === chapter && verseEnd < start) return null;
    return [
      {
        chapter,
        start,
        end: null,
        chapterEnd,
        verseEnd,
      },
    ];
  }
  if (text.includes('+')) {
    const spans: PassageSpan[] = [];
    for (const piece of text.split('+')) {
      const span = parseSimple(piece.trim(), chapter);
      if (!span) return null;
      spans.push(span);
    }
    return spans.length ? spans : null;
  }
  const span = parseSimple(text, chapter);
  return span ? [span] : null;
}

function parseSimple(text: string, chapter: number): PassageSpan | null {
  if (!text) return null;
  const range = text.match(RANGE_RE);
  if (range) {
    const start = Number(range[1]);
    let end = Number(range[2]);
    if (end < start) {
      const expanded = expandShortRangeEnd(start, end);
      if (expanded == null) return null;
      end = expanded;
    }
    return verseSpan(chapter, start, end);
  }
  const single = text.match(SINGLE_RE);
  if (!single) return null;
  const verse = Number(single[1]);
  return verseSpan(chapter, verse, verse);
}

/** `127-28` is 127–128. A longer tail is not an abbreviation. */
function expandShortRangeEnd(start: number, end: number): number | null {
  const tail = String(end);
  const head = String(start);
  if (tail.length >= head.length) return null;
  const merged = Number(head.slice(0, head.length - tail.length) + tail);
  if (!Number.isInteger(merged) || merged < start) return null;
  if (merged - start > 30) return null;
  return merged;
}

/**
 * Where this pack stores a cited verse.
 * Daniel 13–14 and Greek Daniel 3,24-90 live in the supplements.
 * Greek 3,91-97 is the Hebrew continuation stored as Daniel 3,24-30.
 * Whole-chapter `Dn 3` stays on Hebrew Daniel 3,1-33.
 */
export function storedBibleAddress(
  passage: ParsedPassage,
  chapter: number,
  verse: number | null,
): { slug: string; chapter: number; verse: number | null } {
  const primary = passage.slug || bookSlugForCode(passage.code) || '';
  if (passage.slug) return { slug: passage.slug, chapter, verse };
  if (passage.code === 'Dn' && (chapter === 13 || chapter === 14)) {
    return { slug: DANIEL_GREEK_SLUG, chapter, verse };
  }
  if (
    passage.code === 'Dn' &&
    chapter === 3 &&
    verse != null &&
    passageUsesGreekDaniel3(passage)
  ) {
    if (verse >= 24 && verse <= 90) {
      return { slug: DANIEL_GREEK_SLUG, chapter: 3, verse };
    }
    if (verse >= 91 && verse <= 97) {
      return { slug: 'daniel', chapter: 3, verse: verse - 67 };
    }
  }
  return { slug: primary, chapter, verse };
}

/** True when a Daniel 3 cite names a verse that only exists in Greek numbering. */
export function passageUsesGreekDaniel3(passage: ParsedPassage): boolean {
  if (passage.code !== 'Dn') return false;
  for (const span of passage.spans) {
    if (span.chapter !== 3 || span.start == null) continue;
    const last =
      span.chapterEnd != null
        ? (span.verseEnd ?? span.start)
        : (span.end ?? span.start);
    for (let verse = span.start; verse <= last; verse++) {
      if (verse >= 34) return true;
    }
  }
  return false;
}

export function bookSlugForCode(code: string): string | null {
  if (!code) return null;
  if (LECT_BOOK_SLUG[code]) return LECT_BOOK_SLUG[code];
  const fold = code.normalize('NFD').replace(/\p{M}/gu, '');
  return LECT_BOOK_SLUG[fold] || null;
}

function stripVersePrefix(plain: string, verse: number | null): string {
  if (verse == null || !Number.isInteger(verse) || verse < 1) return plain;
  return plain.replace(new RegExp(`^${verse}[.)]?\\s+`), '').trim();
}

function plainVerseText(
  raw: string,
  cited: number,
  stored: number | null,
): string {
  const plain = String(raw || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
  // Only the verse number the unit carries: the cited number, or the
  // stored one when Greek Dn 3,91-97 is the Hebrew text (`24 El rey…`).
  // A leading figure that is part of the verse (`435 camellos`) stays.
  let text = stripVersePrefix(plain, cited);
  if (text === plain && stored != null && stored !== cited) {
    text = stripVersePrefix(plain, stored);
  }
  return text || plain;
}

interface IndexedVerse {
  index: number;
  chapter: number;
  verse: number;
  contenido: string;
}

/**
 * Verses named by the citation, in that order, from the offline bible units.
 * A jump does not pull in the verses that sit between the spans.
 * A cited verse that the pack does not contain is left out.
 * Single-chapter books stored as chapter 0 (Filemón, Judas, 2 Jn) match a
 * citation that names chapter 1.
 */
/** Books this citation can land in. Hebrew and its Greek supplement both count. */
function slugsForPassage(passage: ParsedPassage): Set<string> {
  const slugs = new Set<string>();
  const primary = bookSlugForCode(passage.code);
  if (primary) slugs.add(primary);
  if (passage.slug) slugs.add(passage.slug);
  if (passage.code === 'Dn') {
    slugs.add('daniel');
    slugs.add(DANIEL_GREEK_SLUG);
  }
  if (passage.code === 'Est') {
    slugs.add('ester');
    slugs.add(ESTHER_GREEK_SLUG);
  }
  return slugs;
}

export function collectCitedVerses(
  units: readonly BibleUnitLike[] | null | undefined,
  passage: ParsedPassage,
): CitedVerse[] {
  const slugs = slugsForPassage(passage);
  const slug = passage.slug || bookSlugForCode(passage.code);
  if (!slug || !units?.length || !slugs.size) return [];
  const byKey = new Map<string, IndexedVerse>();
  const byBookChapter = new Map<string, IndexedVerse[]>();
  for (let i = 0; i < units.length; i++) {
    const unit = units[i];
    const biblia = unit?.biblia;
    const libro = biblia?.libro || '';
    if (!biblia || !slugs.has(libro)) continue;
    const chapter = Number(biblia.capitulo);
    const verse = Number(biblia.versiculo);
    if (!Number.isInteger(chapter) || !Number.isInteger(verse)) continue;
    const index = typeof unit.index_array === 'number' ? unit.index_array : i;
    const row: IndexedVerse = {
      index,
      chapter,
      verse,
      contenido: (unit as { contenido?: string }).contenido || '',
    };
    const key = `${libro}:${chapter}:${verse}`;
    if (!byKey.has(key)) byKey.set(key, row);
    const chapterKey = `${libro}:${chapter}`;
    const list = byBookChapter.get(chapterKey);
    if (list) list.push(row);
    else byBookChapter.set(chapterKey, [row]);
  }
  for (const list of byBookChapter.values()) {
    list.sort((a, b) => a.verse - b.verse || a.index - b.index);
  }
  const chaptersOf = (libro: string): Set<number> => {
    const present = new Set<number>();
    const prefix = `${libro}:`;
    for (const key of byBookChapter.keys()) {
      if (!key.startsWith(prefix)) continue;
      const chapter = Number(key.slice(prefix.length));
      if (Number.isInteger(chapter)) present.add(chapter);
    }
    return present;
  };
  const storedChapterOf = (libro: string, chapter: number): number => {
    const present = chaptersOf(libro);
    if (present.has(chapter)) return chapter;
    if (chapter === 1 && present.size === 1 && present.has(0)) return 0;
    return chapter;
  };
  const findRow = (
    citedChapter: number,
    citedVerse: number,
  ): IndexedVerse | undefined => {
    const stored = storedBibleAddress(passage, citedChapter, citedVerse);
    const chapter = storedChapterOf(stored.slug, stored.chapter);
    const verse = stored.verse ?? citedVerse;
    const hit = byKey.get(`${stored.slug}:${chapter}:${verse}`);
    if (hit) return hit;
    // The stamp keeps the stored book and writes the cited number
    // (`Dn 3,91` stays on `daniel` but the unit says verse 91).
    const citedChapterKey = storedChapterOf(stored.slug, citedChapter);
    return byKey.get(`${stored.slug}:${citedChapterKey}:${citedVerse}`);
  };
  const seen = new Set<string>();
  const out: CitedVerse[] = [];
  let spanOrdinal = 0;
  /**
   * `citedChapter` / `citedVerse` are the address the label named.
   * Prefer them over unit metadata so Lectura rápida never paints another
   * number when `biblia.versiculo` is stale or wrong.
   */
  const push = (
    row: IndexedVerse,
    breakBefore: boolean,
    citedChapter?: number,
    citedVerse?: number,
  ): void => {
    const chapter = citedChapter ?? row.chapter;
    const verse = citedVerse ?? row.verse;
    const key = `${chapter}:${verse}`;
    if (seen.has(key)) return;
    seen.add(key);
    const stored = storedBibleAddress(passage, chapter, verse);
    out.push({
      index: row.index,
      chapter,
      verse,
      text: plainVerseText(row.contenido, verse, stored.verse),
      spanBreakBefore: breakBefore,
    });
  };
  for (const span of passage.spans) {
    const breakBefore = spanOrdinal > 0;
    let added = 0;
    const pushSpan = (
      row: IndexedVerse,
      citedChapter?: number,
      citedVerse?: number,
    ): void => {
      const before = out.length;
      push(row, breakBefore && added === 0, citedChapter, citedVerse);
      if (out.length > before) added += 1;
    };
    const storedHead = storedBibleAddress(passage, span.chapter, span.start);
    const chapter = storedChapterOf(storedHead.slug, storedHead.chapter);
    if (span.start == null) {
      for (const row of byBookChapter.get(`${storedHead.slug}:${chapter}`) || []) {
        pushSpan(row, span.chapter, row.verse);
      }
    } else if (span.chapterEnd != null && span.verseEnd != null) {
      const endStored = storedBibleAddress(
        passage,
        span.chapterEnd,
        span.verseEnd,
      );
      const endChapter = storedChapterOf(endStored.slug, endStored.chapter);
      if (storedHead.slug === endStored.slug) {
        const chapters = [...chaptersOf(storedHead.slug)]
          .filter((ch) => ch >= chapter && ch <= endChapter)
          .sort((a, b) => a - b);
        for (const ch of chapters) {
          for (const row of byBookChapter.get(`${storedHead.slug}:${ch}`) || []) {
            if (ch === chapter && row.verse < (storedHead.verse ?? span.start)) {
              continue;
            }
            if (ch === endChapter && row.verse > (endStored.verse ?? span.verseEnd)) {
              continue;
            }
            pushSpan(row, ch, row.verse);
          }
        }
      }
    } else {
      const end = span.end ?? span.start;
      for (let verse = span.start; verse <= end; verse++) {
        const row = findRow(span.chapter, verse);
        // Verse number is the one the label cites, not a stale biblia.versiculo.
        // Single-chapter books keep the stored chapter (Filemón stays 0).
        if (row) {
          const stored = storedBibleAddress(passage, span.chapter, verse);
          const chapter = storedChapterOf(stored.slug, stored.chapter);
          pushSpan(row, chapter, verse);
        }
      }
    }
    if (added > 0) spanOrdinal += 1;
  }
  return out;
}

/** Spoken text of the cited verses only. Skipped verses are not included. */
export function passageSpeechText(
  verses: readonly { text: string }[] | null | undefined,
): string {
  const parts: string[] = [];
  for (const verse of verses || []) {
    const prep = prepareSpeechText(verse.text);
    if (!prep.skip && prep.text) parts.push(prep.text);
  }
  return parts.join(' ');
}

export interface BibleUnitLike {
  biblia?: {
    libro?: string;
    capitulo?: string;
    versiculo?: number;
  };
  index_array?: number;
}

const BIBLE_PACK_LOCALES = ['es', 'en', 'ar', 'hi', 'zh'] as const;

/**
 * Packed bible id for a content locale. English and the other siblings
 * share the Spanish unit index; they do not carry their own `biblia` marks.
 */
export function biblePackIdForLocale(
  locale: string | null | undefined,
): string {
  const code = (locale || 'es')
    .toString()
    .trim()
    .toLowerCase()
    .split(/[-_]/)[0];
  const loc = (BIBLE_PACK_LOCALES as readonly string[]).includes(code)
    ? code
    : 'es';
  return `bible-pueblo-de-dios-${loc}`;
}

/**
 * Vatican.va English book tokens → the lectionary code the cite-map uses.
 * Lectionary codes themselves (`Mt`, `Gn`, `1Jn`) are recognized separately.
 */
const ENGLISH_BOOK_ALIAS: Record<string, string> = {
  gen: 'Gn',
  genesis: 'Gn',
  exod: 'Ex',
  exodus: 'Ex',
  lev: 'Lv',
  leviticus: 'Lv',
  num: 'Nm',
  numbers: 'Nm',
  deut: 'Dt',
  deuteronomy: 'Dt',
  josh: 'Jos',
  joshua: 'Jos',
  judg: 'Jue',
  judges: 'Jue',
  ruth: 'Rt',
  '1sam': '1S',
  '1samuel': '1S',
  '2sam': '2S',
  '2samuel': '2S',
  '1kgs': '1R',
  '1kings': '1R',
  '2kgs': '2R',
  '2kings': '2R',
  '1chr': '1Cro',
  '1chronicles': '1Cro',
  '2chr': '2Cro',
  '2chronicles': '2Cro',
  ezra: 'Esd',
  neh: 'Ne',
  nehemiah: 'Ne',
  tob: 'Tb',
  tobit: 'Tb',
  judith: 'Jdt',
  esth: 'Est',
  esther: 'Est',
  '1macc': '1M',
  '1maccabees': '1M',
  '2macc': '2M',
  '2maccabees': '2M',
  ps: 'Sal',
  psalm: 'Sal',
  psalms: 'Sal',
  prov: 'Pr',
  proverbs: 'Pr',
  eccl: 'Qo',
  qoh: 'Qo',
  song: 'Ct',
  cant: 'Ct',
  wis: 'Sb',
  wisdom: 'Sb',
  sir: 'Si',
  sirach: 'Si',
  isa: 'Is',
  isaiah: 'Is',
  jer: 'Jr',
  jeremiah: 'Jr',
  lam: 'Lm',
  lamentations: 'Lm',
  bar: 'Ba',
  baruch: 'Ba',
  ezek: 'Ez',
  ezekiel: 'Ez',
  dan: 'Dn',
  daniel: 'Dn',
  hos: 'Os',
  hosea: 'Os',
  joel: 'Jl',
  amos: 'Am',
  obad: 'Ab',
  obadiah: 'Ab',
  jonah: 'Jon',
  mic: 'Mi',
  micah: 'Mi',
  nah: 'Na',
  nahum: 'Na',
  hab: 'Ha',
  habakkuk: 'Ha',
  zeph: 'So',
  zephaniah: 'So',
  hag: 'Ag',
  haggai: 'Ag',
  zech: 'Za',
  zechariah: 'Za',
  mal: 'Ml',
  malachi: 'Ml',
  matt: 'Mt',
  matthew: 'Mt',
  mk: 'Mc',
  mark: 'Mc',
  lk: 'Lc',
  luke: 'Lc',
  john: 'Jn',
  acts: 'Hch',
  rom: 'Rm',
  romans: 'Rm',
  '1cor': '1Co',
  '1corinthians': '1Co',
  '2cor': '2Co',
  '2corinthians': '2Co',
  gal: 'Ga',
  galatians: 'Ga',
  eph: 'Ef',
  ephesians: 'Ef',
  phil: 'Flp',
  philippians: 'Flp',
  colossians: 'Col',
  '1thess': '1Ts',
  '1thessalonians': '1Ts',
  '2thess': '2Ts',
  '2thessalonians': '2Ts',
  '1tim': '1Tm',
  '1timothy': '1Tm',
  '2tim': '2Tm',
  '2timothy': '2Tm',
  tit: 'Tt',
  titus: 'Tt',
  phlm: 'Flm',
  philem: 'Flm',
  heb: 'Hb',
  hebrews: 'Hb',
  jas: 'St',
  james: 'St',
  '1pet': '1P',
  '1peter': '1P',
  '2pet': '2P',
  '2peter': '2P',
  '1john': '1Jn',
  '2john': '2Jn',
  '3john': '3Jn',
  jude: 'Judas',
  rev: 'Ap',
  revelation: 'Ap',
};

function aliasBook(token: string): string | null {
  const key = token
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/\./g, '')
    .toLowerCase();
  if (ENGLISH_BOOK_ALIAS[key]) return ENGLISH_BOOK_ALIAS[key];
  for (const code of Object.keys(LECT_BOOK_SLUG)) {
    if (code.toLowerCase() === key) return code;
  }
  return null;
}

/**
 * Drop a leading OLM optional mark (`opt:`, `opt.:`, `optional:`) and
 * cf./cfr./ver so the lectionary parser sees the book code. The packed
 * harvest may keep the mark; the reading door does not. A trailing
 * semicolon on a marked cite is dropped with the mark.
 */
const OPTIONAL_MARK = /^(?:optional:|opt\.?:)\s*/i;

export function stripLectionaryCiteLead(raw: string): string {
  let text = (raw || '').trim();
  const marked = OPTIONAL_MARK.test(text);
  text = text.replace(OPTIONAL_MARK, '');
  text = text.replace(/^(?:cfr\.?|cf\.?|ver)\s+/i, '');
  if (marked) text = text.replace(/;+\s*$/, '');
  return text.trim();
}

function stripCiteLead(raw: string): string {
  return stripLectionaryCiteLead(raw);
}

/**
 * Fold irregular spacing and a period or comma glued to the book token
 * (`Jn , 22`, `Ml ,1, 11`, `Jn. 22`, `Lc. 2, 22-39`) into the form the
 * lectionary parser already accepts. The corpus string is not rewritten;
 * only this parse copy changes. A dot or comma is moved only when the
 * token is a known book, so `S.Th. 1` and `q. 2` stay put.
 */
function loosenBibleCiteLabel(raw: string): string {
  let text = raw
    .replace(/[\u00A0\u2000-\u200B\u202F\u205F]/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\s+,/g, ',')
    .trim();
  text = text.replace(
    /(^|[;\s])((?:[1-3]\s*)?[A-Za-zÁÉÍÓÚáéíóúÑñ]{1,16})[.,](?=\s*\d)/gu,
    (full, lead: string, token: string) => {
      const glued = token.replace(/\s+/g, '');
      if (!aliasBook(glued)) return full;
      return `${lead}${token} `;
    },
  );
  return text.replace(/[ \t]+/g, ' ').trim();
}

/** `5:12` and `2:20, 4:14-16` become the comma / semicolon form the parser knows. */
function normalizeVerseBody(body: string): string | null {
  let text = body.trim();
  if (!text) return null;
  text = text.replace(/,\s*(?=\d+\s*:)/g, ';');
  text = text.replace(/(\d)\s*:\s*(?=\d)/g, '$1,');
  text = text.replace(/\s+/g, '');
  if (!/^\d/.test(text)) return null;
  if (/[f-zF-ZÁÉÍÓÚáéíóúÑñ]/.test(text)) return null;
  return text;
}

function lectionaryFastLabel(raw: string): string {
  return stripCiteLead(raw).replace(
    /^([1-3])\s+([A-Za-zÁÉÍÓÚáéíóúÑñ]+)/u,
    '$1$2',
  );
}

interface BookChunk {
  code: string;
  spec: string;
}

function chunkOf(part: string, current: string | null): BookChunk | null {
  const glued = stripCiteLead(loosenBibleCiteLabel(part)).replace(
    /^([1-3])\s+/u,
    '$1',
  );
  const match = glued.match(/^([1-3]?[A-Za-z]+)\s+(.+)$/);
  let code = current;
  let body = glued;
  if (match) {
    const aliased = aliasBook(match[1]);
    if (aliased) {
      code = aliased;
      body = match[2];
    } else if (!current) {
      return null;
    }
  }
  if (!code) return null;
  const spec = normalizeVerseBody(body);
  if (!spec) return null;
  return { code, spec };
}

/**
 * One or more bible passages named by a footnote label.
 * Spanish lectionary form (`Mt 5,12`, `Ap 3,1-6.14-22`) stays as it is.
 * English Vatican form (`Mt 5:12`, `Gen 17:1`, `2 Tim 1:5`) uses the same
 * books. A space before a comma (`Jn , 22`, `Ml ,1, 11`) and a period
 * after the book or in place of the chapter comma (`Jn. 22`, `Lc. 2, 22-39`)
 * parse to the same spans. `display` stays the source label. A label with
 * no book (`12:1`) is not a citation.
 * Returns null when any piece is not a bible cite, so a patristic note
 * does not become a link.
 */
export function parseBibleCites(
  raw: string | null | undefined,
): ParsedPassage[] | null {
  const display = (raw || '').trim();
  if (!display) return null;
  const direct = parseLectionaryPassage(lectionaryFastLabel(display));
  if (direct && bookSlugForCode(direct.code)) return [direct];

  const parts = display
    .split(';')
    .map((part) => part.trim())
    .filter(Boolean);
  if (!parts.length) return null;
  const groups: { code: string; specs: string[] }[] = [];
  let current: string | null = null;
  for (const part of parts) {
    const chunk = chunkOf(part, current);
    if (!chunk) return null;
    current = chunk.code;
    const last = groups[groups.length - 1];
    if (last && last.code === chunk.code) last.specs.push(chunk.spec);
    else groups.push({ code: chunk.code, specs: [chunk.spec] });
  }
  const passages: ParsedPassage[] = [];
  for (const group of groups) {
    const parsed = parseLectionaryPassage(
      `${group.code} ${group.specs.join(';')}`,
    );
    if (!parsed || !bookSlugForCode(parsed.code)) return null;
    passages.push(parsed);
  }
  return passages.length ? passages : null;
}

/** A bible citation found inside a paragraph. `label` is the source slice. */
export interface BibleCiteSpan {
  start: number;
  end: number;
  label: string;
}

const CITE_SEPARATOR = /[,.;:+\u2012\u2013\u2014\u2212-]/;

/**
 * `Jr 2-3. 31` lists chapters. A verse jump stays glued (`1-6.14-22`).
 * The space after the dot is what separates the two.
 */
const CHAPTER_LIST = /\d+\s*[\u2012\u2013\u2014\u2212-]\s*\d+\s*\.\s+\d/;

let bookScan: RegExp | null = null;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Book tokens the lectionary parser already accepts, longest first.
 * A numbered book keeps the space the corpus uses (`1 P`, `1 Cor`).
 */
function bookScanPattern(): RegExp {
  if (bookScan) return bookScan;
  const forms = new Set<string>();
  for (const code of Object.keys(LECT_BOOK_SLUG)) forms.add(code);
  for (const key of Object.keys(ENGLISH_BOOK_ALIAS)) {
    const titled = key.replace(/[a-z]+/gi, (word) => {
      const lower = word.toLowerCase();
      return lower[0].toUpperCase() + lower.slice(1);
    });
    forms.add(titled);
  }
  const alts = [
    ...new Set(
      [...forms].map((form) => {
        const numbered = form.match(/^([1-3])\s*(.+)$/);
        if (numbered) {
          return `${numbered[1]}\\s*${escapeRegExp(numbered[2])}`;
        }
        return escapeRegExp(form);
      }),
    ),
  ].sort((a, b) => b.length - a.length);
  bookScan = new RegExp(
    `(?<![\\p{L}\\p{N}])(?:${alts.join('|')})(?![\\p{L}])`,
    'gu',
  );
  return bookScan;
}

function isChapterListPiece(piece: string): boolean {
  if (piece.includes(',')) return false;
  return CHAPTER_LIST.test(piece);
}

/** `Jr 2-3. 31` is a chapter list. A verse jump keeps its comma (`25-27. 44`). */
function chapterListAt(text: string, bookEnd: number): boolean {
  return isChapterListPiece(text.slice(bookEnd, bookEnd + 40).split(';')[0]);
}

/** A later chapter list in the same note. Linking a prefix would mis-cite it. */
function chapterListAhead(text: string, bookEnd: number): boolean {
  return text
    .slice(bookEnd, bookEnd + 280)
    .split(';')
    .some((piece) => isChapterListPiece(piece));
}

/**
 * A lone `1`/`2`/`3` before another word is the number of the next book
 * (`1 Petr`), not a chapter of the previous one.
 */
function cutsNumberedBook(text: string, end: number): boolean {
  if (!/(?:^|[\s;,])[1-3]$/.test(text.slice(0, end))) return false;
  return /^\s+[A-Za-zÁÉÍÓÚáéíóúÑñ]/.test(text.slice(end));
}

/** End of a note the verse parser rejects, so a prefix is not linked either. */
function endOfUnresolvedRun(text: string, from: number): number {
  const re = bookScanPattern();
  const saved = re.lastIndex;
  let i = from;
  while (i < text.length) {
    const ch = text[i];
    if (
      /[\s\d,.;:+\u2012\u2013\u2014\u2212-]/.test(ch) ||
      /[a-eA-E]/.test(ch)
    ) {
      i += 1;
      continue;
    }
    re.lastIndex = i;
    const book = re.exec(text);
    if (book && book.index === i) {
      i = book.index + book[0].length;
      continue;
    }
    const lead = text.slice(i).match(/^(?:cf|cfr|ver)\.?\s+/iu);
    if (lead) {
      i += lead[0].length;
      continue;
    }
    break;
  }
  re.lastIndex = saved;
  return Math.max(i, from + 1);
}

function withCiteLead(text: string, bookAt: number): number {
  const from = Math.max(0, bookAt - 20);
  const window = text.slice(from, bookAt);
  const lead = window.match(/(?:cf|cfr|ver)\.?\s*$/iu);
  if (!lead || lead.index == null) return bookAt;
  const abs = from + lead.index;
  const prev = abs > 0 ? text[abs - 1] : '';
  if (prev && /[\p{L}\p{N}]/u.test(prev)) return bookAt;
  return abs;
}

/** `2 Tm` was split: the `2` is a book number, not a chapter. */
function bookNumberSuffix(between: string): boolean {
  const word = between.trim().match(/^([A-Za-zÁÉÍÓÚáéíóúÑñ]{1,16})$/);
  if (!word) return false;
  const re = bookScanPattern();
  const saved = re.lastIndex;
  for (const n of ['1', '2', '3']) {
    const probe = `${n} ${word[1]}`;
    re.lastIndex = 0;
    const hit = re.exec(probe);
    if (hit && hit.index === 0 && hit[0] === probe) {
      re.lastIndex = saved;
      return true;
    }
  }
  re.lastIndex = saved;
  return false;
}

/**
 * Longest slice from `start` that `parseBibleCites` accepts.
 * A later number joins only through a cite separator, so `Mt 5, 1 2`
 * stays verse 1 and does not become verse 12.
 */
function longestBibleLabel(
  text: string,
  start: number,
  bookEnd: number,
): { end: number; label: string } | null {
  const tail = text.slice(bookEnd, Math.min(text.length, bookEnd + 280));
  if (!/^[\s.,]*\d/.test(tail)) return null;
  const ends: number[] = [];
  const re = /\d+[a-eA-E]*/g;
  let prev = 0;
  let match: RegExpExecArray | null;
  while ((match = re.exec(tail))) {
    if (ends.length) {
      const between = tail.slice(prev, match.index);
      if (!CITE_SEPARATOR.test(between) && !bookNumberSuffix(between)) break;
    }
    ends.push(bookEnd + match.index + match[0].length);
    prev = match.index + match[0].length;
  }
  for (let i = ends.length - 1; i >= 0; i--) {
    const end = ends[i];
    if (cutsNumberedBook(text, end)) continue;
    const label = text.slice(start, end);
    if (parseBibleCites(label)) return { end, label };
  }
  return null;
}

/**
 * Bible citations inside a paragraph, in order, without overlap.
 * The corpus string is not rewritten. `label` is the slice the reader
 * sees; `parseBibleCites(label)` is the normalized address.
 * A chapter list (`Jr 2-3. 31`) is not a span.
 */
export function findBibleCiteSpans(
  text: string | null | undefined,
): BibleCiteSpan[] {
  const raw = text || '';
  if (!raw) return [];
  const re = bookScanPattern();
  re.lastIndex = 0;
  const spans: BibleCiteSpan[] = [];
  let match: RegExpExecArray | null;
  while ((match = re.exec(raw))) {
    const bookAt = match.index;
    const bookEnd = bookAt + match[0].length;
    const previous = spans[spans.length - 1];
    if (previous && bookAt < previous.end) {
      re.lastIndex = previous.end;
      continue;
    }
    if (chapterListAt(raw, bookEnd) || chapterListAhead(raw, bookEnd)) {
      re.lastIndex = endOfUnresolvedRun(raw, bookAt);
      continue;
    }
    const start = withCiteLead(raw, bookAt);
    const found = longestBibleLabel(raw, start, bookEnd);
    if (!found) {
      re.lastIndex = bookAt + 1;
      continue;
    }
    spans.push({ start, end: found.end, label: found.label });
    re.lastIndex = found.end;
  }
  return spans;
}

/** Collapse spaces so a footnote and the paragraph slice compare equal. */
export function foldCiteLabel(value: string | null | undefined): string {
  return String(value ?? '')
    .replace(/[\u00A0\u2000-\u200B\u202F\u205F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/**
 * The footnote chip repeats a bible cite that the paragraph already
 * shows as a link. A note that is not a bible cite stays a chip.
 */
function citeKey(value: string): string {
  return foldCiteLabel(value)
    .replace(/[;]+$/g, '')
    .replace(/^(?:cf|cfr|ver)\.?\s+/, '')
    .trim();
}

/** `Hb 3` is the same note as `Hb 3-4`, and not the same as `Hb 31`. */
function citeKeyCovers(labelKey: string, descKey: string): boolean {
  if (labelKey === descKey) return true;
  if (!descKey || !labelKey.startsWith(descKey)) return false;
  const next = labelKey[descKey.length];
  return next === ',' || next === '.' || next === '-' || next === ' ';
}

export function bibleFootnoteRepeatsInline(
  descripcion: string | null | undefined,
  inlineLabels: readonly string[],
): boolean {
  const folded = citeKey(descripcion || '');
  if (!folded || !inlineLabels.length) return false;
  if (!parseBibleCites(descripcion)) return false;
  return inlineLabels.some((label) => {
    if (citeKeyCovers(citeKey(label), folded)) return true;
    return label.split(';').some((part) => citeKeyCovers(citeKey(part), folded));
  });
}

export function findBibleUnitIndex(
  units: BibleUnitLike[] | null | undefined,
  cite: ParsedCite,
): number | null {
  const passage = parseLectionaryPassage(cite.display);
  if (passage) {
    const cited = collectCitedVerses(units, passage);
    if (cited.length) return cited[0].index;
  }
  const slug = bookSlugForCode(cite.code);
  if (!slug || !units?.length) return null;
  const ch = String(cite.chapter);
  for (let i = 0; i < units.length; i++) {
    const b = units[i]?.biblia;
    if (!b) continue;
    if ((b.libro || '') !== slug) continue;
    if (String(b.capitulo) !== ch) continue;
    if (Number(b.versiculo) === cite.verse) {
      const idx = units[i].index_array;
      return typeof idx === 'number' ? idx : i;
    }
  }
  // Fallback: first verse of that chapter.
  for (let i = 0; i < units.length; i++) {
    const b = units[i]?.biblia;
    if ((b?.libro || '') === slug && String(b?.capitulo) === ch) {
      const idx = units[i].index_array;
      return typeof idx === 'number' ? idx : i;
    }
  }
  return null;
}
