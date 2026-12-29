import test from 'node:test';
import assert from 'node:assert/strict';
import { readRoom } from '../src/scan/layout.js';
import { buildRoom, roomSize, toCamera, toRoom, DEPTH_SCALE } from '../src/scan/merge.js';
import { buildSurfaces } from '../src/scan/mesh.js';
import { lensFromJpeg } from '../src/scan/media.js';

const rad = d => d * Math.PI / 180;
// Room seen from the origin; the camera is 1.5 m up. A cupboard stands against the +x wall.
const ROOM = { x0: -1.6, x1: 2.4, z0: -2.2, z1: 2.8, y0: -1.5, y1: 1 };
const paint = (x, y, z) => 120 + 50 * Math.sin(3.1 * x + 1.7 * z) + 40 * Math.sin(2.3 * y + 4.3 * x) + 30 * Math.cos(5 * z - y);

function shoot(yaw, { pitch = -12, roll = 2, model = 1 / DEPTH_SCALE.large, noise = 0 } = {}) {
  const [w, h, f] = [196, 260, 175];
  const [cy, sy, cp, sp, cr, sr] = [Math.cos(rad(yaw)), Math.sin(rad(yaw)), Math.cos(rad(pitch)), Math.sin(rad(pitch)), Math.cos(rad(roll)), Math.sin(rad(roll))];
  const turn = ([x, y, z]) => {
    [x, y] = [cr * x - sr * y, sr * x + cr * y];
    [y, z] = [cp * y - sp * z, sp * y + cp * z];
    return [cy * x - sy * z, y, sy * x + cy * z];
  };
  const depth = new Float32Array(w * h);
  const gray = new Float32Array(w * h);
  for (let row = 0; row < h; row++) {
    for (let col = 0; col < w; col++) {
      const [x, y, z] = turn([(col + .5 - w / 2) / f, -(row + .5 - h / 2) / f, -1]);
      let t = Math.min(x > 0 ? ROOM.x1 / x : ROOM.x0 / x, y > 0 ? ROOM.y1 / y : ROOM.y0 / y, z > 0 ? ROOM.z1 / z : ROOM.z0 / z);
      if (x > 0) {
        const c = 1.9 / x;
        if (c < t && Math.abs(c * z) < .5 && c * y < -.6) t = c;
      }
      gray[row * w + col] = paint(x * t, y * t, z * t);
      depth[row * w + col] = t * model * (1 + noise * Math.sin(row * 12.9 + col * 78.2));
    }
  }
  return { depth, depthWidth: w, depthHeight: h, width: w, height: h, focal: f, gray: { data: gray, width: w, height: h } };
}
const close = (value, wanted, part = .04) => assert.ok(Math.abs(value / wanted - 1) < part, `${value} is not near ${wanted}`);

test('one tilted picture gives the camera height, up direction and walls', () => {
  const view = shoot(35, { model: 1, noise: .004 });
  const room = readRoom({ depth: view.depth, width: view.depthWidth, height: view.depthHeight, focal: view.focal });
  close(room.cameraHeight, 1.5);
  assert.ok(room.walls.filter(Boolean).length >= 2);
});

test('room and camera directions undo each other', () => {
  const { axes } = readRoom({ ...shoot(20), width: 196, height: 260 });
  for (let quarter = 0; quarter < 4; quarter++) {
    toCamera(axes, quarter, toRoom(axes, quarter, [.3, -.5, -.8])).forEach((v, i) => close(v, [.3, -.5, -.8][i], 1e-6));
  }
});

for (const [name, step] of [['a slow turn to the right', 30], ['a slow turn to the left', -30]]) {
  test(`${name} gives the whole room size`, () => {
    const pictures = Array.from({ length: 12 }, (_, i) => shoot(17 + i * step, { noise: .004, model: 1.4 + .1 * (i % 3) }));
    const room = buildRoom(pictures, { phoneHeight: 1.5, ordered: true });
    const size = roomSize(room);
    const sides = [size.width, size.depth].sort((a, b) => a - b);
    close(sides[0], 4);
    close(sides[1], 5);
    close(size.height, 2.5);
  });
}

test('four photos around the room are joined', () => {
  const size = roomSize(buildRoom([20, 75, 130, 190, 245, 305].map(yaw => shoot(yaw)), { phoneHeight: 1.5 }));
  close(Math.min(size.width, size.depth), 4);
  close(Math.max(size.width, size.depth), 5);
});

test('one photo leaves the side behind the camera open', () => {
  const room = buildRoom([shoot(5)], { phoneHeight: 1.5 });
  assert.ok(room.walls.some(wall => !wall.seen));
  const { box, surfaces } = buildSurfaces(room);
  assert.equal(surfaces.length, 1);
  assert.ok(surfaces[0].indices.length > 3000);
  for (let i = 0; i < surfaces[0].positions.length; i += 3) {
    const [x, y, z] = surfaces[0].positions.slice(i, i + 3);
    assert.ok(x > box.x0 - .01 && x < box.x1 + .01 && y > -.01 && y < box.y1 + .01 && z > box.z0 - .01 && z < box.z1 + .01);
  }
});

test('a picture without a floor is refused', () => {
  assert.equal(buildRoom([shoot(0, { pitch: 60 })], { phoneHeight: 1.5 }), null);
});

test('the lens is read from a JPEG header', () => {
  const bytes = new Uint8Array(80);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, 0xFFD8FFE1); view.setUint16(4, 70); view.setUint32(6, 0x45786966);
  view.setUint16(12, 0x4949); view.setUint32(16, 8, true);
  view.setUint16(20, 1, true); view.setUint16(22, 0x8769, true); view.setUint16(24, 4, true); view.setUint32(30, 30, true);
  view.setUint16(42, 1, true); view.setUint16(44, 0xA405, true); view.setUint16(46, 3, true); view.setUint16(52, 23, true);
  assert.equal(lensFromJpeg(bytes.buffer), 23);
  assert.equal(lensFromJpeg(new ArrayBuffer(40)), null);
});
