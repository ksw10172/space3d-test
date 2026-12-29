// Reads a room out of one depth picture. Axes: x right, y up, z towards the viewer; the camera sits at the origin.
// Lengths come out in depth units. The caller turns them into metres with the known camera height.

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const scaled = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const unit = a => scaled(a, 1 / (Math.hypot(...a) || 1));
const COLUMNS = 140;

function surfacePoints({ depth, width, height, focal }) {
  const step = Math.max(1, Math.round(Math.max(width, height) / COLUMNS));
  const w = Math.floor(width / step);
  const h = Math.floor(height / step);
  const at = new Array(w * h);
  for (let row = 0; row < h; row++) {
    for (let col = 0; col < w; col++) {
      // Averaging a small block calms the model's noise before normals are taken.
      let sum = 0;
      let count = 0;
      for (let dy = 0; dy < step; dy++) {
        for (let dx = 0; dx < step; dx++) {
          const value = depth[(row * step + dy) * width + col * step + dx];
          if (value > 0.05) { sum += value; count++; }
        }
      }
      if (!count) continue;
      const d = sum / count;
      const u = (col + .5) * step - width / 2;
      const v = (row + .5) * step - height / 2;
      at[row * w + col] = [u / focal * d, -v / focal * d, -d];
    }
  }
  const points = [];
  const reach = 2;
  for (let row = reach; row < h - reach; row++) {
    for (let col = reach; col < w - reach; col++) {
      const p = at[row * w + col];
      const left = at[row * w + col - reach];
      const right = at[row * w + col + reach];
      const over = at[(row - reach) * w + col];
      const under = at[(row + reach) * w + col];
      if (!p || !left || !right || !over || !under) continue;
      const d = -p[2];
      // Skip edges, where the depth jumps from one thing to another.
      if (Math.abs(left[2] + right[2] - 2 * p[2]) > .04 * d || Math.abs(over[2] + under[2] - 2 * p[2]) > .04 * d) continue;
      const a = [right[0] - left[0], right[1] - left[1], right[2] - left[2]];
      const b = [over[0] - under[0], over[1] - under[1], over[2] - under[2]];
      const n = unit(cross(a, b));
      if (dot(n, p) > 0) continue;
      points.push({ p, n, weight: Math.min(d * d / Math.max(.15, -dot(n, unit(p))), 60) });
    }
  }
  return points;
}

// Largest eigenvector of a symmetric 3x3 matrix, by power iteration on a shifted copy.
function topVector(m, start) {
  const shift = Math.abs(m[0]) + Math.abs(m[4]) + Math.abs(m[8]) + Math.abs(m[1]) + Math.abs(m[2]) + Math.abs(m[5]) + 1e-9;
  let v = start;
  for (let i = 0; i < 200; i++) {
    v = unit([
      (m[0] + shift) * v[0] + m[1] * v[1] + m[2] * v[2],
      m[3] * v[0] + (m[4] + shift) * v[1] + m[5] * v[2],
      m[6] * v[0] + m[7] * v[1] + (m[8] + shift) * v[2],
    ]);
  }
  return v;
}

// Up is the direction that most surfaces either face or stand along.
function findUp(points, guess) {
  let up = guess;
  for (const degrees of [40, 25, 15, 8, 5, 5]) {
    const near = Math.cos(degrees * Math.PI / 180);
    const flat = Math.sin(degrees * Math.PI / 180);
    const m = new Array(9).fill(0);
    let level = 0;
    let upright = 0;
    for (const { n } of points) {
      const c = Math.abs(dot(n, up));
      if (c > near) level++;
      else if (c < flat) upright++;
    }
    for (const { n } of points) {
      const c = Math.abs(dot(n, up));
      const k = c > near ? 1 / Math.max(level, 1) : c < flat ? -1 / Math.max(upright, 1) : 0;
      if (!k) continue;
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) m[i * 3 + j] += k * n[i] * n[j];
    }
    const next = topVector(m, up);
    up = dot(next, up) < 0 ? scaled(next, -1) : next;
  }
  return up;
}

function peaks(values, bin) {
  if (!values.length) return [];
  const low = Math.min(...values.map(v => v.s));
  const high = Math.max(...values.map(v => v.s));
  const count = Math.min(4000, Math.ceil((high - low) / bin) + 1);
  const bins = new Float64Array(count);
  for (const { s, weight } of values) bins[Math.min(count - 1, Math.floor((s - low) / bin))] += weight;
  const smooth = bins.map((_, i) => (bins[i - 2] ?? 0) * .5 + (bins[i - 1] ?? 0) + bins[i] + (bins[i + 1] ?? 0) + (bins[i + 2] ?? 0) * .5);
  const found = [];
  smooth.forEach((value, i) => {
    if (value > 0 && value >= (smooth[i - 1] ?? 0) && value > (smooth[i + 1] ?? 0)) found.push({ s: low + (i + .5) * bin, weight: value });
  });
  return found;
}

function weightedMedian(values) {
  const sorted = [...values].sort((a, b) => a.s - b.s);
  const half = sorted.reduce((sum, v) => sum + v.weight, 0) / 2;
  let sum = 0;
  for (const { s, weight } of sorted) {
    sum += weight;
    if (sum >= half) return s;
  }
  return null;
}

function settle(values, around, width) {
  let s = around;
  for (let i = 0; i < 3; i++) {
    const close = values.filter(v => Math.abs(v.s - s) < width);
    if (!close.length) break;
    s = weightedMedian(close);
  }
  return s;
}

/** Returns null when no floor can be found. `walls` are the four sides seen from above: +x, +z, -x, -z. */
export function readRoom(view, { up: guess = [0, 1, 0], sureUp = false } = {}) {
  const points = surfacePoints(view);
  if (points.length < 200) return null;
  const up = sureUp ? unit(guess) : findUp(points, unit(guess));

  const level = points.filter(({ n }) => dot(n, up) > .93).map(({ p, weight }) => ({ s: dot(p, up), weight }));
  const typical = weightedMedian(points.map(({ p }) => ({ s: -p[2], weight: 1 })));
  const floorPeaks = peaks(level.filter(v => v.s < -.15 * typical), typical * .02);
  const strongest = Math.max(0, ...floorPeaks.map(v => v.weight));
  const floorPeak = floorPeaks.filter(v => v.weight > .2 * strongest).sort((a, b) => a.s - b.s)[0];
  const total = points.reduce((sum, v) => sum + v.weight, 0);
  if (!floorPeak || floorPeak.weight < .01 * total) return null;
  const cameraHeight = -settle(level, floorPeak.s, typical * .05);
  if (!(cameraHeight > 0)) return null;

  const side = unit(Math.abs(up[0]) < .9 ? cross(up, [0, 0, 1]) : cross(up, [0, 1, 0]));
  const back = cross(side, up);
  const upright = points.filter(({ n }) => Math.abs(dot(n, up)) < .2);
  // Walls meet at right angles, so all of them agree on one direction modulo 90 degrees.
  const turns = new Float64Array(90);
  for (const { n, weight } of upright) {
    const degrees = Math.atan2(dot(n, back), dot(n, side)) * 180 / Math.PI;
    turns[Math.floor((degrees + 360) % 90)] += weight;
  }
  let best = 0;
  let bestSum = -1;
  for (let i = 0; i < 90; i++) {
    let sum = 0;
    for (let j = -4; j <= 4; j++) sum += turns[(i + j + 90) % 90] * (5 - Math.abs(j));
    if (sum > bestSum) { bestSum = sum; best = i; }
  }
  let re = 0;
  let im = 0;
  for (const { n, weight } of upright) {
    const degrees = (Math.atan2(dot(n, back), dot(n, side)) * 180 / Math.PI + 360) % 90;
    const off = ((degrees - best - .5 + 135) % 90) - 45;
    if (Math.abs(off) > 8) continue;
    re += weight;
    im += weight * off;
  }
  let yaw = (best + .5 + (re ? im / re : 0)) * Math.PI / 180;
  if (yaw > Math.PI / 4) yaw -= Math.PI / 2;
  const xAxis = [0, 1, 2].map(i => side[i] * Math.cos(yaw) + back[i] * Math.sin(yaw));
  const zAxis = cross(xAxis, up);

  const directions = [xAxis, zAxis, scaled(xAxis, -1), scaled(zAxis, -1)];
  const walls = directions.map(direction => {
    const facing = upright
      .filter(({ p, n }) => dot(n, direction) < -.9 && dot(p, direction) > .1 * cameraHeight)
      .map(({ p, weight }) => ({ s: dot(p, direction), weight: weight * (dot(p, up) > -.15 * cameraHeight ? 1 : .15) }));
    const candidates = peaks(facing, cameraHeight * .04);
    const top = Math.max(0, ...candidates.map(v => v.weight));
    const far = candidates.filter(v => v.weight > .35 * top).sort((a, b) => b.s - a.s)[0];
    if (!far || far.weight < .012 * total) return null;
    const s = settle(facing, far.s, Math.max(cameraHeight * .08, far.s * .05));
    return { distance: s, support: far.weight / total };
  });

  const overhead = points.filter(({ n }) => dot(n, up) < -.93).map(({ p, weight }) => ({ s: dot(p, up), weight }));
  const ceilingPeak = peaks(overhead, cameraHeight * .04).sort((a, b) => b.weight - a.weight)[0];
  const ceiling = ceilingPeak && ceilingPeak.weight > .01 * total ? settle(overhead, ceilingPeak.s, cameraHeight * .08) : null;
  return { axes: { x: xAxis, y: up, z: zAxis }, cameraHeight, walls, ceiling };
}
