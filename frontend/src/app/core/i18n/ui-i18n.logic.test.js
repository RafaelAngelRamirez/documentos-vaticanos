/**
 * Tests for ui-i18n.logic (shipped pure functions) + offline catalogs.
 * Run: node --experimental-strip-types src/app/core/i18n/ui-i18n.logic.test.js
 * From frontend/: node --experimental-strip-types src/app/core/i18n/ui-i18n.logic.test.js
 */
const assert = require('assert');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');

const HERE = __dirname;
const LOGIC = path.join(HERE, 'ui-i18n.logic.ts');
const I18N_DIR = path.resolve(HERE, '../../../assets/i18n');
const LOCALES = ['es', 'en', 'zh', 'hi', 'ar'];

function loadCatalogs() {
  /** @type {Record<string, Record<string, string>>} */
  const map = {};
  for (const loc of LOCALES) {
    const p = path.join(I18N_DIR, `${loc}.json`);
    assert.ok(fs.existsSync(p), `missing catalog ${p}`);
    map[loc] = JSON.parse(fs.readFileSync(p, 'utf8'));
  }
  return map;
}

async function loadLogic() {
  return import(pathToFileURL(LOGIC).href + `?t=${Date.now()}`);
}

async function main() {
  const L = await loadLogic();
  const catalogs = loadCatalogs();

  // resolveUiLocale — device BCP-47 → app UI locale
  assert.strictEqual(L.resolveUiLocale(undefined), 'es');
  assert.strictEqual(L.resolveUiLocale(null), 'es');
  assert.strictEqual(L.resolveUiLocale(''), 'es');
  assert.strictEqual(L.resolveUiLocale('es'), 'es');
  assert.strictEqual(L.resolveUiLocale('en-US'), 'en');
  assert.strictEqual(L.resolveUiLocale('zh_CN'), 'zh');
  assert.strictEqual(L.resolveUiLocale('hi'), 'hi');
  assert.strictEqual(L.resolveUiLocale('ar-SA'), 'ar');
  assert.strictEqual(L.resolveUiLocale('es-MX'), 'es');
  assert.strictEqual(L.resolveUiLocale('en-GB'), 'en');
  assert.strictEqual(L.resolveUiLocale('fr'), 'es'); // unsupported → fallback
  assert.strictEqual(L.resolveUiLocale('xx', 'en'), 'en');
  assert.strictEqual(L.isUiLocale('es'), true);
  assert.strictEqual(L.isUiLocale('pt'), false);

  // defaultUiLocaleFromDevice — first launch / reset
  assert.strictEqual(L.defaultUiLocaleFromDevice('en-US'), 'en');
  assert.strictEqual(L.defaultUiLocaleFromDevice('es-MX'), 'es');
  assert.strictEqual(L.defaultUiLocaleFromDevice('zh-CN'), 'zh');
  assert.strictEqual(L.defaultUiLocaleFromDevice('hi-IN'), 'hi');
  assert.strictEqual(L.defaultUiLocaleFromDevice('ar-SA'), 'ar');
  assert.strictEqual(L.defaultUiLocaleFromDevice('pt-BR'), 'es'); // unsupported
  assert.strictEqual(L.defaultUiLocaleFromDevice(null), 'es');
  assert.strictEqual(L.defaultUiLocaleFromDevice(''), 'es');

  // localePrefsFromStorage — device vs persisted override (independent fields)
  // Cold visit: UI from device, corpus Spanish so /buscar «gracia» hits es-*.dvix.
  const firstEn = L.localePrefsFromStorage(null, 'en-GB');
  assert.strictEqual(firstEn.uiLocale, 'en');
  assert.strictEqual(firstEn.contentLocale, 'es');
  const firstZh = L.localePrefsFromStorage('', 'zh-CN');
  assert.strictEqual(firstZh.uiLocale, 'zh');
  assert.strictEqual(firstZh.contentLocale, 'es');
  const saved = L.localePrefsFromStorage(
    JSON.stringify({ uiLocale: 'ar', contentLocale: 'en', theme: 'mono' }),
    'zh-CN',
  );
  assert.strictEqual(saved.uiLocale, 'ar', 'saved UI wins over device');
  assert.strictEqual(saved.contentLocale, 'en', 'saved content wins over device');
  const mixed = L.localePrefsFromStorage(
    JSON.stringify({ uiLocale: 'en', contentLocale: 'system' }),
    'hi-IN',
  );
  assert.strictEqual(mixed.uiLocale, 'en');
  assert.strictEqual(mixed.contentLocale, 'system');
  const oldBlob = L.localePrefsFromStorage(
    JSON.stringify({ theme: 'claro', fontSizePx: 18 }),
    'ar-EG',
  );
  assert.strictEqual(oldBlob.uiLocale, 'es', 'legacy blob without uiLocale stays es');
  assert.strictEqual(
    oldBlob.contentLocale,
    'es',
    'legacy blob without contentLocale defaults to es',
  );
  const bad = L.localePrefsFromStorage('{not json', 'en-US');
  assert.strictEqual(bad.uiLocale, 'en');
  assert.strictEqual(bad.contentLocale, 'es');
  // UI and content stay independent when only one is set
  const onlyUi = L.localePrefsFromStorage(
    JSON.stringify({ uiLocale: 'hi' }),
    'en-US',
  );
  assert.strictEqual(onlyUi.uiLocale, 'hi');
  assert.strictEqual(onlyUi.contentLocale, 'es');
  const onlyContent = L.localePrefsFromStorage(
    JSON.stringify({ contentLocale: 'la', uiLocale: 'zh' }),
    'en-US',
  );
  assert.strictEqual(onlyContent.uiLocale, 'zh');
  assert.strictEqual(onlyContent.contentLocale, 'la');

  // rtl
  assert.strictEqual(L.isRtl('ar'), true);
  assert.strictEqual(L.isRtl('ar-EG'), true);
  assert.strictEqual(L.isRtl('es'), false);
  assert.strictEqual(L.isRtl('en'), false);
  assert.strictEqual(L.dirForLocale('ar'), 'rtl');
  assert.strictEqual(L.dirForLocale('zh'), 'ltr');

  // applyDocumentLangDir
  const fake = { lang: '', dir: '', attrs: {}, setAttribute(n, v) { this.attrs[n] = v; } };
  L.applyDocumentLangDir(fake, 'ar');
  assert.strictEqual(fake.lang, 'ar');
  assert.strictEqual(fake.dir, 'rtl');
  assert.strictEqual(fake.attrs.lang, 'ar');
  assert.strictEqual(fake.attrs.dir, 'rtl');
  L.applyDocumentLangDir(fake, 'en');
  assert.strictEqual(fake.dir, 'ltr');
  L.applyDocumentLangDir(null, 'es'); // no throw

  // interpolate
  assert.strictEqual(L.interpolate('Hola {{name}}', { name: 'Ana' }), 'Hola Ana');
  assert.strictEqual(L.interpolate('v{{n}}', { n: 2 }), 'v2');
  assert.strictEqual(L.interpolate('x {{missing}} y', {}), 'x {{missing}} y');

  // t() sample keys for each language
  assert.strictEqual(L.t(catalogs, 'es', 'nav.home'), 'Hoy');
  assert.strictEqual(L.t(catalogs, 'en', 'nav.home'), 'Today');
  assert.strictEqual(L.t(catalogs, 'zh', 'nav.home'), '今日');
  assert.strictEqual(L.t(catalogs, 'hi', 'nav.home'), 'आज');
  assert.strictEqual(L.t(catalogs, 'ar', 'nav.home'), 'اليوم');

  assert.strictEqual(L.t(catalogs, 'es', 'app.name'), 'Documentos Vaticanos');
  assert.strictEqual(L.t(catalogs, 'en', 'app.name'), 'Vatican Documents');
  assert.ok(L.t(catalogs, 'zh', 'app.name').length > 0);
  assert.ok(L.t(catalogs, 'hi', 'app.name').length > 0);
  assert.ok(L.t(catalogs, 'ar', 'app.name').length > 0);

  assert.strictEqual(L.t(catalogs, 'en', 'nav.library'), 'Library');
  assert.strictEqual(L.t(catalogs, 'en', 'settings.ui_language'), 'Interface language');
  assert.strictEqual(L.t(catalogs, 'es', 'inicio.saints_today'), 'Santos del día');
  assert.strictEqual(L.t(catalogs, 'ar', 'reader.index'), 'الفهرس');

  // fallback to es when key missing in zh
  const sparse = {
    es: { 'nav.home': 'Inicio', only_es: 'solo español' },
    zh: { 'nav.home': '首页' },
  };
  assert.strictEqual(L.t(sparse, 'zh', 'only_es'), 'solo español');
  assert.strictEqual(L.t(sparse, 'zh', 'nav.home'), '首页');
  // missing everywhere → key
  assert.strictEqual(L.t(sparse, 'zh', 'missing.key'), 'missing.key');
  assert.strictEqual(L.t(null, 'en', 'nav.home'), 'nav.home');

  // catalogs complete for required keys
  const required = [
    'nav.home',
    'nav.library',
    'nav.study',
    'nav.settings',
    'nav.history',
    'nav.account',
    'nav.parents',
    'nav.popes',
    'nav.doctors',
    'nav.saints',
    'nav.themes',
    'nav.search_placeholder',
    'nav.search',
    'nav.bottom_aria',
    'nav.main_aria',
    'nav.reader_aria',
    'app.name',
    'auth.no_account',
    'auth.create_account',
    'common.loading',
    'common.back',
    'common.source',
    'common.continue',
    'common.save',
    'common.cancel',
    'common.error',
    'library.title',
    'library.all',
    'library.my_reading',
    'library.bookmarks',
    'settings.title',
    'settings.appearance',
    'settings.reading',
    'settings.ui_language',
    'settings.content_language',
    'settings.system',
    'settings.theme_mono',
    'settings.theme_claro',
    'settings.theme_sepia',
    'settings.theme_oscuro',
    'settings.theme_amoled',
    'settings.theme_system',
    'settings.narrator',
    'settings.notifications',
    'inicio.lectio_today',
    'lectio.title',
    'lectio.more',
    'lectio.listen_reflection',
    'lectio.step.lectio_q',
    'reader.loading',
    'reader.start',
    'reader.language',
    'reader.markers',
    'reader.index',
    'reader.reading',
    'reader.prefs_aria',
    'account.title',
    'account.logout',
    'account.login',
    'inicio.title_html',
    'inicio.lede',
    'inicio.start',
    'inicio.have_account',
    'inicio.saints_today',
    'inicio.continue',
    'inicio.search_aria',
    'inicio.history',
    'explore.title',
    'explore.masters',
    'explore.topics',
    'explore.epochs',
    'explore.relations',
    'study.title',
    'study.continue_where',
    'study.in_progress',
    'study.unit_n',
    'parents.title',
    'parents.lede',
    'doctors.title',
    'popes.title',
    'saints.title',
    'notes.title',
    'history.title',
    'history.empty',
    'history.clear',
    'history.unit',
    'themes.title',
    'learning.title',
    'about.title',
    'lectio.listen_reflection',
    'common.listen',
    'library.tab_councils',
    'library.tab_encyclicals',
    'library.tab_catechism',
    'library.tab_scripture',
    'library.tab_fathers',
    'library.tab_other',
    'library.continue',
    'settings.font_size',
    'settings.font',
    'settings.keep_awake',
    'settings.no_session',
    'reader.listen',
    'reader.read',
    'inicio.listen',
    'inicio.read',
    'inicio.read_failed',
    'inicio.continue',
    'inicio.search_aria',
    'inicio.history',
  ];
  for (const loc of LOCALES) {
    for (const key of required) {
      const val = catalogs[loc][key];
      assert.ok(
        typeof val === 'string' && val.length > 0,
        `${loc}: missing or empty key ${key}`,
      );
      // no leftover raw keys as values (except intentional)
      assert.notStrictEqual(val, key, `${loc}: value is key leftover for ${key}`);
    }
  }

  const newChromeKeys = [
    'explore.title',
    'explore.masters',
    'explore.topics',
    'explore.epochs',
    'explore.relations',
    'study.title',
    'study.continue_where',
    'study.in_progress',
    'study.unit_n',
    'parents.title',
    'parents.lede',
    'doctors.title',
    'popes.title',
    'saints.title',
    'notes.title',
    'history.title',
    'history.empty',
    'history.clear',
    'history.unit',
    'themes.title',
    'learning.title',
    'about.title',
    'lectio.listen_reflection',
    'common.listen',
    'library.tab_councils',
    'library.tab_encyclicals',
    'library.tab_catechism',
    'library.tab_scripture',
    'library.tab_fathers',
    'library.tab_other',
    'library.continue',
    'settings.font_size',
    'settings.font',
    'settings.keep_awake',
    'settings.no_session',
    'reader.listen',
    'reader.read',
    'inicio.listen',
    'inicio.read',
    'inicio.read_failed',
    'inicio.continue',
    'inicio.search_aria',
    'inicio.history',
  ];
  for (const loc of LOCALES.filter((l) => l !== 'es')) {
    for (const key of newChromeKeys) {
      assert.notStrictEqual(
        catalogs[loc][key],
        catalogs.es[key],
        `${loc}: leftover Spanish for ${key}`,
      );
    }
  }
  assert.strictEqual(L.t(catalogs, 'es', 'study.unit_n', { n: 3 }), 'Unidad 3');
  assert.strictEqual(L.t(catalogs, 'en', 'study.unit_n', { n: 3 }), 'Unit 3');

  // Chrome surfaces: keys used by shipped component templates
  const chromeKeysBySurface = {
    bnav: ['nav.home', 'nav.library', 'nav.search', 'nav.study', 'nav.settings', 'nav.bottom_aria'],
    wbar: [
      'app.name',
      'nav.home',
      'nav.library',
      'nav.search',
      'nav.study',
      'nav.parents',
      'nav.popes',
      'nav.doctors',
      'nav.saints',
      'nav.themes',
      'nav.search_placeholder',
      'nav.search',
      'nav.main_aria',
      'nav.reader_aria',
      'reader.index',
      'reader.markers',
      'reader.reading',
      'reader.prefs_aria',
      'auth.no_account',
      'auth.create_account',
      'nav.account',
    ],
    inicio: [
      'inicio.title_html',
      'inicio.lede',
      'inicio.start',
      'inicio.saints_today',
      'inicio.lectio_today',
      'inicio.continue',
      'inicio.search_aria',
      'inicio.history',
      'nav.home',
      'nav.search',
      'inicio.listen',
      'inicio.read',
      'inicio.read_failed',
    ],
    explorar: [
      'explore.title',
      'explore.masters',
      'explore.topics',
      'explore.epochs',
      'explore.relations',
    ],
    estudios: [
      'study.title',
      'study.continue_where',
      'study.in_progress',
      'study.unit_n',
    ],
    padres: ['parents.title', 'parents.lede'],
    doctores: ['doctors.title'],
    papas: ['popes.title'],
    santoral: ['saints.title'],
    notas: ['notes.title'],
    temas: ['themes.title'],
    aprendizaje: ['learning.title'],
    about: ['about.title'],
    library: [
      'library.title',
      'library.all',
      'library.tab_councils',
      'library.continue',
    ],
    ajustes: [
      'settings.font_size',
      'settings.font',
      'settings.keep_awake',
      'settings.no_session',
    ],
    cover: ['reader.listen'],
    cuenta: [
      'account.title',
      'account.logout',
      'account.my_notes',
      'account.enter',
      'account.continue_google',
      'account.welcome_back',
    ],
    lector: [
      'reader.loading_document',
      'reader.hydrate_wait',
      'reader.hydrate_pray',
      'reader.doc_start',
      'reader.narrator',
      'reader.prefs_title',
      'reader.prefs_aria',
      'reader.index',
      'reader.jump',
      'reader.study_notes',
      'reader.export_notes',
      'common.back',
    ],
  };
  const root = path.resolve(HERE, '../../..');
  const sources = {
    bnav: fs.readFileSync(
      path.join(root, 'app/components/bnav/bnav.component.ts'),
      'utf8',
    ),
    wbar: fs.readFileSync(
      path.join(root, 'app/components/wbar/wbar.component.ts'),
      'utf8',
    ),
    inicio:
      fs.readFileSync(
        path.join(root, 'app/pages/inicio/inicio.component.ts'),
        'utf8',
      ) +
      fs.readFileSync(
        path.join(root, 'app/pages/inicio/inicio.component.html'),
        'utf8',
      ),
    explorar:
      fs.readFileSync(
        path.join(root, 'app/pages/explorar/explorar.component.ts'),
        'utf8',
      ) +
      fs.readFileSync(
        path.join(root, 'app/pages/explorar/explorar.component.html'),
        'utf8',
      ),
    estudios:
      fs.readFileSync(
        path.join(root, 'app/pages/estudios/estudios.component.ts'),
        'utf8',
      ) +
      fs.readFileSync(
        path.join(root, 'app/pages/estudios/estudios.component.html'),
        'utf8',
      ),
    padres:
      fs.readFileSync(
        path.join(root, 'app/pages/padres/padres.component.ts'),
        'utf8',
      ) +
      fs.readFileSync(
        path.join(root, 'app/pages/padres/padres.component.html'),
        'utf8',
      ),
    doctores:
      fs.readFileSync(
        path.join(root, 'app/pages/doctores/doctores.component.ts'),
        'utf8',
      ) +
      fs.readFileSync(
        path.join(root, 'app/pages/doctores/doctores.component.html'),
        'utf8',
      ),
    papas:
      fs.readFileSync(
        path.join(root, 'app/pages/papas/papas.component.ts'),
        'utf8',
      ) +
      fs.readFileSync(
        path.join(root, 'app/pages/papas/papas.component.html'),
        'utf8',
      ),
    santoral:
      fs.readFileSync(
        path.join(root, 'app/pages/santoral/santoral.component.ts'),
        'utf8',
      ) +
      fs.readFileSync(
        path.join(root, 'app/pages/santoral/santoral.component.html'),
        'utf8',
      ),
    notas:
      fs.readFileSync(
        path.join(root, 'app/pages/notas/notas.component.ts'),
        'utf8',
      ) +
      fs.readFileSync(
        path.join(root, 'app/pages/notas/notas.component.html'),
        'utf8',
      ),
    temas:
      fs.readFileSync(
        path.join(root, 'app/pages/mis-temas/mis-temas.component.ts'),
        'utf8',
      ) +
      fs.readFileSync(
        path.join(root, 'app/pages/mis-temas/mis-temas.component.html'),
        'utf8',
      ),
    aprendizaje:
      fs.readFileSync(
        path.join(root, 'app/pages/aprendizaje/aprendizaje.component.ts'),
        'utf8',
      ) +
      fs.readFileSync(
        path.join(root, 'app/pages/aprendizaje/aprendizaje.component.html'),
        'utf8',
      ),
    about:
      fs.readFileSync(
        path.join(root, 'app/pages/about/about.component.ts'),
        'utf8',
      ) +
      fs.readFileSync(
        path.join(root, 'app/pages/about/about.component.html'),
        'utf8',
      ),
    library:
      fs.readFileSync(
        path.join(root, 'app/pages/list-documents-pages/list-documents-pages.component.ts'),
        'utf8',
      ) +
      fs.readFileSync(
        path.join(root, 'app/pages/list-documents-pages/list-documents-pages.component.html'),
        'utf8',
      ),
    ajustes:
      fs.readFileSync(
        path.join(root, 'app/pages/ajustes/ajustes.component.ts'),
        'utf8',
      ) +
      fs.readFileSync(
        path.join(root, 'app/pages/ajustes/ajustes.component.html'),
        'utf8',
      ),
    cover: fs.readFileSync(
      path.join(root, 'app/components/reading-cover/reading-ctas.component.ts'),
      'utf8',
    ),
    cuenta:
      fs.readFileSync(
        path.join(root, 'app/pages/cuenta/cuenta.component.ts'),
        'utf8',
      ) +
      fs.readFileSync(
        path.join(root, 'app/pages/cuenta/cuenta.component.html'),
        'utf8',
      ),
    lector:
      fs.readFileSync(
        path.join(root, 'app/components/lector/lector.component.ts'),
        'utf8',
      ) +
      fs.readFileSync(
        path.join(root, 'app/components/lector/lector.component.html'),
        'utf8',
      ),
  };
  for (const [surface, keys] of Object.entries(chromeKeysBySurface)) {
    const src = sources[surface];
    assert.ok(src.includes('UiI18nService'), `${surface}: UiI18nService`);
    // no hardcoded Spanish nav labels in chrome templates
    if (surface === 'bnav' || surface === 'wbar') {
      assert.ok(!src.includes('>Inicio<'), `${surface}: leftover hardcoded Inicio`);
      assert.ok(!src.includes('>Biblioteca<'), `${surface}: leftover hardcoded Biblioteca`);
      assert.ok(!src.includes('>Ajustes<'), `${surface}: leftover hardcoded Ajustes`);
    }
    if (surface === 'cuenta') {
      assert.ok(!src.includes('title="Cuenta"'), 'cuenta: hardcoded Cuenta title');
      assert.ok(!src.includes('>Cerrar sesión<'), 'cuenta: hardcoded logout');
    }
    if (surface === 'lector') {
      assert.ok(!src.includes('>Cargando documento…<'), 'lector: hardcoded loading');
      assert.ok(!src.includes('>Narrador<'), 'lector: hardcoded Narrador');
      assert.ok(!src.includes('>Inicio del documento<'), 'lector: hardcoded doc start');
    }
    if (surface === 'explorar') {
      assert.ok(!src.includes('title="Explorar"'), 'explorar: hardcoded Explorar title');
    }
    if (surface === 'estudios') {
      assert.ok(!src.includes('title="Estudio"'), 'estudios: hardcoded Estudio title');
    }
    if (surface === 'padres') {
      assert.ok(!src.includes('title="Padres de la Iglesia"'), 'padres: hardcoded title');
    }
    if (surface === 'doctores') {
      assert.ok(!src.includes('title="Doctores de la Iglesia"'), 'doctores: hardcoded title');
    }
    if (surface === 'papas') {
      assert.ok(!src.includes('title="Papas"'), 'papas: hardcoded title');
    }
    if (surface === 'notas') {
      assert.ok(!src.includes('title="Mis notas"'), 'notas: hardcoded title');
    }
    if (surface === 'temas') {
      assert.ok(!src.includes('title="Mis temas"'), 'temas: hardcoded title');
    }
    if (surface === 'aprendizaje') {
      assert.ok(!src.includes('title="Aprendizaje"'), 'aprendizaje: hardcoded title');
    }
    if (surface === 'about') {
      assert.ok(!src.includes('>Acerca de<'), 'about: hardcoded title');
    }
    if (surface === 'inicio') {
      assert.ok(!src.includes('▶ Escuchar'), 'inicio: hardcoded listen');
      assert.ok(!src.includes('>Leer ›<'), 'inicio: hardcoded read');
    }
    if (surface === 'cover') {
      assert.ok(!src.includes('Escuchar con narrador'), 'cover: hardcoded listen CTA');
    }
    for (const key of keys) {
      assert.ok(
        src.includes(`'${key}'`) || src.includes(`"${key}"`),
        `${surface}: template must reference key ${key}`,
      );
      for (const loc of LOCALES) {
        const val = L.t(catalogs, loc, key);
        assert.ok(val && val !== key, `${surface}/${loc}/${key} resolves`);
      }
    }
  }
  // Distinct labels across locales for primary nav (criterion 1)
  for (const key of ['nav.home', 'nav.library', 'nav.search', 'nav.study', 'nav.settings']) {
    const vals = LOCALES.map((loc) => L.t(catalogs, loc, key));
    assert.strictEqual(new Set(vals).size, LOCALES.length, `all locales differ for ${key}: ${vals}`);
  }

  // uiLocaleLabel native names
  assert.strictEqual(L.uiLocaleLabel('es'), 'Español');
  assert.strictEqual(L.uiLocaleLabel('en'), 'English');
  assert.strictEqual(L.uiLocaleLabel('zh'), '中文');
  assert.strictEqual(L.uiLocaleLabel('hi'), 'हिन्दी');
  assert.strictEqual(L.uiLocaleLabel('ar'), 'العربية');

  console.log('OK: ui-i18n.logic.test.js passed');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
