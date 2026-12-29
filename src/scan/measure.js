// Finds the floor, ceiling and outer walls in a scanned surface and measures between them.
// Input is a flat list of triangles in metres (nine numbers each), y up.

const STEP = .02;
const MIN_WALL_AREA = .3;
const MIN_CEILING_HEIGHT = 1.8;
const HIGH = 1.2;
const MIN_GAP = .8;
const DRAWN_LIMIT = 5000;

function triangles(positions) {
  const count = positions.length / 9;
  const middle = new Float32Array(count * 3);
  const normal = new Float32Array(count * 3);
  const area = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const p = i * 9;
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = positions.subarray(p, p + 9);
    const [ux, uy, uz, vx, vy, vz] = [bx - ax, by - ay, bz - az, cx - ax, cy - ay, cz - az];
    const [nx, ny, nz] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const length = Math.hypot(nx, ny, nz);
    if (!(length > 0)) continue;
    area[i] = length / 2;
    normal.set([nx / length, ny / length, nz / length], i * 3);
    middle.set([(ax + bx + cx) / 3, (ay + by + cy) / 3, (az + bz + cz) / 3], i * 3);
  }
  return { count, middle, normal, area };
}

/** Area at each offset, smoothed over about 10 cm, as peaks from the lowest offset up. */
function peaks(offsets, areas) {
  if (!offsets.length) return [];
  let low = Infinity;
  let high = -Infinity;
  for (const v of offsets) {
    if (v < low) low = v;
    if (v > high) high = v;
  }
  low -= 5 * STEP;
  const raw = new Float64Array(Math.ceil((high - low) / STEP) + 6);
  const moment = new Float64Array(raw.length);
  offsets.forEach((v, i) => {
    const bin = Math.floor((v - low) / STEP);
    raw[bin] += areas[i];
    moment[bin] += areas[i] * v;
  });
  const smooth = raw.map((_, i) => {
    let sum = 0;
    for (let k = -2; k <= 2; k++) sum += raw[i + k] ?? 0;
    return sum;
  });
  const found = [];
  for (let i = 0; i < smooth.length; i++) {
    if (!smooth[i] || smooth[i] < (smooth[i - 1] ?? 0) || smooth[i] <= (smooth[i + 1] ?? 0)) continue;
    let sum = 0;
    let weight = 0;
    for (let k = -2; k <= 2; k++) {
      sum += moment[i + k] ?? 0;
      weight += raw[i + k] ?? 0;
    }
    found.push({ at: sum / weight, area: smooth[i] });
  }
  return found;
}

/** Walls repeat every quarter turn; at the right angle their area piles up at the fewest offsets. */
function wallAngle(upright, weight, middle, normal) {
  const skip = Math.ceil(upright.length / 20000);
  const score = degrees => {
    const [cos, sin] = [Math.cos(degrees * Math.PI / 180), Math.sin(degrees * Math.PI / 180)];
    const piles = [new Map(), new Map()];
    for (let k = 0; k < upright.length; k += skip) {
      const i = upright[k] * 3;
      const across = Math.abs(normal[i] * cos + normal[i + 2] * sin);
      const along = Math.abs(normal[i + 2] * cos - normal[i] * sin);
      if (Math.max(across, along) < .9) continue;
      const pile = across > along ? piles[0] : piles[1];
      const offset = across > along ? middle[i] * cos + middle[i + 2] * sin : middle[i + 2] * cos - middle[i] * sin;
      const bin = Math.round(offset / .04);
      pile.set(bin, (pile.get(bin) ?? 0) + weight[k]);
    }
    return piles.reduce((sum, pile) => [...pile.values()].reduce((all, v) => all + v * v, sum), 0);
  };
  const pick = angles => angles.map(degrees => [score(degrees), degrees]).reduce((a, b) => (b[0] > a[0] ? b : a))[1];
  const rough = pick(Array.from({ length: 90 }, (_, i) => i));
  return pick(Array.from({ length: 21 }, (_, i) => rough + (i - 10) / 10)) * Math.PI / 180;
}

const biggest = list => list.reduce((most, { area }) => Math.max(most, area), 0);

/** Files that do not say which way is up are usually y up; z is taken only when y clearly cannot be. */
export function isZUp(positions) {
  const { count, normal, area } = triangles(positions);
  let [y, z, total] = [0, 0, 0];
  for (let i = 0; i < count; i++) {
    total += area[i];
    if (Math.abs(normal[i * 3 + 1]) > .98) y += area[i];
    if (Math.abs(normal[i * 3 + 2]) > .98) z += area[i];
  }
  return y < .05 * total && z > .15 * total;
}

/**
 * wallFlags marks triangles that the scanning app itself named as walls; leave it out for a plain surface scan.
 * Returns null when there is nothing to measure. Offsets are in the turned frame: x' = x cos + z sin, z' = z cos - x sin.
 */
export function measure(positions, wallFlags) {
  const { count, middle, normal, area } = triangles(positions);
  const named = Boolean(wallFlags?.some(Boolean));
  // A drawn model has only a few large faces and exact edges; a scanned surface has tens of thousands.
  const drawn = named || count < DRAWN_LIMIT;

  const flat = { up: { at: [], area: [] }, down: { at: [], area: [] } };
  let lowest = Infinity;
  let highest = -Infinity;
  for (let i = 0; i < count; i++) {
    if (!area[i]) continue;
    const ny = normal[i * 3 + 1];
    if (Math.abs(ny) > .93) {
      const side = ny > 0 ? flat.up : flat.down;
      side.at.push(middle[i * 3 + 1]);
      side.area.push(area[i]);
    }
    if (named && !wallFlags[i]) continue;
    for (let k = 1; k < 9; k += 3) {
      const y = positions[i * 9 + k];
      if (y < lowest) lowest = y;
      if (y > highest) highest = y;
    }
  }
  if (!Number.isFinite(lowest)) return null;

  // Some apps write the surface inside out: then the lowest large flat area faces down.
  const ups = peaks(flat.up.at, flat.up.area);
  const downs = peaks(flat.down.at, flat.down.area);
  const largest = Math.max(biggest(ups), biggest(downs));
  const base = list => list.find(peak => peak.area > .3 * largest)?.at ?? Infinity;
  const flipped = !drawn && base(downs) < base(ups) - .5;
  const [floors, ceilings] = flipped ? [downs, ups] : [ups, downs];

  let floor = floors.find(peak => peak.area > .2 * biggest(floors))?.at ?? lowest;
  let ceiling = ceilings.filter(peak => peak.at > floor + MIN_CEILING_HEIGHT && peak.area > Math.max(1, .25 * biggest(ceilings))).at(-1)?.at;
  if (drawn) [floor, ceiling] = [lowest, highest];

  // Furniture fronts and beds are low, so what stands above waist height counts most.
  const upright = [];
  const weight = [];
  for (let i = 0; i < count; i++) {
    if (!area[i] || (named && !wallFlags[i]) || Math.abs(normal[i * 3 + 1]) > .3) continue;
    upright.push(i);
    weight.push(area[i] * (middle[i * 3 + 1] > floor + HIGH ? 1 : .25));
  }
  const angle = wallAngle(upright, weight, middle, normal);
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];

  // Which way each wall faces: a wall at the low end of x faces +x, and so on.
  const facing = { x0: [1, 0], x1: [-1, 0], z0: [0, 1], z1: [0, -1] };
  const walls = {};
  for (const [side, [fx, fz]] of Object.entries(facing)) {
    const at = [];
    const areas = [];
    for (const [k, i] of upright.entries()) {
      const [nx, , nz] = normal.subarray(i * 3, i * 3 + 3);
      const sign = flipped ? -1 : 1;
      if (sign * (fx * (nx * cos + nz * sin) + fz * (nz * cos - nx * sin)) < .9) continue;
      const [x, , z] = middle.subarray(i * 3, i * 3 + 3);
      at.push(fx * (x * cos + z * sin) + fz * (z * cos - x * sin));
      areas.push(weight[k]);
    }
    const found = peaks(at, areas);
    walls[side] = found.filter(peak => peak.area > Math.max(MIN_WALL_AREA, .06 * biggest(found)))
      .map(peak => ({ at: (fx + fz) * peak.at, area: peak.area }));
  }
  // Both sides of a wall and rooms seen through a door add more surfaces: take the pair that is large and far apart.
  const pair = (low, high) => {
    let most = null;
    for (const a of low) for (const b of high) {
      const gap = b.at - a.at;
      const score = Math.sqrt(a.area * b.area) * gap;
      if (gap > MIN_GAP && score > (most?.score ?? 0)) most = { score, from: a.at, to: b.at };
    }
    return most;
  };
  const x = pair(walls.x0, walls.x1);
  const z = pair(walls.z0, walls.z1);
  return {
    angle, floor, flipped, named, drawn, x, z,
    width: x && x.to - x.from,
    depth: z && z.to - z.from,
    height: ceiling > floor ? ceiling - floor : null
  };
}
