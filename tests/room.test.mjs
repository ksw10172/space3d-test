import assert from 'node:assert/strict';
import test from 'node:test';
import { createSim } from '../src/sim/room.js';
import { pickSample } from '../src/core/geometry.js';

test('seeded taps repeat and use the raised floor to shorten the sightline', () => {
  const options = { room: 'rect', seed: 12, floorErr: 0.07, aimSdDeg: 0, drift: 0, jitter: 0 };
  const sim = createSim(options);
  assert.deepEqual(createSim(options), sim);
  assert.ok(Math.abs(sim.floorEstimate.y - sim.floorY - 0.07) < 1e-9);
  assert.equal(sim.cornerTaps.length, 4);
  for (const [i, { samples, pressT }] of sim.cornerTaps.entries()) {
    const measured = pickSample(samples, pressT);
    const corner = sim.trueCorners[i];
    assert.ok(measured);
    const shift = Math.hypot(measured.x - corner.x, measured.z - corner.z);
    assert.ok(shift > 0.04 && shift < 0.15);
  }
  const closing = pickSample(sim.closingTap.samples, sim.closingTap.pressT);
  const first = pickSample(sim.cornerTaps[0].samples, sim.cornerTaps[0].pressT);
  assert.deepEqual(closing, first);
});

test('camera height and wall offsets stay within the specified bounds', () => {
  const sim = createSim({ room: 'rect' });
  assert.ok(sim.cameras.length > 0);
  for (const camera of sim.cameras) {
    const { position, forward, up } = camera;
    const targetDistance = forward.x < -0.99 ? position.x
      : forward.x > 0.99 ? 5 - position.x
      : forward.z < 0 ? position.z : 4 - position.z;
    assert.ok(targetDistance >= 1.5 && targetDistance <= 2.5);
    assert.equal(position.y, 1.4);
    assert.ok(Math.abs(Math.hypot(forward.x, forward.y, forward.z) - 1) < 1e-9);
    assert.ok(Math.abs(Math.hypot(up.x, up.y, up.z) - 1) < 1e-9);
  }
  assert.ok(sim.cameras.every((camera, i) => i === 0 || camera.t > sim.cameras[i - 1].t));
});

test('drift grows with the distance walked between corner taps', () => {
  const { trueCorners, cornerTaps, closingTap } =
    createSim({ room: 'rect', aimSdDeg: 0, drift: 0.01, jitter: 0 });
  const shifts = [...cornerTaps, closingTap].map(({ samples, pressT }, i) => {
    const measured = pickSample(samples, pressT);
    const corner = trueCorners[i % trueCorners.length];
    return Math.hypot(measured.x - corner.x, measured.z - corner.z);
  });
  // The tap positions follow an inset rectangular path, 2.2 m from each corner.
  const inset = 2.2 / Math.SQRT2;
  const horizontal = (5 - 2 * inset) * 0.01;
  const vertical = (4 - 2 * inset) * 0.01;
  const expected = [0, horizontal, horizontal + vertical, 2 * horizontal + vertical,
    2 * (horizontal + vertical)];
  shifts.forEach((shift, i) => assert.ok(Math.abs(shift - expected[i]) < 1e-9));
});
