/**
 * Four offline flows on the real modules: open a pack, search it, cite a hit,
 * and decide whether an update is newer. No Angular, no network, no server.
 * Pack bytes come from documentos/corpus (the tree corpus:sync-assets copies).
 *
 *   bash ../scripts/node-strip-types.sh src/app/core/shell/mobile-flows.behavior.test.js
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const HERE = __dirname;
const REPO = path.resolve(HERE, '../../../../..');
const CANON = path.join(REPO, 'documentos/corpus');
const STUB_PATH = path.join(
  REPO,
  'frontend/src/assets/downloads/manifest.json',
);

const DOC_ID = 'iura-et-bona-es';

function section(name) {
  console.log(`\n== ${name} ==`);
}

async function load(relFromRepo) {
  const file = path.join(REPO, relFromRepo);
  return import(pathToFileURL(file).href);
}

/** assets/corpus/… → documentos/corpus/… (the ship source). */
function packHttp(log) {
  return async (url) => {
    log.push(url);
    const rel = String(url).replace(/^assets\/corpus\/?/, '');
    const file = path.join(CANON, rel);
    if (!fs.existsSync(file)) {
      const err = new Error(`HTTP 404 ${url}`);
      err.status = 404;
      throw err;
    }
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  };
}

function offlineHttp(log) {
  return async (url) => {
    log.push(url);
    const err = new Error(`offline ${url}`);
    err.status = 0;
    throw err;
  };
}

function excerpt(text) {
  return String(text || '').replace(/\s+/g, ' ').trim().slice(0, 90);
}

async function main() {
  const corpus = await load(
    'frontend/src/app/core/corpus/corpus-load.logic.ts',
  );
  const search = await load(
    'frontend/src/app/core/search/semantic-search.logic.ts',
  );
  const cite = await load('frontend/src/app/core/reading/cite.ts');
  const immersive = await load(
    'frontend/src/app/pages/immersive-route.logic.ts',
  );
  const downloads = await load(
    'frontend/src/app/core/downloads/downloads.models.ts',
  );
  const version = await load(
    'frontend/src/app/core/downloads/version-display.logic.ts',
  );
  const update = await load(
    'frontend/src/app/core/downloads/app-update.logic.ts',
  );
  const shell = await load('frontend/src/app/core/shell/shell.util.ts');
  const env = await load('frontend/src/environments/environment.ts');

  section('rutas inmersivas');
  assert.strictEqual(immersive.isImmersivePath('/inicio'), true);
  assert.strictEqual(immersive.isImmersivePath('/biblioteca'), true);
  assert.strictEqual(immersive.isImmersivePath('/buscar?q=suicidio'), true);
  assert.strictEqual(
    immersive.isImmersivePath('/leyendo/iura-et-bona-es/u/2'),
    true,
  );
  assert.strictEqual(immersive.isImmersivePath('/documento/iura-et-bona-es'), false);
  assert.strictEqual(immersive.isImmersivePath('/estudios'), false);
  assert.strictEqual(immersive.isImmersivePath('/ajustes'), false);

  section('abrir y leer offline');
  const firstUrls = [];
  const store = new corpus.MemoryCorpusStore();
  const online = new corpus.CorpusLoadEngine({
    httpGet: packHttp(firstUrls),
    store,
  });
  const loaded = await online.ensureLoaded(DOC_ID);
  assert.strictEqual(loaded.meta.id, DOC_ID);
  assert.ok(loaded.meta.title && loaded.meta.title !== DOC_ID, 'título completo');
  assert.ok(loaded.documento.length >= 3, 'hay unidades');
  const unit0 = loaded.documento[0];
  assert.ok(unit0 && unit0.contenido && unit0.contenido.length > 40, 'texto');
  assert.ok(
    firstUrls.some((u) => String(u).endsWith('content.json') || String(u).includes('/c/')),
    'la primera lectura pide el cuerpo al pack',
  );
  console.log(`documento ${loaded.meta.id}`);
  console.log(`título ${loaded.meta.title}`);
  console.log(`unidad 0 · ${unit0.consecutivo} · ${excerpt(unit0.contenido)}`);

  online.clearMemory();
  const offlineUrls = [];
  const offline = new corpus.CorpusLoadEngine({
    httpGet: offlineHttp(offlineUrls),
    store,
  });
  const again = await offline.ensureWindow(DOC_ID, 0, 0);
  assert.strictEqual(again.documento[0].contenido, unit0.contenido);
  const withIndex = await offline.ensureLoaded(DOC_ID);
  assert.ok(
    Object.keys(withIndex.indice.indice || {}).length > 10,
    'el índice queda en el almacén local',
  );
  assert.ok(
    offlineUrls.every(
      (u) => !String(u).includes('content.json') && !String(u).includes('/c/'),
    ),
    'sin red no se vuelve a pedir el cuerpo',
  );
  console.log(
    `relectura sin red · peticiones ${offlineUrls.length} · cuerpo no solicitado`,
  );

  await assert.rejects(
    () => offline.ensureLoaded('no-existe-es'),
    /not found/i,
  );

  section('búsqueda');
  const docInput = search.toSearchDocumentInput(
    withIndex.meta.id,
    withIndex.indice,
    withIndex.documento,
  );
  assert.deepStrictEqual(search.searchCorpus('', [docInput]), []);
  assert.deepStrictEqual(search.searchCorpus('   ', [docInput]), []);

  const wordHits = search.searchCorpus('suicidio', [docInput]);
  assert.ok(wordHits.length >= 1, 'suicidio tiene hit');
  const word = wordHits[0];
  assert.strictEqual(word.documentId, DOC_ID);
  assert.ok(word.matchedTerms.includes('suicidio'));
  const wordUnit = withIndex.documento[word.unitIndex];
  assert.ok(
    wordUnit.contenido.toLowerCase().includes('suicidio'),
    'el hit apunta al texto',
  );
  console.log(
    `consulta suicidio · ${word.documentId} · unidad ${word.unitIndex} · ${word.consecutivo}`,
  );

  const pointHits = search.searchCorpus('.3', [docInput]);
  assert.ok(pointHits.length >= 1, 'punto 3 tiene hit');
  const point = pointHits[0];
  assert.strictEqual(point.documentId, DOC_ID);
  const pointUnit = withIndex.documento[point.unitIndex];
  assert.ok(
    String(pointUnit.consecutivo).includes('3'),
    'el punto resuelve al consecutivo',
  );
  console.log(
    `consulta .3 · ${point.documentId} · unidad ${point.unitIndex} · ${point.consecutivo}`,
  );

  section('navegación');
  assert.strictEqual(cite.parseDocumentId(loaded.meta.title), null);
  const id = cite.parseDocumentId(word.documentId);
  const unit = cite.parseUnitIndex(word.unitIndex);
  assert.ok(id && id.kind === 'corpus' && id.id === DOC_ID);
  assert.strictEqual(unit, word.unitIndex);
  const commands = cite.readingCommands(cite.cite(id, unit));
  assert.deepStrictEqual(commands, [
    'leyendo',
    DOC_ID,
    'u',
    String(word.unitIndex),
  ]);
  const url = `/${commands.join('/')}`;
  assert.strictEqual(immersive.isImmersivePath(url), true);
  console.log(`abrir ${url}`);

  const cover = `/documento/${DOC_ID}`;
  assert.strictEqual(immersive.isImmersivePath(cover), false);
  console.log(`ficha ${cover} · luego el lector`);

  section('descarga');
  const STABLE = downloads.STABLE_DOWNLOAD_PATHS;
  const stub = JSON.parse(fs.readFileSync(STUB_PATH, 'utf8'));
  assert.strictEqual(stub.downloads.apk, STABLE.apk);
  assert.strictEqual(stub.downloads.linux, STABLE.linux);
  assert.strictEqual(stub.downloads.windows, STABLE.windows);

  const build = env.environment.version;
  const shown = version.pickAppVersionForDisplay(build, '0.0.1');
  assert.strictEqual(shown, build);
  const fromStub = version.pickAppVersionForDisplay(build, stub.version);
  assert.strictEqual(fromStub, build);

  assert.strictEqual(shell.isWebDownloadShell(false, false), true);
  assert.strictEqual(shell.isWebDownloadShell(true, false), false);
  assert.strictEqual(
    update.shouldAutoCheckAppUpdate({
      isNativePlatform: true,
      isElectron: false,
    }),
    true,
  );
  assert.strictEqual(
    update.shouldAutoCheckAppUpdate({
      isNativePlatform: false,
      isElectron: false,
    }),
    false,
  );
  assert.strictEqual(
    update.detectUpdatePlatform({
      isNativePlatform: true,
      isElectron: false,
    }),
    'apk',
  );

  const origin = env.environment.downloadsPublicOrigin;
  const same = update.resolveUpdate(build, stub, 'apk', origin);
  assert.strictEqual(same.available, false);
  assert.strictEqual(same.reason, 'same_or_older');

  const newer = update.resolveUpdate(
    build,
    {
      version: '9.9.9',
      downloads: { apk: STABLE.apk },
    },
    'apk',
    origin,
  );

  section('Play no ofrece el APK; el sideload sí');
  const remoteApk = {
    version: '0.0.79',
    downloads: { apk: STABLE.apk },
  };
  const play = update.resolveUpdate('0.0.44', remoteApk, 'apk', origin, {
    installerPackageName: update.PLAY_STORE_INSTALLER,
  });
  assert.strictEqual(play.available, false);
  assert.strictEqual(play.reason, 'play_store');
  assert.ok(!play.downloadUrl, 'Play no trae URL de APK');
  const playId = update.resolveUpdate('0.0.44', remoteApk, 'apk', origin, {
    applicationId: update.PLAY_APPLICATION_ID,
  });
  assert.strictEqual(playId.available, false);
  assert.strictEqual(playId.reason, 'play_store');
  const sideload = update.resolveUpdate('0.0.44', remoteApk, 'apk', origin, {
    installerPackageName: 'com.google.android.packageinstaller',
    applicationId: 'digital.documentosvaticanos.app',
  });
  assert.strictEqual(sideload.available, true);
  assert.strictEqual(sideload.platform, 'apk');
  assert.strictEqual(sideload.version, '0.0.79');
  assert.strictEqual(
    sideload.downloadUrl,
    update.absolutizeDownloadUrl(STABLE.apk, origin),
  );
  const inicioHtml = fs.readFileSync(
    path.join(
      REPO,
      'frontend/src/app/pages/inicio/inicio.component.html',
    ),
    'utf8',
  );
  assert.ok(
    inicioHtml.includes('Descarga el instalador e instálalo'),
    'el texto del aviso APK sigue',
  );
  assert.ok(inicioHtml.includes('manualmente'));
  assert.ok(inicioHtml.includes('*ngIf="appUpdate as u"'));
  const mainJava = fs.readFileSync(
    path.join(
      REPO,
      'frontend/android/app/src/main/java/digital/documentosvaticanos/app/MainActivity.java',
    ),
    'utf8',
  );
  assert.ok(mainJava.includes('getInstallSourceInfo'));
  assert.ok(mainJava.includes('getInstallerPackageName'));
  const serviceSrc = fs.readFileSync(
    path.join(REPO, 'frontend/src/app/core/downloads/app-update.service.ts'),
    'utf8',
  );
  assert.ok(serviceSrc.includes('readInstallerPackageName'));
  assert.ok(serviceSrc.includes('getInfo'));
  console.log('play · sin aviso de APK');
  console.log(`apk · ${sideload.downloadUrl}`);
  assert.strictEqual(newer.available, true);
  assert.strictEqual(newer.platform, 'apk');
  assert.strictEqual(
    newer.downloadUrl,
    update.absolutizeDownloadUrl(STABLE.apk, origin),
  );
  assert.strictEqual(
    update.resolveUpdate(build, null, 'apk', origin).reason,
    'no_manifest',
  );

  console.log(`web · iconos · ${STABLE.apk}`);
  console.log(`etiqueta v${shown} · stub no la pisa`);
  console.log(`apk nuevo · ${newer.downloadUrl}`);

  console.log('\nok');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
