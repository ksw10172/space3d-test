import { closeLoop, cornerFromWalls, estimateFloor, isSimple, pickSample, rayFloor } from '../core/geometry.js';
import { createCoverage, observe } from '../core/coverage.js';
import { orientFrame, predictCorners } from '../core/frame.js';

const point = ({ x, z }) => ({ x, z });
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

// Early plane heights drift while the phone maps the room; a table top is too close to a standing phone.
const FLOOR_SCAN_MS = 2500;
const MIN_PHONE_HEIGHT = 0.9;
// Holding the mark still takes the corner, so nobody has to press a button while aiming.
const HOLD_MS = 1000;
const HOLD_RADIUS = 0.05;
// The mark must travel before the next automatic corner, or one pause would take two.
const REARM_DISTANCE = 0.5;
const REARM_WALL_POINT = 0.25;
const CLOSE_RADIUS = 0.5;
const TRAIL_STEP_MS = 100;
const TRAIL_MAX = 3000;
const JUMP = 0.15;
const JUMP_FRAME_MS = 100;

export class Capture {
  stage = 'floor';
  floorSamples = [];
  floor = null;
  floorFirstHit = null;
  phoneHeight = null;
  lastCamera = null;
  corners = [];
  wallPoints = null;
  samples = [];
  lastAim = null;
  downAngleDeg = null;
  closure = null;
  coverage = null;
  previousCamera = null;
  nextId = 0;
  hold = null;
  rearmFrom = null;
  armed = false;
  trail = [];
  floorStarted = performance.now();
  adjustment = [];
  frame = null;
  preview = null;

  constructor(frame = null) {
    this.frame = frame;
  }

  get complete() {
    return Boolean(this.frame) && this.corners.length >= this.frame.length;
  }

  openSides() {
    return this.frame?.map(p => Boolean(p.open)) ?? [];
  }

  // The outline in real size, once two corners have pinned it down.
  outline() {
    return this.frame && this.corners.length >= 2 ? predictCorners(this.frame, this.corners) : null;
  }

  updatePreview() {
    const outline = this.outline();
    this.preview = outline && isSimple(outline) ? createCoverage(outline, this.floor.y, this.openSides()) : null;
    if (this.preview) this.replayTrail(this.preview);
  }

  replayTrail(coverage) {
    this.trail.forEach((camera, i) => observe(coverage, camera, this.trail[i - 1]));
  }

  acceptFloor(estimate) {
    this.floor = estimate;
    if (estimate.ready) {
      this.stage = 'corners';
      this.floorSamples = [];
    }
  }

  cameraJumped(camera) {
    const previous = this.lastCamera;
    this.lastCamera = camera;
    if (!previous || camera.t - previous.t > JUMP_FRAME_MS) return false;
    const a = camera.position;
    const b = previous.position;
    return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) > JUMP;
  }

  onFrame(camera, floorSamples) {
    if (this.stage === 'floor') {
      if (!floorSamples.length) return false;
      this.floorSamples.push(...floorSamples);
      // Older scans can keep a stable floor candidate from becoming the lowest cluster.
      this.floorSamples = this.floorSamples.slice(-240);
      this.floorFirstHit ??= camera.t;
      const estimate = estimateFloor(this.floorSamples);
      this.phoneHeight = estimate.y === null ? null : camera.position.y - estimate.y;
      const ready = estimate.ready && camera.t - this.floorFirstHit >= FLOOR_SCAN_MS &&
        this.phoneHeight >= MIN_PHONE_HEIGHT;
      this.acceptFloor({ ...estimate, ready });
      return true;
    }
    if (this.stage === 'corners' || this.stage === 'closing') {
      this.pruneSamples(camera.t);
      if (camera.t - (this.trail.at(-1)?.t ?? -Infinity) >= TRAIL_STEP_MS && this.trail.length < TRAIL_MAX) {
        if (this.preview) observe(this.preview, camera, this.trail.at(-1));
        this.trail.push(camera);
      }
      this.lastAim = rayFloor(camera.position, camera.aim ?? camera.forward, this.floor.y);
      this.downAngleDeg = this.lastAim?.downAngleDeg ?? 0;
      if (this.lastAim && this.downAngleDeg >= 30) {
        this.samples.push({ ...point(this.lastAim), t: camera.t });
        this.updateHold(camera.t);
      } else {
        this.hold = null;
      }
    }
    if (this.stage === 'walls') {
      const seen = observe(this.coverage, camera, this.previousCamera);
      this.previousCamera = camera;
      return seen > 0;
    }
    return false;
  }

  updateHold(t) {
    const aim = point(this.lastAim);
    this.rearmFrom ??= aim;
    const travel = this.wallPoints ? REARM_WALL_POINT : REARM_DISTANCE;
    if (distance(aim, this.rearmFrom) >= travel) this.armed = true;
    if (!this.hold || t - this.hold.last > 200 || distance(aim, this.hold) > HOLD_RADIUS) {
      this.hold = { ...aim, start: t };
    }
    this.hold.last = t;
  }

  disarm() {
    this.hold = null;
    this.armed = false;
    this.rearmFrom = this.lastAim && point(this.lastAim);
  }

  resetAim() {
    this.samples = [];
    this.lastAim = null;
    this.downAngleDeg = null;
    this.hold = null;
  }

  // 0 to 1; at 1 the point under the mark can be taken without a press.
  holdProgress() {
    if (!this.armed || !this.hold) return 0;
    return Math.min(1, (this.hold.last - this.hold.start) / HOLD_MS);
  }

  closesLoop(position) {
    return this.corners.length >= 3 && distance(this.corners[0], position) < CLOSE_RADIUS;
  }

  pruneSamples(t) {
    this.samples = this.samples.filter(sample => sample.t >= t - 1000);
  }

  tap(samples, pressT) {
    this.disarm();
    const selected = pickSample(samples, pressT);
    if (!selected) return { message: '조준점을 바닥에 두고 잠시 멈춘 뒤 다시 찍으세요.' };
    const measured = point(selected);
    const position = { ...measured, y: this.floor.y };

    if (this.stage === 'closing') {
      this.closure = closeLoop(this.corners.map(point), measured);
      this.stage = 'closure';
      return {};
    }

    if (this.wallPoints) {
      if (this.wallPoints.length < 3) {
        if (this.wallPoints.length === 1 && distance(this.wallPoints[0], measured) < .01) {
          return { message: '같은 벽에서 첫 점과 떨어진 곳을 찍으세요.' };
        }
        this.wallPoints.push(measured);
        return {};
      }
      const corner = cornerFromWalls(...this.wallPoints, measured);
      if (!corner) return { message: '두 벽의 각도가 30도 이상이어야 합니다. 두 번째 벽의 끝 점을 다시 찍으세요.' };
      Object.assign(position, point(corner));
    }

    if (this.closesLoop(position)) {
      this.closure = closeLoop(this.corners.map(point), point(position));
      this.wallPoints = null;
      this.stage = 'closure';
      return {};
    }
    if (this.corners.some(corner => distance(corner, position) < .05)) {
      return { message: '이미 찍은 모서리입니다. 다음 구석을 찍으세요.' };
    }
    const id = this.nextId++;
    this.corners.push({ ...point(position), id });
    this.wallPoints = null;
    if (this.frame && this.corners.length === 2 && this.lastCamera) {
      this.frame = orientFrame(this.frame, this.corners, this.lastCamera.position);
    }
    this.updatePreview();
    return { anchor: { id, position } };
  }

  undo() {
    if (this.wallPoints) {
      if (this.wallPoints.length) this.wallPoints.pop();
      else this.wallPoints = null;
      return undefined;
    }
    const id = this.corners.pop()?.id;
    this.updatePreview();
    return id;
  }

  startClosing() {
    if (!isSimple(this.corners)) return false;
    this.stage = 'closing';
    this.resetAim();
    return true;
  }

  startWalls(adjusted) {
    const raw = this.corners.map(point);
    const chosen = adjusted ? this.closure.adjusted : raw;
    if (!isSimple(chosen)) return false;
    this.adjustment = chosen.map((corner, i) => ({ x: corner.x - raw[i].x, z: corner.z - raw[i].z }));
    if (this.closure) this.closure = { ...this.closure, useAdjusted: adjusted };
    this.coverage = createCoverage(chosen, this.floor.y, this.openSides());
    // Walls that were already in view while the corners were taken count as seen.
    this.replayTrail(this.coverage);
    this.stage = 'walls';
    return true;
  }

  // The room has more corners than the frame, so carry on without it.
  addMoreCorners() {
    this.frame = null;
    this.preview = null;
    this.coverage = null;
    this.closure = null;
    this.adjustment = [];
    this.stage = 'corners';
    this.resetAim();
    this.disarm();
  }

  updateAnchors(positions) {
    // Hold the closing comparison still until the user picks which measurements to keep.
    if (this.stage === 'closure') return false;
    let moved = false;
    const previous = this.corners;
    const next = previous.map(corner => {
      const position = positions.get(corner.id);
      if (!position || distance(corner, position) < .001) return corner;
      moved = true;
      return { ...corner, ...point(position) };
    });
    if (!moved) return false;
    this.corners = next;
    if (this.stage === 'walls') {
      const corners = this.planCorners();
      if (!isSimple(corners)) {
        this.corners = previous;
        return false;
      }
      const updated = createCoverage(corners, this.floor.y, this.openSides());
      const seen = new Map();
      for (const cell of this.coverage.cells) {
        if (!cell.seen) continue;
        const key = cell.wall * 2 + cell.band;
        if (!seen.has(key)) seen.set(key, []);
        seen.get(key).push(cell);
      }
      for (const cell of updated.cells) {
        const middle = (cell.u0 + cell.u1) / 2;
        cell.seen = seen.get(cell.wall * 2 + cell.band)?.some(old => middle >= old.u0 && middle <= old.u1) ?? false;
      }
      this.coverage = updated;
    }
    return moved;
  }

  planCorners() {
    return this.corners.map((corner, i) => {
      const offset = this.adjustment[i];
      return offset ? { x: corner.x + offset.x, z: corner.z + offset.z } : point(corner);
    });
  }
}
