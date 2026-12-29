import { roomBox, toCamera, toRoom } from './merge.js';

const GRID = 170;
const FLAT = .84;

function hitBox([x, y, z], box) {
  const along = (v, low, high) => v > 1e-9 ? high / v : v < -1e-9 ? low / v : Infinity;
  return Math.min(along(x, box.x0, box.x1), along(y, box.y0, box.y1), along(z, box.z0, box.z1));
}

function faceOf([x, y, z], box) {
  const along = [
    x > 1e-9 ? box.x1 / x : Infinity, z > 1e-9 ? box.z1 / z : Infinity,
    x < -1e-9 ? box.x0 / x : Infinity, z < -1e-9 ? box.z0 / z : Infinity,
    y < -1e-9 ? box.y0 / y : Infinity, y > 1e-9 ? box.y1 / y : Infinity,
  ];
  return along.indexOf(Math.min(...along));
}

// The usual colour of each wall, the floor and the ceiling, from the spots where they are in plain view.
function faceColours(views, grids, box) {
  const samples = Array.from({ length: 6 }, () => [[], [], []]);
  views.forEach(({ gray }, index) => {
    if (!gray?.rgba) return;
    const { cols, rows, rays, depths } = grids[index];
    for (let i = 0; i < rays.length; i += 5) {
      if (depths[i] < FLAT * hitBox(rays[i], box)) continue;
      const x = Math.floor((i % cols) / cols * gray.width);
      const y = Math.floor(Math.floor(i / cols) / rows * gray.height);
      const face = samples[faceOf(rays[i], box)];
      for (let k = 0; k < 3; k++) face[k].push(gray.rgba[(y * gray.width + x) * 4 + k]);
    }
  });
  return samples.map(face => face.map(list => list.length ? list.sort((a, b) => a - b)[list.length >> 1] / 255 : .74));
}

/**
 * Builds one textured surface per picture. What lies near a wall, the floor or the ceiling is laid flat on it;
 * furniture in front keeps its own shape.
 */
export function buildSurfaces(room) {
  const { views } = room;
  const grids = views.map(view => {
    const step = Math.max(view.depthWidth, view.depthHeight) / GRID;
    const cols = Math.floor(view.depthWidth / step);
    const rows = Math.floor(view.depthHeight / step);
    const focal = view.focal * view.depthWidth / view.width;
    const rays = new Array(cols * rows);
    const depths = new Float32Array(cols * rows);
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const x = Math.min(view.depthWidth - 1, col / (cols - 1) * (view.depthWidth - 1));
        const y = Math.min(view.depthHeight - 1, row / (rows - 1) * (view.depthHeight - 1));
        rays[row * cols + col] = toRoom(view.room.axes, view.quarter, [
          (x + .5 - view.depthWidth / 2) / focal, -(y + .5 - view.depthHeight / 2) / focal, -1,
        ]);
        depths[row * cols + col] = view.depth[Math.round(y) * view.depthWidth + Math.round(x)] * view.scale;
      }
    }
    return { cols, rows, rays, depths };
  });

  const reach = [0, 1, 2, 3].map(side => {
    if (room.walls[side].seen) return 0;
    const far = [];
    grids.forEach(({ rays, depths }) => rays.forEach((ray, i) => {
      const s = depths[i] * [ray[0], ray[2], -ray[0], -ray[2]][side];
      if (i % 7 === 0) far.push(s);
    }));
    far.sort((a, b) => a - b);
    return Math.min(12, far[Math.floor(far.length * .97)] ?? 0);
  });
  const box = roomBox(room, reach);

  // Where pictures overlap, the one that looks most directly at a spot draws it.
  const owner = ray => {
    let best = -1;
    let bestScore = -Infinity;
    views.forEach((view, i) => {
      const [x, y, z] = toCamera(view.room.axes, view.quarter, ray);
      if (z >= -1e-6) return;
      const u = Math.abs(x / z * view.focal) / (view.width / 2);
      const v = Math.abs(y / z * view.focal) / (view.height / 2);
      if (u > 1 || v > 1) return;
      const score = -Math.max(u, .6 * v);
      if (score > bestScore) { bestScore = score; best = i; }
    });
    return best;
  };

  const paint = faceColours(views, grids, box);
  const surfaces = views.map((view, index) => {
    const { cols, rows, rays, depths } = grids[index];
    const positions = new Float32Array(cols * rows * 3);
    const uvs = new Float32Array(cols * rows * 2);
    const far = new Float32Array(cols * rows);
    const behind = new Float32Array(cols * rows * 3);
    const colours = new Float32Array(cols * rows * 3);
    rays.forEach((ray, i) => {
      const wall = hitBox(ray, box);
      const t = depths[i] >= FLAT * wall ? wall : Math.max(.15, depths[i]);
      far[i] = t / wall;
      positions[i * 3] = ray[0] * t;
      positions[i * 3 + 1] = ray[1] * t - box.y0;
      positions[i * 3 + 2] = ray[2] * t;
      for (let k = 0; k < 3; k++) {
        behind[i * 3 + k] = ray[k] * wall * 1.002 - (k === 1 ? box.y0 : 0);
        colours[i * 3 + k] = paint[faceOf(ray, box)][k];
      }
      uvs[i * 2] = (i % cols) / (cols - 1);
      uvs[i * 2 + 1] = 1 - Math.floor(i / cols) / (rows - 1);
    });
    const indices = [];
    const filled = [];
    const add = (a, b, c) => {
      const low = Math.min(far[a], far[b], far[c]);
      const high = Math.max(far[a], far[b], far[c]);
      const middle = [0, 1, 2].map(k => rays[a][k] + rays[b][k] + rays[c][k]);
      if (views.length > 1 && owner(middle) !== index) return;
      // What furniture hides gets the plain colour of that wall or floor.
      if (low < .999) filled.push(a, b, c);
      // Cut furniture loose from the wall behind it instead of stretching the photo across.
      if (high - low <= .12) indices.push(a, b, c);
    };
    for (let row = 0; row < rows - 1; row++) {
      for (let col = 0; col < cols - 1; col++) {
        const i = row * cols + col;
        add(i, i + cols, i + 1);
        add(i + 1, i + cols, i + cols + 1);
      }
    }
    return { picture: view.index, positions, uvs, indices: new Uint32Array(indices), behind, colours, filled: new Uint32Array(filled) };
  });
  return { box: { ...box, y0: 0, y1: box.y1 - box.y0 }, surfaces };
}
