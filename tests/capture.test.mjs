import test from 'node:test';
import assert from 'node:assert/strict';
import { Capture } from '../src/ui/capture.js';
import { rayFloor, toScreen } from '../src/core/geometry.js';

const camera = (t, y = 1.4, extra = {}) => ({
  t, position: { x: 0, y, z: 0 }, forward: { x: 0, y: -1, z: 0 }, up: { x: 0, y: 0, z: -1 },
  fovY: 1, aspect: 0.6, ...extra,
});
const scanFloor = (scan, ms, hitY) => {
  for (let t = 0; t <= ms; t += 20) scan.onFrame(camera(t), [{ y: hitY, normalY: 1 }]);
};

test('the floor locks only after the scan time', () => {
  const scan = new Capture();
  scanFloor(scan, 2000, 0);
  assert.equal(scan.stage, 'floor');
  scanFloor(scan, 2600, 0);
  assert.equal(scan.stage, 'corners');
});

test('a table top never locks as the floor', () => {
  const scan = new Capture();
  scanFloor(scan, 6000, 0.72);
  assert.equal(scan.stage, 'floor');
  assert.ok(Math.abs(scan.phoneHeight - 0.68) < 1e-9);
});

test('corners use the on-screen mark direction, not the lens axis', () => {
  const scan = new Capture();
  scanFloor(scan, 2600, 0);
  const aim = { x: Math.sin(0.02), y: -Math.cos(0.02), z: 0 };
  scan.onFrame(camera(3000, 1.4, { aim }), []);
  assert.ok(Math.abs(scan.lastAim.x - 1.4 * Math.tan(0.02)) < 1e-9);
});

test('a sudden position jump is reported, a slow frame is not', () => {
  const scan = new Capture();
  assert.equal(scan.cameraJumped(camera(0)), false);
  assert.equal(scan.cameraJumped(camera(16, 1.6)), true);
  assert.equal(scan.cameraJumped(camera(400, 1.9)), false);
});

const aimAt = (x, z, height = 1.4) => {
  const length = Math.hypot(x, height, z);
  return { x: x / length, y: -height / length, z: z / length };
};
const hold = (scan, start, ms, x, z) => {
  let t = start;
  for (; t <= start + ms; t += 20) scan.onFrame(camera(t, 1.4, { aim: aimAt(x, z) }), []);
  return t - 20;
};
const ready = () => {
  const scan = new Capture();
  scanFloor(scan, 2600, 0);
  return scan;
};

test('holding the mark still takes a corner, but only after the mark has moved', () => {
  const scan = ready();
  let t = hold(scan, 3000, 1500, 0, 0.2);
  assert.equal(scan.holdProgress(), 0);
  t = hold(scan, t + 20, 500, 1, 1);
  assert.ok(scan.holdProgress() > 0.4 && scan.holdProgress() < 0.6);
  t = hold(scan, t + 20, 600, 1, 1);
  assert.equal(scan.holdProgress(), 1);
  assert.equal(scan.tap(scan.samples, t).message, undefined);
  assert.equal(scan.corners.length, 1);
  hold(scan, t + 20, 1500, 1, 1);
  assert.equal(scan.holdProgress(), 0);
});

test('a moving mark or a far corner never counts as holding', () => {
  const scan = ready();
  hold(scan, 3000, 100, 0, 0.2);
  for (let i = 0; i < 100; i++) scan.onFrame(camera(3200 + i * 20, 1.4, { aim: aimAt(1, i * 0.01) }), []);
  assert.ok(scan.holdProgress() < 0.5);
  hold(scan, 6000, 2000, 4, 0);
  assert.equal(scan.holdProgress(), 0);
});

test('aiming at the first corner again closes the plan', () => {
  const scan = ready();
  let t = 3000;
  for (const [x, z] of [[1, 1], [-1, 1], [-1, -1], [1, -1], [1.03, 1]]) {
    t = hold(scan, t + 20, 1200, x, z);
    scan.tap(scan.samples, t);
  }
  assert.equal(scan.corners.length, 4);
  assert.equal(scan.stage, 'closure');
  assert.ok(Math.abs(scan.closure.error - 0.03) < 1e-6);
});

test('the plan can be finished without returning to the first corner', () => {
  const scan = ready();
  let t = 3000;
  for (const [x, z] of [[1, 1], [-1, 1], [-1, -1], [1, -1]]) {
    t = hold(scan, t + 20, 1200, x, z);
    scan.tap(scan.samples, t);
  }
  assert.equal(scan.startWalls(false), true);
  assert.equal(scan.stage, 'walls');
  assert.equal(scan.planCorners().length, 4);
});

test('a floor point projects back to where the mark is drawn', () => {
  const lens = { sx: 2, sy: 1, ox: 0.02, oy: -0.01 };
  const down = Math.PI / 4;
  const view = {
    position: { x: 0, y: 1.4, z: 0 }, lens,
    forward: { x: 0, y: -Math.sin(down), z: -Math.cos(down) },
    up: { x: 0, y: Math.cos(down), z: -Math.sin(down) },
  };
  const side = lens.ox / lens.sx;
  const rise = (0.36 + lens.oy) / lens.sy;
  const dir = {
    x: side, y: view.forward.y + rise * view.up.y, z: view.forward.z + rise * view.up.z,
  };
  const hit = rayFloor(view.position, dir, 0);
  const spot = toScreen(view, { x: hit.x, y: 0, z: hit.z });
  assert.ok(Math.abs(spot.x - 0.5) < 1e-9);
  assert.ok(Math.abs(spot.y - 0.32) < 1e-9);
});
