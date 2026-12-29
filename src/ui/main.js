import { readFiles } from '../scan/media.js';
import { buildRoom, heading, roomSize } from '../scan/merge.js';
import { buildSurfaces } from '../scan/mesh.js';
import { deleteRoom, listRooms, loadRoom, saveRoom } from './store.js';
import { Viewer } from './viewer.js';

const get = id => document.getElementById(id);
const setText = (id, text) => { get(id).textContent = text; };
const SIDES = { large: 392, small: 280 };
const GRAY_SIDE = 72;
const EYE_GAP = .15;
const heightKey = 'room-scan.person-cm';

let viewer;
let current;
let busy = false;
let confirmDelete = false;
let saving = Promise.resolve();

function openScreen(screen) {
  for (const id of ['home', 'working', 'result']) get(id).hidden = id !== screen;
  get(`${screen}-title`).focus();
}

const personHeight = () => {
  const value = Number(localStorage.getItem(heightKey));
  return value >= 120 && value <= 220 ? value : 170;
};

let worker;
let calls = new Map();
let nextCall = 0;

function analyse(message, transfer = []) {
  if (!worker) {
    worker = new Worker(new URL('../scan/worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => {
      if (data.type === 'progress') {
        setProgress(data.ratio * .25, `분석 도구를 받는 중입니다. 처음 한 번만 받습니다. ${Math.round(data.ratio * 100)}%`);
        return;
      }
      const call = calls.get(data.id);
      calls.delete(data.id);
      if (data.type === 'done') call?.resolve(data.depth);
      else call?.reject(new Error(data.message));
    };
    worker.onerror = event => {
      for (const call of calls.values()) call.reject(new Error(event.message || 'Worker failed'));
      calls = new Map();
      worker = null;
    };
  }
  return new Promise((resolve, reject) => {
    const id = nextCall++;
    calls.set(id, { resolve, reject });
    worker.postMessage({ ...message, id }, transfer);
  });
}

function setProgress(ratio, text) {
  get('progress').value = ratio;
  setText('working-text', text);
}

function pixels(source, width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.imageSmoothingQuality = 'high';
  context.drawImage(source, 0, 0, width, height);
  return context.getImageData(0, 0, width, height).data;
}

function grayOf(picture) {
  const scale = GRAY_SIDE / Math.max(picture.width, picture.height);
  const width = Math.round(picture.width * scale);
  const height = Math.round(picture.height * scale);
  const rgba = pixels(picture.canvas, width, height);
  const data = new Float32Array(width * height);
  for (let i = 0; i < data.length; i++) data[i] = .3 * rgba[4 * i] + .59 * rgba[4 * i + 1] + .11 * rgba[4 * i + 2];
  return { data, rgba, width, height };
}

async function scan(files) {
  busy = true;
  setProgress(0, '사진과 동영상을 여는 중입니다.');
  openScreen('working');
  let wakeLock;
  try {
    wakeLock = await navigator.wakeLock?.request('screen').catch(() => null);
    let pictures;
    try {
      pictures = await readFiles(files);
    } catch {
      throw new Error('이 파일을 열 수 없습니다. 휴대전화의 Chrome이나 Safari에서 다시 올려 보세요.');
    }
    const size = pictures.length > 3 ? 'small' : 'large';
    await analyse({});
    for (const [i, picture] of pictures.entries()) {
      setProgress(.25 + .7 * i / pictures.length, `${pictures.length}장 중 ${i + 1}번째 장면을 분석하는 중입니다.`);
      const scale = SIDES[size] / Math.min(picture.width, picture.height);
      const fit = side => Math.max(14, Math.min(74, Math.round(side * scale / 14)) * 14);
      picture.depthWidth = fit(picture.width);
      picture.depthHeight = fit(picture.height);
      const data = pixels(picture.canvas, picture.depthWidth, picture.depthHeight);
      picture.depth = await analyse({ pixels: data, width: picture.depthWidth, height: picture.depthHeight }, [data.buffer]);
      picture.gray = grayOf(picture);
    }
    setProgress(.97, '3D로 만드는 중입니다.');
    await new Promise(resolve => setTimeout(resolve, 30));
    const rooms = await listRooms().catch(() => []);
    const record = {
      id: Date.now().toString(36), name: `공간 ${rooms.length + 1}`, createdAt: new Date().toISOString(),
      size, ordered: [...files].some(file => file.type.startsWith('video/')), person: personHeight(), pictures
    };
    if (!showRoom(record)) throw new Error('바닥을 찾지 못했습니다. 바닥과 벽이 함께 보이게 다시 찍어 주세요.');
    await keep();
  } catch (error) {
    await openHome();
    setText('home-message', /[가-힣]/.test(error.message) ? error.message : '분석하지 못했습니다. 인터넷 연결을 확인하고 다시 올려 주세요.');
    console.error(error);
  } finally {
    busy = false;
    void wakeLock?.release();
  }
}

function keep() {
  const record = current;
  saving = saving.then(() => write(record));
  return saving;
}

async function write({ pictures, ...rest }) {
  try {
    await saveRoom({
      ...rest,
      pictures: await Promise.all(pictures.map(async ({ canvas, ...picture }) => ({
        ...picture, blob: await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', .85))
      })))
    });
  } catch {
    setText('result-message', '이 브라우저에 저장하지 못했습니다. 화면을 닫으면 사라집니다.');
  }
}

const about = metres => `약 ${metres.toFixed(1)} m`;

function describe(room) {
  const { width, depth, height } = roomSize(room);
  const rows = [
    ...(width ? [['가로', about(width)]] : []),
    ...(depth ? [['세로', about(depth)]] : []),
    ...(height ? [['높이', about(height)]] : [])
  ];
  if (width && depth) rows.push(['넓이', `약 ${(width * depth).toFixed(0)} m² (${(width * depth / 3.3058).toFixed(0)}평)`]);
  if (!width || !depth) {
    const seen = room.walls.filter(wall => wall.seen).map(wall => about(wall.distance));
    if (seen.length) rows.push(['찍은 곳에서 벽까지', seen.join(', ')]);
    rows.push([!width && !depth ? '가로와 세로' : width ? '세로' : '가로', '맞은편 벽도 찍으면 나옵니다']);
  }
  get('sizes').replaceChildren(...rows.flatMap(([name, value]) => {
    const term = document.createElement('dt');
    const detail = document.createElement('dd');
    term.textContent = name;
    detail.textContent = value;
    return [term, detail];
  }));
  const missing = room.walls.filter(wall => !wall.seen).length;
  setText('result-hint', missing
    ? `벽 ${4 - missing}개를 찾았습니다. 회색은 안 찍힌 곳입니다. 한자리에 서서 한 바퀴 도는 동영상을 올리면 나머지도 채워집니다.`
    : '벽 네 개를 모두 찾았습니다. 회색은 안 찍힌 곳입니다.');
}

function showRoom(record) {
  const room = buildRoom(record.pictures, {
    phoneHeight: record.person / 100 - EYE_GAP, size: record.size, ordered: record.ordered
  });
  if (!room) return false;
  current = record;
  confirmDelete = false;
  setText('delete', '지우기');
  setText('result-message', '');
  get('name').value = record.name;
  get('person').value = record.person;
  describe(room);
  openScreen('result');
  viewer ??= new Viewer(get('view'));
  const built = buildSurfaces(room);
  const { box } = built;
  const { width, depth, height } = roomSize(room);
  const middle = [(box.x0 + box.x1) / 2, (box.z0 + box.z1) / 2];
  const labels = [];
  if (width) labels.push({ text: about(width), at: [middle[0], .02, box.z0] }, { text: about(width), at: [middle[0], .02, box.z1] });
  if (depth) labels.push({ text: about(depth), at: [box.x0, .02, middle[1]] }, { text: about(depth), at: [box.x1, .02, middle[1]] });
  if (height) labels.push({ text: about(height), at: [box.x0, box.y1 / 2, box.z0] });
  const looking = heading(room.views[0].room.axes, room.views[0].quarter);
  viewer.show(built, record.pictures.map(picture => picture.canvas), labels, {
    height: room.phoneHeight, away: [-Math.cos(looking), -Math.sin(looking)]
  });
  return true;
}

async function openHome() {
  setText('home-message', '');
  viewer?.clear();
  current = null;
  await saving;
  const rooms = await listRooms().catch(() => []);
  get('saved').hidden = !rooms.length;
  get('rooms').replaceChildren(...rooms.map(({ id, name }) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'secondary';
    button.textContent = name;
    button.addEventListener('click', () => void reopen(id));
    return button;
  }));
  openScreen('home');
}

async function reopen(id) {
  try {
    const record = await loadRoom(id);
    record.pictures = await Promise.all(record.pictures.map(async ({ blob, ...picture }) => {
      const canvas = document.createElement('canvas');
      canvas.width = picture.width;
      canvas.height = picture.height;
      const bitmap = await createImageBitmap(blob);
      canvas.getContext('2d').drawImage(bitmap, 0, 0);
      bitmap.close();
      return { ...picture, canvas };
    }));
    showRoom(record);
  } catch (error) {
    setText('home-message', '저장한 공간을 열지 못했습니다.');
    console.error(error);
  }
}

get('files').addEventListener('change', event => {
  const files = [...event.target.files];
  event.target.value = '';
  if (files.length && !busy) void scan(files);
});
get('outside').addEventListener('click', () => viewer.lookFromOutside());
get('inside').addEventListener('click', () => viewer.lookFromInside());
get('name').addEventListener('change', () => {
  current.name = get('name').value.trim() || current.name;
  get('name').value = current.name;
  void keep();
});
get('person').addEventListener('change', () => {
  const value = Number(get('person').value);
  if (!(value >= 120 && value <= 220)) {
    get('person').value = current.person;
    return;
  }
  localStorage.setItem(heightKey, value);
  showRoom({ ...current, person: value });
  void keep();
});
get('delete').addEventListener('click', async () => {
  if (!confirmDelete) {
    confirmDelete = true;
    setText('delete', '한 번 더 누르면 지웁니다');
    return;
  }
  await deleteRoom(current.id).catch(() => {});
  void openHome();
});
get('back').addEventListener('click', () => void openHome());

void openHome();
