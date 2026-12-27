/**
 * Diccionario TTS en español. No toca el texto visual.
 * Run: bash ../scripts/node-strip-types.sh src/app/services/speech-dict.logic.test.js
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
          } catch {
            // fall through
          }
        }
        return nextResolve(specifier, context);
      }
    `),
  pathToFileURL(__filename),
);

const HERE = __dirname;
const LOGIC = path.join(HERE, 'speech-dict.logic.ts');
const PREP = path.join(HERE, 'speech-prep.logic.ts');
const LANG = path.join(HERE, 'speech-lang.logic.ts');
const LECTOR = path.resolve(HERE, '../components/lector/lector.component.ts');

function section(name) {
  console.log(`\n== ${name} ==`);
}

async function main() {
  section('artifacts');
  assert.ok(fs.existsSync(LOGIC));
  const prepSrc = fs.readFileSync(PREP, 'utf8');
  assert.ok(prepSrc.includes('expandSpeechDictionary'), 'speech-prep applies the TTS dictionary');
  const langSrc = fs.readFileSync(LANG, 'utf8');
  assert.ok(!langSrc.includes('speech-dict'), 'speech-lang stays independent');
  const lectorSrc = fs.readFileSync(LECTOR, 'utf8');
  assert.ok(lectorSrc.includes('speechLang()'), 'lector still resolves speech lang');

  const dict = await import(pathToFileURL(LOGIC).href + `?t=${Date.now()}`);
  const prep = await import(pathToFileURL(PREP).href + `?t=${Date.now()}`);
  const lang = await import(pathToFileURL(LANG).href + `?t=${Date.now()}`);

  section('non-spanish unchanged');
  const english = 'See cf. Mt 5, 12 and Lumen gentium.';
  assert.strictEqual(
    dict.expandSpeechDictionary(english, { lang: 'en-US' }),
    english,
  );
  assert.strictEqual(
    dict.expandSpeechDictionary(english, { lang: 'la' }),
    english,
  );
  assert.strictEqual(lang.speechLangForDocumentLocale('en'), 'en-US');
  assert.strictEqual(lang.speechLangForDocumentLocale('es'), 'es-ES');

  section('variant from lang');
  assert.strictEqual(dict.speechDictVariantForLang('es-ES'), 'neutro');
  assert.strictEqual(dict.speechDictVariantForLang('es-MX'), 'latam');
  assert.strictEqual(dict.speechDictVariantForLang('es-419'), 'latam');
  assert.strictEqual(dict.speechDictVariantForLang('es'), 'neutro');

  section('internal periods stay');
  for (const raw of ['que.dista el sol', 'es.decir, mueran', 'art.cit p.194']) {
    const out = dict.expandSpeechDictionary(raw, { lang: 'es-MX' });
    assert.ok(dict.keepsInternalPeriod(raw, out), raw);
    assert.ok(out.includes(raw.split(' ')[0]) || out.includes('.'), raw);
  }

  section('prose stays');
  const prose = 'Dios es bueno y misericordioso. La fe es el fundamento.';
  assert.strictEqual(
    dict.expandSpeechDictionary(prose, { lang: 'es-ES' }),
    prose,
  );

  section('ambiguous sigla stay');
  assert.strictEqual(
    dict.expandSpeechDictionary('PG 12 y AA 3 y CIC.', { lang: 'es-MX' }),
    'PG 12 y AA 3 y CIC.',
  );
  assert.ok(
    !dict.expandSpeechDictionary('el DV del día', { lang: 'es-ES' }).includes('Déi'),
    'DV without number stays',
  );

  section('magisterial with number');
  const lg = dict.expandSpeechDictionary('cf. LG 16', { lang: 'es-MX' });
  assert.ok(lg.includes('confróntese'), lg);
  assert.ok(lg.includes('Lumen yéntium'), lg);
  assert.ok(lg.includes('16'), lg);
  const cec = dict.expandSpeechDictionary('CEC 27', { lang: 'es-ES' });
  assert.ok(cec.includes('Catecismo de la Iglesia Católica'), cec);

  section('bible cites latam vs neutro');
  const latam = dict.expandSpeechDictionary('cf. Lc 22, 32', {
    lang: 'es-MX',
    variant: 'latam',
  });
  assert.ok(latam.includes('Lucas 22, 32'), latam);
  const neutro = dict.expandSpeechDictionary('cf. Lc 22, 32', {
    lang: 'es-ES',
    variant: 'neutro',
  });
  assert.ok(neutro.includes('san Lucas 22, 32'), neutro);
  const dotted = dict.expandSpeechDictionary('Lc. 2, 22-39', { lang: 'es-MX' });
  assert.ok(dotted.includes('Lucas 2, 22 al 39'), dotted);

  section('popes and chapters');
  assert.ok(
    dict
      .expandSpeechDictionary('Juan Pablo II y Benedicto XVI', { lang: 'es-ES' })
      .includes('Juan Pablo segundo'),
  );
  assert.ok(
    dict
      .expandSpeechDictionary('Juan Pablo II y Benedicto XVI', { lang: 'es-ES' })
      .includes('Benedicto decimosexto'),
  );
  assert.ok(
    dict
      .expandSpeechDictionary('Capítulo IV. La fe', { lang: 'es-MX' })
      .includes('Capítulo cuarto'),
  );
  assert.strictEqual(
    dict.expandSpeechDictionary('el siglo II fue duro', { lang: 'es-ES' }),
    'el siglo II fue duro',
  );

  section('latin titles');
  assert.ok(
    dict
      .expandSpeechDictionary('Como dice Lumen gentium', { lang: 'es-ES' })
      .includes('Lumen yéntium'),
  );

  section('prepareSpeechText applies dict only with lang');
  const raw = 'cf. LG 16. es.decir, la Iglesia.';
  const silent = prep.prepareSpeechText(raw);
  assert.ok(silent.text.includes('LG 16'), silent.text);
  assert.ok(silent.text.includes('es.decir'), silent.text);
  const spoken = prep.prepareSpeechText(raw, { lang: 'es-MX' });
  assert.ok(spoken.text.includes('Lumen yéntium'), spoken.text);
  assert.ok(spoken.text.includes('es.decir'), spoken.text);
  const en = prep.prepareSpeechText('See LG 16.', { lang: 'en-US' });
  assert.ok(en.text.includes('LG 16'), en.text);

  console.log('\nspeech-dict.logic.test.js: ok');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
