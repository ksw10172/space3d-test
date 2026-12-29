import { closeLoop, pickSample, wallLengths } from '../src/core/geometry.js';
import { createSim } from '../src/sim/room.js';

const TRIALS = 200;

// A separate seeded stream keeps floor draws independent from the simulator's tap noise.
let floorSeed = 0x12345678;
function uniform() {
  floorSeed = (Math.imul(floorSeed, 1664525) + 1013904223) >>> 0;
  return (floorSeed + 0.5) / 4294967296;
}

const conditions = [
  {
    name: '보통', aimSdDeg: 0.5,
    floorError: () => 0.015 * Math.sqrt(-2 * Math.log(uniform())) * Math.cos(2 * Math.PI * uniform()),
  },
  { name: '나쁨', aimSdDeg: 1.5, floorError: () => (2 * uniform() - 1) * 0.07 },
];

function maxWallError(sim) {
  const corners = sim.cornerTaps.map(({ samples, pressT }) => pickSample(samples, pressT));
  const retapped = pickSample(sim.closingTap.samples, sim.closingTap.pressT);
  if (!retapped || corners.some(point => !point)) return Infinity;
  const closure = closeLoop(corners, retapped);
  const measured = wallLengths(closure.useAdjusted ? closure.adjusted : closure.raw);
  return Math.max(...wallLengths(sim.trueCorners).map((length, i) =>
    100 * Math.abs(measured[i] - length) / length));
}

const rows = [];
for (const { name, aimSdDeg, floorError } of conditions) {
  for (const room of ['rect', 'lshape']) {
    const errors = [];
    for (let seed = 1; seed <= TRIALS; seed++) {
      errors.push(maxWallError(createSim({
        room, seed, floorErr: floorError(), aimSdDeg, drift: 0.01, jitter: 0.01,
      })));
    }
    errors.sort((a, b) => a - b);
    const mid = TRIALS / 2;
    const median = (errors[mid - 1] + errors[mid]) / 2;
    const p95 = errors[Math.ceil(0.95 * TRIALS) - 1];
    const passed = errors.filter(error => error <= 5).length;
    rows.push({
      조건: name, 방: room, 반복: TRIALS, '중앙값 (%)': median.toFixed(2),
      '95% 값 (%)': p95.toFixed(2), '5% 이내 (%)': (100 * passed / TRIALS).toFixed(1),
      '통과 횟수': passed,
    });
  }
}
console.table(rows);
