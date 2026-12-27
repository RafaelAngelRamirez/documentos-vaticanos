/**
 * Seguir párrafo/oración y auto-scroll que no pelea con el manual.
 * Run: bash ../scripts/node-strip-types.sh src/app/services/read-aloud-follow.logic.test.js
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const HERE = __dirname;
const LOGIC = path.join(HERE, 'read-aloud-follow.logic.ts');
const LECTOR = path.resolve(HERE, '../components/lector/lector.component.ts');
const MEDIA = path.join(HERE, 'read-aloud-media.logic.ts');

async function main() {
  assert.ok(fs.existsSync(LOGIC));
  const lector = fs.readFileSync(LECTOR, 'utf8');
  assert.ok(lector.includes('shouldAutoScroll'), 'lector asks follow logic before scrolling');
  assert.ok(lector.includes('followAfterScroll'), 'manual scroll can release follow');
  const media = fs.readFileSync(MEDIA, 'utf8');
  assert.ok(media.includes('planMediaSession'), 'media session stays in read-aloud-media');

  const follow = await import(pathToFileURL(LOGIC).href + `?t=${Date.now()}`);
  const para = 'Dios es bueno. La fe salva. Amén.';
  const sentences = follow.splitSpeechSentences(para);
  assert.strictEqual(sentences.length, 3);
  assert.strictEqual(sentences[0].text, 'Dios es bueno.');
  assert.strictEqual(follow.sentenceHighlightAllowed(sentences, para.length), true);
  assert.strictEqual(follow.sentenceIndexAtChar(sentences, 0), 0);
  assert.strictEqual(
    follow.sentenceIndexAtChar(sentences, para.indexOf('La fe')),
    1,
  );
  const one = follow.splitSpeechSentences('PARTE PRIMERA');
  assert.strictEqual(one.length, 1);
  assert.strictEqual(follow.sentenceHighlightAllowed(one, 13), false);

  let state = follow.initialFollowScroll();
  assert.strictEqual(state.follow, true);
  state = follow.followAfterScroll({
    state,
    fromNarrator: true,
    activeVisible: false,
  });
  assert.strictEqual(state.follow, true, 'programmatic scroll keeps follow');
  state = follow.followAfterScroll({
    state,
    fromNarrator: false,
    activeVisible: false,
  });
  assert.strictEqual(state.follow, false);
  assert.strictEqual(state.userAway, true);
  assert.strictEqual(
    follow.shouldAutoScroll({
      follow: state.follow,
      planFollow: true,
      screenOff: false,
    }),
    false,
  );
  state = follow.followAfterTransport();
  assert.strictEqual(state.follow, true);
  assert.strictEqual(
    follow.shouldAutoScroll({
      follow: true,
      planFollow: true,
      screenOff: true,
    }),
    false,
  );
  state = follow.followAfterScroll({
    state: { follow: false, userAway: true },
    fromNarrator: false,
    activeVisible: true,
  });
  assert.strictEqual(state.follow, true, 'coming back to the paragraph resumes follow');

  console.log('read-aloud-follow.logic.test.js: ok');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
