import assert from 'node:assert/strict';
import test from 'node:test';
import {
  area, closeLoop, cornerFromWalls, estimateFloor, isSimple, formatFtIn, formatM,
  perimeter, pickSample, rayFloor, wallLengths,
} from '../src/core/geometry.js';
import { parseLength } from '../src/core/report.js';

const p = (x, z) => ({ x, z });
const rectangle = [p(0, 0), p(5, 0), p(5, 4), p(0, 4)];
const near = (actual, expected, tolerance = 1e-9) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} vs ${expected}`);

test('rayFloor finds the forward intersection and reports metric distance', () => {
  const origin = { x: 1, y: 2, z: 3 };
  const hit = rayFloor(origin, { x: 0, y: -2, z: 2 }, 1);
  assert.deepEqual(p(hit.x, hit.z), p(1, 4));
  near(hit.distance, Math.SQRT2);
  near(hit.downAngleDeg, 45);
  assert.equal(rayFloor(origin, { x: 0, y: 0, z: 1 }, 1), null);
  assert.equal(rayFloor(origin, { x: 0, y: -1, z: 0 }, 3), null);
  assert.equal(rayFloor(origin, { x: 0, y: 1, z: 0 }, 3), null);
});

test('estimateFloor uses the lowest qualifying upward cluster despite chair samples', () => {
  const cluster = (count, y, normalY = 1) =>
    Array.from({ length: count }, (_, i) => ({ y: y + (i % 3 - 1) * 0.005, normalY }));
  const samples = [
    ...cluster(4, -0.4), ...cluster(30, 0.02), ...cluster(55, 0.46), ...cluster(50, -1, 0.9),
  ].reverse();
  const floor = estimateFloor(samples);
  near(floor.y, 0.02);
  near(floor.spread, 0.01);
  assert.equal(floor.count, 30);
  assert.equal(floor.ready, true);
  assert.equal(estimateFloor(cluster(29, 0)).ready, false);
  assert.equal(estimateFloor([]).ready, false);
  assert.equal(estimateFloor(Array.from({ length: 30 }, (_, i) => ({
    y: i / 1000, normalY: 1,
  }))).ready, false);
});

test('pickSample includes window endpoints and ignores press rebound', () => {
  const samples = [599, 600, 675, 750, 825, 900, 901, 1000, 1100]
    .map((t, i) => ({ t, x: i, z: 10 - i })).reverse();
  const picked = pickSample(samples, 1000);
  assert.equal(picked.count, 5);
  assert.deepEqual(p(picked.x, picked.z), p(3, 7));
  assert.ok(picked.spread > 0);
  assert.equal(pickSample(samples.filter(({ t }) => t !== 900), 1000), null);
});

test('cornerFromWalls extends both wall lines and rejects near-parallel walls', () => {
  assert.deepEqual(cornerFromWalls(p(1, 0), p(2, 0), p(0, 1), p(0, 2)), p(0, 0));
  assert.equal(cornerFromWalls(p(0, 0), p(1, 0), p(0, 1), p(-1, 1.1)), null);
  assert.equal(cornerFromWalls(p(0, 0), p(0, 0), p(0, 1), p(0, 2)), null);
});

test('closeLoop checks both perimeter closure and individual wall changes', () => {
  const small = closeLoop(rectangle, p(0.08, 0));
  assert.equal(small.useAdjusted, true);
  assert.deepEqual(small.raw, rectangle);
  near(small.adjusted[1].x, 4.98);
  const local = closeLoop(rectangle, p(0, 0.3));
  assert.ok(local.errorPct < 3);
  assert.ok(local.maxWallChangePct > 3);
  assert.equal(local.useAdjusted, false);
  const large = closeLoop(rectangle, p(0.55, 0));
  assert.ok(large.errorPct > 3);
  assert.equal(large.useAdjusted, false);
  const boundary = closeLoop(rectangle, p(0, 0.16));
  near(boundary.maxWallChangePct, 3);
  assert.equal(boundary.useAdjusted, true);
  assert.deepEqual(rectangle, [p(0, 0), p(5, 0), p(5, 4), p(0, 4)]);
});

test('area and dimensions handle concave rooms and either winding', () => {
  const lshape = [p(0, 0), p(6, 0), p(6, 3), p(3, 3), p(3, 5), p(0, 5)];
  assert.equal(area(lshape), 24);
  assert.equal(area([...lshape].reverse()), 24);
  assert.deepEqual(wallLengths(rectangle), [5, 4, 5, 4]);
  assert.equal(perimeter(rectangle), 18);
  assert.equal(isSimple(lshape), true);
  assert.equal(isSimple([p(0, 0), p(2, 2), p(0, 2), p(2, 0)]), false);
  assert.equal(isSimple([p(0, 0), p(3, 0), p(2, 0), p(2, 2), p(0, 2)]), false);
});

test('metric and imperial displays round-trip at their displayed precision', () => {
  assert.equal(formatFtIn(0.3048), `1'0"`);
  assert.equal(formatFtIn(11.75 * 0.0254), `1'0"`);
  for (const length of [0.1, 0.3048, 1.2345, 3.52, 5]) {
    near(parseLength(formatM(length)), length, 0.005 + 1e-9);
    near(parseLength(formatFtIn(length)), length, 0.0127 + 1e-9);
  }
});
