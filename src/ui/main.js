import { summary } from '../core/coverage.js';
import { formatM, isSimple } from '../core/geometry.js';
import { buildResult, toCSV } from '../core/report.js';
import { createSim } from '../sim/room.js';
import { sessionErrorMessage, startAR, supportsAR } from '../xr/session.js';
import { Capture } from './capture.js';
import { drawPlan } from './plan.js';
import { download, draftKey, load, percent, resultKey, showResult, store } from './results.js';

const get = id => document.getElementById(id);
const setText = (id, value) => {
  const element = get(id);
  if (element.textContent !== value) element.textContent = value;
};
const show = (id, visible) => { get(id).hidden = !visible; };
const listen = (id, action) => get(id).addEventListener('click', action);
const spaceNames = { warehouse: '창고', office: '오피스', home: '집' };
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

let type;
let scan;
let xr;
let mode;
let arSupported = false;
let supportMessage = '이 기기에서 AR을 쓸 수 있는지 확인 중입니다.';
let starting = false;
let interrupted = false;
let reset = false;
let trackingLost = false;
let anchorLost = false;
let jumped = false;
let lastPose = -Infinity;
let floorTimer;
let press;
let interruptedDraft;
let exported;
let lastPlan = -Infinity;
let planDirty = false;

function openScreen(screen) {
  for (const id of ['home', 'setup', 'capture', 'result']) show(id, id === screen);
  get(`${screen}-title`).focus();
}

function openHome() {
  show('load-draft', Boolean(interruptedDraft ?? load(draftKey)));
  setText('home-message', '');
  openScreen('home');
}

function renderSupport() {
  setText('support', supportMessage);
  get('start-ar').disabled = !arSupported || starting;
}

async function checkSupport() {
  try {
    arSupported = await supportsAR();
    supportMessage = arSupported ? '이 기기에서 카메라로 촬영할 수 있습니다.' :
      '이 기기나 브라우저에서 WebXR AR을 쓸 수 없어 카메라 촬영을 열 수 없습니다. 가상 방과 저장한 결과는 볼 수 있습니다.';
  } catch (error) {
    supportMessage = sessionErrorMessage(error);
  }
  renderSupport();
}

function trackingMessage() {
  if (reset) return 'AR 기준 위치가 바뀌어 촬영을 멈췄습니다. 찍어 둔 점은 남아 있습니다.';
  if (trackingLost) return '카메라 위치를 놓쳤습니다. 밝은 벽이나 바닥을 천천히 비추세요.';
  if (anchorLost) return '일부 모서리 위치를 놓쳤습니다. 찍었던 곳을 다시 비추세요.';
  if (jumped) return '위치가 갑자기 15cm 넘게 튀었습니다. 마지막 구석부터 다시 찍는 편이 좋습니다.';
  return '';
}

function renderCapture({ plan = true } = {}) {
  const { stage, floor, corners, wallPoints, closure, coverage } = scan;
  const live = mode === 'ar' && !interrupted && !reset;
  const finding = stage === 'floor';
  const picking = stage === 'corners';
  const closing = stage === 'closing';
  const deciding = stage === 'closure';
  const scanning = stage === 'walls';
  const closed = scanning || deciding;
  let title;
  let guide;
  if (finding) {
    title = '바닥 찾기';
    const height = scan.phoneHeight;
    guide = '선 채로 바닥을 천천히 비추세요.' + (height == null ? '' : ` 지금 잰 휴대전화 높이는 ${formatM(height)}입니다.`);
    if (height != null && height < 0.9) {
      guide += ' 책상이나 의자가 잡힌 것 같습니다. 바닥을 비추세요.';
    } else if (performance.now() - scan.floorStarted >= 8000) {
      guide = '아직 바닥을 찾지 못했습니다. 조명을 켜거나 무늬가 있는 바닥을 천천히 비추세요.';
    }
  } else if (picking) {
    title = '모서리 찍기';
    const nextWall = wallPoints?.length < 2 ? '첫 번째' : '두 번째';
    const nextPoint = wallPoints?.length % 2 === 0 ? '첫' : '둘째';
    guide = wallPoints ? `${nextWall} 벽의 ${nextPoint} 점을 벽과 바닥이 만나는 선에 맞추세요.` :
      `찍은 모서리 ${corners.length}개. 방을 한 방향으로 돌며 구석을 찍으세요.`;
  } else if (closing) {
    title = '평면도 닫기';
    guide = '첫 구석을 다시 비추고 찍으세요.';
  } else if (deciding) {
    title = '닫기 길이 확인';
    guide = `첫 구석과 다시 찍은 구석 사이 ${formatM(closure.error)} (둘레의 ${percent(closure.errorPct)}).`;
    if (closure.errorPct > 3) guide += ' 차이가 둘레의 3%를 넘어 첫 구석을 다시 찍는 편이 좋습니다.';
    if (closure.maxWallChangePct > 3) guide += ' 보정하면 벽 길이가 3% 넘게 바뀝니다. 원본을 기본으로 둡니다.';
  } else {
    title = '벽 비추기';
    guide = '휴대전화를 천천히 돌려 벽의 위아래를 비추세요.';
  }

  setText('capture-title', interrupted ? '중단한 촬영' : title);
  setText('capture-guide', interrupted
    ? `찍은 모서리 ${corners.length}개. 남은 평면도와 촬영 기록을 확인할 수 있습니다.`
    : guide);
  show('tap', live && (picking || closing));
  setText('tap', closing ? '첫 구석 다시 찍기' : wallPoints ? '벽 점 찍기' : '구석 찍기');
  const aim = scan.lastAim;
  const shallow = scan.downAngleDeg != null && scan.downAngleDeg < 30;
  const warning = trackingMessage();
  if ((picking || closing) && live && shallow && !trackingLost) {
    setText('tracking-message', [warning, '아래를 보는 각이 30도보다 작습니다. 찍을 곳에 더 다가가세요.'].filter(Boolean).join(' '));
  } else {
    setText('tracking-message', warning);
  }
  get('tap').disabled = trackingLost || shallow || !aim || performance.now() - lastPose > 500;
  show('walls', live && picking);
  setText('walls', wallPoints ? '벽 두 점 찍기 취소' : '가려진 구석 (벽마다 두 점)');
  show('undo', live && picking && Boolean(corners.length || wallPoints));
  show('close', live && picking && corners.length >= 3 && !wallPoints);
  show('back-corners', live && (closing || deciding));
  setText('back-corners', deciding ? '첫 구석 다시 조준하기' : '모서리로 돌아가기');
  show('use-raw', live && deciding);
  show('use-adjusted', live && deciding && isSimple(closure.adjusted));
  show('finish', Boolean(coverage) && (live || interrupted));
  show('save-draft', interrupted && Boolean(scan.floor || corners.length));
  setText('capture-back', interrupted ? '처음으로' : '촬영 나가기');
  show('coverage-label', Boolean(coverage));

  if (plan) {
    const covered = coverage ? summary(coverage) : null;
    drawPlan(get('capture-plan'), scan.planCorners(), covered, closed);
    if (covered) setText('coverage-label', `채운 비율 ${percent(covered.ratio * 100)}`);
    lastPlan = performance.now();
    planDirty = false;
  }
}

function begin(nextMode) {
  scan = new Capture();
  mode = nextMode;
  reset = false;
  interrupted = false;
  jumped = false;
  anchorLost = false;
  trackingLost = false;
  press = null;
  lastPose = -Infinity;
  clearTimeout(floorTimer);
  setText('capture-message', '');
  renderCapture();
  openScreen('capture');
}

function snapshot() {
  return {
    version: 1, type, mode, stage: scan.stage, floor: scan.floor, rawCorners: scan.corners,
    wallPoints: scan.wallPoints, closure: scan.closure, coverage: scan.coverage, adjustment: scan.adjustment
  };
}

function saveDraft() {
  if (!scan.floor && !scan.corners.length) return false;
  interruptedDraft = structuredClone(snapshot());
  return store(draftKey, interruptedDraft);
}

function interrupt(message) {
  if (!scan || interrupted) return;
  interrupted = true;
  clearTimeout(floorTimer);
  const saved = saveDraft();
  setText('capture-message', scan.floor && !saved ? `${message} 이 브라우저에 촬영 기록을 저장하지 못했습니다.` : message);
  renderCapture();
}

function onTracking(event) {
  if (event === 'reset') {
    reset = true;
    interrupt('기준 위치가 바뀌었습니다. 남은 촬영 내용을 확인하세요.');
    void xr?.stop();
    return;
  }
  if (event === 'lost' || event === 'restored') {
    trackingLost = event === 'lost';
    scan.samples = [];
    scan.lastAim = null;
    scan.downAngleDeg = null;
    scan.previousCamera = null;
  } else if (event === 'anchor-lost' || event === 'anchor-restored') {
    anchorLost = event === 'anchor-lost';
  } else if (event === 'jump') {
    jumped = true;
    scan.samples = [];
    scan.previousCamera = null;
  }
  renderCapture({ plan: false });
}

listen('start-ar', async () => {
  if (starting || !arSupported) return;
  starting = true;
  renderSupport();
  setText('setup-message', '');
  begin('ar');
  const active = scan;
  try {
    const session = await startAR({
      overlay: get('capture'),
      canvas: get('xr-canvas'),
      onFrame({ camera, floorSamples, anchorPositions }) {
        if (scan !== active || interrupted) return;
        lastPose = camera.t;
        if (scan.cameraJumped(camera)) onTracking('jump');
        const moved = scan.updateAnchors(anchorPositions);
        const changed = scan.onFrame(camera, floorSamples);
        planDirty ||= moved || (scan.stage === 'walls' && changed);
        renderCapture({ plan: planDirty && lastPlan < camera.t - 100 });
      },
      onTracking(event) { if (scan === active && !interrupted) onTracking(event); },
      onEnd(error) {
        if (scan !== active) return;
        xr = null;
        interrupt(error ? '카메라에 문제가 생겨 촬영이 멈췄습니다.' : '카메라 촬영이 끝났습니다.');
      }
    });
    if (scan !== active || interrupted) {
      await session.stop();
      return;
    }
    xr = session;
    floorTimer = setTimeout(() => { if (scan === active && !interrupted) renderCapture(); }, 8000);
  } catch (error) {
    if (scan !== active || interrupted) return;
    scan = null;
    openScreen('setup');
    setText('setup-message', sessionErrorMessage(error));
  } finally {
    starting = false;
    renderSupport();
  }
});

function take(samples, pressT) {
  const { anchor, message } = scan.tap(samples, pressT);
  if (anchor) xr?.anchor(anchor.id, anchor.position);
  setText('capture-message', message ?? '');
  if (scan.stage === 'closure' && scan.closure.useAdjusted) useClosure(true);
  else renderCapture();
  return !message;
}

function useClosure(adjusted) {
  if (!scan.startWalls(adjusted)) {
    setText('capture-message', '벽이 서로 교차합니다. 모서리 순서를 확인하세요.');
    return false;
  }
  setText('capture-message', '');
  renderCapture();
  return true;
}

get('tap').addEventListener('pointerdown', event => {
  if (!event.isPrimary || event.button !== 0 || get('tap').disabled) return;
  const t = performance.now();
  scan.pruneSamples(t);
  press = { t, samples: scan.samples.slice() };
});
get('tap').addEventListener('pointercancel', () => { press = null; });
listen('tap', event => {
  if (interrupted || !['corners', 'closing'].includes(scan.stage)) return;
  const selected = event.detail === 0 ? { t: performance.now(), samples: scan.samples } : press;
  press = null;
  if (selected) take(selected.samples, selected.t);
});
listen('walls', () => {
  scan.wallPoints = scan.wallPoints ? null : [];
  setText('capture-message', '');
  renderCapture();
});
listen('undo', () => {
  const id = scan.undo();
  if (id != null) xr?.removeAnchor(id);
  setText('capture-message', '');
  renderCapture();
});
listen('close', () => {
  setText('capture-message', scan.startClosing() ? '' : '벽이 교차합니다. 모서리가 방을 도는 순서대로 찍혔는지 확인하세요.');
  renderCapture();
});
listen('back-corners', () => {
  scan.stage = scan.stage === 'closure' ? 'closing' : 'corners';
  scan.samples = [];
  scan.lastAim = null;
  scan.downAngleDeg = null;
  scan.closure = null;
  setText('capture-message', '');
  renderCapture();
});
listen('use-raw', () => useClosure(false));
listen('use-adjusted', () => useClosure(true));

listen('start-sim', async () => {
  const room = get('sim-room').value;
  const quality = get('sim-quality').value;
  const skipWalls = get('sim-skip').checked ? [0] : [];
  const noise = quality === 'poor'
    ? { floorErr: .07, aimSdDeg: 2.5, drift: .04, jitter: .02 }
    : { floorErr: .01, aimSdDeg: .5, drift: .005, jitter: .005 };
  begin('sim');
  const active = scan;
  const current = () => scan === active && !interrupted;
  try {
    const sim = createSim({ room, seed: 12, ...noise, skipWalls });
    const simConfig = { room, quality, skipWalls, trueCorners: sim.trueCorners };
    await wait(400);
    if (!current()) return;
    scan.acceptFloor(sim.floorEstimate);
    if (scan.stage !== 'corners') throw new Error('Unstable simulated floor');
    renderCapture();
    for (const tap of sim.cornerTaps) {
      await wait(275);
      if (!current()) return;
      if (!take(tap.samples, tap.pressT)) throw new Error('Simulated corner missed');
    }
    await wait(350);
    if (!current()) return;
    if (!scan.startClosing()) throw new Error('Invalid simulated polygon');
    renderCapture();
    await wait(600);
    if (!current()) return;
    if (!take(sim.closingTap.samples, sim.closingTap.pressT)) throw new Error('Simulated closing tap missed');
    if (scan.stage === 'closure' && !useClosure(false)) throw new Error('Invalid simulated closure');
    const framesPerStep = Math.max(1, Math.ceil(sim.cameras.length / 30));
    for (let i = 0; i < sim.cameras.length; i += framesPerStep) {
      await wait(65);
      if (!current()) return;
      for (const camera of sim.cameras.slice(i, i + framesPerStep)) scan.onFrame(camera, []);
      renderCapture();
    }
    finish(simConfig);
  } catch {
    if (current()) interrupt('가상 방 촬영이 멈췄습니다. 남은 촬영 내용을 확인하세요.');
  }
});

function displayResult(record) {
  setText('result-message', '');
  showResult(record, (updated, tape, graded) => {
    exported = { ...updated, tape, graded };
    setText('result-message', store(resultKey, updated) ? '' : '브라우저에 저장하지 못했습니다. 파일을 내려받아 보관하세요.');
  });
  openScreen('result');
}

function finish(sim) {
  const record = {
    mode, sim,
    result: buildResult({
      type,
      corners: scan.planCorners(),
      rawCorners: scan.corners.map(({ x, z }) => ({ x, z })),
      closure: scan.closure,
      coverage: summary(scan.coverage),
      floor: scan.floor,
      device: mode === 'sim' ? '가상 방' : 'WebXR',
      createdAt: new Date().toISOString()
    })
  };
  clearTimeout(floorTimer);
  scan = null;
  const session = xr;
  xr = null;
  void session?.stop();
  displayResult(record);
}

listen('finish', () => { if (scan?.coverage) finish(); });
listen('capture-back', () => {
  clearTimeout(floorTimer);
  if (scan && !interrupted) saveDraft();
  scan = null;
  const session = xr;
  xr = null;
  void session?.stop();
  openHome();
});
listen('save-draft', () => download('촬영-기록.json', JSON.stringify(snapshot(), null, 2), 'application/json'));
listen('json', () => download('평면도.json', JSON.stringify({
  ...exported.result, mode: exported.mode, sim: exported.sim, tape: exported.tape, graded: exported.graded
}, null, 2), 'application/json'));
listen('csv', () => download('평면도.csv', '\uFEFF' + toCSV(exported.result, exported.graded), 'text/csv;charset=utf-8'));
listen('setup-back', openHome);
listen('result-back', openHome);
listen('load', () => {
  const data = load(resultKey);
  if (data?.result?.version !== 1) {
    setText('home-message', '저장한 결과가 없습니다.');
    return;
  }
  displayResult(data);
});
listen('load-draft', () => {
  const data = interruptedDraft ?? load(draftKey);
  if (data?.version !== 1) return;
  type = data.type;
  begin(data.mode);
  Object.assign(scan, {
    stage: data.stage, floor: data.floor, corners: structuredClone(data.rawCorners),
    wallPoints: data.wallPoints, closure: data.closure, coverage: data.coverage, adjustment: data.adjustment
  });
  interrupted = true;
  renderCapture();
});

get('types').addEventListener('click', event => {
  const button = event.target.closest('button[data-type]');
  if (!button) return;
  type = button.dataset.type;
  setText('setup-title', `${spaceNames[type]} 촬영 안내`);
  setText('setup-message', '');
  renderSupport();
  openScreen('setup');
});

openHome();
void checkSupport();
