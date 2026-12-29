import { isSimple } from './geometry.js';

// A frame is the rough outline seen from above, as [{x, z}] in any unit. Capturing gives it real size.
export const SHAPES = {
  rect: [{ x: 0, z: 0 }, { x: 1.3, z: 0 }, { x: 1.3, z: 1 }, { x: 0, z: 1 }],
  lshape: [{ x: 0, z: 0 }, { x: 1.3, z: 0 }, { x: 1.3, z: .5 }, { x: .65, z: .5 }, { x: .65, z: 1 }, { x: 0, z: 1 }],
};

const mean = (points, key) => points.reduce((sum, p) => sum + p[key], 0) / points.length;

// Least-squares turn, scale and shift (never a mirror) from one set of points to another.
export function fitFrame(from, to) {
  const count = Math.min(from.length, to.length);
  if (count < 2) return null;
  const a = from.slice(0, count);
  const b = to.slice(0, count);
  const ax = mean(a, 'x');
  const az = mean(a, 'z');
  const bx = mean(b, 'x');
  const bz = mean(b, 'z');
  let re = 0;
  let im = 0;
  let size = 0;
  a.forEach((p, i) => {
    const px = p.x - ax;
    const pz = p.z - az;
    const qx = b[i].x - bx;
    const qz = b[i].z - bz;
    re += px * qx + pz * qz;
    im += px * qz - pz * qx;
    size += px * px + pz * pz;
  });
  if (size < 1e-9) return null;
  re /= size;
  im /= size;
  const norm = re * re + im * im;
  if (norm < 1e-9) return null;
  return {
    angle: Math.atan2(im, re),
    apply: ({ x, z }) => ({
      x: bx + re * (x - ax) - im * (z - az),
      z: bz + im * (x - ax) + re * (z - az),
    }),
    invert: ({ x, z }) => ({
      x: ax + (re * (x - bx) + im * (z - bz)) / norm,
      z: az + (re * (z - bz) - im * (x - bx)) / norm,
    }),
  };
}

// Taken corners stay where they were measured; the rest are guessed from the frame.
export function predictCorners(frame, corners) {
  const fit = fitFrame(frame, corners);
  return fit && frame.map((p, i) => corners[i] ? { x: corners[i].x, z: corners[i].z } : fit.apply(p));
}

export function contains(polygon, { x, z }) {
  let inside = false;
  polygon.forEach((a, i) => {
    const b = polygon[(i + 1) % polygon.length];
    if ((a.z > z) !== (b.z > z) && x < a.x + (z - a.z) / (b.z - a.z) * (b.x - a.x)) inside = !inside;
  });
  return inside;
}

// People may walk the room the other way round. The person is always inside, so that settles it.
export function orientFrame(frame, corners, person) {
  const order = [frame[0], ...frame.slice(1).reverse()];
  // `open` belongs to the side that starts at a point, so it moves to the other end of that side.
  const reversed = order.map((p, i) => ({ ...p, open: Boolean(order[(i + 1) % order.length].open) }));
  const fits = shape => contains(predictCorners(shape, corners), person);
  return !fits(frame) && fits(reversed) ? reversed : frame;
}

export function rotate(points, angle) {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return points.map(({ x, z }) => ({ x: x * cos - z * sin, z: x * sin + z * cos }));
}

function darkPixels(gray, w, h) {
  const sums = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      row += gray[y * w + x];
      sums[(y + 1) * (w + 1) + x + 1] = sums[y * (w + 1) + x + 1] + row;
    }
  }
  const r = Math.max(4, Math.round(Math.max(w, h) / 12));
  const dark = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r);
    const y1 = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r);
      const x1 = Math.min(w, x + r + 1);
      const sum = sums[y1 * (w + 1) + x1] - sums[y0 * (w + 1) + x1] - sums[y1 * (w + 1) + x0] + sums[y0 * (w + 1) + x0];
      if (gray[y * w + x] < sum / ((x1 - x0) * (y1 - y0)) - 18) dark[y * w + x] = 1;
    }
  }
  return dark;
}

function grow(mask, w, h, radius) {
  let current = mask;
  for (let step = 0; step < radius; step++) {
    const next = current.slice();
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (current[y * w + x]) continue;
        if ((x && current[y * w + x - 1]) || (x < w - 1 && current[y * w + x + 1]) ||
            (y && current[(y - 1) * w + x]) || (y < h - 1 && current[(y + 1) * w + x])) next[y * w + x] = 1;
      }
    }
    current = next;
  }
  return current;
}

function flood(seen, w, h, start, open) {
  const stack = [start];
  const filled = [];
  seen[start] = 1;
  while (stack.length) {
    const i = stack.pop();
    filled.push(i);
    const x = i % w;
    for (const j of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) {
      if (j < 0 || j >= w * h || seen[j] || !open(j)) continue;
      seen[j] = 1;
      stack.push(j);
    }
  }
  return filled;
}

function traceEdge(inside, w, h) {
  const at = (x, y) => x >= 0 && y >= 0 && x < w && y < h && inside[y * w + x];
  const first = inside.indexOf(1);
  const start = { x: first % w, y: Math.floor(first / w) };
  const steps = [[1, 0], [0, 1], [-1, 0], [0, -1]];
  // Walk the pixel borders clockwise, keeping the shape on the right-hand side.
  let { x, y } = start;
  let dir = 0;
  const path = [];
  do {
    path.push({ x, z: y });
    x += steps[dir][0];
    y += steps[dir][1];
    const ahead = [[[x, y - 1], [x, y]], [[x, y], [x - 1, y]], [[x - 1, y], [x - 1, y - 1]], [[x - 1, y - 1], [x, y - 1]]][dir];
    if (at(...ahead[0])) dir = (dir + 3) % 4;
    else if (!at(...ahead[1])) dir = (dir + 1) % 4;
  } while ((x !== start.x || y !== start.y) && path.length < 4 * w * h);
  return path;
}

function simplify(path, tolerance) {
  const reduce = (from, to) => {
    const a = path[from];
    const b = path[to % path.length];
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    let far = 0;
    let index = -1;
    for (let i = from + 1; i < to; i++) {
      const p = path[i];
      const off = length ? Math.abs((b.x - a.x) * (p.z - a.z) - (b.z - a.z) * (p.x - a.x)) / length :
        Math.hypot(p.x - a.x, p.z - a.z);
      if (off > far) { far = off; index = i; }
    }
    return far > tolerance ? [...reduce(from, index), ...reduce(index, to)] : [a];
  };
  let split = 0;
  path.forEach((p, i) => {
    if (Math.hypot(p.x - path[0].x, p.z - path[0].z) > Math.hypot(path[split].x - path[0].x, path[split].z - path[0].z)) split = i;
  });
  const points = [...reduce(0, split), ...reduce(split, path.length)];
  // The walk may start in the middle of a side, which leaves a corner that is not one.
  return points.filter((p, i) => {
    const a = points[(i + points.length - 1) % points.length];
    const b = points[(i + 1) % points.length];
    const length = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    return Math.abs((b.x - a.x) * (p.z - a.z) - (b.z - a.z) * (p.x - a.x)) / length > tolerance;
  });
}

// Finds the outer shape of a drawing or floor plan. Returns null when nothing clear stands out.
export function findOutline(gray, w, h) {
  const dark = darkPixels(gray, w, h);
  // A wider pen closes door gaps, so try thin lines first.
  for (const radius of [1, 3, 6]) {
    const lines = grow(dark, w, h, radius);
    const outside = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) {
      const x = i % w;
      if ((x === 0 || x === w - 1 || i < w || i >= w * (h - 1)) && !lines[i] && !outside[i]) {
        flood(outside, w, h, i, j => !lines[j]);
      }
    }
    const seen = outside.slice();
    let best = [];
    for (let i = 0; i < w * h; i++) {
      if (seen[i]) continue;
      const part = flood(seen, w, h, i, () => true);
      if (part.length > best.length) best = part;
    }
    if (best.length < .06 * w * h || best.length > .92 * w * h) continue;
    const inside = new Uint8Array(w * h);
    let [x0, x1, y0, y1] = [w, 0, h, 0];
    for (const i of best) {
      inside[i] = 1;
      x0 = Math.min(x0, i % w);
      x1 = Math.max(x1, i % w);
      y0 = Math.min(y0, Math.floor(i / w));
      y1 = Math.max(y1, Math.floor(i / w));
    }
    if (best.length < .4 * (x1 - x0 + 1) * (y1 - y0 + 1)) continue;
    const points = simplify(traceEdge(inside, w, h), .045 * Math.hypot(x1 - x0, y1 - y0));
    if (points.length >= 4 && points.length <= 10 && isSimple(points)) return points;
  }
  return null;
}
