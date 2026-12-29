import test from 'node:test';
import assert from 'node:assert/strict';
import { Capture } from '../src/ui/capture.js';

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
