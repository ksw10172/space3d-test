import * as THREE from 'three';
import { unzipSync } from '../../vendor/addons/libs/fflate.module.js';
import { isZUp } from './measure.js';

const KINDS = ['glb', 'usdz', 'obj', 'ply'];
const TOO_BIG = 200;
const kindOf = name => name.toLowerCase().split('.').pop();

/** An error whose message is written for the person using the app. */
export class ScanFileError extends Error {}

function unpack(name, data) {
  const files = unzipSync(new Uint8Array(data), {
    filter: file => KINDS.includes(kindOf(file.name)) && !file.name.includes('__MACOSX')
  });
  for (const kind of KINDS) {
    const inside = Object.keys(files).find(file => kindOf(file) === kind);
    if (inside) return [kind, files[inside].slice().buffer];
  }
  throw new ScanFileError(`${name} 안에 스캔 파일이 없습니다. 스캔 앱에서 USDZ로 내보내 주세요.`);
}

async function parse(kind, data) {
  if (kind === 'glb') {
    const { GLTFLoader } = await import('../../vendor/addons/loaders/GLTFLoader.js');
    return (await new GLTFLoader().parseAsync(data, '')).scene;
  }
  if (kind === 'usdz') {
    const { USDLoader } = await import('../../vendor/addons/loaders/USDLoader.js');
    return new USDLoader().parse(data);
  }
  if (kind === 'obj') {
    const { OBJLoader } = await import('../../vendor/addons/loaders/OBJLoader.js');
    return new OBJLoader().parse(new TextDecoder().decode(data));
  }
  const { PLYLoader } = await import('../../vendor/addons/loaders/PLYLoader.js');
  const geometry = new PLYLoader().parse(data);
  if (!geometry.index) throw new ScanFileError('점만 들어 있는 파일입니다. 스캔 앱에서 USDZ로 내보내 주세요.');
  return new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ vertexColors: geometry.hasAttribute('color') }));
}

// RoomPlan names its parts Wall0, Door0, Table0 and so on; the name may sit on a parent.
function isWall(object) {
  for (let at = object; at; at = at.parent) {
    if (/^wall_?\d+/i.test(at.name)) return true;
    if (/^(door|window|opening|floor|storage|table|chair|sofa|bed)_?\d+/i.test(at.name)) return false;
  }
  return false;
}

function flatten(model) {
  model.updateMatrixWorld(true);
  const meshes = [];
  model.traverse(object => { if (object.isMesh && object.geometry.attributes.position) meshes.push(object); });
  const size = mesh => Math.floor((mesh.geometry.index ?? mesh.geometry.attributes.position).count / 3);
  const total = meshes.reduce((sum, mesh) => sum + size(mesh), 0);
  const positions = new Float32Array(total * 9);
  const wallFlags = new Uint8Array(total);
  const corner = new THREE.Vector3();
  let at = 0;
  for (const mesh of meshes) {
    const { index, attributes: { position } } = mesh.geometry;
    const mirrored = mesh.matrixWorld.determinant() < 0;
    mesh.userData.wall = isWall(mesh);
    for (let i = 0; i < size(mesh); i++, at++) {
      wallFlags[at] = mesh.userData.wall ? 1 : 0;
      for (let k = 0; k < 3; k++) {
        const from = i * 3 + (mirrored ? 2 - k : k);
        corner.fromBufferAttribute(position, index ? index.getX(from) : from).applyMatrix4(mesh.matrixWorld);
        positions.set([corner.x, corner.y, corner.z], at * 9 + k * 3);
      }
    }
  }
  return { positions, wallFlags };
}

/** Reads one exported scan into a y-up model plus the flat triangle list that measure() needs. */
export async function openScan(file) {
  let kind = kindOf(file.name);
  if (file.type.startsWith('image/') || file.type.startsWith('video/')) {
    throw new ScanFileError('사진과 동영상으로는 크기를 맞게 만들 수 없어 스캔 파일만 받습니다. 아래 순서대로 스캔해 주세요.');
  }
  let data = await file.arrayBuffer();
  if (kind === 'zip') [kind, data] = unpack(file.name, data);
  if (!KINDS.includes(kind)) throw new ScanFileError('열 수 없는 파일입니다. 스캔 앱에서 USDZ로 내보내 주세요.');
  const model = new THREE.Group();
  model.add(await parse(kind, data));
  let flat = flatten(model);
  if (!flat.positions.length) throw new ScanFileError('이 파일에는 3D 모양이 없습니다. 스캔 앱에서 USDZ로 내보내 주세요.');
  if ((kind === 'obj' || kind === 'ply') && isZUp(flat.positions)) {
    model.rotation.x = -Math.PI / 2;
    flat = flatten(model);
  }
  const box = new THREE.Box3().setFromObject(model);
  if (box.getSize(new THREE.Vector3()).length() > TOO_BIG) {
    throw new ScanFileError('방으로 보기에는 너무 큽니다. 스캔 앱에서 단위를 미터로 바꿔 다시 내보내 주세요.');
  }
  return { model, ...flat };
}
