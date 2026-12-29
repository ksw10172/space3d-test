import { wallLengths } from './geometry.js';

const EPSILON = 1e-9;
const CELL_WIDTH = 0.25;
const MIN_INCIDENCE = Math.cos(65 * Math.PI / 180);
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
const cross2 = (ax, az, bx, bz) => ax * bz - az * bx;

function cross(a, b) {
  return {
    x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x,
  };
}

function basis({ forward, up }) {
  const right = cross(forward, up);
  const length = Math.hypot(right.x, right.y, right.z);
  if (length <= EPSILON) return null;
  const unitRight = { x: right.x / length, y: right.y / length, z: right.z / length };
  return { forward, right: unitRight, up: cross(unitRight, forward) };
}

// `open` marks sides without a wall, such as the edge of a section in a larger office.
export function createCoverage(corners, floorY, open = []) {
  const cells = [];
  wallLengths(corners).forEach((length, wall) => {
    if (open[wall]) return;
    const count = Math.ceil(length / CELL_WIDTH - EPSILON);
    for (let i = 0; i < count; i++) {
      const u0 = i * CELL_WIDTH / length;
      const u1 = Math.min(1, (i + 1) * CELL_WIDTH / length);
      for (let band = 0; band < 2; band++) cells.push({ wall, u0, u1, band, seen: false });
    }
  });
  return { corners: corners.map(({ x, z }) => ({ x, z })), floorY, cells, open };
}

function blocksSight(position, target, a, b) {
  const dx = target.x - position.x;
  const dz = target.z - position.z;
  const wx = b.x - a.x;
  const wz = b.z - a.z;
  const ax = a.x - position.x;
  const az = a.z - position.z;
  const determinant = cross2(dx, dz, wx, wz);
  if (Math.abs(determinant) <= EPSILON) {
    if (Math.abs(cross2(ax, az, dx, dz)) > EPSILON) return false;
    const lengthSquared = dx * dx + dz * dz;
    if (lengthSquared <= EPSILON) return false;
    const start = (ax * dx + az * dz) / lengthSquared;
    const end = ((ax + wx) * dx + (az + wz) * dz) / lengthSquared;
    return Math.min(start, end) < 1 - EPSILON && Math.max(start, end) > EPSILON;
  }
  const alongSight = cross2(ax, az, wx, wz) / determinant;
  const alongWall = cross2(ax, az, dx, dz) / determinant;
  return alongSight > EPSILON && alongSight < 1 - EPSILON &&
    alongWall >= -EPSILON && alongWall <= 1 + EPSILON;
}

export function observe(state, camera, prevCamera) {
  const axes = basis(camera);
  if (!axes) return 0;
  if (prevCamera) {
    const elapsed = (camera.t - prevCamera.t) / 1000;
    const previous = basis(prevCamera);
    if (!previous || elapsed <= 0) return 0;
    const trace = dot(axes.forward, previous.forward) + dot(axes.up, previous.up) +
      dot(axes.right, previous.right);
    const angle = Math.acos(Math.max(-1, Math.min(1, (trace - 1) / 2)));
    if (angle > elapsed * Math.PI / 3 + EPSILON) return 0;
  }

  const { position, fovY, aspect } = camera;
  const { corners, floorY, cells, open = [] } = state;
  if (!(fovY > 0 && fovY < Math.PI && aspect > 0)) return 0;
  const halfHeight = 0.9 * Math.tan(fovY / 2);
  const halfWidth = halfHeight * aspect;
  const origin = corners[0];
  let winding = 0;
  corners.forEach((a, i) => {
    const b = corners[(i + 1) % corners.length];
    winding += cross2(a.x - origin.x, a.z - origin.z, b.x - origin.x, b.z - origin.z);
  });

  let newlySeen = 0;
  for (const cell of cells) {
    if (cell.seen) continue;
    const a = corners[cell.wall];
    const b = corners[(cell.wall + 1) % corners.length];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const u = (cell.u0 + cell.u1) / 2;
    const target = { x: a.x + u * dx, y: floorY + (cell.band + 0.5) * 1.2, z: a.z + u * dz };
    const sight = { x: target.x - position.x, y: target.y - position.y, z: target.z - position.z };
    const distance = Math.hypot(sight.x, sight.y, sight.z);
    if (distance < 0.4 || distance > 5) continue;
    const facing = Math.sign(winding) * cross2(dx, dz, -sight.x, -sight.z);
    if (facing < MIN_INCIDENCE * distance * Math.hypot(dx, dz)) continue;

    const depth = dot(sight, axes.forward);
    if (depth <= 0 || Math.abs(dot(sight, axes.right)) > depth * halfWidth ||
        Math.abs(dot(sight, axes.up)) > depth * halfHeight) continue;
    if (corners.some((start, i) => i !== cell.wall && !open[i] &&
        blocksSight(position, target, start, corners[(i + 1) % corners.length]))) continue;
    cell.seen = true;
    newlySeen++;
  }
  return newlySeen;
}

export function summary(state) {
  const walls = state.corners.map((_, index) => ({ index, ratio: 0, segments: [] }));
  let seenCount = 0;
  for (const { wall, u0, u1, band, seen } of state.cells) {
    const segments = walls[wall].segments;
    if (band === 0) segments.push({ u0, u1, seen: 0 });
    if (seen) {
      segments.at(-1).seen += 0.5;
      seenCount++;
    }
  }
  for (const wall of walls) {
    if (wall.segments.length) {
      wall.ratio = wall.segments.reduce((sum, segment) => sum + segment.seen, 0) / wall.segments.length;
    }
  }
  return { ratio: state.cells.length ? seenCount / state.cells.length : 0, walls };
}
