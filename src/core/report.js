import { area, perimeter, wallLengths } from './geometry.js';

export function buildResult({ type, corners, rawCorners, closure, coverage, floor, device, createdAt }) {
  return {
    version: 1,
    type,
    corners,
    rawCorners,
    closure,
    coverage,
    floor,
    device,
    createdAt: createdAt ?? new Date().toISOString(),
    wallLengths: wallLengths(corners),
    rawWallLengths: wallLengths(rawCorners ?? corners),
    area: area(corners),
    perimeter: perimeter(corners),
  };
}

function tapeValue(value) {
  return Number.isFinite(value) && value > 0 ? value : null;
}

function percentError(app, tape) {
  return tape === null || app === null ? null : 100 * Math.abs(app - tape) / tape;
}

export function grade(result, tape) {
  const walls = wallLengths(result.corners).map((app, index) => {
    const measured = tapeValue(tape?.walls?.[index]);
    const errorPct = percentError(app, measured);
    return { index, app, tape: measured, errorPct, pass: errorPct === null ? null : errorPct <= 5 + 1e-9 };
  });
  const diagonals = (tape?.diagonals ?? []).map(({ from, to, m }) => {
    const valid = Number.isInteger(from) && Number.isInteger(to) && from !== to;
    const a = valid ? result.corners[from] : undefined;
    const b = valid ? result.corners[to] : undefined;
    const app = a && b ? Math.hypot(a.x - b.x, a.z - b.z) : null;
    const measured = tapeValue(m);
    return { from, to, app, tape: measured, errorPct: percentError(app, measured) };
  });
  const incomplete = !walls.length || walls.some(wall => wall.pass === null);
  return { walls, diagonals, pass: incomplete ? null : walls.every(wall => wall.pass) };
}

function csvField(value) {
  const field = String(value ?? '');
  return /[",\r\n]/.test(field) ? `"${field.replaceAll('"', '""')}"` : field;
}

export function toCSV(result, graded = grade(result)) {
  const rows = [
    ['kind', 'index', 'from', 'to', 'app_m', 'tape_m', 'error_pct', 'pass', 'key', 'value'],
    ['result', '', '', '', '', '', '', graded.pass, 'created_at', result.createdAt],
    ['result', '', '', '', '', '', '', '', 'type', result.type],
    ['result', '', '', '', '', '', '', '', 'device', result.device],
    ['result', '', '', '', '', '', '', '', 'area_m2', area(result.corners)],
    ['result', '', '', '', '', '', '', '', 'coverage_ratio', result.coverage?.ratio],
    ...graded.walls.map(({ index, app, tape, errorPct, pass }) =>
      ['wall', index, '', '', app, tape, errorPct, pass, '', '']),
    ...graded.diagonals.map(({ from, to, app, tape, errorPct }) =>
      ['diagonal', '', from, to, app, tape, errorPct, '', '', '']),
  ];
  return rows.map(row => row.map(csvField).join(',')).join('\r\n') + '\r\n';
}

export function parseLength(text) {
  if (typeof text !== 'string') return null;
  const value = text.trim().toLowerCase().replaceAll('′', "'").replaceAll('″', '"');
  const metric = /^(\d+(?:\.\d+)?|\.\d+)\s*(m|cm)?$/.exec(value);
  if (metric) return tapeValue(Number(metric[1]) / (metric[2] === 'cm' ? 100 : 1));

  const imperial = /^(?:(\d+)\s*(?:ft|')\s*)?(?:(\d+(?:\.\d+)?)\s*(?:in|"))?$/.exec(value);
  if (!imperial || (imperial[1] === undefined && imperial[2] === undefined)) return null;
  const feet = Number(imperial[1] ?? 0);
  const inches = Number(imperial[2] ?? 0);
  if (imperial[1] !== undefined && inches >= 12) return null;
  return tapeValue((feet * 12 + inches) * 0.0254);
}
