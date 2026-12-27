/**
 * Motor nativo: Piper si el ONNX de la escucha está; si no, TTS de Android.
 * Run: node --experimental-strip-types src/app/services/dv-tts.logic.test.js
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const HERE = __dirname;
const LOGIC = path.join(HERE, 'dv-tts.logic.ts');
const NARRATOR = path.join(HERE, 'narrator.service.ts');
const FG = path.join(HERE, 'narracion-fg.service.ts');

async function main() {
  const logic = await import(pathToFileURL(LOGIC).href + `?t=${Date.now()}`);
  assert.strictEqual(logic.planNativeEngine({ piperReady: false }), 'android');
  assert.strictEqual(logic.planNativeEngine({ piperReady: true }), 'piper');
  assert.strictEqual(
    logic.planNativeEngine({
      piperReady: true,
      voiceId: 'piper:es_AR-daniela-high',
    }),
    'piper',
  );
  assert.strictEqual(
    logic.planNativeEngine({ piperReady: true, voiceId: 'es-mx-local' }),
    'android',
  );
  assert.strictEqual(logic.piperCatalogVoice().lang, 'es-AR');
  assert.ok(logic.isPiperVoiceId('piper:es_AR-daniela-high'));

  const narrator = fs.readFileSync(NARRATOR, 'utf8');
  assert.ok(narrator.includes('DvTts'), 'APK habla por el plugin DvTts');
  assert.ok(narrator.includes('planNativeEngine'), 'elige Piper o el TTS de Android');
  assert.ok(
    narrator.includes('setSession'),
    'la sesión nativa publica MediaSession',
  );
  const fg = fs.readFileSync(FG, 'utf8');
  assert.ok(fg.includes('DvTts'), 'el servicio en primer plano usa la sesión de medios');
  assert.ok(
    !fg.includes("phase: 'idle'"),
    'stop del servicio no retira la sesión: la pausa deja los controles',
  );

  console.log('dv-tts logic tests passed');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
