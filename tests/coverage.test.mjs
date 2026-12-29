import assert from 'node:assert/strict';
import test from 'node:test';
import { createCoverage, observe, summary } from '../src/core/coverage.js';
import { createSim, ROOMS } from '../src/sim/room.js';

function cameraAt(x, z, targetX, targetZ, t = 1000) {
  const length = Math.hypot(targetX - x, targetZ - z);
  return {
    t, position: { x, y: 1.4, z },
    forward: { x: (targetX - x) / length, y: 0, z: (targetZ - z) / length },
    up: { x: 0, y: 1, z: 0 }, fovY: Math.PI / 2, aspect: 1,
  };
}

test('only the skipped wall stays entirely gray', () => {
  for (const room of ['rect', 'lshape']) {
    for (let wall = 0; wall < ROOMS[room].length; wall++) {
      const { trueCorners, floorY, cameras } = createSim({ room, skipWalls: [wall] });
      const state = JSON.parse(JSON.stringify(createCoverage(trueCorners, floorY)));
      let count = 0;
      cameras.forEach((camera, i) => {
        count += observe(state, camera, cameras[i - 1]);
      });
      const result = summary(state);
      assert.ok(result.ratio > 0 && result.ratio < 1);
      assert.equal(count, state.cells.filter(({ seen }) => seen).length);
      assert.deepEqual(result.walls.map(({ ratio }) => ratio),
        ROOMS[room].map((_, index) => index === wall ? 0 : 1));
      assert.ok(result.walls[wall].segments.every(({ seen }) => seen === 0));
    }
  }
});

test('a wall in view across the missing quadrant of an L room stays occluded', () => {
  const state = createCoverage(ROOMS.lshape, 0);
  const camera = cameraAt(4.8, 2.8, 2.5, 5.8);
  observe(state, camera);
  assert.equal(summary(state).walls[4].ratio, 0);

  // Fill in the notch while keeping the camera and target wall identical.
  const filledRoom = ROOMS.lshape.map((corner, i) => i === 3 ? { x: 6, z: 6 } : corner);
  const unobstructed = createCoverage(filledRoom, 0);
  observe(unobstructed, camera);
  assert.ok(summary(unobstructed).walls[4].ratio > 0);
});

test('fast rotation leaves cells dark', () => {
  const state = createCoverage(ROOMS.rect, 0);
  const previous = cameraAt(2.5, 2, 4.5, 2, 900);
  const current = cameraAt(2.5, 2, 2.5, 0);
  assert.equal(observe(state, current, previous), 0);
  assert.equal(summary(state).ratio, 0);
  const level = cameraAt(2.5, 2, 2.5, 0, 900);
  const rolled = { ...current, up: { x: 1, y: 0, z: 0 } };
  assert.equal(observe(state, rolled, level), 0);
  assert.ok(observe(state, current) > 0);
  assert.equal(observe(state, current), 0);
});

test('outside and out-of-range cameras cannot count the near wall', () => {
  const state = createCoverage(ROOMS.rect, 0);
  assert.equal(observe(state, cameraAt(2.5, -2, 2.5, 0)), 0);
  const narrow = { ...cameraAt(2.5, 6, 2.5, 0), fovY: Math.PI / 6 };
  observe(state, narrow);
  assert.equal(summary(state).walls[0].ratio, 0);
});

test('an open side has nothing to fill', () => {
  const corners = [{ x: 0, z: 0 }, { x: 1, z: 0 }, { x: 1, z: 1 }, { x: 0, z: 1 }];
  const state = createCoverage(corners, 0, [false, true]);
  assert.equal(state.cells.some(cell => cell.wall === 1), false);
  assert.equal(summary(state).walls.length, 4);
});
