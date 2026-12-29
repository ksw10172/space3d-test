import test from 'node:test';
import assert from 'node:assert/strict';
import { findOutline, fitFrame, orientFrame, predictCorners, SHAPES } from '../src/core/frame.js';

const near = (a, b, tolerance = 1e-9) => assert.ok(Math.hypot(a.x - b.x, a.z - b.z) < tolerance, JSON.stringify([a, b]));
const place = ({ x, z }) => ({ x: 7 - 3 * z, z: -2 + 3 * x });

function drawing(points, { w = 240, h = 180, gap = null, noise = 0 } = {}) {
  const gray = new Float32Array(w * h).fill(220);
  points.forEach((a, i) => {
    const b = points[(i + 1) % points.length];
    const steps = 400;
    for (let s = 0; s <= steps; s++) {
      if (gap && gap.side === i && s / steps > gap.from && s / steps < gap.to) continue;
      const x = Math.round(a.x + (b.x - a.x) * s / steps);
      const y = Math.round(a.z + (b.z - a.z) * s / steps);
      for (const [dx, dy] of [[0, 0], [1, 0], [0, 1]]) gray[(y + dy) * w + x + dx] = 40;
    }
  });
  for (let i = 0; i < gray.length; i++) gray[i] += noise * Math.sin(i * 12.9898) + (i % w) * .15;
  return [gray, w, h];
}

test('two corners fix the turn, size and place of the frame', () => {
  const fit = fitFrame(SHAPES.lshape, SHAPES.lshape.slice(0, 2).map(place));
  SHAPES.lshape.forEach(p => {
    near(fit.apply(p), place(p));
    near(fit.invert(place(p)), p);
  });
  assert.ok(Math.abs(fit.angle - Math.PI / 2) < 1e-9);
});

test('measured corners are kept as measured', () => {
  const measured = [place(SHAPES.rect[0]), place(SHAPES.rect[1]), { x: 100, z: 100 }];
  const corners = predictCorners(SHAPES.rect, measured);
  assert.equal(corners.length, 4);
  near(corners[2], { x: 100, z: 100 });
});

test('walking the other way round flips the order, not the room', () => {
  const inside = { x: 2, z: 1 };
  assert.equal(orientFrame(SHAPES.rect, [{ x: 0, z: 0 }, { x: 4, z: 0 }], inside), SHAPES.rect);
  const back = orientFrame(SHAPES.rect, [{ x: 0, z: 0 }, { x: 0, z: 3 }], inside);
  near(back[1], SHAPES.rect[3]);
  near(predictCorners(back, [{ x: 0, z: 0 }, { x: 0, z: 3 }])[3], { x: 3.9, z: 0 });
});

test('a drawn room is found, also with a door gap and uneven light', () => {
  const rect = [{ x: 40, z: 30 }, { x: 200, z: 30 }, { x: 200, z: 150 }, { x: 40, z: 150 }];
  const lshape = [{ x: 40, z: 30 }, { x: 200, z: 30 }, { x: 200, z: 90 }, { x: 120, z: 90 }, { x: 120, z: 150 }, { x: 40, z: 150 }];
  for (const [shape, options] of [[rect, {}], [lshape, { noise: 5 }], [rect, { gap: { side: 1, from: .4, to: .48 } }]]) {
    const found = findOutline(...drawing(shape, options));
    assert.equal(found?.length, shape.length);
    for (const corner of shape) assert.ok(found.some(p => Math.hypot(p.x - corner.x, p.z - corner.z) < 12));
  }
});

test('a blank picture gives no outline', () => {
  assert.equal(findOutline(new Float32Array(240 * 180).fill(200), 240, 180), null);
});

test('an open side stays the same side when the order flips', () => {
  const frame = SHAPES.rect.map((p, i) => ({ ...p, open: i === 0 }));
  const back = orientFrame(frame, [{ x: 0, z: 0 }, { x: 0, z: 3 }], { x: 2, z: 1 });
  assert.deepEqual(back.map(p => p.open), [false, false, false, true]);
});
