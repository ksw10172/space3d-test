import * as THREE from 'three';
import { OrbitControls } from '../../vendor/OrbitControls.js';
import { buildFurniture } from '../plan/furniture.js';
import { clashes, settle } from '../plan/layout.js';

const DRAG_START = 5;
const CLEAR = 0xe9eef1;

function dispose(root) {
  root?.traverse(object => {
    object.geometry?.dispose();
    object.material?.dispose();
    object.shadow?.dispose?.();
  });
}

/** Draws a plan at a slant from above and lets furniture be dragged over the floor. */
export class Editor {
  /** onSelect(id or null) follows taps; onMove(item) fires once when a drag ends. */
  constructor(container, { onSelect, onMove }) {
    Object.assign(this, { container, onSelect, onMove });
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(2, devicePixelRatio));
    this.renderer.setClearColor(CLEAR);
    this.renderer.shadowMap.enabled = true;
    container.replaceChildren(this.renderer.domElement);
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, .1, 400);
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
    this.scene = new THREE.Scene();
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0xb9a88f, 2.1));
    const sun = new THREE.DirectionalLight(0xfff3df, 1.9);
    const span = Math.hypot(width, depth, height);
    sun.position.set(span * .35, span, span * .55);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.normalBias = .02;
    Object.assign(sun.shadow.camera, { left: -span, right: span, top: span, bottom: -span, near: .1, far: span * 3 });
    this.scene.add(sun);
    this.addRoom(plan.room);
    this.mark = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)),
      new THREE.LineBasicMaterial({ depthTest: false, transparent: true }));
    this.mark.renderOrder = 1;
    this.mark.visible = false;
    this.scene.add(this.mark);
    for (const item of plan.items) this.place(item);
    this.resize();
    this.home();
  }

  addRoom({ width, depth, height, floor, wall, openings }) {
    const base = new THREE.Mesh(new THREE.BoxGeometry(width + .16, .12, depth + .16), new THREE.MeshLambertMaterial({ color: '#8b7355' }));
    base.position.y = -.065;
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(width, depth), new THREE.MeshLambertMaterial({ color: floor }));
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    this.scene.add(base, ground);
    const seams = [];
    for (let x = -width / 2 + .2; x < width / 2; x += .2) seams.push(x, .002, -depth / 2, x, .002, depth / 2);
    const lines = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(seams, 3)),
      new THREE.LineBasicMaterial({ color: 0x000000, transparent: true, opacity: .1 }));
    this.scene.add(lines);
    // Walls are one-sided and face inwards, so the ones nearest the viewer never hide the room.
    const sides = { back: [0, -depth / 2, 0, width], front: [0, depth / 2, Math.PI, width],
      left: [-width / 2, 0, Math.PI / 2, depth], right: [width / 2, 0, -Math.PI / 2, depth] };
    for (const [side, [x, z, turn, length]] of Object.entries(sides)) {
      const group = new THREE.Group();
      group.position.set(x, 0, z);
      group.rotation.y = turn;
      const panel = (colour, w, h, at, bottom, out) => {
        const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshLambertMaterial({ color: colour }));
        mesh.position.set(at, bottom + h / 2, out);
        mesh.receiveShadow = true;
        group.add(mesh);
      };
      panel(wall, length, height, 0, 0, 0);
      panel('#ffffff', length, .08, 0, 0, .004);
      for (const { kind, at, width: w, height: h, bottom } of openings.filter(opening => opening.wall === side)) {
        panel('#ffffff', w + .1, h + (kind === 'door' ? .05 : .1), at, Math.max(0, bottom - .05), .008);
        if (kind === 'door') {
          panel('#b98d62', w, h, at, bottom, .012);
          panel('#3c444b', .1, .03, at + w * .38, bottom + Math.min(1, h * .5), .016);
        } else {
          for (const half of [-1, 1]) panel('#a9d6ea', w / 2 - .02, h, at + half * w / 4, bottom, .012);
        }
      }
      this.scene.add(group);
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
      piece.userData = { look, id: item.id };
      this.pieces.set(item.id, piece);
      this.scene.add(piece);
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
    this.mark.visible = Boolean(item);
    if (!item) return;
    this.mark.position.set(item.x, item.height / 2, item.z);
    this.mark.rotation.y = item.turn * Math.PI / 180;
    this.mark.scale.set(item.width + .03, item.height + .03, item.depth + .03);
    this.mark.material.color.set(clashes(this.plan.items, item).length ? 0xc62f16 : 0x075a50);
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
    const [hit] = this.ray.intersectObjects([...this.pieces.values()]);
    if (!hit) {
      this.empty = { id: event.pointerId, x: event.clientX, y: event.clientY };
      return;
    }
    event.stopPropagation();
    const { id } = hit.object.parent.userData;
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
    this.renderer.setSize(width, height);
    const { room } = this.plan;
    // From a corner the floor looks (width + depth) / √2 wide; leave a little air around it.
    const wide = (room.width + room.depth) / Math.SQRT2 * 1.08;
    const tall = (wide * .55 + room.height * .85) * 1.08;
    const scale = Math.max(wide / width, tall / height) / 2;
    Object.assign(this.camera, { left: -width * scale, right: width * scale, top: height * scale, bottom: -height * scale });
    this.camera.updateProjectionMatrix();
    this.render();
  }

  render() {
    if (this.scene) this.renderer.render(this.scene, this.camera);
  }

  clear() {
    dispose(this.scene);
    this.scene = null;
    this.plan = null;
    this.held = null;
  }
}
