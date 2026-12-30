import * as THREE from 'three';
import { OrbitControls } from '../../vendor/OrbitControls.js';
import { buildFurniture } from '../plan/furniture.js';
import { clashes, settle } from '../plan/layout.js';
import { PixelRenderer } from './pixels.js';

const DRAG_START = 5;
const WALL = .1;
const MAX_LAMPS = 4;
const ACCENT = [1, .52, .16];
const CLASH = [1, .22, .2];
const mix = (day, night, t) => new THREE.Color(day).lerp(new THREE.Color(night), t);

function dispose(root) {
  root?.traverse(object => {
    object.geometry?.dispose();
    object.material?.map?.dispose();
    object.material?.dispose();
    object.shadow?.dispose?.();
  });
}

function floorPicture(colour, width, depth) {
  const canvas = document.createElement('canvas');
  const [w, h] = [Math.ceil(width * 40), Math.ceil(depth * 40)];
  Object.assign(canvas, { width: w, height: h });
  const context = canvas.getContext('2d');
  const base = new THREE.Color(colour);
  for (let row = 0; row * 7 < h; row++) {
    for (let x = -(row * 37 % 60), k = row; x < w; x += 60, k += 3) {
      context.fillStyle = `#${base.clone().multiplyScalar(.86 + (k * 7 % 5) * .055).getHexString()}`;
      context.fillRect(x, row * 7, 60, 7);
      context.fillStyle = 'rgba(40,16,30,.35)';
      context.fillRect(x, row * 7, 1, 7);
      context.fillStyle = 'rgba(40,16,30,.14)';
      context.fillRect(x + (k * 13 % 40), row * 7 + 3, 14, 1);
    }
    context.fillStyle = 'rgba(40,16,30,.3)';
    context.fillRect(0, row * 7, w, 1);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.NearestFilter;
  return texture;
}

/** Draws a plan at a slant from above and lets furniture be dragged over the floor. */
export class Editor {
  /** onSelect(id or null) follows taps; onMove(item) fires once when a drag ends. */
  constructor(container, { onSelect, onMove }) {
    Object.assign(this, { container, onSelect, onMove });
    this.renderer = new THREE.WebGLRenderer({ alpha: true });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.shadowMap.enabled = true;
    this.pixels = new PixelRenderer(this.renderer);
    container.replaceChildren(this.renderer.domElement);
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, .1, 100);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.maxPolarAngle = Math.PI * .47;
    this.controls.minZoom = .5;
    this.controls.maxZoom = 6;
    this.controls.addEventListener('change', () => this.render());
    this.ray = new THREE.Raycaster();
    this.floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    // Listening on the way down keeps the camera still while furniture is being dragged.
    container.addEventListener('pointerdown', event => this.press(event), { capture: true });
    container.addEventListener('pointermove', event => this.drag(event), { capture: true });
    for (const type of ['pointerup', 'pointercancel']) container.addEventListener(type, event => this.release(event), { capture: true });
    new ResizeObserver(() => this.resize()).observe(container);
  }

  show(plan) {
    this.clear();
    this.plan = plan;
    this.pieces = new Map();
    this.selected = null;
    const { width, depth, height } = plan.room;
    const span = Math.hypot(width, depth, height);
    this.scene = new THREE.Scene();
    this.sky = new THREE.HemisphereLight();
    this.sun = new THREE.DirectionalLight();
    this.sun.position.set(span * .5, span, span * .3);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(1024, 1024);
    this.sun.shadow.normalBias = .02;
    Object.assign(this.sun.shadow.camera, { left: -span, right: span, top: span, bottom: -span, near: .1, far: span * 3 });
    this.scene.add(this.sky, this.sun);
    this.addRoom(plan.room);

    // The dashed box on the floor shows the space the chosen piece takes up.
    this.overlay = new THREE.Scene();
    const corners = [[-.5, 0, -.5], [.5, 0, -.5], [.5, 0, .5], [-.5, 0, .5]].flat();
    const points = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(corners, 3));
    this.dashes = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ depthTest: false }));
    const handle = (size, color) => new THREE.Points(points, new THREE.PointsMaterial({ size, color, sizeAttenuation: false, depthTest: false }));
    this.handles = new THREE.Group();
    this.handles.add(handle(7, 0xff8529), handle(5, 0xfff6e0));
    this.overlay.add(this.dashes, this.handles);
    this.overlay.visible = false;

    for (const item of plan.items) this.place(item);
    this.light(plan.light);
    this.resize();
    this.home();
  }

  addRoom({ width, depth, height, floor, wall, openings }) {
    const solid = (colour, w, h, d, x, y, z, parent = this.scene) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshLambertMaterial({ color: colour }));
      mesh.position.set(x, y + h / 2, z);
      mesh.receiveShadow = true;
      parent.add(mesh);
      return mesh;
    };
    solid('#7a4e38', width + WALL * 2, .16, depth + WALL * 2, 0, -.165, 0);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(width, depth), new THREE.MeshLambertMaterial({ map: floorPicture(floor, width, depth) }));
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    this.scene.add(ground);
    this.walls = [];
    this.panes = [];
    const sides = { back: [0, -depth / 2, 0, width], front: [0, depth / 2, Math.PI, width],
      left: [-width / 2, 0, Math.PI / 2, depth], right: [width / 2, 0, -Math.PI / 2, depth] };
    for (const [side, [x, z, turn, length]] of Object.entries(sides)) {
      const group = new THREE.Group();
      group.position.set(x, 0, z);
      group.rotation.y = turn;
      const put = (colour, w, h, d, at, bottom, out = 0) => solid(colour, w, h, d, at, bottom, out + d / 2, group);
      put(wall, length, height, WALL, 0, 0, -WALL);
      put('#f3dfbd', length + WALL * 2, .07, WALL + .03, 0, height, -WALL);
      put('#f6ead2', length, .09, .02, 0, 0);
      for (const { kind, at, width: w, height: h, bottom } of openings.filter(opening => opening.wall === side)) {
        if (kind === 'door') {
          put('#f6ead2', w + .12, h + .06, .03, at, bottom);
          put('#a8683c', w, h, .035, at, bottom);
          for (const y of [.1, .54]) put('#8a5230', w * .7, h * .36, .04, at, bottom + h * y);
          put('#ffd27a', .05, .05, .08, at + w * .38, bottom + h * .47);
        } else if (kind === 'picture') {
          put('#5a3a2c', w, h, .03, at, bottom);
          put('#f6ead2', w - .06, h - .06, .034, at, bottom + .03);
          put('#e8a93a', w * .5, h * .3, .038, at - w * .08, bottom + h * .42);
          put('#2f7f86', w * .66, h * .24, .04, at, bottom + h * .2);
          put('#d9603b', w * .2, h * .2, .042, at + w * .16, bottom + h * .55);
        } else if (kind === 'board') {
          put('#c9925a', w, h, .025, at, bottom);
          const notes = ['#fff6e0', '#e8a93a', '#2f7f86', '#d9603b', '#f6ead2', '#7fb6a4'];
          const [columns, rows] = [Math.max(2, Math.round(w / .19)), Math.max(1, Math.round(h / .19))];
          for (let i = 0; i < columns; i++) for (let k = 0; k < rows; k++) {
            if ((i * 5 + k * 3) % 7 === 0) continue;
            put(notes[(i * 2 + k * 5) % notes.length], .1 + (i + k) % 3 * .02, .1 + (i * k) % 2 * .03, .03,
              at + ((i + .5) / columns - .5) * w * .94, bottom + (k + .2) / rows * h * .94);
          }
        } else {
          put('#f6ead2', w + .12, h + .12, .03, at, bottom - .06);
          const bands = 5;
          for (let i = 0; i < bands; i++) {
            const pane = put('#ffffff', w, h / bands, .036, at, bottom + i * h / bands);
            pane.receiveShadow = false;
            this.panes.push([pane.material, i / (bands - 1)]);
          }
          put('#f6ead2', .04, h, .045, at, bottom);
          put('#f6ead2', w + .2, .05, .12, at, bottom - .1);
          // A blind pulled part of the way down.
          for (let i = 0; i * .055 < h * .4; i++) put('#fff6e0', w + .04, .03, .06, at, bottom + h - .03 - i * .055);
        }
      }
      this.scene.add(group);
      this.walls.push([group, new THREE.Vector3(Math.sin(turn), 0, Math.cos(turn))]);
    }
  }

  /** time runs from 0 (day) to 1 (night); lamps from 0 (off) to 1. */
  light({ time, lamps }) {
    this.sky.color = mix('#fff4e2', '#7c86d8', time);
    this.sky.groundColor = mix('#c9a58c', '#4a3560', time);
    this.sky.intensity = 2 - 1.45 * time;
    this.sun.color = mix('#ffe2b0', '#7f8cff', time);
    this.sun.intensity = 2 - 1.75 * time;
    for (const [material, up] of this.panes) {
      material.color.set(0x000000);
      material.emissive = mix('#d6efe9', '#e0785c', time).lerp(mix('#7fc4dd', '#3a2f7a', time), up);
      material.emissiveIntensity = 1 - .25 * time;
    }
    this.lamps = lamps;
    this.shine();
    this.render();
  }

  shine() {
    let count = 0;
    for (const piece of this.pieces.values()) {
      piece.traverse(object => {
        if (object.isPointLight) {
          object.visible = count++ < MAX_LAMPS;
          object.intensity = object.userData.power * this.lamps * 9;
        } else if (object.material?.emissiveIntensity && object.material.emissive.getHex()) {
          object.material.userData.full ??= object.material.emissiveIntensity;
          object.material.emissiveIntensity = object.material.userData.full * (.25 + .75 * this.lamps);
        }
      });
    }
  }

  /** Draws a piece again from its item, after a move, a turn or a new size. */
  place(item) {
    const look = [item.kind, item.colour, item.width, item.depth, item.height].join();
    let piece = this.pieces.get(item.id);
    if (piece?.userData.look !== look) {
      if (piece) {
        this.scene.remove(piece);
        dispose(piece);
      }
      piece = buildFurniture(item);
      for (const { at, colour, power } of piece.userData.lights) {
        const lamp = new THREE.PointLight(colour, 0, 7, 1.6);
        lamp.position.set(...at);
        lamp.userData.power = power;
        if (item.kind === 'lamp') {
          lamp.castShadow = true;
          lamp.shadow.mapSize.set(512, 512);
          lamp.shadow.normalBias = .03;
          lamp.shadow.camera.near = .05;
        }
        piece.add(lamp);
      }
      Object.assign(piece.userData, { look, id: item.id });
      this.pieces.set(item.id, piece);
      this.scene.add(piece);
      if (this.lamps !== undefined) this.shine();
    }
    piece.position.set(item.x, 0, item.z);
    piece.rotation.y = item.turn * Math.PI / 180;
    if (item.id === this.selected) this.outline();
    this.render();
  }

  select(id) {
    this.selected = id;
    this.outline();
    this.render();
  }

  outline() {
    const item = this.plan.items.find(({ id }) => id === this.selected);
    this.overlay.visible = Boolean(item);
    if (!item) return;
    this.accent = clashes(this.plan.items, item).length ? CLASH : ACCENT;
    const [w, d] = [item.width / 2 + .04, item.depth / 2 + .04];
    const ring = [[-w, -d], [w, -d], [w, d], [-w, d], [-w, -d]];
    const dashes = [];
    for (let i = 0; i < 4; i++) {
      const [[ax, az], [bx, bz]] = [ring[i], ring[i + 1]];
      const pieces = Math.max(3, Math.round(Math.hypot(bx - ax, bz - az) / .14)) * 2 - 1;
      for (let k = 0; k < pieces; k += 2) for (const t of [k / pieces, (k + 1) / pieces]) dashes.push(ax + (bx - ax) * t, 0, az + (bz - az) * t);
    }
    this.dashes.geometry.dispose();
    this.dashes.geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(dashes, 3));
    this.dashes.material.color.setRGB(...this.accent, THREE.SRGBColorSpace);
    this.handles.children[0].material.color.setRGB(...this.accent, THREE.SRGBColorSpace);
    this.handles.scale.set(w * 2, 1, d * 2);
    this.overlay.position.set(item.x, .02, item.z);
    this.overlay.rotation.y = item.turn * Math.PI / 180;
  }

  aim({ clientX, clientY }) {
    const box = this.renderer.domElement.getBoundingClientRect();
    this.ray.setFromCamera(new THREE.Vector2((clientX - box.left) / box.width * 2 - 1, 1 - (clientY - box.top) / box.height * 2), this.camera);
  }

  press(event) {
    if (this.held) {
      event.stopPropagation();
      return;
    }
    if (!this.plan || event.button) return;
    this.aim(event);
    const [hit] = this.ray.intersectObjects([...this.pieces.values()]).filter(({ object }) => object.isMesh);
    if (!hit) {
      this.empty = { id: event.pointerId, x: event.clientX, y: event.clientY };
      return;
    }
    event.stopPropagation();
    let piece = hit.object;
    while (piece.userData.id === undefined) piece = piece.parent;
    const { id } = piece.userData;
    const item = this.plan.items.find(one => one.id === id);
    // Drag on a level plane through the touched point, so the piece stays under the finger.
    this.floor.constant = -hit.point.y;
    this.held = { pointer: event.pointerId, item, grab: [item.x - hit.point.x, item.z - hit.point.z], from: [event.clientX, event.clientY], moved: false };
    this.container.setPointerCapture(event.pointerId);
    this.onSelect(id);
  }

  drag(event) {
    const { held } = this;
    if (!held) return;
    event.stopPropagation();
    if (event.pointerId !== held.pointer) return;
    if (!held.moved && Math.hypot(event.clientX - held.from[0], event.clientY - held.from[1]) < DRAG_START) return;
    held.moved = true;
    this.aim(event);
    const point = this.ray.ray.intersectPlane(this.floor, new THREE.Vector3());
    if (!point) return;
    const half = [this.plan.room.width / 2, this.plan.room.depth / 2];
    const [x, z] = [point.x + held.grab[0], point.z + held.grab[1]]
      .map((value, i) => Math.min(half[i], Math.max(-half[i], value)));
    held.at = settle(this.plan.room, { ...held.item, x, z });
    this.plan.items = this.plan.items.map(one => (one.id === held.at.id ? held.at : one));
    this.place(held.at);
  }

  release(event) {
    const { held, empty } = this;
    if (held?.pointer === event.pointerId) {
      event.stopPropagation();
      this.held = null;
      if (held.at) this.onMove(held.at, held.item);
    } else if (empty?.id === event.pointerId) {
      this.empty = null;
      if (event.type === 'pointerup' && Math.hypot(event.clientX - empty.x, event.clientY - empty.y) < DRAG_START) this.onSelect(null);
    }
  }

  home() {
    const { height, width, depth } = this.plan.room;
    const span = Math.hypot(width, depth, height);
    this.camera.far = span * 4;
    this.controls.target.set(0, height * .38, 0);
    this.camera.position.copy(this.controls.target).add(new THREE.Vector3(1, .9, 1).normalize().multiplyScalar(span * 2));
    this.camera.zoom = 1;
    this.camera.updateProjectionMatrix();
    this.controls.update();
    this.render();
  }

  resize() {
    const { clientWidth: width, clientHeight: height } = this.container;
    if (!width || !height || !this.plan) return;
    // Each drawn dot covers a whole number of screen dots, so they all look the same size.
    const dot = Math.max(1, Math.round(devicePixelRatio * 1.4)) / devicePixelRatio;
    const [columns, rows] = [Math.ceil(width / dot), Math.ceil(height / dot)];
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(columns, rows, false);
    Object.assign(this.renderer.domElement.style, { width: `${columns * dot}px`, height: `${rows * dot}px` });
    this.pixels.resize(columns, rows);
    const { room } = this.plan;
    // From a corner the floor looks (width + depth) / √2 wide; leave a little air around it.
    const wide = (room.width + room.depth + WALL * 4) / Math.SQRT2 * 1.06;
    const tall = (wide * .55 + room.height * .85) * 1.1;
    const scale = Math.max(wide / columns, tall / rows) / 2;
    Object.assign(this.camera, { left: -columns * scale, right: columns * scale, top: rows * scale, bottom: -rows * scale });
    this.camera.updateProjectionMatrix();
    this.render();
  }

  /** Several changes in one frame are drawn once. */
  render() {
    this.waiting ??= requestAnimationFrame(() => {
      this.waiting = null;
      if (!this.scene) return;
      // Walls between the viewer and the room step aside.
      const from = this.camera.position.clone().sub(this.controls.target);
      for (const [wall, inward] of this.walls) wall.visible = inward.dot(from) > 0;
      this.pixels.render(this.scene, this.camera, this.pieces.get(this.selected), this.accent ?? ACCENT, this.overlay);
    });
  }

  clear() {
    dispose(this.scene);
    dispose(this.overlay);
    this.scene = null;
    this.plan = null;
    this.held = null;
    this.lamps = undefined;
  }
}
