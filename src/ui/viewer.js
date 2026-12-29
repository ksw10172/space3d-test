import * as THREE from 'three';
import { OrbitControls } from '../../vendor/OrbitControls.js';

const PLAIN = 0xb9c2c8;
const linear = v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4;

export class Viewer {
  constructor(container) {
    this.container = container;
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(2, devicePixelRatio));
    this.renderer.setClearColor(0xe9eef1);
    this.labels = document.createElement('div');
    this.labels.className = 'labels';
    container.replaceChildren(this.renderer.domElement, this.labels);
    this.camera = new THREE.PerspectiveCamera(50, 1, .05, 200);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.addEventListener('change', () => this.render());
    new ResizeObserver(() => this.resize()).observe(container);
  }

  /** surfaces and box come from buildSurfaces; canvases are the pictures; labels are [{ text, at }]. */
  show({ box, surfaces }, canvases, labels, eye) {
    this.clear();
    this.scene = new THREE.Scene();
    this.box = box;
    this.eye = eye;
    const size = [box.x1 - box.x0, box.y1 - box.y0, box.z1 - box.z0];
    // The plain shell sits just outside the photos and shows wherever nothing was pictured.
    const shell = new THREE.Mesh(new THREE.BoxGeometry(...size.map(v => v + .04)),
      new THREE.MeshBasicMaterial({ color: PLAIN, side: THREE.BackSide }));
    shell.position.set((box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2, (box.z0 + box.z1) / 2);
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(shell.geometry), new THREE.LineBasicMaterial({ color: 0x4d5b66 }));
    edges.position.copy(shell.position);
    this.scene.add(shell, edges);
    for (const { picture, positions, uvs, indices, behind, colours, filled } of surfaces) {
      const hidden = new THREE.BufferGeometry();
      hidden.setAttribute('position', new THREE.BufferAttribute(behind, 3));
      hidden.setAttribute('color', new THREE.BufferAttribute(colours.map(linear), 3));
      hidden.setIndex(new THREE.BufferAttribute(filled, 1));
      this.scene.add(new THREE.Mesh(hidden, new THREE.MeshBasicMaterial({ vertexColors: true })));
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
      geometry.setIndex(new THREE.BufferAttribute(indices, 1));
      const texture = new THREE.CanvasTexture(canvases[picture]);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = 4;
      this.scene.add(new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ map: texture })));
    }
    this.marks = labels.map(({ text, at }) => {
      const element = document.createElement('span');
      element.textContent = text;
      this.labels.append(element);
      return { element, at: new THREE.Vector3(...at) };
    });
    this.resize();
    this.lookFromOutside();
  }

  clear() {
    this.scene?.traverse(object => {
      object.geometry?.dispose();
      object.material?.map?.dispose();
      object.material?.dispose();
    });
    this.scene = null;
    this.labels.replaceChildren();
    this.marks = [];
  }

  // Walls face inwards, so the ones nearest the viewer vanish and the room opens up like a doll's house.
  lookFromOutside() {
    const { box } = this;
    const middle = new THREE.Vector3((box.x0 + box.x1) / 2, (box.y1 - box.y0) * .35, (box.z0 + box.z1) / 2);
    const radius = Math.hypot(box.x1 - box.x0, box.y1 - box.y0, box.z1 - box.z0) / 2;
    const narrow = Math.min(1, this.camera.aspect);
    const distance = radius / Math.sin(this.camera.fov * Math.PI / 360) / narrow * .95;
    // Start behind the place the pictures were taken from, looking at what they show.
    const back = new THREE.Vector3(this.eye.away[0], 0, this.eye.away[1]).normalize();
    this.controls.target.copy(middle);
    this.camera.position.copy(middle).addScaledVector(back, distance * .72).add(new THREE.Vector3(0, distance * .7, 0));
    this.controls.rotateSpeed = 1;
    this.controls.enableZoom = true;
    this.controls.enablePan = true;
    this.controls.update();
    this.render();
  }

  lookFromInside() {
    const at = new THREE.Vector3(0, this.eye.height, 0);
    this.camera.position.copy(at);
    this.controls.target.set(-this.eye.away[0] * .01, this.eye.height - .001, -this.eye.away[1] * .01);
    this.controls.rotateSpeed = -.45;
    this.controls.enableZoom = false;
    this.controls.enablePan = false;
    this.controls.update();
    this.render();
  }

  resize() {
    const { clientWidth: width, clientHeight: height } = this.container;
    if (!width || !height) return;
    this.renderer.setSize(width, height);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.render();
  }

  render() {
    if (!this.scene) return;
    this.renderer.render(this.scene, this.camera);
    const { clientWidth: width, clientHeight: height } = this.container;
    for (const { element, at } of this.marks) {
      const spot = at.clone().project(this.camera);
      element.hidden = spot.z > 1 || Math.abs(spot.x) > 1 || Math.abs(spot.y) > 1;
      element.style.transform = `translate(${(spot.x + 1) / 2 * width}px, ${(1 - spot.y) / 2 * height}px) translate(-50%, -50%)`;
    }
  }
}
