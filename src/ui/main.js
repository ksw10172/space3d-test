import { measure } from '../scan/measure.js';
import { openScan, ScanFileError } from '../scan/open.js';
import { readPlan } from '../plan/layout.js';
import { PlanScreen } from './plan-screen.js';
import { deleteRoom, listRooms, loadRoom, saveRoom } from './store.js';
import { Viewer } from './viewer.js';

const get = id => document.getElementById(id);
const setText = (id, text) => { get(id).textContent = text; };
const metres = value => `${value.toFixed(2)} m`;

let viewer;
let planScreen;
let current;
let busy = false;
let confirmDelete = false;

function openScreen(screen) {
  for (const id of ['home', 'working', 'result', 'plan']) get(id).hidden = id !== screen;
  get(`${screen}-title`).focus();
}

async function open(record, isNew) {
  if (busy) return;
  busy = true;
  openScreen('working');
  try {
    // Let the waiting screen appear before the heavy work starts.
    await new Promise(resolve => setTimeout(resolve, 50));
    const scan = await openScan(record.file);
    const found = measure(scan.positions, scan.wallFlags);
    if (!found) throw new ScanFileError('이 파일에는 3D 모양이 없습니다. 스캔 앱에서 USDZ로 내보내 주세요.');
    current = record;
    confirmDelete = false;
    setText('delete', '지우기');
    setText('result-message', '');
    get('name').value = record.name;
    describe(found);
    openScreen('result');
    viewer ??= new Viewer(get('view'));
    viewer.show(scan.model, found, metres);
    if (isNew) await keep();
  } catch (error) {
    await openHome();
    setText('home-message', error instanceof ScanFileError ? error.message : '파일을 열지 못했습니다. 스캔 앱에서 USDZ로 다시 내보내 올려 주세요.');
    console.error(error);
  } finally {
    busy = false;
  }
}

function openPlan(record) {
  current = record;
  confirmDelete = false;
  setText('plan-delete', '이 방 지우기');
  setText('plan-message', '');
  setText('plan-title', record.name);
  openScreen('plan');
  planScreen ??= new PlanScreen(plan => {
    current.plan = plan;
    void keep();
  });
  planScreen.open(record.plan);
}

const newRecord = values => ({ id: Date.now().toString(36), createdAt: new Date().toISOString(), ...values });

async function openPlanFile(text) {
  let plan = null;
  try {
    plan = readPlan(JSON.parse(text));
  } catch { /* Not JSON: the message below covers it. */ }
  if (!plan) {
    setText('home-message', '방 파일이 아니거나 내용이 깨져 있습니다.');
    return false;
  }
  openPlan(newRecord({ name: plan.name, plan }));
  return true;
}

async function keep() {
  try {
    await saveRoom(current);
  } catch {
    setText(current?.plan ? 'plan-message' : 'result-message', '이 브라우저에 저장하지 못했습니다. 화면을 닫으면 사라집니다.');
  }
}

function describe({ width, depth, height, drawn }) {
  setText('result-hint', drawn
    ? '마주 보는 벽 사이를 잰 값입니다.'
    : '초록 선 사이를 잰 값입니다. 선이 벽에 맞지 않으면 RoomPlan 모드로 다시 스캔해 주세요.');
  const missing = '맞은편 벽까지 스캔하면 나옵니다';
  const rows = [
    ['가로', width ? metres(width) : missing],
    ['세로', depth ? metres(depth) : missing],
    ['높이', height ? metres(height) : '천장까지 스캔하면 나옵니다']
  ];
  if (width && depth) rows.push(['가로×세로', `${(width * depth).toFixed(1)} m² (${(width * depth / 3.3058).toFixed(1)}평)`]);
  get('sizes').replaceChildren(...rows.flatMap(([name, value]) => {
    const term = document.createElement('dt');
    const detail = document.createElement('dd');
    term.textContent = name;
    detail.textContent = value;
    return [term, detail];
  }));
}

async function openHome() {
  setText('home-message', '');
  viewer?.clear();
  planScreen?.close();
  current = null;
  const rooms = await listRooms().catch(() => []);
  get('saved').hidden = !rooms.length;
  get('rooms').replaceChildren(...rooms.map(({ id, name }) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'secondary';
    button.textContent = name;
    button.addEventListener('click', async () => {
      try {
        const record = await loadRoom(id);
        if (record.plan) openPlan({ ...record, plan: readPlan(record.plan) });
        else await open(record);
      } catch {
        setText('home-message', '저장한 공간을 열지 못했습니다.');
      }
    });
    return button;
  }));
  openScreen('home');
}

get('file').addEventListener('change', async event => {
  const [file] = event.target.files;
  event.target.value = '';
  if (!file) return;
  if (/\.json$/i.test(file.name)) {
    if (await openPlanFile(await file.text())) await keep();
    return;
  }
  const rooms = await listRooms().catch(() => []);
  void open(newRecord({ name: `공간 ${rooms.length + 1}`, file }), true);
});
get('outside').addEventListener('click', () => viewer.lookFromOutside());
get('inside').addEventListener('click', () => viewer.lookFromInside());
get('name').addEventListener('change', () => {
  current.name = get('name').value.trim() || current.name;
  get('name').value = current.name;
  void keep();
});
for (const id of ['delete', 'plan-delete']) {
  get(id).addEventListener('click', async () => {
    if (!confirmDelete) {
      confirmDelete = true;
      setText(id, '한 번 더 누르면 지웁니다');
      return;
    }
    await deleteRoom(current.id).catch(() => {});
    void openHome();
  });
}
get('example').addEventListener('click', async () => {
  try {
    const response = await fetch('./rooms/example.json');
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    await openPlanFile(await response.text());
  } catch (error) {
    setText('home-message', '예시 방을 받지 못했습니다. 인터넷 연결을 확인해 주세요.');
    console.error(error);
  }
});
get('plan-back').addEventListener('click', () => void openHome());
get('back').addEventListener('click', () => void openHome());

void openHome();
