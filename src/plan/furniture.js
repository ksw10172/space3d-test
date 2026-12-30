import * as THREE from 'three';

const WOOD = '#9a6238';
const DARK = '#3a3f4c';
const STEEL = '#8d97a3';
const PALE = '#f4ead8';
const BOOKS = ['#c9543f', '#2f7f86', '#e8a93a', '#5f8a55', '#e6dcc6', '#4c5478', '#d97b3d'];
const GLOW = '#ffb760';

function shade(hex, amount) {
  return new THREE.Color(hex).lerp(new THREE.Color(amount < 0 ? '#1b1230' : '#fff6e0'), Math.abs(amount));
}

/**
 * Builds one piece standing on the floor, centred on the origin and facing +z.
 * userData.lights lists where it shines: { at: [x, y, z], colour, power }.
 */
export function buildFurniture({ kind, colour, width: w, depth: d, height: h }) {
  const group = new THREE.Group();
  const lights = [];
  let home = group;
  const add = (geometry, tint, x, y, z, glow = 0) => {
    const material = new THREE.MeshLambertMaterial({ color: tint });
    if (glow) Object.assign(material, { emissive: new THREE.Color(tint), emissiveIntensity: glow });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.castShadow = !glow;
    mesh.receiveShadow = !glow;
    home.add(mesh);
    return mesh;
  };
  // Every block is given by its size, then the middle of its underside.
  const block = (tint, sx, sy, sz, x = 0, y = 0, z = 0, glow) => add(new THREE.BoxGeometry(sx, sy, sz), tint, x, y + sy / 2, z, glow);
  const tube = (tint, top, bottom, sy, x = 0, y = 0, z = 0, glow) => add(new THREE.CylinderGeometry(top, bottom, sy, 14), tint, x, y + sy / 2, z, glow);
  const ball = (tint, r, x, y, z, stretch = [1, 1, 1]) => {
    const mesh = add(new THREE.IcosahedronGeometry(r, 2), tint, x, y, z);
    mesh.scale.set(...stretch);
    return mesh;
  };
  const legs = (tint, thick, tall, inset = thick / 2) => {
    for (const x of [-1, 1]) for (const z of [-1, 1]) block(tint, thick, tall, thick, x * (w / 2 - inset), 0, z * (d / 2 - inset));
  };
  const books = (from, to, y, z, tall, deep, start = 0) => {
    for (let x = from, k = start; ; k++) {
      const thick = .03 + (k * 7 % 4) * .012;
      if (x + thick > to) break;
      block(BOOKS[k % BOOKS.length], thick, tall * (.72 + (k * 5 % 4) * .09), deep, x + thick / 2, y, z);
      x += thick + .004;
    }
  };
  const mug = (tint, x, y, z) => {
    tube(tint, .04, .035, .08, x, y, z);
    tube('#4a2c1c', .032, .032, .004, x, y + .08, z);
  };
  const pot = (tint, x, y, z, size) => {
    tube(tint, size * .5, size * .38, size * .7, x, y, z);
    for (const [dx, dy, dz, r] of [[0, 1.15, 0, .5], [.35, .95, .1, .36], [-.32, .9, -.12, .36]]) ball(dy > 1 ? '#5f9e5a' : '#3f7a4c', size * r, x + dx * size, y + dy * size, z + dz * size);
  };
  const wheels = (thick, inset) => {
    for (const x of [-1, 1]) for (const z of [-1, 1]) ball(DARK, thick, x * (w / 2 - inset), thick, z * (d / 2 - inset));
  };

  const builders = {
    bed() {
      const base = Math.min(.3, h * .32);
      const soft = base + h * .24;
      block(WOOD, w, base, d);
      block(PALE, w * .96, h * .24, d * .95, 0, base, d * .015);
      block(colour, w * .99, h * .27, d * .605, 0, base, d * .1925);
      for (let i = 0; i < 4; i++) block(shade(colour, i % 2 ? .28 : -.2), w * .995, .006, d * .05, 0, base + h * .27, d * (.02 + i * .13));
      block(shade(colour, .45), w * .995, h * .29, d * .06, 0, base, -d * .11);
      block(shade(WOOD, -.2), w, h, .06, 0, 0, -d / 2 + .03);
      for (let i = 1; i < 5; i++) block(shade(WOOD, -.45), .012, h * .4, .01, (i / 5 - .5) * w, h * .55, -d / 2 + .064);
      const pillows = w > 1.25 ? [-w / 4, w / 4] : [0];
      for (const x of pillows) {
        block('#fffaf0', Math.min(.62, w * .5), .12, d * .16, x, soft, -d / 2 + d * .13);
        block('#e8a93a', Math.min(.34, w * .3), .2, .1, x + w * .05, soft + .06, -d / 2 + d * .22).rotation.x = -.5;
      }
      // An open book left on the cover.
      block('#fff6e0', .2, .015, .14, w * .2, base + h * .275, d * .3).rotation.y = .5;
    },
    table() {
      const top = Math.min(.04, h * .2);
      const round = Math.abs(w - d) < .08;
      if (round) {
        tube(colour, w / 2, w / 2, top, 0, h - top);
        tube(shade(colour, -.35), .03, .03, h - top);
        tube(shade(colour, -.35), w * .3, w * .32, .03);
      } else {
        block(colour, w, top, d, 0, h - top);
        legs(shade(colour, -.3), Math.min(.06, w * .15), h - top);
      }
      mug('#e8e0d0', w * .18, h, d * .1);
      block('#2f7f86', .17, .025, .12, -w * .14, h, -d * .05).rotation.y = .4;
      block('#e8a93a', .15, .02, .11, -w * .13, h + .025, -d * .05).rotation.y = .1;
    },
    desk() {
      const top = Math.min(.045, h * .2);
      block(colour, w, top, d, 0, h - top);
      block(shade(colour, -.3), w * .98, .02, d * .98, 0, h - top - .02);
      for (const x of [-1, 1]) {
        block(DARK, .05, h - top, .05, x * (w / 2 - .06), 0, -d * .05);
        block(DARK, .06, .03, d * .85, x * (w / 2 - .06), 0, 0);
      }
      const drawer = Math.min(.42, w * .3);
      block('#e6dcc6', drawer, h * .72, d * .8, w / 2 - drawer / 2 - .1, .04, -d * .03);
      for (let i = 0; i < 3; i++) {
        block('#fff6e0', drawer - .04, h * .2, .015, w / 2 - drawer / 2 - .1, .06 + i * h * .23, d * .375);
        block(DARK, .1, .015, .015, w / 2 - drawer / 2 - .1, .06 + i * h * .23 + h * .13, d * .39);
      }
      block('#2f6f78', w * .56, .006, d * .5, -w * .06, h, d * .14);
      const screen = Math.min(.58, w * .38);
      const screens = w > 1.25 ? [-w * .27, w * .13] : [-w * .05];
      screens.forEach((x, i) => {
        block(DARK, screen * .35, .02, .16, x, h, -d * .25);
        block(DARK, .04, .16, .03, x, h, -d * .28);
        block('#1d2230', screen, screen * .58, .035, x, h + .11, -d * .25);
        block(i ? '#3a4f9e' : '#5cc7d8', screen * .93, screen * .5, .006, x, h + .132, -d * .25 + .02, .75);
        for (let k = 0; k < 4; k++) {
          block(i ? ['#f08a5d', '#ffd27a', '#8be0c0', '#f4f0ff'][k] : ['#ffffff', '#ffe08a', '#ffffff', '#2d5f86'][k], screen * [.5, .3, .62, .2][k], .018, .004,
            x - screen * .1, h + .17 + k * screen * .1, -d * .25 + .026, .9);
        }
      });
      block('#f4ead8', .42, .02, .14, -w * .1, h + .006, d * .18);
      for (let k = 0; k < 3; k++) block('#b9b0a2', .38, .006, .02, -w * .1, h + .026, d * .18 + (k - 1) * .04);
      block('#f4ead8', .06, .025, .1, w * .16, h + .006, d * .18);
      mug('#d9603b', -w * .42, h, d * .2);
      books(w * .3, w * .47, h, -d * .3, .24, .17, 1);
      // Desk lamp.
      const at = [w * .38, d * .12];
      tube(DARK, .06, .07, .02, at[0], h, at[1]);
      const lower = block(DARK, .018, .24, .018, at[0], h + .02, at[1]);
      lower.rotation.z = -.2;
      const upper = block(DARK, .018, .22, .018, at[0] - .04, h + .25, at[1]);
      upper.rotation.z = .9;
      const head = tube('#e8a93a', .03, .075, .09, at[0] - .15, h + .27, at[1], .35);
      head.castShadow = false;
      lights.push({ at: [at[0] - .15, h + .24, at[1] + .02], colour: GLOW, power: .45 });
    },
    chair() {
      const seat = h * .5;
      block(colour, w, h * .07, d, 0, seat);
      for (let i = 0; i < 3; i++) block(colour, w * .92, h * .1, d * .06, 0, seat + h * (.14 + i * .13), -d * .45);
      for (const x of [-1, 1]) block(shade(colour, -.25), w * .08, h - seat, d * .08, x * w * .46, seat, -d * .45);
      legs(shade(colour, -.35), Math.min(.045, w * .12), seat);
    },
    officechair() {
      for (let i = 0; i < 5; i++) {
        const spoke = i / 5 * Math.PI * 2;
        const arm = block(STEEL, .045, .035, w * .42, Math.sin(spoke) * w * .22, .07, Math.cos(spoke) * w * .22);
        arm.rotation.y = spoke;
        ball(DARK, .035, Math.sin(spoke) * w * .42, .035, Math.cos(spoke) * w * .42);
      }
      tube(STEEL, .03, .035, h * .32, 0, .09);
      block(colour, w * .82, .09, d * .78, 0, h * .4, d * .04);
      block(shade(colour, .2), w * .7, .02, d * .64, 0, h * .4 + .09, d * .05);
      const back = block(colour, w * .76, h * .5, .07, 0, h * .5, -d * .36);
      back.rotation.x = -.12;
      const cushion = block(shade(colour, .2), w * .6, h * .36, .02, 0, h * .56, -d * .31);
      cushion.rotation.x = -.12;
      for (const x of [-1, 1]) {
        block(DARK, .035, h * .18, .035, x * w * .43, h * .42, 0);
        block(DARK, .06, .03, d * .42, x * w * .43, h * .6, d * .02);
      }
    },
    armchair() {
      const seat = h * .4;
      for (const x of [-1, 1]) for (const z of [-1, 1]) block(WOOD, .04, seat * .4, .04, x * w * .38, 0, z * d * .34);
      block(shade(colour, -.12), w * .96, seat * .4, d * .86, 0, seat * .38, d * .03);
      block(shade(colour, .1), w * .72, seat * .36, d * .7, 0, seat * .75, d * .1);
      const back = block(colour, w * .8, h * .66, d * .2, 0, seat * .8, -d * .34);
      back.rotation.x = -.16;
      block(shade(colour, .16), w * .62, h * .16, d * .16, 0, h * .8, -d * .33).rotation.x = -.16;
      for (const x of [-1, 1]) for (const y of [.55, .68]) block(shade(colour, -.4), .02, .02, .02, x * w * .16, h * y, -d * .23);
      for (const x of [-1, 1]) {
        block(colour, w * .13, h * .22, d * .78, x * w * .43, seat * .7, d * .06);
        block(shade(colour, .22), w * .14, .02, d * .7, x * w * .43, seat * .7 + h * .22, d * .08);
      }
      block('#2f7f86', w * .34, w * .3, .1, w * .12, seat * 1.1, -d * .16).rotation.x = -.35;
    },
    sofa() {
      const seat = h * .5;
      const arm = Math.min(.18, w * .12);
      block(shade(colour, -.18), w, seat * .6, d, 0, .04);
      block(shade(colour, -.06), w, h - .04, d * .25, 0, .04, -d * .375);
      for (const x of [-1, 1]) block(colour, arm, h * .7, d, x * (w - arm) / 2, .04);
      const seats = Math.max(1, Math.round((w - 2 * arm) / .7));
      const each = (w - 2 * arm) / seats;
      for (let i = 0; i < seats; i++) block(shade(colour, .15), each * .96, seat * .35, d * .72, (i + .5 - seats / 2) * each, seat * .6 + .04, d * .13);
      block('#e8a93a', .34, .32, .1, -w * .3, seat, -d * .16).rotation.x = -.3;
    },
    wardrobe() {
      block(colour, w, h, d * .96, 0, 0, -d * .02);
      const doors = Math.max(1, Math.round(w / .5));
      for (let i = 0; i < doors; i++) {
        const x = (i + .5 - doors / 2) * w / doors;
        block(shade(colour, .2), w / doors - .03, h - .1, d * .03, x, .05, d * .465);
        block(shade(colour, -.1), w / doors - .14, h * .4, .01, x, h * .52, d * .485);
        block(DARK, .02, .16, .02, x + (i % 2 ? -1 : 1) * (w / doors * .38), h * .42, d * .49);
      }
      block('#c39260', w * .4, .2, d * .6, -w * .2, h, 0);
    },
    shelf() {
      const side = Math.min(.035, w * .1);
      for (const x of [-1, 1]) block(colour, side, h, d, x * (w - side) / 2);
      block(shade(colour, -.4), w, h, .015, 0, 0, -d / 2 + .0075);
      const rows = Math.max(1, Math.round(h / .36));
      const gap = (h - .03) / rows;
      for (let i = 0; i <= rows; i++) block(shade(colour, .12), w - 2 * side, .03, d, 0, i * gap);
      const [left, right] = [-w / 2 + side + .015, w / 2 - side - .015];
      for (let i = 0; i < rows; i++) {
        const y = i * gap + .03;
        const split = left + (right - left) * [.95, .55, .7, .4, .8][i % 5];
        books(left, split, y, .02, gap * .78, d * .62, i * 2);
        const middle = (split + right) / 2;
        const room = right - split;
        if (room < .12) continue;
        if (i % 3 === 0) block('#e8a93a', room * .6, gap * .4, d * .5, middle, y, 0);
        else if (i % 3 === 1) pot('#d9603b', middle, y, 0, Math.min(.12, room * .45));
        else block('#e6dcc6', room * .7, gap * .5, d * .6, middle, y, 0);
      }
      pot('#e6dcc6', -w * .22, h, 0, .15);
      block('#c39260', w * .32, .15, d * .7, w * .22, h, 0);
    },
    drawers() {
      block(colour, w, h, d * .96, 0, 0, -d * .02);
      const rows = Math.max(1, Math.round(h / .25));
      for (let i = 0; i < rows; i++) {
        block(shade(colour, .2), w - .05, h / rows - .035, d * .03, 0, i * h / rows + .017, d * .465);
        block(DARK, w * .2, .018, .02, 0, (i + .5) * h / rows, d * .49);
      }
      tube('#d8c6a4', .05, .06, .1, -w * .15, h, -d * .05);
      tube('#fff0c8', .06, .1, .13, -w * .15, h + .1, -d * .05, .9);
      lights.push({ at: [-w * .15, h + .14, d * .02], colour: GLOW, power: .35 });
      block('#4c5478', .15, .03, .11, w * .2, h, d * .1).rotation.y = .3;
    },
    cabinet() {
      const foot = .08;
      for (const x of [-1, 1]) for (const z of [-1, 1]) block(DARK, .03, foot, .03, x * (w / 2 - .05), 0, z * (d / 2 - .05));
      block(colour, w, h - foot, d * .96, 0, foot, -d * .02);
      const doors = Math.max(2, Math.round(w / .4));
      for (let i = 0; i < doors; i++) {
        const x = (i + .5 - doors / 2) * w / doors;
        block(shade(colour, .3), w / doors - .03, h - foot - .06, .015, x, foot + .03, d * .47);
        for (let k = 0; k < 7; k++) block(shade(colour, -.12), w / doors - .07, .012, .01, x, foot + .07 + k * (h - foot - .12) / 7, d * .485);
      }
      block('#7a4a2c', .34, .1, .26, -w * .28, h, 0);
      tube('#20222c', .11, .11, .012, -w * .3, h + .1, 0);
      tube('#d9603b', .035, .035, .004, -w * .3, h + .112, 0);
      books(-w * .06, w * .14, h, -d * .1, .25, .18, 3);
      pot('#e8e0d0', w * .24, h, 0, .13);
      tube('#d8c6a4', .04, .05, .03, w * .41, h, .02);
      tube('#ff9a4a', .03, .04, .15, w * .41, h + .03, .02, .8);
    },
    cart() {
      const post = .025;
      wheels(.03, .03);
      for (const x of [-1, 1]) for (const z of [-1, 1]) block(shade(colour, -.15), post, h - .05, post, x * (w - post) / 2, .05, z * (d - post) / 2);
      for (let i = 0; i < 3; i++) {
        const y = .08 + i * (h - .2) / 2;
        block(colour, w, .02, d, 0, y);
        for (const z of [-1, 1]) block(shade(colour, .15), w, .05, .012, 0, y + .02, z * (d - .012) / 2);
        for (const x of [-1, 1]) block(shade(colour, .15), .012, .05, d, x * (w - .012) / 2, y + .02);
      }
      const y = i => .1 + i * (h - .2) / 2;
      block('#c39260', w * .5, .16, d * .6, -w * .15, y(0));
      tube('#e6dcc6', .05, .05, .14, w * .28, y(0));
      books(-w * .4, w * .1, y(1), 0, .2, d * .55, 2);
      ball('#e8a93a', .055, w * .28, y(1) + .055, 0);
      mug('#2f7f86', -w * .28, y(2), d * .1);
      block('#f4ead8', w * .4, .03, d * .5, w * .15, y(2));
      block('#d9603b', w * .3, .03, d * .36, w * .15, y(2) + .03).rotation.y = .3;
    },
    tv() {
      const stand = h * .4;
      block(colour, w, stand, d);
      for (const x of [-1, 1]) block(shade(colour, .2), w * .46, stand - .06, .015, x * w * .24, .03, d / 2);
      block(DARK, w * .25, .02, d * .5, 0, stand);
      block('#1d2230', w * .85, h - stand - .05, .04, 0, stand + .05);
      block('#3a4f9e', w * .81, h - stand - .1, .005, 0, stand + .075, .024, .6);
    },
    plant() {
      const base = Math.min(h * .28, .38);
      tube(colour, w * .34, w * .26, base);
      tube(shade(colour, -.2), w * .36, w * .36, .04, 0, base - .04);
      tube(WOOD, .02, .028, h * .4, 0, base * .9);
      const leaf = (r, x, y, z, tint) => ball(tint, r, x, y, z, [1, .8, 1]);
      leaf(w * .32, 0, h - w * .28, 0, '#6bab5f');
      leaf(w * .28, w * .2, h * .72, w * .12, '#4f8f55');
      leaf(w * .26, -w * .22, h * .66, -w * .08, '#3c7650');
      leaf(w * .22, -w * .08, h * .55, w * .22, '#5f9e5a');
      leaf(w * .2, w * .16, h * .5, -w * .18, '#3c7650');
    },
    lamp() {
      tube(STEEL, w * .36, w * .4, .03);
      tube(STEEL, .014, .014, h - .12, 0, .03);
      const tall = Math.min(.3, h * .2);
      const top = tube(colour, w * .28, w * .5, tall, 0, h - tall, 0, .85);
      top.castShadow = false;
      tube(shade(colour, -.25), w * .505, w * .505, .015, 0, h - tall, 0, .6);
      lights.push({ at: [0, h - tall - .06, 0], colour: GLOW, power: 1 });
    },
    rug() {
      block(colour, w, h, d);
      const level = i => h + i * .002;
      block(shade(colour, .55), w * .92, .002, d * .88, 0, level(0));
      block(colour, w * .86, .002, d * .8, 0, level(1));
      for (let i = 0; i < 5; i++) block(shade(colour, i % 2 ? .3 : -.25), w * .8, .002, d * .06, 0, level(2), (i - 2) * d * .15);
      for (let i = 0; i < 12; i++) for (const x of [-1, 1]) block(PALE, .04, .006, .02, x * (w / 2 + .015), 0, (i + .5 - 6) * d / 12.5);
    },
    cat() {
      ball(colour, .5, 0, h * .4, 0, [w * .92, h * .8, d * .92]);
      const head = [w * .27, h * .55, d * .22];
      ball(colour, h * .36, ...head);
      for (const x of [-1, 1]) {
        const ear = add(new THREE.ConeGeometry(h * .13, h * .24, 4), shade(colour, -.2), head[0] + x * h * .2, head[1] + h * .38, head[2]);
        ear.rotation.z = -x * .2;
        block('#3a2418', h * .1, h * .025, .01, head[0] + x * h * .15, head[1], head[2] + h * .35);
      }
      block('#f0907a', h * .07, h * .05, .01, head[0], head[1] - h * .09, head[2] + h * .36);
      for (let i = 0; i < 3; i++) ball(shade(colour, -.35), .5, -w * (.02 + i * .13), h * (.52 - i * .03), 0, [w * .05, h * .6, d * .7]);
      const tail = add(new THREE.TorusGeometry(d * .4, h * .11, 6, 14, Math.PI * .9), shade(colour, -.25), -w * .08, h * .14, d * .08);
      tail.rotation.x = Math.PI / 2;
      tail.rotation.z = .3;
    },
    bin() {
      tube(colour, w / 2, w * .38, h);
      tube('#20222c', w * .44, w * .44, .005, 0, h);
      ball('#fff6e0', w * .2, w * .1, h + .01, 0);
      ball('#e6dcc6', w * .16, -w * .14, h, w * .08);
    },
    box() {
      block(colour, w, h, d);
      block(shade(colour, .3), Math.min(.08, w * .15), .004, d, 0, h);
    }
  };
  home = new THREE.Group();
  group.add(home);
  builders[kind]();
  group.userData.lights = lights;
  return group;
}
