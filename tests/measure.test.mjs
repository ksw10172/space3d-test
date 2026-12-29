import test from 'node:test';
import assert from 'node:assert/strict';
import { isZUp, measure } from '../src/scan/measure.js';

const near = (actual, expected, within = .03) => assert.ok(Math.abs(actual - expected) < within, `${actual} is not close to ${expected}`);

// One flat rectangle split into small triangles, wound so that it faces along cross(u, v).
function sheet(from, u, v, { steps = 32, noise = 0 } = {}) {
  const out = [];
  let seed = 7;
  const jitter = () => (seed = seed * 16807 % 2147483647, (seed / 2147483647 - .5) * 2 * noise);
  const grid = Array.from({ length: steps + 1 }, (_, i) => Array.from({ length: steps + 1 }, (_, j) =>
    from.map((p, k) => p + u[k] * i / steps + v[k] * j / steps + jitter())));
  for (let i = 0; i < steps; i++) for (let j = 0; j < steps; j++) {
    const [a, b, c, d] = [grid[i][j], grid[i + 1][j], grid[i + 1][j + 1], grid[i][j + 1]];
    out.push(...a, ...b, ...c, ...a, ...c, ...d);
  }
  return out;
}

const room = (w, d, h, options) => [
  ...sheet([0, 0, 0], [0, 0, d], [w, 0, 0], options),
  ...sheet([0, h, 0], [w, 0, 0], [0, 0, d], options),
  ...sheet([0, 0, 0], [0, h, 0], [0, 0, d], options),
  ...sheet([w, 0, 0], [0, 0, d], [0, h, 0], options),
  ...sheet([0, 0, 0], [w, 0, 0], [0, h, 0], options),
  ...sheet([0, 0, d], [0, h, 0], [w, 0, 0], options)
];

function turn(points, degrees, [dx, dy, dz] = [0, 0, 0]) {
  const [c, s] = [Math.cos(degrees * Math.PI / 180), Math.sin(degrees * Math.PI / 180)];
  const out = new Float32Array(points.length);
  for (let i = 0; i < points.length; i += 3) {
    out.set([points[i] * c - points[i + 2] * s + dx, points[i + 1] + dy, points[i] * s + points[i + 2] * c + dz], i);
  }
  return out;
}
const sides = found => [found.width, found.depth].sort((a, b) => a - b);

test('measures a turned, slightly bumpy room', () => {
  for (const degrees of [0, 23, 45, 89.6, 140]) {
    const found = measure(turn(room(4.2, 5.6, 2.4, { noise: .008 }), degrees, [3, -1.3, -7]));
    near(sides(found)[0], 4.2);
    near(sides(found)[1], 5.6);
    near(found.height, 2.4);
    near(found.floor, -1.3);
  }
});

test('a cupboard and a table do not shorten the room', () => {
  const cupboard = sheet([.6, 0, 1], [0, 2, 0], [0, 0, 1.4]);
  const table = sheet([2, .75, 2], [0, 0, 1], [1.6, 0, 0]);
  const found = measure(turn([...room(4, 5, 2.5), ...cupboard, ...table], 12));
  near(sides(found)[0], 4);
  near(sides(found)[1], 5);
  near(found.floor, 0);
});

test('an inside-out file gives the same sizes', () => {
  const points = room(4, 5, 2.5);
  for (let i = 0; i < points.length; i += 9) {
    const second = points.slice(i + 3, i + 6);
    points.splice(i + 3, 6, ...points.slice(i + 6, i + 9), ...second);
  }
  const found = measure(turn(points, 30));
  assert.equal(found.flipped, true);
  near(sides(found)[0], 4);
  near(found.height, 2.5);
});

test('leaves out what was not scanned', () => {
  const partial = [
    ...sheet([0, 0, 0], [0, 0, 5], [4, 0, 0]),
    ...sheet([0, 0, 0], [0, 2.5, 0], [0, 0, 5]),
    ...sheet([0, 0, 0], [4, 0, 0], [0, 2.5, 0])
  ];
  const found = measure(new Float32Array(partial));
  assert.deepEqual([found.width, found.depth, found.height], [null, null, null]);
});

test('spots a file whose z axis points up', () => {
  const points = turn(room(4, 5, 2.5), 20);
  assert.equal(isZUp(points), false);
  const upright = new Float32Array(points.length);
  for (let i = 0; i < points.length; i += 3) upright.set([points[i], -points[i + 2], points[i + 1]], i);
  assert.equal(isZUp(upright), true);
});

test('an empty file gives nothing', () => assert.equal(measure(new Float32Array(0)), null));

test('a drawn room model is measured between the inner faces of its walls', () => {
  const block = ([x0, y0, z0], [x1, y1, z1]) => room(x1 - x0, z1 - z0, y1 - y0, { steps: 1 })
    .reduce((out, _, i, all) => {
      if (i % 9) return out;
      const [a, b, c] = [0, 3, 6].map(k => [all[i + k] + x0, all[i + k + 1] + y0, all[i + k + 2] + z0]);
      return out.concat(a, c, b);
    }, []);
  const walls = [
    ...block([-.16, 0, 0], [0, 2.7, 4.3]), ...block([6.1, 0, 0], [6.26, 2.7, 4.3]),
    ...block([0, 0, -.16], [6.1, 2.7, 0]), ...block([0, 0, 4.3], [6.1, 2.7, 4.46])
  ];
  const table = block([2, .1, 1], [3.6, .75, 1.8]);
  const points = turn([...walls, ...table], 33);
  const flags = Uint8Array.from({ length: points.length / 9 }, (_, i) => (i < walls.length / 9 ? 1 : 0));
  for (const found of [measure(points, flags), measure(points)]) {
    near(sides(found)[0], 4.3, .005);
    near(sides(found)[1], 6.1, .005);
    near(found.height, 2.7, .005);
  }
});
