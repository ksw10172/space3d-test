import { estimateFloor, rayFloor } from '../core/geometry.js';

export const ROOMS = {
  rect: [{ x: 0, z: 0 }, { x: 5, z: 0 }, { x: 5, z: 4 }, { x: 0, z: 4 }],
  lshape: [
    { x: 0, z: 0 }, { x: 6, z: 0 }, { x: 6, z: 3 },
    { x: 3, z: 3 }, { x: 3, z: 6 }, { x: 0, z: 6 },
  ],
};

const PHONE_HEIGHT = 1.4;
const radians = degrees => degrees * Math.PI / 180;

function randomFor(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6D2B79F5) >>> 0;
    let value = Math.imul(state ^ (state >>> 15), state | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function inward(a, b) {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const length = Math.hypot(dx, dz);
  return { x: -dz / length, z: dx / length };
}

function scanWalls(corners, floorY, skipWalls, startTime) {
  let t = startTime;
  const cameras = [];
  corners.forEach((a, index) => {
    if (skipWalls.includes(index)) return;
    const b = corners[(index + 1) % corners.length];
    const normal = inward(a, b);
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    const steps = Math.ceil(length / 0.3);
    const offset = 2;
    const pitch = Math.atan2(1.2 - PHONE_HEIGHT, offset);
    t += 3200;
    for (let i = 0; i < steps; i++) {
      const u = (i + 0.5) / steps;
      cameras.push({
        t,
        position: {
          x: a.x + u * (b.x - a.x) + normal.x * offset,
          y: floorY + PHONE_HEIGHT,
          z: a.z + u * (b.z - a.z) + normal.z * offset,
        },
        forward: { x: -normal.x * Math.cos(pitch), y: Math.sin(pitch), z: -normal.z * Math.cos(pitch) },
        up: { x: normal.x * Math.sin(pitch), y: Math.cos(pitch), z: normal.z * Math.sin(pitch) },
        fovY: radians(55),
        aspect: 0.625,
      });
      t += 150;
    }
  });
  return cameras;
}

export function createSim({
  room = 'rect', seed = 1, floorErr = 0, aimSdDeg = 0.5, drift = 0.01,
  jitter = 0.01, skipWalls = [],
} = {}) {
  if (!Object.hasOwn(ROOMS, room)) throw new RangeError(`Unknown room: ${room}`);
  const trueCorners = ROOMS[room].map(({ x, z }) => ({ x, z }));
  const floorY = 0;
  const random = randomFor(seed);
  const normal = () => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
  const floorEstimate = estimateFloor(Array.from({ length: 31 }, (_, i) => ({
    y: floorY + floorErr + (i - 15) * 0.0004, normalY: 1,
  })));
  const driftAngle = 2 * Math.PI * random();
  const aimSd = radians(aimSdDeg);
  let travel = 0;
  let previousPosition;

  function tap(index, pressT) {
    const corner = trueCorners[index];
    const count = trueCorners.length;
    const before = inward(trueCorners[(index + count - 1) % count], corner);
    const after = inward(corner, trueCorners[(index + 1) % count]);
    const offset = 2.2 / Math.hypot(before.x + after.x, before.z + after.z);
    const position = {
      x: corner.x + offset * (before.x + after.x),
      y: floorY + PHONE_HEIGHT,
      z: corner.z + offset * (before.z + after.z),
    };
    if (previousPosition) travel += Math.hypot(position.x - previousPosition.x, position.z - previousPosition.z);
    previousPosition = position;
    const driftX = drift * travel * Math.cos(driftAngle);
    const driftZ = drift * travel * Math.sin(driftAngle);
    const yaw = Math.atan2(corner.z - position.z, corner.x - position.x) + aimSd * normal();
    const truePitch = Math.atan2(PHONE_HEIGHT, 2.2);
    const pitch = Math.min(Math.PI / 2, Math.max(1e-3, truePitch + aimSd * normal()));
    const dir = {
      x: Math.cos(pitch) * Math.cos(yaw), y: -Math.sin(pitch), z: Math.cos(pitch) * Math.sin(yaw),
    };
    const samples = [];
    for (let dt = -500; dt <= 100; dt += 25) {
      const origin = {
        x: position.x + driftX + jitter * normal(),
        y: position.y,
        z: position.z + driftZ + jitter * normal(),
      };
      const hit = rayFloor(origin, dir, floorEstimate.y);
      if (hit) samples.push({ t: pressT + dt, x: hit.x, z: hit.z });
    }
    return { samples, pressT };
  }

  const cornerTaps = trueCorners.map((_, index) => tap(index, (index + 1) * 1000));
  const closingTap = tap(0, (trueCorners.length + 1) * 1000);
  const cameras = scanWalls(trueCorners, floorY, skipWalls, closingTap.pressT);
  return { trueCorners, floorY, floorEstimate, cornerTaps, closingTap, cameras };
}
