import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { clashes, overlaps, readPlan, settle } from '../src/plan/layout.js';

const room = { width: 4, depth: 3 };
const piece = values => ({ id: 0, kind: 'box', width: 1, depth: 1, height: 1, x: 0, z: 0, turn: 0, ...values });

test('the example room is complete and nothing overlaps', () => {
  const raw = JSON.parse(readFileSync(new URL('../rooms/example.json', import.meta.url)));
  const plan = readPlan(raw);
  assert.equal(plan.items.length, raw.items.length);
  for (const [i, item] of plan.items.entries()) {
    assert.equal(item.kind, raw.items[i].kind);
    assert.deepEqual(clashes(plan.items, item).map(({ name }) => name), [], item.name);
  }
});

test('furniture stays inside and sits flush near a wall', () => {
  assert.equal(settle(room, piece({ x: 9 })).x, 1.5);
  assert.equal(settle(room, piece({ x: -1.45 })).x, -1.5);
  assert.equal(settle(room, piece({ x: 1.3 })).x, 1.3);
  assert.ok(Math.abs(settle(room, piece({ width: 2, depth: .5, turn: 90, x: 9 })).x - 1.75) < 1e-9);
  assert.equal(settle(room, piece({ width: 5, x: 1 })).x, 0);
});

test('overlap follows the turn and ignores rugs', () => {
  assert.equal(overlaps(piece(), piece({ x: 1 })), false);
  assert.equal(overlaps(piece(), piece({ x: .9 })), true);
  assert.equal(overlaps(piece(), piece({ x: 1.1, turn: 45 })), true);
  assert.equal(overlaps(piece(), piece({ x: .9, z: .9 })), true);
  assert.equal(overlaps(piece({ turn: 45 }), piece({ x: .9, z: .9, turn: 45 })), false);
  assert.equal(overlaps(piece(), piece({ kind: 'rug' })), false);
});

test('a broken room file is refused or made safe', () => {
  for (const raw of [null, 3, {}, { room: {}, items: [] }, { room: { width: 'a', depth: 3 }, items: [] }]) assert.equal(readPlan(raw), null);
  const { room: safe, items } = readPlan({ room: { width: 4, depth: 3, wall: 'url(x)', openings: [{ wall: 'roof' }, null] }, items: [null, { kind: 'constructor', width: 'x', x: 99 }] });
  assert.deepEqual([safe.wall, safe.openings.length, items.length, items[0].kind, items[0].width], ['#e9e4d8', 0, 1, 'box', .6]);
  assert.ok(items[0].x <= 2);
});
