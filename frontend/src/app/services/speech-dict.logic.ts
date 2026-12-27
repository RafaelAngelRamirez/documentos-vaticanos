/**
 * Diccionario y normalización solo para el texto que se entrega al TTS.
 * No toca el corpus ni el texto visual. No reescribe prosa.
 *
 * Solo actúa cuando el idioma de habla es español. Configurable para
 * español latino (`latam`) o neutro (`neutro`). Otros idiomas salen igual.
 *
 * No une `es.decir`, `que.dista` ni `art.cit`. No expande siglas ambiguas
 * (`PG`, `AA`, `SC`, `NA`, `DV` suelto, `CIC` suelto).
 */

export type SpeechDictVariant = 'latam' | 'neutro';

export interface SpeechDictOptions {
  /** BCP-47 o prefijo (`es`, `es-MX`, `en-US`). */
  lang?: string | null;
  /** Si falta, se deduce del idioma (`es-ES` → neutro; resto de `es-*` → latam). */
  variant?: SpeechDictVariant | null;
}

const INTERNAL_PERIOD = /[a-záéíóúüñ]{2}\.[a-záéíóúüñ]{2}/i;

/** Variante de diccionario a partir del lang de habla. */
export function speechDictVariantForLang(
  lang: string | null | undefined,
): SpeechDictVariant {
  const raw = String(lang || '')
    .trim()
    .replace(/_/g, '-')
    .toLowerCase();
  if (!raw.startsWith('es')) return 'neutro';
  if (raw === 'es' || raw === 'es-es' || raw.startsWith('es-es-')) {
    return 'neutro';
  }
  return 'latam';
}

export function langPrefixOfSpeech(lang: string | null | undefined): string {
  return String(lang || '')
    .split(/[-_]/)[0]
    .toLowerCase();
}

/**
 * Expande abreviaturas, citas, títulos latinos y romanos para el oído.
 * Fuera de español, devuelve el mismo texto.
 */
export function expandSpeechDictionary(
  text: string,
  opts?: SpeechDictOptions | null,
): string {
  const src = String(text ?? '');
  if (!src) return src;
  const lang = opts?.lang;
  if (langPrefixOfSpeech(lang) !== 'es') return src;
  const variant =
    opts?.variant === 'latam' || opts?.variant === 'neutro'
      ? opts.variant
      : speechDictVariantForLang(lang);

  let t = src;
  t = expandLatinTitles(t);
  t = expandBibleCites(t, variant);
  t = expandMagisterial(t);
  t = expandRomanAfterNames(t);
  t = expandCommonAbbrev(t);
  return t.replace(/[ \t\f\v]+/g, ' ').trim();
}

/** True si el texto conserva un punto interno tipo `es.decir`. */
export function keepsInternalPeriod(before: string, after: string): boolean {
  const hits = String(before ?? '').match(new RegExp(INTERNAL_PERIOD, 'gi')) || [];
  return hits.every((token) => after.includes(token));
}

const LATIN_TITLES: ReadonlyArray<readonly [RegExp, string]> = [
  [/\bLumen gentium\b/gi, 'Lumen yéntium'],
  [/\bGaudium et spes\b/gi, 'Gáudium et spes'],
  [/\bDei [Vv]erbum\b/g, 'Déi Vérbum'],
  [/\bSacrosanctum Concilium\b/gi, 'Sacrosánctum Conchílium'],
  [/\bDei Filius\b/gi, 'Déi Fílius'],
  [/\bPastor aeternus\b/gi, 'Pástor etérnus'],
  [/\bAd gentes\b/gi, 'Ad yéntes'],
  [/\bNostra aetate\b/gi, 'Nostra etáte'],
  [/\bDignitatis humanae\b/gi, 'Dignitátis umáne'],
  [/\bUnitatis redintegratio\b/gi, 'Unitátis redintegrátio'],
  [/\bOrientalium Ecclesiarum\b/gi, 'Orientálium Eclesiárum'],
  [/\bChristus Dominus\b/gi, 'Crístus Dóminus'],
  [/\bPresbyterorum ordinis\b/gi, 'Presbiterórum órdinis'],
  [/\bOptatam totius\b/gi, 'Optátam totsíus'],
  [/\bPerfectae caritatis\b/gi, 'Perfécte caritátis'],
  [/\bApostolicam actuositatem\b/gi, 'Apostólicam actuositátem'],
  [/\bGravissimum educationis\b/gi, 'Gravísimum educatsiónis'],
  [/\bInter mirifica\b/gi, 'Ínter mirífica'],
  [/\bVerbum Domini\b/gi, 'Vérbum Dómini'],
  [/\bEvangelii gaudium\b/gi, 'Evangelíi gáudium'],
  [/\bLaudato si['’]?\b/gi, 'Laudáto si'],
  [/\bAmoris laetitia\b/gi, 'Amóris letítsia'],
  [/\bGaudete et exsultate\b/gi, 'Gaudéte et eksultáte'],
  [/\bFratelli tutti\b/gi, 'Fratéli túti'],
  [/\bQuerida Amazonia\b/gi, 'Kerída Amazonia'],
  [/\bCatechismus Catholicae Ecclesiae\b/gi, 'Catecísmus Católike Eclésie'],
];

function expandLatinTitles(text: string): string {
  let t = text;
  for (const [re, spoken] of LATIN_TITLES) {
    t = t.replace(re, spoken);
  }
  return t;
}

/** Nombre hablado del libro. Latam usa el nombre corto; neutro, la forma con san. */
const BIBLE_SPOKEN: Record<string, { latam: string; neutro: string }> = {
  Gn: { latam: 'Génesis', neutro: 'Génesis' },
  Ex: { latam: 'Éxodo', neutro: 'Éxodo' },
  Lv: { latam: 'Levítico', neutro: 'Levítico' },
  Nm: { latam: 'Números', neutro: 'Números' },
  Dt: { latam: 'Deuteronomio', neutro: 'Deuteronomio' },
  Jos: { latam: 'Josué', neutro: 'Josué' },
  Jc: { latam: 'Jueces', neutro: 'Jueces' },
  Jue: { latam: 'Jueces', neutro: 'Jueces' },
  Rt: { latam: 'Rut', neutro: 'Rut' },
  '1S': { latam: 'Primera de Samuel', neutro: 'Primero de Samuel' },
  '2S': { latam: 'Segunda de Samuel', neutro: 'Segundo de Samuel' },
  '1R': { latam: 'Primera de Reyes', neutro: 'Primero de Reyes' },
  '2R': { latam: 'Segunda de Reyes', neutro: 'Segundo de Reyes' },
  '1Cro': { latam: 'Primera de Crónicas', neutro: 'Primero de Crónicas' },
  '2Cro': { latam: 'Segunda de Crónicas', neutro: 'Segundo de Crónicas' },
  Esd: { latam: 'Esdras', neutro: 'Esdras' },
  Ne: { latam: 'Nehemías', neutro: 'Nehemías' },
  Tb: { latam: 'Tobías', neutro: 'Tobías' },
  Jdt: { latam: 'Judit', neutro: 'Judit' },
  Est: { latam: 'Ester', neutro: 'Ester' },
  '1M': { latam: 'Primera de Macabeos', neutro: 'Primero de Macabeos' },
  '2M': { latam: 'Segunda de Macabeos', neutro: 'Segundo de Macabeos' },
  Jb: { latam: 'Job', neutro: 'Job' },
  Job: { latam: 'Job', neutro: 'Job' },
  Sal: { latam: 'Salmos', neutro: 'Salmos' },
  Pr: { latam: 'Proverbios', neutro: 'Proverbios' },
  Qo: { latam: 'Eclesiastés', neutro: 'Eclesiastés' },
  Ct: { latam: 'Cantar de los Cantares', neutro: 'Cantar de los Cantares' },
  Sb: { latam: 'Sabiduría', neutro: 'Sabiduría' },
  Si: { latam: 'Eclesiástico', neutro: 'Eclesiástico' },
  Eclo: { latam: 'Eclesiástico', neutro: 'Eclesiástico' },
  Is: { latam: 'Isaías', neutro: 'Isaías' },
  Jr: { latam: 'Jeremías', neutro: 'Jeremías' },
  Lm: { latam: 'Lamentaciones', neutro: 'Lamentaciones' },
  Ba: { latam: 'Baruc', neutro: 'Baruc' },
  Ez: { latam: 'Ezequiel', neutro: 'Ezequiel' },
  Dn: { latam: 'Daniel', neutro: 'Daniel' },
  Os: { latam: 'Oseas', neutro: 'Oseas' },
  Jl: { latam: 'Joel', neutro: 'Joel' },
  Am: { latam: 'Amós', neutro: 'Amós' },
  Ab: { latam: 'Abdías', neutro: 'Abdías' },
  Jon: { latam: 'Jonás', neutro: 'Jonás' },
  Mi: { latam: 'Miqueas', neutro: 'Miqueas' },
  Na: { latam: 'Nahúm', neutro: 'Nahúm' },
  Ha: { latam: 'Habacuc', neutro: 'Habacuc' },
  So: { latam: 'Sofonías', neutro: 'Sofonías' },
  Ag: { latam: 'Ageo', neutro: 'Ageo' },
  Za: { latam: 'Zacarías', neutro: 'Zacarías' },
  Ml: { latam: 'Malaquías', neutro: 'Malaquías' },
  Mt: { latam: 'Mateo', neutro: 'san Mateo' },
  Mc: { latam: 'Marcos', neutro: 'san Marcos' },
  Lc: { latam: 'Lucas', neutro: 'san Lucas' },
  Jn: { latam: 'Juan', neutro: 'san Juan' },
  Hch: { latam: 'Hechos', neutro: 'Hechos de los Apóstoles' },
  Rm: { latam: 'Romanos', neutro: 'Romanos' },
  '1Co': { latam: 'Primera a los Corintios', neutro: 'Primera a los Corintios' },
  '2Co': { latam: 'Segunda a los Corintios', neutro: 'Segunda a los Corintios' },
  Ga: { latam: 'Gálatas', neutro: 'Gálatas' },
  Ef: { latam: 'Efesios', neutro: 'Efesios' },
  Flp: { latam: 'Filipenses', neutro: 'Filipenses' },
  Col: { latam: 'Colosenses', neutro: 'Colosenses' },
  '1Ts': { latam: 'Primera a los Tesalonicenses', neutro: 'Primera a los Tesalonicenses' },
  '2Ts': { latam: 'Segunda a los Tesalonicenses', neutro: 'Segunda a los Tesalonicenses' },
  '1Tm': { latam: 'Primera a Timoteo', neutro: 'Primera a Timoteo' },
  '2Tm': { latam: 'Segunda a Timoteo', neutro: 'Segunda a Timoteo' },
  Tt: { latam: 'Tito', neutro: 'Tito' },
  Flm: { latam: 'Filemón', neutro: 'Filemón' },
  Hb: { latam: 'Hebreos', neutro: 'Hebreos' },
  St: { latam: 'Santiago', neutro: 'Santiago' },
  '1P': { latam: 'Primera de Pedro', neutro: 'Primera de san Pedro' },
  '2P': { latam: 'Segunda de Pedro', neutro: 'Segunda de san Pedro' },
  '1Jn': { latam: 'Primera de Juan', neutro: 'Primera de san Juan' },
  '2Jn': { latam: 'Segunda de Juan', neutro: 'Segunda de san Juan' },
  '3Jn': { latam: 'Tercera de Juan', neutro: 'Tercera de san Juan' },
  Judas: { latam: 'Judas', neutro: 'Judas' },
  Ap: { latam: 'Apocalipsis', neutro: 'Apocalipsis' },
};

const BIBLE_CODES = Object.keys(BIBLE_SPOKEN).sort((a, b) => b.length - a.length);

/**
 * Cita con capítulo: `Mt 5, 12`, `Lc. 2, 22-39`, `1 Cor. 13.4-7`, `Jn 3.16`.
 * Un código suelto (`Mt`) o una palabra de prosa no se toca.
 */
function expandBibleCites(text: string, variant: SpeechDictVariant): string {
  const codes = BIBLE_CODES.map(escapeRegExp).join('|');
  const re = new RegExp(
    `(^|[^A-Za-zÁÉÍÓÚÜÑáéíóúüñ0-9])((?:[1-3]\\s*)?(?:${codes}))\\.?\\s+(\\d+)(?:\\s*[,.]\\s*|\\s*,\\s*)(\\d+(?:\\s*[-–]\\s*\\d+)?)`,
    'g',
  );
  return text.replace(re, (full, lead: string, rawCode: string, chapter: string, verses: string) => {
    const code = normalizeBibleCode(rawCode);
    const names = BIBLE_SPOKEN[code];
    if (!names) return full;
    const spoken = names[variant];
    const verseSpoken = verses.replace(/\s*[-–]\s*/g, ' al ');
    return `${lead}${spoken} ${chapter}, ${verseSpoken}`;
  });
}

function normalizeBibleCode(raw: string): string {
  const compact = raw.replace(/\s+/g, '');
  if (BIBLE_SPOKEN[compact]) return compact;
  const titled =
    compact.charAt(0).toUpperCase() + compact.slice(1);
  if (BIBLE_SPOKEN[titled]) return titled;
  return compact;
}

/**
 * Siglas magisteriales solo cuando van con número (`LG 16`, `GS 22`).
 * `PG` no se toca. `CIC` suelto no se toca.
 */
const MAGISTERIAL: Record<string, string> = {
  LG: 'Lumen yéntium',
  GS: 'Gáudium et spes',
  DV: 'Déi Vérbum',
  SC: 'Sacrosánctum Conchílium',
  CEC: 'Catecismo de la Iglesia Católica',
  CCC: 'Catecismo de la Iglesia Católica',
  AAS: 'Actas de la Sede Apostólica',
  DS: 'Denzinger',
  DH: 'Dignitátis umáne',
  GE: 'Gravísimum educatsiónis',
  IM: 'Ínter mirífica',
  OE: 'Orientálium Eclesiárum',
  OT: 'Optátam totsíus',
  PC: 'Perfécte caritátis',
  PO: 'Presbiterórum órdinis',
  UR: 'Unitátis redintegrátio',
  CD: 'Crístus Dóminus',
  AG: 'Ad yéntes',
};

function expandMagisterial(text: string): string {
  const keys = Object.keys(MAGISTERIAL).sort((a, b) => b.length - a.length);
  const re = new RegExp(
    `\\b(${keys.join('|')})\\b(?=\\s*\\d)`,
    'g',
  );
  return text.replace(re, (sigla) => MAGISTERIAL[sigla] || sigla);
}

const ROMAN_ORDINAL: Record<string, string> = {
  I: 'primero',
  II: 'segundo',
  III: 'tercero',
  IV: 'cuarto',
  V: 'quinto',
  VI: 'sexto',
  VII: 'séptimo',
  VIII: 'octavo',
  IX: 'noveno',
  X: 'décimo',
  XI: 'undécimo',
  XII: 'duodécimo',
  XIII: 'decimotercero',
  XIV: 'decimocuarto',
  XV: 'decimoquinto',
  XVI: 'decimosexto',
  XVII: 'decimoséptimo',
  XVIII: 'decimoctavo',
  XIX: 'decimonoveno',
  XX: 'vigésimo',
  XXI: 'vigésimo primero',
  XXII: 'vigésimo segundo',
  XXIII: 'vigésimo tercero',
  XXIV: 'vigésimo cuarto',
  XXV: 'vigésimo quinto',
};

const POPE_NAMES =
  'Juan Pablo|Benedicto|León|Pío|Pio|Juan|Pablo|Paulo|Gregorio|Inocencio|Clemente|Urbano|Sixto|Bonifacio|Nicolás|Nicolas|Alejandro|Celestino|Martín|Martin|Calixto|Adriano|Honorio|Lucio|Eugenio|Félix|Felix|Gelasio|Dámaso|Damaso|Esteban|Víctor|Victor|Pascual|Julio|Marcelo|Zacarías|Zacarias';

const CHAPTER_WORDS =
  'cap[ií]tulo|parte|secci[oó]n|art[ií]culo|t[ií]tulo|libro|tomo|volumen';

function expandRomanAfterNames(text: string): string {
  const romans = Object.keys(ROMAN_ORDINAL)
    .sort((a, b) => b.length - a.length)
    .join('|');
  const pope = new RegExp(`\\b(${POPE_NAMES})\\s+(${romans})\\b`, 'gi');
  let t = text.replace(pope, (full, name: string, roman: string) => {
    const ord = ROMAN_ORDINAL[roman.toUpperCase()];
    return ord ? `${name} ${ord}` : full;
  });
  const chapter = new RegExp(`\\b(${CHAPTER_WORDS})\\s+(${romans})\\b`, 'gi');
  t = t.replace(chapter, (full, word: string, roman: string) => {
    const ord = ROMAN_ORDINAL[roman.toUpperCase()];
    return ord ? `${word} ${ord}` : full;
  });
  return t;
}

function expandCommonAbbrev(text: string): string {
  let t = text;
  t = t.replace(/\bcfr?\.?(?=\s)/gi, 'confróntese');
  t = t.replace(/\bn[úu]m(?:ero)?s?\.?(?=\s*\d)/gi, 'número');
  t = t.replace(/\bn[ºª°]\.?(?=\s*\d)/gi, 'número');
  t = t.replace(/\bn\.(?=\s*\d)/gi, 'número');
  t = t.replace(/\bS\.\s*S\.(?=\s|$)/g, 'Su Santidad');
  t = t.replace(/\bSS\.(?=\s)/g, 'Su Santidad');
  t = t.replace(/\bp\.\s*(?=\d)/gi, 'página ');
  t = t.replace(/\bpp\.\s*(?=\d)/gi, 'páginas ');
  t = t.replace(/\bib[ií]d\.(?=\s|,|$)/gi, 'ibídem');
  return t;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
