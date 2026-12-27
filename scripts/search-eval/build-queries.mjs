#!/usr/bin/env node
/**
 * Arma el conjunto anotado de búsqueda (400–600 consultas).
 * No edita el corpus. Escribe scripts/search-eval/queries.json.
 *
 *   node scripts/search-eval/build-queries.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const outFile = path.join(root, 'scripts/search-eval/queries.json');
const corpus = path.join(root, 'documentos/corpus');

function loadJson(rel) {
  return JSON.parse(fs.readFileSync(path.join(corpus, rel), 'utf8'));
}

function unitsOf(docId) {
  const raw = loadJson(`documents/${docId}/content.json`);
  return Array.isArray(raw) ? raw : raw.contenido || raw.units || [];
}

function unitIndexByConsecutivo(docId, number) {
  const units = unitsOf(docId);
  const want = String(number);
  for (let i = 0; i < units.length; i++) {
    const cons = String(units[i]?.consecutivo || '').trim();
    if (cons === want || cons.startsWith(`${want}.`) || cons.startsWith(`${want} `)) {
      return i;
    }
  }
  return null;
}

function bibleUnit(bookSlug, chapter, verse) {
  const units = unitsOf('bible-pueblo-de-dios-es');
  for (let i = 0; i < units.length; i++) {
    const bib = units[i]?.biblia;
    if (!bib) continue;
    if (
      bib.libro === bookSlug &&
      Number(bib.capitulo) === chapter &&
      Number(bib.versiculo) === verse
    ) {
      return typeof units[i].index_array === 'number' ? units[i].index_array : i;
    }
  }
  return null;
}

const queries = [];
function add(row) {
  queries.push({
    id: `q${String(queries.length + 1).padStart(3, '0')}`,
    locale: 'es',
    ...row,
  });
}

add({
  q: 'Analisis sobre abrahm el baustista',
  kind: 'study-typo-entity',
  studyMode: true,
  searchTerms: ['abraham', 'juan', 'bautista'],
  entities: ['abraham', 'juan-bautista'],
  cites: [],
  relevantTerms: ['abraham', 'bautista'],
  note: '«análisis» es modo estudio, no término de búsqueda. abrahm→Abraham, baustista→Bautista.',
});

const STUDY_PREFIXES = [
  'Análisis sobre',
  'Analisis sobre',
  'Estudio de',
  'Comentario sobre',
  'Meditación sobre',
  'Reflexión sobre',
];
const STUDY_TOPICS = [
  'la eucaristía',
  'la gracia',
  'el bautismo',
  'la misericordia',
  'Abraham',
  'Juan el Bautista',
  'la Iglesia',
  'el Espíritu Santo',
  'la creación',
  'el pecado original',
];
for (const prefix of STUDY_PREFIXES) {
  for (const topic of STUDY_TOPICS) {
    add({
      q: `${prefix} ${topic}`,
      kind: 'study',
      studyMode: true,
      searchTerms: topic
        .toLowerCase()
        .normalize('NFD')
        .replace(/\p{M}/gu, '')
        .split(/\s+/)
        .filter((t) => t.length > 2 && !['sobre', 'los', 'las', 'del'].includes(t)),
      entities: topic.includes('Abraham')
        ? ['abraham']
        : topic.includes('Bautista')
          ? ['juan-bautista']
          : [],
      cites: [],
      relevantTerms: [],
    });
  }
}

const bibleCites = [
  ['Jn 3,16', 'evangelio segun san juan', 3, 16],
  ['Jn 3, 16', 'evangelio segun san juan', 3, 16],
  ['Jn 1,1', 'evangelio segun san juan', 1, 1],
  ['Mt 5,3', 'evangelio segun san mateo', 5, 3],
  ['Mt 28,19', 'evangelio segun san mateo', 28, 19],
  ['Lc 1,38', 'evangelio segun san lucas', 1, 38],
  ['Lc 22,19', 'evangelio segun san lucas', 22, 19],
  ['Mc 1,15', 'evangelio segun san marcos', 1, 15],
  ['Gn 1,1', 'genesis', 1, 1],
  ['Gn 12,1', 'genesis', 12, 1],
  ['Gn 22,2', 'genesis', 22, 2],
  ['Ex 3,14', 'exodo', 3, 14],
  ['Ex 20,8', 'exodo', 20, 8],
  ['Sal 23,1', 'salmos', 23, 1],
  ['Sal 51,3', 'salmos', 51, 3],
  ['Is 7,14', 'isaias', 7, 14],
  ['Is 53,5', 'isaias', 53, 5],
  ['Rm 8,28', 'carta a los romanos', 8, 28],
  ['1Co 13,4', 'primera carta a los corintios', 13, 4],
  ['Ga 5,22', 'carta a los galatas', 5, 22],
  ['Ef 2,8', 'carta a los efesios', 2, 8],
  ['Flp 2,6', 'carta a los filipenses', 2, 6],
  ['Hb 11,1', 'carta a los hebreos', 11, 1],
  ['St 2,17', 'carta de santiago', 2, 17],
  ['1Jn 4,8', 'primera carta de san juan', 4, 8],
  ['Ap 21,4', 'apocalipsis', 21, 4],
  ['Hch 2,38', 'hechos de los apostoles', 2, 38],
  ['Dt 6,4', 'deuteronomio', 6, 4],
  ['Jos 1,9', 'josue', 1, 9],
  ['Mi 6,8', 'miqueas', 6, 8],
];
for (const [q, book, ch, vs] of bibleCites) {
  const unitIndex = bibleUnit(book, ch, vs);
  add({
    q,
    kind: 'cite',
    studyMode: false,
    searchTerms: [],
    entities: [],
    cites: unitIndex == null ? [] : [{ documentId: 'bible-pueblo-de-dios-es', unitIndex }],
    relevantTerms: [],
    cite: { kind: 'bible', book, chapter: ch, verse: vs },
  });
}

const numbered = [
  ['CCE 2270', 'cic-es', 2270],
  ['CCE 1', 'cic-es', 1],
  ['CCE 1324', 'cic-es', 1324],
  ['CCE 2558', 'cic-es', 2558],
  ['CIC 1055', 'cdc-es', 1055],
  ['CIC 1', 'cdc-es', 1],
  ['CIC 204', 'cdc-es', 204],
  ['CIC 849', 'cdc-es', 849],
  ['CIC 897', 'cdc-es', 897],
  ['CDC 1055', 'cdc-es', 1055],
  ['LG 10', 'lg-es', 10],
  ['LG 1', 'lg-es', 1],
  ['LG 16', 'lg-es', 16],
  ['GS 22', 'gs-es', 22],
  ['GS 24', 'gs-es', 24],
  ['DV 12', 'dv-es', 12],
  ['SC 7', 'sc-es', 7],
  ['DH 2', 'dh-es', 2],
  ['NA 1', 'na-es', 1],
  ['UR 1', 'ur-es', 1],
];
for (const [q, documentId, n] of numbered) {
  const unitIndex = unitIndexByConsecutivo(documentId, n);
  add({
    q,
    kind: 'cite',
    studyMode: false,
    searchTerms: [],
    entities: [],
    cites: unitIndex == null ? [] : [{ documentId, unitIndex }],
    relevantTerms: [],
    cite: { kind: 'numbered', documentId, number: n },
  });
}

const ENTITIES = [
  { id: 'abraham', names: ['Abraham', 'Abrahán', 'Abram', 'Abraham el patriarca'] },
  {
    id: 'juan-bautista',
    names: [
      'Juan el Bautista',
      'Juan Bautista',
      'el Precursor',
      'el Bautista',
    ],
  },
  { id: 'moises', names: ['Moisés', 'Moises'] },
  { id: 'david', names: ['David', 'el rey David'] },
  { id: 'maria', names: ['María', 'la Virgen María', 'Santa María'] },
  { id: 'jose', names: ['José', 'San José'] },
  { id: 'pedro', names: ['Pedro', 'Simón Pedro', 'San Pedro'] },
  { id: 'pablo', names: ['Pablo', 'San Pablo', 'Saulo'] },
  { id: 'juan-evangelista', names: ['Juan el evangelista', 'San Juan'] },
  { id: 'agustin', names: ['Agustín', 'San Agustín', 'Agustín de Hipona'] },
  { id: 'tomas-aquino', names: ['Tomás de Aquino', 'Santo Tomás'] },
  { id: 'francisco-asis', names: ['Francisco de Asís', 'San Francisco'] },
];
for (const ent of ENTITIES) {
  for (const name of ent.names) {
    add({
      q: name,
      kind: 'entity',
      studyMode: false,
      searchTerms: name
        .toLowerCase()
        .normalize('NFD')
        .replace(/\p{M}/gu, '')
        .split(/\s+/)
        .filter((t) => t.length > 2 && !['san', 'santa', 'santo'].includes(t)),
      entities: [ent.id],
      cites: [],
      relevantTerms: [],
    });
  }
}

const MULTI = [
  ['Abraham y Moisés', ['abraham', 'moises']],
  ['Abraham y Juan el Bautista', ['abraham', 'juan-bautista']],
  ['Pedro y Pablo', ['pedro', 'pablo']],
  ['María y José', ['maria', 'jose']],
  ['Agustín y Tomás de Aquino', ['agustin', 'tomas-aquino']],
  ['David y Abraham', ['david', 'abraham']],
  ['Moisés y el Precursor', ['moises', 'juan-bautista']],
  ['Pedro, Pablo y María', ['pedro', 'pablo', 'maria']],
];
for (const [q, entities] of MULTI) {
  add({
    q,
    kind: 'multi-entity',
    studyMode: false,
    searchTerms: [],
    entities,
    cites: [],
    relevantTerms: [],
    intersectionFirst: true,
  });
}

const ALIASES = [
  ['Abrahán', ['abraham'], ['abraham']],
  ['Abram', ['abraham'], ['abraham']],
  ['el Precursor', ['juan-bautista'], ['bautista']],
  ['Juan Bautista', ['juan-bautista'], ['juan', 'bautista']],
  ['eucaristia', [], ['eucaristia']],
  ['Eucaristía', [], ['eucaristia']],
];
for (const [q, entities, terms] of ALIASES) {
  add({
    q,
    kind: 'alias',
    studyMode: false,
    searchTerms: terms,
    entities,
    cites: [],
    relevantTerms: terms,
  });
}

const TYPOS = [
  ['abrahm', 'abraham', ['abraham']],
  ['abrahamm', 'abraham', ['abraham']],
  ['baustista', 'bautista', ['juan-bautista']],
  ['bautsta', 'bautista', ['juan-bautista']],
  ['eucarestia', 'eucaristia', []],
  ['eucaristiaa', 'eucaristia', []],
  ['bautismoo', 'bautismo', []],
  ['misericorda', 'misericordia', []],
  ['resureccion', 'resurreccion', []],
  ['encarnasion', 'encarnacion', []],
  ['trancendencia', 'trascendencia', []],
  ['pentecostes', 'pentecostes', []],
  ['igecia', 'iglesia', []],
  ['grasia', 'gracia', []],
  ['pecao', 'pecado', []],
  ['orasion', 'oracion', []],
  ['salvasion', 'salvacion', []],
  ['redencionn', 'redencion', []],
  ['apostoless', 'apostoles', []],
  ['profetta', 'profeta', []],
];
for (const [q, corrected, entities] of TYPOS) {
  add({
    q,
    kind: 'typo',
    studyMode: false,
    searchTerms: [corrected],
    entities,
    cites: [],
    relevantTerms: [corrected],
    correction: { from: q, to: corrected, silent: false },
  });
}

const LEXICAL = [
  'gracia',
  'eucaristia',
  'bautismo',
  'iglesia',
  'misericordia',
  'pecado',
  'oracion',
  'salvacion',
  'redencion',
  'encarnacion',
  'resurreccion',
  'trinidad',
  'espiritu',
  'maria',
  'pedro',
  'pablo',
  'abraham',
  'moises',
  'david',
  'alianza',
  'profeta',
  'apostol',
  'evangelio',
  'parroquia',
  'obispo',
  'presbitero',
  'diacono',
  'laico',
  'concilio',
  'dogma',
  'herejia',
  'cisma',
  'liturgia',
  'sacrificio',
  'altar',
  'caliz',
  'hostia',
  'comunion',
  'confirmacion',
  'uncion',
  'matrimonio',
  'orden',
  'penitencia',
  'reconciliacion',
  'indulgencia',
  'purgatorio',
  'infierno',
  'cielo',
  'juicio',
  'parusía',
  'escatologia',
  'creacion',
  'providencia',
  'angel',
  'demonio',
  'tentacion',
  'virtud',
  'caridad',
  'esperanza',
  'fe',
  'prudencia',
  'justicia',
  'fortaleza',
  'templanza',
  'humildad',
  'pobreza',
  'castidad',
  'obediencia',
  'ayuno',
  'limosna',
  'diezmo',
  'sabado',
  'domingo',
  'pascua',
  'navidad',
  'adviento',
  'cuaresma',
  'pentecostes',
  'ascension',
  'asuncion',
  'inmaculada',
  'rosario',
  'cruz',
  'calvario',
  'getsemani',
  'belen',
  'nazaret',
  'jerusalen',
  'galilea',
  'jordan',
  'sinai',
  'sion',
  'templo',
  'arca',
  'manna',
  'cordero',
  'pastor',
  'vid',
  'trigo',
  'semilla',
  'luz',
  'agua',
  'fuego',
  'viento',
  'paloma',
  'aceite',
  'vino',
  'pan',
  'sal',
  'levadura',
  'red',
  'pesca',
  'oveja',
  'lobo',
  'hijo',
  'padre',
  'madre',
  'hermano',
  'proximo',
  'pobre',
  'viuda',
  'huerfano',
  'extranjero',
  'enfermo',
  'preso',
  'hambriento',
  'sediento',
  'desnudo',
  'peregrino',
  'maestro',
  'discipulo',
  'testigo',
  'martir',
  'santo',
  'bienaventurado',
  'justo',
  'impio',
  'fariseo',
  'saduceo',
  'escriba',
  'publicano',
  'samaritano',
  'gentil',
  'judio',
  'pagano',
  'idolo',
  'idolatria',
  'blasfemia',
  'sacrilegio',
  'supersticion',
  'magia',
  'adivinacion',
  'juramento',
  'voto',
  'promesa',
  'voto religioso',
  'vida consagrada',
  'clausura',
  'monasterio',
  'abad',
  'monje',
  'ermitaño',
  'mision',
  'misionero',
  'catequesis',
  'homilia',
  'predicacion',
  'kerigma',
  'didaskalia',
  'tradicion',
  'escritura',
  'canon',
  'inspiracion',
  'inerrancia',
  'hermeneutica',
  'tipologia',
  'alegoria',
  'sensus fidei',
  'magisterio',
  'infalibilidad',
  'primado',
  'colegialidad',
  'sinodo',
  'consistorio',
  'curia',
  'nuncio',
  'diocesis',
  'parroco',
  'vicario',
  'cardenal',
  'papa',
  'pontifice',
  'sede vacante',
  'conclave',
  'enciclica',
  'exhortacion',
  'motu proprio',
  'bula',
  'decreto',
  'constitucion',
  'declaracion',
  'instruccion',
  'directorio',
  'ritual',
  'misal',
  'breviario',
  'leccionario',
  'calendario',
  'santoral',
  'octava',
  'vigilia',
  'solemnidad',
  'fiesta',
  'memoria',
  'feria',
  'tiempo ordinario',
  'color liturgico',
  'incienso',
  'cirio',
  'alba',
  'casulla',
  'estola',
  'mitra',
  'baculo',
  'palio',
  'anilo',
  'solideo',
  'sagrario',
  'custodia',
  'copon',
  'patena',
  'corporal',
  'purificador',
  'ambon',
  'sede',
  'credencia',
  'baptisterio',
  'confesonario',
  'via crucis',
  'bendicion',
  'exorcismo',
  'sacramental',
  'agua bendita',
  'medalla',
  'escapulario',
  'reliquia',
  'icono',
  'imagen',
  'procesion',
  'peregrinacion',
  'jubileo',
  'año santo',
  'indulgencia plenaria',
  'obra de misericordia',
  'bienaventuranza',
  'mandamiento',
  'decalogo',
  'precepto',
  'ley natural',
  'conciencia',
  'libertad',
  'verdad',
  'dignidad',
  'persona',
  'alma',
  'cuerpo',
  'muerte',
  'vida eterna',
  'comunion de los santos',
  'iglesia domestica',
  'familia',
  'educacion',
  'trabajo',
  'propiedad',
  'justicia social',
  'bien comun',
  'subsidiariedad',
  'solidaridad',
  'paz',
  'guerra',
  'objecion',
  'pena de muerte',
  'aborto',
  'eutanasia',
  'fecundacion',
  'anticoncepcion',
  'homosexualidad',
  'genero',
  'ecologia',
  'creacion cuidado',
  'pobreza evangelica',
  'opcion preferencial',
  'doctrina social',
  'rerum novarum',
  'laudato',
  'gaudium',
  'lumen',
  'verbum',
  'dei verbum',
  'sacrosanctum',
  'gaudete',
  'laetare',
  'hosanna',
  'aleluya',
  'amen',
  'kyrie',
  'gloria',
  'credo',
  'sanctus',
  'agnus',
  'pater',
  'ave maria',
  'magnificat',
  'benedictus',
  'nunc dimittis',
  'te deum',
  'miserere',
  'stabat',
  'dies irae',
  'veni creator',
  'tantum ergo',
  'salve regina',
];

for (const term of LEXICAL) {
  const folded = term
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '');
  add({
    q: term,
    kind: folded.includes(' ') ? 'phrase' : 'lexical',
    studyMode: false,
    searchTerms: folded.split(/\s+/).filter((t) => t.length > 1),
    entities: [],
    cites: [],
    relevantTerms: folded.split(/\s+/).filter((t) => t.length > 2),
  });
}

const PHRASES = [
  'amor de Dios',
  'cuerpo de Cristo',
  'pan de vida',
  'luz del mundo',
  'buen pastor',
  'hijo prodigo',
  'reino de Dios',
  'reino de los cielos',
  'vida eterna',
  'pecado original',
  'gracia santificante',
  'presencia real',
  'transubstanciacion',
  'comunion de los santos',
  'juicio final',
  'fin del mundo',
  'nueva alianza',
  'antigua alianza',
  'tierra prometida',
  'pueblo elegido',
  'siervo de Yahve',
  'cordero de Dios',
  'hijo del hombre',
  'hijo de David',
  'verbo encarnado',
  'madre de Dios',
  'siempre virgen',
  'inmaculada concepcion',
  'asuncion de Maria',
  'primado de Pedro',
  'sucesion apostolica',
  'deposito de la fe',
  'sensus fidei',
  'jerarquia de verdades',
  'libertad religiosa',
  'dignidad humana',
  'bien comun',
  'destino universal',
  'opcion por los pobres',
  'cuidado de la casa comun',
];
for (const q of PHRASES) {
  const folded = q
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '');
  add({
    q,
    kind: 'phrase',
    studyMode: false,
    searchTerms: folded.split(/\s+/).filter((t) => t.length > 2),
    entities: [],
    cites: [],
    relevantTerms: folded.split(/\s+/).filter((t) => t.length > 3),
  });
}

if (queries.length < 400 || queries.length > 600) {
  console.error(`query count ${queries.length} is outside 400–600`);
  process.exit(1);
}

const missingCites = queries.filter((row) => row.kind === 'cite' && !row.cites.length);
if (missingCites.length) {
  console.error(
    'citas sin unidad:',
    missingCites.map((row) => row.q).join(', '),
  );
  process.exit(1);
}

const payload = {
  version: 1,
  locale: 'es',
  generatedAt: new Date().toISOString(),
  count: queries.length,
  requiredQuery: 'Analisis sobre abrahm el baustista',
  queries,
};
fs.writeFileSync(outFile, `${JSON.stringify(payload, null, 2)}\n`);
console.log(`wrote ${queries.length} queries → ${path.relative(root, outFile)}`);
