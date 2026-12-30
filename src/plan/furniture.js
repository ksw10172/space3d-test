import * as THREE from 'three';

const WOOD = '#9a6b43';
const DARK = '#3c444b';
const PALE = '#f6f3ec';

function shade(hex, amount) {
  const colour = new THREE.Color(hex);
  return colour.lerp(new THREE.Color(amount < 0 ? '#000000' : '#ffffff'), Math.abs(amount));
}

/** Builds one piece standing on the floor, centred on the origin and facing +z. */
export function buildFurniture({ kind, colour, width: w, depth: d, height: h }) {
  const group = new THREE.Group();
  const add = (geometry, tint, x, y, z) => {
    const mesh = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ color: tint }));
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };
  // Every block is given by its size, then the middle of its underside.
  const block = (tint, sx, sy, sz, x = 0, y = 0, z = 0) => add(new THREE.BoxGeometry(sx, sy, sz), tint, x, y + sy / 2, z);
  const tube = (tint, top, bottom, sy, x = 0, y = 0, z = 0) => add(new THREE.CylinderGeometry(top, bottom, sy, 16), tint, x, y + sy / 2, z);
  const legs = (tint, thick, tall, inset = thick / 2) => {
    for (const x of [-1, 1]) for (const z of [-1, 1]) block(tint, thick, tall, thick, x * (w / 2 - inset), 0, z * (d / 2 - inset));
  };

  const builders = {
    bed() {
      const base = Math.min(.3, h * .4);
      block(WOOD, w, base, d);
      block(PALE, w * .96, h * .25, d * .95, 0, base, d * .015);
      block(colour, w * .985, h * .27, d * .62, 0, base, d * .185);
      block(shade(WOOD, -.15), w, h, .05, 0, 0, -d / 2 + .025);
      const pillows = w > 1.25 ? [-w / 4, w / 4] : [0];
      for (const x of pillows) block('#ffffff', Math.min(.6, w * .42), .1, Math.min(.35, d * .2), x, base + h * .25, -d / 2 + d * .14);
    },
    table() {
      const top = Math.min(.04, h * .2);
      block(colour, w, top, d, 0, h - top);
      legs(shade(colour, -.2), Math.min(.06, w * .15), h - top);
    },
    desk() {
      const top = Math.min(.04, h * .2);
      block(colour, w, top, d, 0, h - top);
      legs(DARK, Math.min(.05, w * .15), h - top);
      block(shade(colour, -.12), w * .3, h * .55, d * .85, w * .32, h * .4 - top, 0);
      const screen = Math.min(.55, w * .5);
      block(DARK, screen * .3, .02, .15, -w * .08, h, -d * .22);
      block(DARK, .04, .12, .03, -w * .08, h, -d * .25);
      block('#20262b', screen, screen * .58, .03, -w * .08, h + .1, -d * .22);
      block('#8fd0e6', screen * .94, screen * .5, .005, -w * .08, h + .12, -d * .22 + .018);
    },
    chair() {
      const seat = h * .5;
      block(colour, w, h * .07, d, 0, seat);
      block(colour, w, h - seat, d * .1, 0, seat, -d * .45);
      legs(DARK, Math.min(.04, w * .12), seat);
    },
    sofa() {
      const seat = h * .5;
      const arm = Math.min(.18, w * .12);
      block(shade(colour, -.12), w, seat * .6, d, 0, .04);
      block(shade(colour, -.05), w, h - .04, d * .25, 0, .04, -d * .375);
      for (const x of [-1, 1]) block(colour, arm, h * .7, d, x * (w - arm) / 2, .04);
      const seats = Math.max(1, Math.round((w - 2 * arm) / .7));
      const each = (w - 2 * arm) / seats;
      for (let i = 0; i < seats; i++) block(shade(colour, .15), each * .96, seat * .35, d * .72, (i + .5 - seats / 2) * each, seat * .6 + .04, d * .13);
    },
    wardrobe() {
      block(colour, w, h, d * .96, 0, 0, -d * .02);
      const doors = Math.max(1, Math.round(w / .5));
      for (let i = 0; i < doors; i++) {
        const x = (i + .5 - doors / 2) * w / doors;
        block(shade(colour, .2), w / doors - .02, h - .08, d * .03, x, .04, d * .465);
        block(DARK, .02, .16, .015, x + (i % 2 ? -1 : 1) * (w / doors * .38), h * .45, d * .485);
      }
    },
    shelf() {
      const side = Math.min(.03, w * .1);
      for (const x of [-1, 1]) block(colour, side, h, d, x * (w - side) / 2);
      block(shade(colour, -.2), w, h, .015, 0, 0, -d / 2 + .0075);
      const rows = Math.max(1, Math.round(h / .36));
      const spines = ['#c65b4b', '#3f7f93', '#e3b04b', '#6f8f5f', '#ddd5c4', '#55607a'];
      for (let i = 0; i <= rows; i++) block(colour, w - 2 * side, .025, d, 0, i * (h - .025) / rows);
      for (let i = 0; i < rows; i++) {
        const gap = h / rows;
        let x = -w / 2 + side + .02;
        for (let k = i; x < w / 2 - side - (i % 2 ? .22 : .08) * w; k++) {
          const thick = .035 + (k * 7 % 4) * .012;
          block(spines[k % spines.length], thick, gap * (.55 + (k * 5 % 4) * .08), d * .65, x + thick / 2, i * (h - .025) / rows + .025, 0);
          x += thick + .004;
        }
      }
    },
    drawers() {
      block(colour, w, h, d * .96, 0, 0, -d * .02);
      const rows = Math.max(1, Math.round(h / .25));
      for (let i = 0; i < rows; i++) {
        block(shade(colour, .2), w - .05, h / rows - .03, d * .03, 0, i * h / rows + .015, d * .465);
        block(DARK, w * .2, .015, .015, 0, (i + .6) * h / rows, d * .485);
      }
    },
    tv() {
      const stand = h * .4;
      block(colour, w, stand, d);
      block(DARK, w * .25, .02, d * .5, 0, stand);
      block('#20262b', w * .85, h - stand - .05, .04, 0, stand + .05);
      block('#48606e', w * .82, h - stand - .1, .005, 0, stand + .075, .022);
    },
    plant() {
      const pot = Math.min(h * .3, .4);
      tube(colour, w * .32, w * .24, pot);
      tube(WOOD, .02, .025, h * .4, 0, pot * .9);
      const leaf = (r, x, y, z, tint) => add(new THREE.IcosahedronGeometry(r, 1), tint, x, y, z);
      leaf(w * .36, 0, h - w * .36, 0, '#4f8a4c');
      leaf(w * .27, w * .2, h * .62, w * .1, '#5e9c58');
      leaf(w * .26, -w * .2, h * .58, -w * .08, '#437a43');
    },
    lamp() {
      tube(DARK, w * .35, w * .38, .03);
      tube(DARK, .012, .012, h - .1, 0, .03);
      const top = tube(colour, w * .32, w * .5, h * .18, 0, h * .82);
      top.material.emissive = shade(colour, -.45);
    },
    rug() {
      block(colour, w, h, d);
      block(shade(colour, .3), w * .86, .002, d * .82, 0, h);
      block(colour, w * .78, .002, d * .7, 0, h + .002);
    },
    box: () => block(colour, w, h, d)
  };
  builders[kind]();
  return group;
}
