// A plan is a room and its furniture in metres. The origin is the middle of the floor; x runs right, z towards the viewer.
// turn is in degrees; at 0 a piece of furniture faces +z.

export const KINDS = ['bed', 'desk', 'table', 'chair', 'officechair', 'armchair', 'sofa', 'wardrobe', 'shelf', 'drawers', 'cabinet', 'cart',
  'tv', 'plant', 'lamp', 'rug', 'cat', 'bin', 'box'];
const OPENINGS = ['window', 'door', 'picture', 'board'];
export const LAYOUTS = 3;
const SNAP = .08;
const TOUCH = .01;
const rad = degrees => degrees * Math.PI / 180;
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

function number(value, low, high, fallback) {
  const given = Number(value);
  return value !== null && value !== '' && Number.isFinite(given) ? clamp(given, low, high) : fallback;
}
const colour = (value, fallback) => (/^#[0-9a-f]{6}$/i.test(value) ? value : fallback);
const text = (value, fallback) => (typeof value === 'string' && value.trim() ? value.trim().slice(0, 30) : fallback);

/** Turns a room file into a plan that is safe to draw, or returns null when it is not a room file. */
export function readPlan(raw) {
  if (!raw || typeof raw !== 'object' || !raw.room || !Array.isArray(raw.items)) return null;
  const width = number(raw.room.width, .5, 50, null);
  const depth = number(raw.room.depth, .5, 50, null);
  if (!width || !depth) return null;
  const room = {
    width, depth, height: number(raw.room.height, 1.5, 10, 2.4),
    floor: colour(raw.room.floor, '#c89f6d'), wall: colour(raw.room.wall, '#e9e4d8'),
    openings: (Array.isArray(raw.room.openings) ? raw.room.openings : []).slice(0, 40)
      .filter(opening => ['back', 'front', 'left', 'right'].includes(opening?.wall))
      .map(({ wall, kind, at, width: wide, height, bottom }) => ({
        wall, kind: OPENINGS.includes(kind) ? kind : 'window', at: number(at, -25, 25, 0),
        width: number(wide, .2, 20, .9), height: number(height, .2, 5, 1.2), bottom: number(bottom, 0, 5, kind === 'door' ? 0 : .9)
      }))
  };
  const items = raw.items.slice(0, 200).filter(item => item && typeof item === 'object').map((item, i) => {
    const kind = KINDS.includes(item.kind) ? item.kind : 'box';
    return settle(room, {
      id: i, kind, name: text(item.name, `가구 ${i + 1}`), colour: colour(item.colour, '#8fa3ad'),
      width: number(item.width, .05, 20, .6), depth: number(item.depth, .05, 20, .6), height: number(item.height, .01, 5, .6),
      x: number(item.x, -25, 25, 0), z: number(item.z, -25, 25, 0), turn: number(item.turn, -3600, 3600, 0),
      measured: item.measured === true
    });
  });
  // Every arrangement keeps its own [x, z, turn] for each piece; the active one is also what items hold.
  const active = Math.round(number(raw.active, 0, LAYOUTS - 1, 0));
  const layouts = Array.from({ length: LAYOUTS }, (_, i) => items.map((item, k) => {
    const [x, z, turn] = (i !== active && raw.layouts?.[i]?.[k]) || [];
    return spot(settle(room, { ...item, x: number(x, -25, 25, item.x), z: number(z, -25, 25, item.z), turn: number(turn, -3600, 3600, item.turn) }));
  }));
  const light = { time: number(raw.light?.time, 0, 1, .35), lamps: number(raw.light?.lamps, 0, 1, .8) };
  return { name: text(raw.name, '방'), room, items, layouts, active, light };
}

const spot = ({ x, z, turn }) => [x, z, turn];

/** Puts the furniture where another arrangement has it, after keeping the present one. */
export function switchLayout(plan, next) {
  const layouts = plan.layouts.map((layout, i) => (i === plan.active ? plan.items.map(spot) : layout));
  const items = plan.items.map((item, k) => {
    const [x, z, turn] = layouts[next][k];
    return settle(plan.room, { ...item, x, z, turn });
  });
  return { ...plan, layouts, items, active: next };
}

/** Half the floor space the turned piece takes up along x and z. */
function reach({ width, depth, turn }) {
  const [c, s] = [Math.abs(Math.cos(rad(turn))), Math.abs(Math.sin(rad(turn)))];
  return [(width * c + depth * s) / 2, (width * s + depth * c) / 2];
}

/** Keeps a piece inside the room, and pulls it flush when it is almost against a wall. */
export function settle(room, item) {
  const [rx, rz] = reach(item);
  const along = (value, half, size) => {
    const limit = size / 2 - half;
    if (limit <= 0) return 0;
    if (limit - Math.abs(value) < SNAP) return Math.sign(value) * limit;
    return value;
  };
  return { ...item, x: along(item.x, rx, room.width), z: along(item.z, rz, room.depth) };
}

const axes = ({ turn }) => [[Math.cos(rad(turn)), -Math.sin(rad(turn))], [Math.sin(rad(turn)), Math.cos(rad(turn))]];

/** Whether two pieces take up the same floor. A rug may lie under anything. */
export function overlaps(a, b) {
  if (a.kind === 'rug' || b.kind === 'rug') return false;
  const [axesA, axesB] = [axes(a), axes(b)];
  return [...axesA, ...axesB].every(([nx, nz]) => {
    const half = (item, [w, d]) => item.width / 2 * Math.abs(w[0] * nx + w[1] * nz) + item.depth / 2 * Math.abs(d[0] * nx + d[1] * nz);
    return Math.abs((a.x - b.x) * nx + (a.z - b.z) * nz) + TOUCH < half(a, axesA) + half(b, axesB);
  });
}

export const clashes = (items, item) => items.filter(other => other.id !== item.id && overlaps(item, other));
