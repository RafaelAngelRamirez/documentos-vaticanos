/**
 * Deterministic santoral coverage: every MM-DD of a leap year has ≥1 ficha,
 * feastDays are real calendar dates, and undated fichas keep identity.
 *
 * Run: node scripts-descarga/santoral_coverage.test.js
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const REPO = path.resolve(__dirname, '..');
const ROOTS = [
  path.join(REPO, 'documentos/corpus/santoral/manifest.json'),
  path.join(REPO, 'frontend/src/assets/corpus/santoral/manifest.json'),
];
const OVERLAY = path.join(__dirname, 'santoral_coverage_overlay.json');

const FEAST_RE = /^(\d{2})-(\d{2})$/;
const LEAP_DAYS_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

function leapYearKeys() {
  const keys = [];
  for (let m = 1; m <= 12; m++) {
    for (let d = 1; d <= LEAP_DAYS_IN_MONTH[m - 1]; d++) {
      keys.push(
        `${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
      );
    }
  }
  return keys;
}

function isValidFeastDay(raw) {
  if (typeof raw !== 'string') return false;
  const m = raw.match(FEAST_RE);
  if (!m) return false;
  const mm = Number(m[1]);
  const dd = Number(m[2]);
  if (mm < 1 || mm > 12) return false;
  return dd >= 1 && dd <= LEAP_DAYS_IN_MONTH[mm - 1];
}

function loadPack(file) {
  assert.ok(fs.existsSync(file), `missing ${file}`);
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function main() {
  const packs = ROOTS.map(loadPack);
  const a = packs[0];
  const b = packs[1];
  assert.strictEqual(a.saints.length, b.saints.length, 'dual-write count');
  assert.deepStrictEqual(
    a.saints.map((s) => s.id).sort(),
    b.saints.map((s) => s.id).sort(),
    'dual-write ids',
  );

  const ids = new Set();
  const covered = new Map();
  const undated = [];

  for (const s of a.saints) {
    assert.ok(s && typeof s.id === 'string' && s.id.length > 0, 'saint id');
    assert.ok(!ids.has(s.id), `duplicate id ${s.id}`);
    ids.add(s.id);
    assert.ok(typeof s.name === 'string' && s.name.trim(), `name ${s.id}`);

    const feast = s.feastDays;
    if (!feast || !feast.length) {
      undated.push(s);
      continue;
    }
    assert.ok(Array.isArray(feast), `feastDays array ${s.id}`);
    const seen = new Set();
    for (const day of feast) {
      assert.ok(isValidFeastDay(day), `invalid feastDay ${s.id} ${day}`);
      assert.ok(!seen.has(day), `repeated feastDay ${s.id} ${day}`);
      seen.add(day);
      if (!covered.has(day)) covered.set(day, []);
      covered.get(day).push(s.id);
    }
  }

  const year = leapYearKeys();
  assert.strictEqual(year.length, 366, 'leap year has 366 days');
  const missing = year.filter((k) => !covered.has(k));
  assert.deepStrictEqual(missing, [], `days without ficha: ${missing.join(',')}`);
  assert.ok(covered.has('02-29'), '29 February covered');

  for (const s of undated) {
    const bio = (s.bio || '').trim();
    const docs = Array.isArray(s.documentIds) ? s.documentIds : [];
    assert.ok(
      bio.length >= 40 || docs.length > 0,
      `undated ficha ${s.id} needs bio or documentIds`,
    );
    assert.ok(
      s.sourceUrl || docs.length > 0,
      `undated ficha ${s.id} needs sourceUrl or documentIds`,
    );
  }

  const overlay = JSON.parse(fs.readFileSync(OVERLAY, 'utf8'));
  for (const saint of overlay.addSaints || []) {
    const found = a.saints.find((s) => s.id === saint.id);
    assert.ok(found, `overlay saint missing from pack: ${saint.id}`);
    for (const day of saint.feastDays || []) {
      assert.ok(
        (found.feastDays || []).includes(day),
        `${saint.id} missing overlay day ${day}`,
      );
    }
  }
  for (const [id, days] of Object.entries(overlay.feastDaysById || {})) {
    const found = a.saints.find((s) => s.id === id);
    assert.ok(found, `overlay feast patch missing ficha ${id}`);
    for (const day of days) {
      assert.ok(
        (found.feastDays || []).includes(day),
        `${id} missing patched day ${day}`,
      );
    }
  }

  const gapDays = {
    '02-10': 'escolastica',
    '07-07': 'panteno-de-alejandria',
    '09-09': 'pedro-claver',
    '10-02': 'angeles-custodios',
    '12-13': 'lucia-de-siracusa',
  };
  for (const [day, id] of Object.entries(gapDays)) {
    assert.ok(
      (covered.get(day) || []).includes(id),
      `${day} must include ${id}`,
    );
  }

  console.log('ok santoral-coverage');
  console.log(
    JSON.stringify({
      saints: a.saints.length,
      withFeast: a.saints.length - undated.length,
      withoutFeast: undated.length,
      undatedIds: undated.map((s) => s.id).sort(),
      coveredDays: covered.size,
      leapDays: year.length,
      feb29: covered.get('02-29'),
      gapsFilled: gapDays,
    }),
  );
}

main();
