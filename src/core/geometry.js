const EPSILON = 1e-9;
const distance = (a, b) => Math.hypot(b.x - a.x, b.z - a.z);
const cross = (ax, az, bx, bz) => ax * bz - az * bx;

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function rayFloor(origin, dir, floorY) {
  if (dir.y >= 0) return null;
  const scale = (floorY - origin.y) / dir.y;
  if (!Number.isFinite(scale) || scale < 0) return null;
  const horizontal = Math.hypot(dir.x, dir.z);
  return {
    x: origin.x + scale * dir.x,
    z: origin.z + scale * dir.z,
    distance: scale * Math.hypot(horizontal, dir.y),
    downAngleDeg: Math.atan2(-dir.y, horizontal) * 180 / Math.PI,
  };
}

// Screen position of a 3D point as fractions of the screen, or null when it is behind the camera.
export function toScreen({ position, forward, up, lens }, target) {
  const d = { x: target.x - position.x, y: target.y - position.y, z: target.z - position.z };
  const along = axis => d.x * axis.x + d.y * axis.y + d.z * axis.z;
  const right = {
    x: forward.y * up.z - forward.z * up.y,
    y: forward.z * up.x - forward.x * up.z,
    z: forward.x * up.y - forward.y * up.x,
  };
  const depth = along(forward);
  if (depth < 0.05) return null;
  return {
    x: (1 + lens.sx * along(right) / depth - lens.ox) / 2,
    y: (1 - lens.sy * along(up) / depth + lens.oy) / 2,
  };
}

export function estimateFloor(samples) {
  const heights = samples.filter(({ y, normalY }) => Number.isFinite(y) && normalY > 0.9)
    .map(({ y }) => y)
    .sort((a, b) => a - b);
  const minCount = Math.ceil(heights.length * 0.2);
  for (let start = 0; start < heights.length;) {
    let end = start + 1;
    // Nearby hits stay in one candidate even when the surface is still too noisy to lock.
    while (end < heights.length && heights[end] - heights[end - 1] <= 0.04 + EPSILON) end++;
    const count = end - start;
    if (count >= minCount) {
      const y = (heights[start + Math.floor((count - 1) / 2)] +
        heights[start + Math.floor(count / 2)]) / 2;
      const spread = heights[end - 1] - heights[start];
      return { y, spread, count, ready: count >= 30 && spread <= 0.02 + EPSILON };
    }
    start = end;
  }
  return { y: null, spread: null, count: 0, ready: false };
}

export function pickSample(samples, pressT) {
  const usable = samples.filter(({ t, x, z }) =>
    t >= pressT - 400 && t <= pressT - 100 && Number.isFinite(x) && Number.isFinite(z));
  if (usable.length < 5) return null;
  const x = median(usable.map(point => point.x));
  const z = median(usable.map(point => point.z));
  const spread = Math.max(...usable.map(point => distance(point, { x, z })));
  return { x, z, spread, count: usable.length };
}

export function cornerFromWalls(a1, a2, b1, b2) {
  const ax = a2.x - a1.x;
  const az = a2.z - a1.z;
  const bx = b2.x - b1.x;
  const bz = b2.z - b1.z;
  const norm = Math.hypot(ax, az) * Math.hypot(bx, bz);
  const determinant = cross(ax, az, bx, bz);
  if (!norm || Math.abs(determinant) / norm < 0.5 - EPSILON) return null;
  const scale = cross(b1.x - a1.x, b1.z - a1.z, bx, bz) / determinant;
  return { x: a1.x + scale * ax, z: a1.z + scale * az };
}

export function wallLengths(corners) {
  return corners.map((corner, i) => distance(corner, corners[(i + 1) % corners.length]));
}

export function perimeter(corners) {
  return wallLengths(corners).reduce((sum, length) => sum + length, 0);
}

export function closeLoop(corners, retapped) {
  const raw = corners.map(({ x, z }) => ({ x, z }));
  const lengths = wallLengths(raw);
  const total = lengths.reduce((sum, length) => sum + length, 0);
  if (!raw.length) {
    return { raw, adjusted: [], error: 0, errorPct: 0, maxWallChangePct: 0, useAdjusted: false };
  }

  const dx = retapped.x - raw[0].x;
  const dz = retapped.z - raw[0].z;
  const error = Math.hypot(dx, dz);
  const errorPct = total ? 100 * error / total : Infinity;
  const adjusted = raw.map(({ x, z }, i) => ({
    x: x - dx * i / raw.length,
    z: z - dz * i / raw.length,
  }));
  const maxWallChangePct = wallLengths(adjusted).reduce((max, length, i) => {
    const change = Math.abs(length - lengths[i]);
    return Math.max(max, lengths[i] ? 100 * change / lengths[i] : (change ? Infinity : 0));
  }, 0);
  const useAdjusted = errorPct <= 3 + EPSILON && maxWallChangePct <= 3 + EPSILON &&
    isSimple(adjusted);
  return { raw, adjusted, error, errorPct, maxWallChangePct, useAdjusted };
}

export function area(corners) {
  if (corners.length < 3) return 0;
  const origin = corners[0];
  let twiceArea = 0;
  for (let i = 1; i < corners.length - 1; i++) {
    const a = corners[i];
    const b = corners[i + 1];
    twiceArea += cross(a.x - origin.x, a.z - origin.z, b.x - origin.x, b.z - origin.z);
  }
  return Math.abs(twiceArea) / 2;
}

function turn(a, b, c) {
  const value = cross(b.x - a.x, b.z - a.z, c.x - a.x, c.z - a.z);
  return Math.abs(value) <= EPSILON ? 0 : Math.sign(value);
}

function inBounds(point, a, b) {
  return point.x >= Math.min(a.x, b.x) - EPSILON && point.x <= Math.max(a.x, b.x) + EPSILON &&
    point.z >= Math.min(a.z, b.z) - EPSILON && point.z <= Math.max(a.z, b.z) + EPSILON;
}

function intersects(a, b, c, d) {
  const abc = turn(a, b, c);
  const abd = turn(a, b, d);
  const cda = turn(c, d, a);
  const cdb = turn(c, d, b);
  return (abc * abd < 0 && cda * cdb < 0) ||
    (abc === 0 && inBounds(c, a, b)) || (abd === 0 && inBounds(d, a, b)) ||
    (cda === 0 && inBounds(a, c, d)) || (cdb === 0 && inBounds(b, c, d));
}

export function isSimple(corners) {
  const count = corners.length;
  if (count < 3 || corners.some(({ x, z }) => !Number.isFinite(x) || !Number.isFinite(z)) ||
      area(corners) <= EPSILON) return false;
  for (let i = 0; i < count; i++) {
    const a = corners[i];
    const b = corners[(i + 1) % count];
    const c = corners[(i + 2) % count];
    if (distance(a, b) <= EPSILON) return false;
    if (turn(a, b, c) === 0 && (inBounds(c, a, b) || inBounds(a, b, c))) return false;
    for (let j = i + 2; j < count; j++) {
      if (i === 0 && j === count - 1) continue;
      if (intersects(a, b, corners[j], corners[(j + 1) % count])) return false;
    }
  }
  return true;
}

export function formatM(m) {
  return `${m.toFixed(2)} m`;
}

export function formatFtIn(m) {
  const totalInches = Math.round(Math.abs(m) / 0.0254);
  const sign = m < 0 && totalInches > 0 ? '-' : '';
  return `${sign}${Math.floor(totalInches / 12)}'${totalInches % 12}"`;
}
