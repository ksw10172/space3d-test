import { formatM, wallLengths } from '../core/geometry.js';

const namespace = 'http://www.w3.org/2000/svg';

export function svgElement(name, attributes = {}) {
  const element = document.createElementNS(namespace, name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
  return element;
}

export function drawPlan(container, corners, coverage, closed, { open = [], sized = true } = {}) {
  container.hidden = !corners.length;
  if (!corners.length) {
    container.replaceChildren();
    return;
  }
  const svg = svgElement('svg', { viewBox: '0 0 360 180', role: 'img', 'aria-label': '평면도와 벽 길이' });
  const minX = Math.min(...corners.map(p => p.x));
  const maxX = Math.max(...corners.map(p => p.x));
  const minZ = Math.min(...corners.map(p => p.z));
  const maxZ = Math.max(...corners.map(p => p.z));
  const scale = Math.min(200 / Math.max(maxX - minX, .1), 114 / Math.max(maxZ - minZ, .1));
  const points = corners.map(p => ({
    x: 180 + (p.x - (maxX + minX) / 2) * scale,
    y: 90 + (p.z - (maxZ + minZ) / 2) * scale
  }));
  const lengths = wallLengths(corners);
  const labels = [];
  let orientation = 0;
  if (closed) {
    points.forEach((a, i) => {
      const b = points[(i + 1) % points.length];
      orientation += a.x * b.y - b.x * a.y;
    });
  }

  points.forEach((a, i) => {
    if (!closed && i === points.length - 1) return;
    const b = points[(i + 1) % points.length];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const center = Math.hypot(dx, dy) || 1;
    const line = (start, end, color, width, extra = {}) => svgElement('line', {
      x1: a.x + dx * start, y1: a.y + dy * start,
      x2: a.x + dx * end, y2: a.y + dy * end,
      stroke: color, 'stroke-width': width, ...extra
    });
    svg.append(open[i] ? line(0, 1, '#697782', 2, { 'stroke-dasharray': '6 5' }) : line(0, 1, '#697782', 5));
    for (const segment of coverage?.walls.find(wall => wall.index === i)?.segments ?? []) {
      if (segment.seen) svg.append(line(segment.u0, segment.u1, '#087165', segment.seen === 1 ? 5 : 2.5));
    }

    const side = orientation >= 0 ? 1 : -1;
    const label = svgElement('text', {
      x: (a.x + b.x) / 2 + side * dy * 38 / center,
      y: (a.y + b.y) / 2 - side * dx * 15 / center,
      'text-anchor': 'middle', 'dominant-baseline': 'central',
      'font-size': 13, fill: '#18232c', stroke: 'white', 'stroke-width': 3, 'paint-order': 'stroke'
    });
    label.textContent = sized ? `${i + 1} · ${formatM(lengths[i])}` : i + 1;
    labels.push(label);
  });

  points.forEach(({ x, y }) => svg.append(svgElement('circle', { cx: x, cy: y, r: 3, fill: '#18232c' })));
  svg.append(...labels);

  const legend = document.createElement('div');
  legend.className = 'legend';
  for (const [className, name] of [['swatch', '안 찍힌 곳'], ['swatch seen', '찍힌 곳']]) {
    if (!coverage) break;
    const entry = document.createElement('span');
    const swatch = document.createElement('i');
    swatch.className = className;
    swatch.setAttribute('aria-hidden', 'true');
    entry.append(swatch, name);
    legend.append(entry);
  }
  container.replaceChildren(svg, legend);
}

// The frame during capture, kept the way the user drew it: taken corners, the next one, and the user.
export function drawGuide(container, { points, taken, next, lengths, coverage, me }) {
  container.hidden = false;
  const svg = svgElement('svg', { viewBox: '0 0 360 190', role: 'img', 'aria-label': '큰 틀과 지금 위치' });
  const xs = points.map(p => p.x);
  const zs = points.map(p => p.z);
  const [minX, maxX, minZ, maxZ] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
  const scale = Math.min(230 / Math.max(maxX - minX, 1e-6), 130 / Math.max(maxZ - minZ, 1e-6));
  const place = p => ({ x: 180 + (p.x - (minX + maxX) / 2) * scale, y: 95 + (p.z - (minZ + maxZ) / 2) * scale });
  const spots = points.map(place);
  const line = (a, b, start, end, attributes) => svgElement('line', {
    x1: a.x + (b.x - a.x) * start, y1: a.y + (b.y - a.y) * start,
    x2: a.x + (b.x - a.x) * end, y2: a.y + (b.y - a.y) * end, ...attributes
  });
  const labels = [];
  spots.forEach((a, i) => {
    const b = spots[(i + 1) % spots.length];
    const measured = lengths[i] != null;
    svg.append(line(a, b, 0, 1, { stroke: '#697782', 'stroke-width': measured ? 6 : 3, ...(measured ? {} : { 'stroke-dasharray': '7 5' }) }));
    for (const { u0, u1, seen } of coverage?.walls[i]?.segments ?? []) {
      if (seen) svg.append(line(a, b, u0, u1, { stroke: '#087165', 'stroke-width': seen === 1 ? 8 : 5 }));
    }
    if (!measured) return;
    const label = svgElement('text', {
      x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, 'text-anchor': 'middle', 'dominant-baseline': 'central',
      'font-size': 15, 'font-weight': 700, fill: '#18232c', stroke: 'white', 'stroke-width': 5, 'paint-order': 'stroke'
    });
    label.textContent = formatM(lengths[i]);
    labels.push(label);
  });
  svg.append(...labels);
  spots.forEach(({ x, y }, i) => {
    const active = i === next;
    svg.append(svgElement('circle', {
      cx: x, cy: y, r: active ? 15 : 11, stroke: '#18232c', 'stroke-width': active ? 3 : 1.5,
      fill: active ? '#ffd23f' : i < taken ? '#087165' : '#fff'
    }));
    const number = svgElement('text', {
      x, y, 'text-anchor': 'middle', 'dominant-baseline': 'central', 'font-size': active ? 17 : 13,
      'font-weight': 700, fill: i < taken ? '#fff' : '#18232c'
    });
    number.textContent = i < taken ? '✓' : i + 1;
    svg.append(number);
  });
  if (me) {
    const at = place(me);
    const x = Math.min(350, Math.max(10, at.x));
    const y = Math.min(180, Math.max(10, at.y));
    svg.append(svgElement('path', {
      d: 'M0 -15 L10 10 L0 5 L-10 10 Z', fill: '#215bb2', stroke: '#fff', 'stroke-width': 2,
      transform: `translate(${x} ${y}) rotate(${me.heading * 180 / Math.PI})`
    }));
  }
  container.replaceChildren(svg);
}
