import { formatM, wallLengths } from '../core/geometry.js';

const namespace = 'http://www.w3.org/2000/svg';

function svgElement(name, attributes = {}) {
  const element = document.createElementNS(namespace, name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
  return element;
}

export function drawPlan(container, corners, coverage, closed) {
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
    const line = (start, end, color, width) => svgElement('line', {
      x1: a.x + dx * start, y1: a.y + dy * start,
      x2: a.x + dx * end, y2: a.y + dy * end,
      stroke: color, 'stroke-width': width
    });
    svg.append(line(0, 1, '#697782', 5));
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
    label.textContent = `${i + 1} · ${formatM(lengths[i])}`;
    labels.push(label);
  });

  points.forEach(({ x, y }) => svg.append(svgElement('circle', { cx: x, cy: y, r: 3, fill: '#18232c' })));
  svg.append(...labels);

  const legend = document.createElement('div');
  legend.className = 'legend';
  for (const [className, name] of [['swatch', '안 찍힌 곳'], ['swatch seen', '찍힌 곳']]) {
    const entry = document.createElement('span');
    const swatch = document.createElement('i');
    swatch.className = className;
    swatch.setAttribute('aria-hidden', 'true');
    entry.append(swatch, name);
    legend.append(entry);
  }
  container.replaceChildren(svg, legend);
}
