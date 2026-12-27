/**
 * Sleep timer de la lectura en voz alta.
 * Run: bash ../scripts/node-strip-types.sh src/app/services/read-aloud-sleep.logic.test.js
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const HERE = __dirname;
const LOGIC = path.join(HERE, 'read-aloud-sleep.logic.ts');
const LECTOR = path.resolve(HERE, '../components/lector/lector.component.ts');
const HTML = path.resolve(HERE, '../components/lector/lector.component.html');

async function main() {
  assert.ok(fs.existsSync(LOGIC));
  const lector = fs.readFileSync(LECTOR, 'utf8');
  const html = fs.readFileSync(HTML, 'utf8');
  assert.ok(lector.includes('cycleSleep'), 'lector cycles the sleep pill');
  assert.ok(lector.includes('clearSleepTimer'), 'lector clears orphan timers');
  assert.ok(html.includes('data-narr="sleep"'), 'sleep control is in the bar');
  assert.ok(html.includes('cycleSleep()'), 'sleep pill is wired');

  const sleep = await import(pathToFileURL(LOGIC).href + `?t=${Date.now()}`);
  assert.deepStrictEqual(
    [...sleep.READ_ALOUD_SLEEP_MODES],
    ['off', 10, 15, 30, 45, 60, 'paragraph'],
  );
  assert.strictEqual(sleep.nextSleepMode('off'), 10);
  assert.strictEqual(sleep.nextSleepMode(10), 15);
  assert.strictEqual(sleep.nextSleepMode(60), 'paragraph');
  assert.strictEqual(sleep.nextSleepMode('paragraph'), 'off');
  assert.strictEqual(sleep.normalizeSleepMode(99), 'off');
  assert.strictEqual(sleep.sleepDurationMs(15), 15 * 60 * 1000);
  assert.strictEqual(sleep.sleepDurationMs('off'), null);
  assert.strictEqual(sleep.sleepDurationMs('paragraph'), null);
  assert.strictEqual(sleep.sleepStopsAfterParagraph('paragraph'), true);
  assert.strictEqual(sleep.sleepStopsAfterParagraph(10), false);
  assert.strictEqual(
    sleep.sleepFireIsCurrent({
      liveId: 3,
      firedId: 3,
      mode: 10,
      phase: 'playing',
    }),
    true,
  );
  assert.strictEqual(
    sleep.sleepFireIsCurrent({
      liveId: 4,
      firedId: 3,
      mode: 10,
      phase: 'playing',
    }),
    false,
    'stale timer does not pause',
  );
  assert.strictEqual(
    sleep.sleepFireIsCurrent({
      liveId: 3,
      firedId: 3,
      mode: 10,
      phase: 'paused',
    }),
    false,
  );
  assert.strictEqual(
    sleep.sleepPauseAfterUtterance({
      mode: 'paragraph',
      finished: true,
      phase: 'playing',
    }),
    true,
  );
  assert.strictEqual(
    sleep.sleepPauseAfterUtterance({
      mode: 10,
      finished: true,
      phase: 'playing',
    }),
    false,
  );
  assert.strictEqual(sleep.sleepPillLabel('off', 'Dormir'), 'Dormir');
  assert.strictEqual(sleep.sleepPillLabel(30, 'Dormir'), '30m');
  assert.strictEqual(sleep.sleepPillLabel('paragraph', 'Dormir'), '¶');

  console.log('read-aloud-sleep.logic.test.js: ok');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
