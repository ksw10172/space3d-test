import * as THREE from 'three';
import { OrbitControls } from '../../vendor/OrbitControls.js';

const PLAIN = 0xc9d1d6;
const EYE = 1.5;

export class Viewer {
  constructor(container) {
    this.container = container;
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(2, devicePixelRatio));
    this.renderer.setClearColor(0xe9eef1);
    this.labels = document.createElement('div');
    this.labels.className = 'labels';
    container.replaceChildren(this.renderer.domElement, this.labels);
    this.camera = new THREE.PerspectiveCamera(50, 1, .05, 400);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.addEventListener('change', () => this.render());
    new ResizeObserver(() => this.resize()).observe(container);
  }

  /** model is y up in metres; found comes from measure(); label turns metres into text. */
  show(model, found, label) {
    this.clear();
    this.scene = new THREE.Scene();
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x7b868e, 2));
    const sun = new THREE.DirectionalLight(0xffffff, .9);
    sun.position.set(2, 5, 3);
    this.scene.add(sun);

    model.traverse(object => { if (object.isMesh) this.dress(object, found.flipped, found.named ? object.userData.wall : found.drawn); });
    // Turn the room so its walls line up with the view and put the floor at zero.
    const turned = new THREE.Group();
    turned.rotation.y = found.angle;
    turned.position.y = -found.floor;
    turned.add(model);
    this.scene.add(turned);

    const extent = new THREE.Box3().setFromObject(turned, true);
    const box = {
      x0: found.x?.from ?? extent.min.x, x1: found.x?.to ?? extent.max.x,
      z0: found.z?.from ?? extent.min.z, z1: found.z?.to ?? extent.max.z,
      y1: found.height ?? extent.max.y
    };
    this.box = box;
    this.marks = [];
    const middle = [(box.x0 + box.x1) / 2, (box.z0 + box.z1) / 2];
    if (found.width) for (const z of [box.z0, box.z1]) this.line([box.x0, .02, z], [box.x1, .02, z], label(found.width), [middle[0], .02, z]);
    if (found.depth) for (const x of [box.x0, box.x1]) this.line([x, .02, box.z0], [x, .02, box.z1], label(found.depth), [x, .02, middle[1]]);
    if (found.height) this.line([box.x0, 0, box.z0], [box.x0, box.y1, box.z0], label(found.height), [box.x0, box.y1 / 2, box.z0]);
    this.resize();
    this.lookFromOutside();
  }

  dress(mesh, flipped, seeThrough) {
    const all = [mesh.material].flat().map(old => {
      const hasColour = Boolean(old.map || old.vertexColors);
      const colour = hasColour ? 0xffffff : old.color?.getHex() ?? PLAIN;
      // Photos already hold the room's light, so they are shown as they are.
      const material = hasColour
        ? new THREE.MeshBasicMaterial({ color: colour, map: old.map, vertexColors: old.vertexColors })
        : new THREE.MeshLambertMaterial({ color: colour });
      material.side = flipped ? THREE.BackSide : THREE.FrontSide;
      if (seeThrough) Object.assign(material, { transparent: true, opacity: .35, depthWrite: false });
      old.dispose();
      return material;
    });
    mesh.material = Array.isArray(mesh.material) ? all : all[0];
    if (!mesh.geometry.attributes.normal) mesh.geometry.computeVertexNormals();
  }

  line(from, to, text, at) {
    const geometry = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(...from), new THREE.Vector3(...to)]);
    const drawn = new THREE.Line(geometry, new THREE.LineBasicMaterial({ color: 0x075a50, depthTest: false }));
    drawn.renderOrder = 1;
    this.scene.add(drawn);
    const element = document.createElement('span');
    element.textContent = text;
    this.labels.append(element);
    this.marks.push({ element, at: new THREE.Vector3(...at) });
  }

  clear() {
    this.scene?.traverse(object => {
      object.geometry?.dispose();
      for (const material of [object.material ?? []].flat()) {
        material.map?.dispose();
        material.dispose();
      }
    });
    this.scene = null;
    this.labels.replaceChildren();
    this.marks = [];
  }

  // Scanned walls face inwards, so the ones nearest the viewer vanish and the room opens up like a doll's house.
  lookFromOutside() {
    const { box } = this;
    const middle = new THREE.Vector3((box.x0 + box.x1) / 2, box.y1 * .35, (box.z0 + box.z1) / 2);
    const radius = Math.hypot(box.x1 - box.x0, box.y1, box.z1 - box.z0) / 2;
    const distance = radius / Math.sin(this.camera.fov * Math.PI / 360) / Math.min(1, this.camera.aspect) * .95;
    this.controls.target.copy(middle);
    this.camera.position.copy(middle).add(new THREE.Vector3(distance * .4, distance * .7, distance * .6));
    this.controls.rotateSpeed = 1;
    this.controls.enableZoom = true;
    this.controls.enablePan = true;
    this.controls.update();
    this.render();
  }

  lookFromInside() {
    const { box } = this;
    const at = new THREE.Vector3((box.x0 + box.x1) / 2, Math.min(EYE, box.y1 * .6), (box.z0 + box.z1) / 2);
    this.camera.position.copy(at);
    this.controls.target.copy(at).add(new THREE.Vector3(0, -.001, -.01));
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
