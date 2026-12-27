/**
 * Capa 2: verificador local, exclusión de Biblia y abstención.
 *
 * Desde frontend/:
 *   bash ../scripts/node-strip-types.sh src/app/core/search/byok-synthesis.logic.test.js
 */

const assert = require('assert');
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
          } catch {}
        }
        return nextResolve(specifier, context);
      }
    `),
  pathToFileURL(__filename),
);

(async () => {
  const byok = await import(
    pathToFileURL(path.join(__dirname, 'byok-synthesis.logic.ts')).href
  );

  const cic = {
    id: 'cic-es#4080',
    documentId: 'cic-es',
    unitIndex: 4080,
    text: 'El aborto directo, es decir, querido como un fin o como un medio, es siempre un desorden moral grave.',
  };
  const bible = {
    id: 'bible-pueblo-de-dios-es#30680',
    documentId: 'bible-pueblo-de-dios-es',
    unitIndex: 30680,
    text: 'Porque tanto amó Dios al mundo, que dio a su Hijo único.',
  };

  const selected = byok.selectPassagesForProvider([cic, bible]);
  assert.strictEqual(selected.send.length, 1);
  assert.strictEqual(selected.send[0].id, cic.id);
  assert.strictEqual(selected.excludedBible.length, 1);
  assert.ok(selected.warning);

  const included = byok.selectPassagesForProvider([cic, bible], {
    includeBible: true,
  });
  assert.strictEqual(included.send.length, 2);
  assert.strictEqual(included.warning, null);

  const prompt = byok.buildByokPrompt('aborto', selected.send);
  assert.ok(prompt.user.includes('[cic-es#4080]'));
  assert.ok(!prompt.user.includes('http'));
  const body = byok.byokChatBody(prompt);
  assert.strictEqual(body.temperature, 0);
  assert.ok(!JSON.stringify(body).includes('search'));

  const good = byok.finalizeByokSynthesis(
    JSON.stringify({
      abstain: false,
      claims: [
        {
          text: 'El aborto directo es un desorden grave.',
          quote: 'es siempre un desorden moral grave',
          passageId: 'cic-es#4080',
        },
        {
          text: 'Invención',
          quote: 'texto que no está',
          passageId: 'cic-es#4080',
        },
      ],
    }),
    selected.send,
  );
  assert.strictEqual(good.abstain, false);
  assert.strictEqual(good.claims.length, 1);
  assert.strictEqual(good.dropped, 1);
  assert.strictEqual(good.label, 'Síntesis IA');

  const bad = byok.finalizeByokSynthesis(
    JSON.stringify({
      abstain: false,
      claims: [
        {
          text: 'Sin cita válida',
          quote: 'no aparece',
          passageId: 'cic-es#4080',
        },
      ],
    }),
    selected.send,
  );
  assert.strictEqual(bad.abstain, true);
  assert.strictEqual(bad.claims.length, 0);

  const abstain = byok.finalizeByokSynthesis(
    '{"abstain":true,"claims":[]}',
    selected.send,
  );
  assert.strictEqual(abstain.abstain, true);

  assert.strictEqual(
    byok.redactSecret('Bearer xai-secret-key', 'xai-secret-key'),
    'Bearer [clave]',
  );

  console.log('byok-synthesis.logic.test.js ok');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
