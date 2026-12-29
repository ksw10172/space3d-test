import { readRoom } from './layout.js';

// How much the depth model overstates distance at each input size, measured on real rooms (NYU Depth V2).
export const DEPTH_SCALE = { large: .72, small: .62 };
const TABLE_GAP = .45;
const TURN = Math.PI / 2;

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const median = values => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};
const wrap = angle => Math.atan2(Math.sin(angle), Math.cos(angle));

/** Camera direction to room direction, after `quarter` quarter-turns. */
export function toRoom(axes, quarter, v) {
  let x = dot(v, axes.x);
  const y = dot(v, axes.y);
  let z = dot(v, axes.z);
  for (let i = 0; i < quarter; i++) [x, z] = [-z, x];
  return [x, y, z];
}

export function toCamera(axes, quarter, v) {
  let [x, , z] = v;
  for (let i = 0; i < quarter; i++) [x, z] = [z, -x];
  return [0, 1, 2].map(i => x * axes.x[i] + v[1] * axes.y[i] + z * axes.z[i]);
}

const heading = (axes, quarter) => {
  const [x, , z] = toRoom(axes, quarter, [0, 0, -1]);
  return Math.atan2(z, x);
};

// Compares two pictures taken from one spot, for one guess of how far the camera turned.
function likeness(a, b, quarter) {
  const from = [];
  const to = [];
  const { gray } = b;
  for (let row = 1; row < gray.height - 1; row += 2) {
    for (let col = 1; col < gray.width - 1; col += 2) {
      const f = b.focal * gray.width / b.width;
      const ray = [(col + .5 - gray.width / 2) / f, -(row + .5 - gray.height / 2) / f, -1];
      const seen = toCamera(a.room.axes, a.quarter, toRoom(b.room.axes, quarter, ray));
      if (seen[2] > -.05) continue;
      const g = a.focal * a.gray.width / a.width;
      const x = Math.floor(a.gray.width / 2 - g * seen[0] / seen[2]);
      const y = Math.floor(a.gray.height / 2 + g * seen[1] / seen[2]);
      if (x < 0 || y < 0 || x >= a.gray.width || y >= a.gray.height) continue;
      from.push(a.gray.data[y * a.gray.width + x]);
      to.push(gray.data[row * gray.width + col]);
    }
  }
  if (from.length < gray.width * gray.height / 4 * .15) return null;
  const mean = list => list.reduce((sum, v) => sum + v, 0) / list.length;
  const [ma, mb] = [mean(from), mean(to)];
  let ab = 0;
  let aa = 0;
  let bb = 0;
  from.forEach((v, i) => {
    ab += (v - ma) * (to[i] - mb);
    aa += (v - ma) ** 2;
    bb += (to[i] - mb) ** 2;
  });
  return ab / (Math.sqrt(aa * bb) || 1);
}

// Walls only tell the turn up to a quarter, so pick the quarter where the pictures line up.
function placePhotos(views) {
  views.forEach((view, i) => {
    view.quarter = 0;
    if (!i) return;
    const before = views[i - 1];
    let best = null;
    for (let quarter = 0; quarter < 4; quarter++) {
      const turn = wrap(heading(view.room.axes, quarter) - heading(before.room.axes, before.quarter));
      let score = 0;
      let seen = 0;
      for (const other of views.slice(Math.max(0, i - 6), i)) {
        const value = likeness(other, view, quarter);
        if (value == null) continue;
        seen = Math.max(seen, value);
      }
      if (seen < .4) seen = 0;
      score += seen;
      // Without any overlap, assume the person kept turning to the right.
      if (!seen && turn > .6 && turn < 2.2) score += .15;
      if (!best || score > best.score) best = { score, quarter };
    }
    view.quarter = best.quarter;
  });
}

// A video turns steadily, so choose the quarters that together make the smoothest turn.
function placeVideo(views) {
  const quarters = [0, 1, 2, 3];
  const angles = views.map(({ room }) => quarters.map(quarter => heading(room.axes, quarter)));
  views[0].quarter = 0;
  // Each path keeps its last two quarters; 16 of them cover every way the turn can continue.
  let paths = [{ quarters: [0], rate: null, score: 0 }];
  for (let i = 1; i < views.length; i++) {
    const gap = views[i].index - views[i - 1].index;
    const alike = quarters.map(before => {
      views[i - 1].quarter = before;
      return quarters.map(quarter => Math.max(.4, likeness(views[i - 1], views[i], quarter) ?? 0) - .4);
    });
    const best = new Map();
    for (const path of paths) {
      const before = path.quarters.at(-1);
      for (const quarter of quarters) {
        const turn = wrap(angles[i][quarter] - angles[i - 1][before]);
        const steady = path.rate == null ? 0 : Math.cos(turn - path.rate * gap);
        const score = path.score + alike[before][quarter] + steady + .3 * Math.cos(turn);
        const key = before * 4 + quarter;
        if (!(best.get(key)?.score >= score)) best.set(key, { quarters: [...path.quarters, quarter], rate: turn / gap, score });
      }
    }
    paths = [...best.values()];
  }
  const winner = paths.reduce((a, b) => b.score > a.score ? b : a);
  views.forEach((view, i) => { view.quarter = winner.quarters[i]; });
}

/**
 * pictures: [{ depth, depthWidth, depthHeight, width, height, focal, gray }], all taken from one spot.
 * phoneHeight: how high the camera was held, in metres. It sets the size of everything.
 */
export function buildRoom(pictures, { phoneHeight, size = 'large', ordered = false } = {}) {
  const views = [];
  pictures.forEach((picture, index) => {
    const room = readRoom({
      depth: picture.depth, width: picture.depthWidth, height: picture.depthHeight,
      focal: picture.focal * picture.depthWidth / picture.width,
    });
    if (room) views.push({ ...picture, index, room });
  });
  if (!views.length) return null;

  const usual = DEPTH_SCALE[size];
  const fromFloor = views.map(({ room }) => phoneHeight / room.cameraHeight);
  // A table top taken for the floor gives a scale far from what the model usually needs.
  const honest = fromFloor.filter(k => Math.abs(Math.log(k / usual)) < TABLE_GAP);
  const shared = honest.length > 2 ? median(honest) : usual;
  views.forEach((view, i) => {
    const k = fromFloor[i];
    view.trusted = Math.abs(Math.log(k / shared)) < TABLE_GAP;
    const own = honest.length > 2 ? .5 : .7;
    view.scale = view.trusted ? Math.exp(own * Math.log(k) + (1 - own) * Math.log(shared)) : shared;
  });

  if (ordered) placeVideo(views);
  else placePhotos(views);

  const found = [[], [], [], []];
  const tops = [];
  for (const { room, quarter, scale } of views) {
    room.walls.forEach((wall, i) => {
      if (wall) found[(i + quarter) % 4].push({ metres: wall.distance * scale, support: wall.support });
    });
    if (room.ceiling) tops.push(room.ceiling * scale);
  }
  const walls = found.map(list => {
    if (!list.length) return { seen: false, distance: null };
    // Views that barely catch a wall at the edge say little about it.
    const strong = Math.max(...list.map(v => v.support));
    const good = list.filter(v => v.support > .3 * strong).map(v => v.metres);
    return { seen: true, distance: median(good), views: good.length };
  });
  const top = tops.length ? phoneHeight + median(tops) : null;
  const ceiling = top && top > 1.9 && top < 12 ? { seen: true, height: top } : { seen: false, height: Math.max(2.4, phoneHeight + .6) };
  return { phoneHeight, walls, ceiling, views };
}

/** Opens the unseen sides just far enough to hold what was seen. */
export function roomBox(room, reach = [0, 0, 0, 0]) {
  const at = room.walls.map((wall, i) => wall.seen ? Math.max(.3, wall.distance) : Math.max(.6, reach[i]));
  return { x1: at[0], z1: at[1], x0: -at[2], z0: -at[3], y0: -room.phoneHeight, y1: room.ceiling.height - room.phoneHeight };
}

export function roomSize(room) {
  const { walls } = room;
  const span = (a, b) => walls[a].seen && walls[b].seen ? walls[a].distance + walls[b].distance : null;
  return { width: span(0, 2), depth: span(1, 3), height: room.ceiling.seen ? room.ceiling.height : null };
}

export { heading, TURN };
