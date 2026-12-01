/**
 * El tamaño elegido en el lector escala el resto de la app y sobrevive
 * a un reinicio offline (JSON de reader.prefs.v1).
 *
 *   bash ../scripts/node-strip-types.sh src/app/services/app-text-scale.behavior.test.js
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const REPO = path.resolve(__dirname, '../../../..');

function read(rel) {
  const file = path.join(REPO, rel);
  assert.ok(fs.existsSync(file), `missing ${rel}`);
  return fs.readFileSync(file, 'utf8');
}

function section(name) {
  console.log(`\n== ${name} ==`);
}

async function main() {
  const mod = await import(
    pathToFileURL(path.join(__dirname, 'reader-prefs.logic.ts')).href
  );
  const {
    DEFAULT_READER_PREFERENCES,
    READER_PREFS_STORAGE_KEY,
    appTextScale,
    clampReaderPreferences,
    mergeReaderPreferences,
    scaledDesignPx,
  } = mod;

  section('escala');
  assert.strictEqual(appTextScale(18), 1);
  assert.strictEqual(appTextScale(27), 1.5);
  assert.strictEqual(appTextScale(14), 14 / 18);
  assert.strictEqual(appTextScale(99), 28 / 18);
  assert.strictEqual(appTextScale(Number.NaN), 1);
  assert.strictEqual(scaledDesignPx(18, 26), 26);
  assert.strictEqual(scaledDesignPx(13, 26), (13 * 26) / 18);
  assert.strictEqual(scaledDesignPx(14, 26), (14 * 26) / 18);
  assert.strictEqual(scaledDesignPx(15, 26), (15 * 26) / 18);

  section('reinicio offline');
  const chosen = mergeReaderPreferences(DEFAULT_READER_PREFERENCES, {
    fontSizePx: 24,
  });
  const stored = JSON.stringify(chosen);
  const memory = new Map();
  memory.set(READER_PREFS_STORAGE_KEY, stored);
  assert.strictEqual(memory.get(READER_PREFS_STORAGE_KEY), stored);
  const restored = clampReaderPreferences(
    JSON.parse(memory.get(READER_PREFS_STORAGE_KEY)),
  );
  assert.strictEqual(restored.fontSizePx, 24);
  assert.strictEqual(appTextScale(restored.fontSizePx), 24 / 18);
  assert.strictEqual(scaledDesignPx(18, restored.fontSizePx), 24);
  assert.notStrictEqual(restored.fontSizePx, DEFAULT_READER_PREFERENCES.fontSizePx);

  section('misma preferencia en cada vista');
  const css = read('frontend/src/styles.css');
  const pasaje = read('frontend/src/app/components/pasaje/pasaje.component.css');
  const lector = read('frontend/src/app/components/lector/lector.component.css');
  const service = read('frontend/src/app/services/reader-preferences.service.ts');

  assert.match(css, /--app-text-scale:\s*1/);
  assert.match(
    css,
    /font-size:\s*calc\(16px \* var\(--app-text-scale,\s*1\)\)/,
  );
  assert.match(css, /\.rtxt\{[^}]*font-size:var\(--reader-font-size\)/);
  assert.match(css, /\.st\{[^}]*font-size:var\(--reader-font-size\)/);
  assert.match(css, /\.sx\{[^}]*font-size:calc\(13px \* var\(--app-text-scale,\s*1\)\)/);
  assert.match(css, /\.toc\{[^}]*font-size:calc\(14px \* var\(--app-text-scale,\s*1\)\)/);
  assert.match(css, /\.field\{[^}]*font-size:calc\(15px \* var\(--app-text-scale,\s*1\)\)/);
  assert.match(css, /\.fs13\{[^}]*font-size:calc\(13px \* var\(--app-text-scale,\s*1\)\)/);
  assert.match(css, /\.setrow\{[^}]*font-size:calc\(14px \* var\(--app-text-scale,\s*1\)\)/);
  assert.match(css, /\.seth\{[^}]*var\(--app-text-scale/);
  assert.match(css, /\.profname\{[^}]*var\(--app-text-scale/);
  assert.match(pasaje, /font-size:\s*var\(--reader-font-size\)/);
  assert.match(lector, /\.cite-quick-context-verse\s*\{[^}]*font-size:\s*var\(--reader-font-size\)/);
  assert.match(service, /setProperty\(\s*'--app-text-scale'/);
  assert.match(service, /localStorage\.setItem\(READER_PREFS_STORAGE_KEY/);
  assert.match(service, /appTextScale\(/);

  const size = restored.fontSizePx;
  const surfaces = {
    lector: scaledDesignPx(18, size),
    listas: scaledDesignPx(18, size),
    indice: scaledDesignPx(14, size),
    busqueda: scaledDesignPx(15, size),
    lecturaRapida: scaledDesignPx(18, size),
    origen: scaledDesignPx(13, size),
    ajustes: scaledDesignPx(14, size),
  };
  assert.strictEqual(surfaces.lector, 24);
  assert.strictEqual(surfaces.listas, 24);
  assert.strictEqual(surfaces.lecturaRapida, 24);
  assert.ok(surfaces.indice > 14);
  assert.ok(surfaces.busqueda > 15);
  assert.ok(surfaces.origen > 13);
  assert.ok(surfaces.ajustes > 14);
  console.log(surfaces);
  console.log('app-text-scale.behavior: ok');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
