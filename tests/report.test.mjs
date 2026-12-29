import assert from 'node:assert/strict';
import test from 'node:test';
import { buildResult, grade, parseLength, toCSV } from '../src/core/report.js';

const corners = [{ x: 0, z: 0 }, { x: 3, z: 0 }, { x: 3, z: 4 }, { x: 0, z: 4 }];
const result = () => buildResult({
  type: 'home', corners, rawCorners: corners, closure: { error: 0 },
  coverage: { ratio: 0.5 }, floor: { y: 0 }, device: 'S22',
  createdAt: '2026-12-29T00:00:00.000Z',
});

test('parseLength accepts metric and imperial input and rejects malformed lengths', () => {
  for (const input of ['3.52', '3.52m', '352cm', ' 352 CM ']) {
    assert.equal(parseLength(input), 3.52);
  }
  for (const input of [`11'6"`, '11ft 6in', '11′ 6″']) {
    assert.ok(Math.abs(parseLength(input) - 3.5052) < 1e-9);
  }
  for (const input of ['', '0', '-2m', '3.2.1', '352 mm', '1ft 12in', 'junk', null]) {
    assert.equal(parseLength(input), null, String(input));
  }
});

test('a missing tape wall keeps overall pass null and diagonals do not decide it', () => {
  const saved = result();
  assert.equal(JSON.parse(JSON.stringify(saved)).version, 1);
  const partial = grade(saved, { walls: [3, null, 2.7, 4], diagonals: [{ from: 0, to: 2, m: 4 }] });
  assert.deepEqual(partial.walls[1], { index: 1, app: 4, tape: null, errorPct: null, pass: null });
  assert.equal(partial.walls[2].pass, false);
  assert.equal(partial.pass, null);
  assert.equal(partial.diagonals[0].app, 5);
  assert.equal(partial.diagonals[0].errorPct, 25);
  const full = grade(saved, { walls: [3, 4, 3, 4], diagonals: [{ from: 0, to: 2, m: 4 }] });
  assert.equal(full.pass, true);
  assert.equal(grade(saved, { walls: [3, 4, 2.7, 4], diagonals: [] }).pass, false);
  assert.equal(grade(saved, { walls: [3, 4, 3, 4], diagonals: [{ from: 0, to: 2, m: null }] })
    .diagonals[0].errorPct, null);
});

test('CSV includes wall and diagonal results and escapes quoted metadata', () => {
  const saved = { ...result(), device: 'Phone, "test"' };
  const scored = grade(saved, { walls: [3, null, 3, 4], diagonals: [{ from: 0, to: 2, m: 4 }] });
  const csv = toCSV(saved, scored);
  assert.match(csv, /"Phone, ""test"""/);
  const rows = csv.trimEnd().split(/\r?\n/);
  assert.ok(rows.includes('wall,0,,,3,3,0,true,,'));
  assert.ok(rows.includes('wall,1,,,4,,,,,'));
  assert.ok(rows.includes('diagonal,,0,2,5,4,25,,,'));
  assert.doesNotMatch(csv, /\b(?:null|undefined|NaN)\b/);
});
