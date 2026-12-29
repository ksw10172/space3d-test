import { findOutline, SHAPES } from '../core/frame.js';
import { isSimple } from '../core/geometry.js';
import { svgElement } from './plan.js';

const VIEW = 1000;
const MARGIN = 110;

// Lets the user drag the corners of the rough outline, over their picture when there is one.
export class FrameEditor {
  constructor(container, onChange) {
    this.container = container;
    this.onChange = onChange;
    this.selected = null;
    this.svg = svgElement('svg', { role: 'group', 'aria-label': '큰 틀. 점을 끌어 모양을 맞춥니다.' });
    container.replaceChildren(this.svg);
    this.svg.addEventListener('pointerdown', event => this.press(event));
    this.svg.addEventListener('pointermove', event => this.drag(event));
    for (const name of ['pointerup', 'pointercancel']) this.svg.addEventListener(name, () => { this.dragging = null; });
    this.setShape('rect');
  }

  get frame() {
    return this.points.map(({ x, z, open }) => ({ x: x / VIEW, z: z / VIEW, open: Boolean(open) }));
  }

  get valid() { return isSimple(this.frame); }

  setShape(name) {
    this.picture = null;
    this.height = VIEW * .8;
    this.place(SHAPES[name]);
  }

  place(shape) {
    const width = Math.max(...shape.map(p => p.x));
    const depth = Math.max(...shape.map(p => p.z));
    const scale = Math.min((VIEW - 2 * MARGIN) / width, (this.height - 2 * MARGIN) / depth);
    this.points = shape.map(p => ({
      x: VIEW / 2 + (p.x - width / 2) * scale, z: this.height / 2 + (p.z - depth / 2) * scale,
    }));
    this.selected = null;
    this.draw();
  }

  // Returns whether an outline was found in the picture. The picture never leaves the browser.
  async setPicture(file) {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const canvas = document.createElement('canvas');
    const paint = longest => {
      const scale = Math.min(1, longest / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext('2d', { willReadFrequently: true });
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      return context;
    };
    paint(1200);
    this.picture = canvas.toDataURL('image/jpeg', .85);
    this.height = VIEW * bitmap.height / bitmap.width;
    const { data, width, height } = paint(240).getImageData(0, 0, canvas.width, canvas.height);
    bitmap.close();
    const gray = new Float32Array(width * height);
    for (let i = 0; i < gray.length; i++) gray[i] = .3 * data[4 * i] + .59 * data[4 * i + 1] + .11 * data[4 * i + 2];
    const outline = findOutline(gray, width, height);
    if (outline) {
      this.points = outline.map(({ x, z }) => ({ x: x / width * VIEW, z: z / height * this.height }));
      this.selected = null;
      this.draw();
    } else {
      this.place(SHAPES.rect);
    }
    return Boolean(outline);
  }

  position(event) {
    const box = this.svg.getBoundingClientRect();
    const clamp = (value, max) => Math.min(max, Math.max(0, value));
    return {
      x: clamp((event.clientX - box.left) / box.width * VIEW, VIEW),
      z: clamp((event.clientY - box.top) / box.height * this.height, this.height),
    };
  }

  press(event) {
    const { corner, side } = event.target.dataset;
    if (corner == null && side == null) return;
    event.preventDefault();
    this.svg.setPointerCapture(event.pointerId);
    if (side != null) {
      this.points.splice(Number(side) + 1, 0, this.position(event));
      this.selected = Number(side) + 1;
    } else {
      this.selected = Number(corner);
    }
    this.dragging = this.selected;
    this.draw();
  }

  drag(event) {
    if (this.dragging == null) return;
    Object.assign(this.points[this.dragging], this.position(event));
    this.draw();
  }

  toggleOpen(side) {
    this.points[side].open = !this.points[side].open;
    this.draw();
  }

  removeSelected() {
    if (this.selected == null || this.points.length <= 3) return;
    this.points.splice(this.selected, 1);
    this.selected = null;
    this.draw();
  }

  draw() {
    const { points, svg } = this;
    svg.setAttribute('viewBox', `0 0 ${VIEW} ${this.height}`);
    const parts = [];
    if (this.picture) parts.push(svgElement('image', { href: this.picture, width: VIEW, height: this.height }));
    parts.push(svgElement('polygon', { points: points.map(p => `${p.x},${p.z}`).join(' '), class: 'area' }));
    points.forEach((a, i) => {
      const b = points[(i + 1) % points.length];
      parts.push(svgElement('line', { x1: a.x, y1: a.z, x2: b.x, y2: b.z, class: a.open ? 'side open' : 'side' }));
      if (Math.hypot(b.x - a.x, b.z - a.z) < 240) return;
      const x = (a.x + b.x) / 2;
      const y = (a.z + b.z) / 2;
      parts.push(svgElement('circle', { cx: x, cy: y, r: 24, class: 'add' }));
      const plus = svgElement('text', { x, y, class: 'add-text' });
      plus.textContent = '+';
      parts.push(plus, svgElement('circle', { cx: x, cy: y, r: 60, class: 'grab', 'data-side': i }));
    });
    points.forEach(({ x, z }, i) => {
      parts.push(svgElement('circle', { cx: x, cy: z, r: 40, class: i === this.selected ? 'corner selected' : 'corner' }));
      const label = svgElement('text', { x, y: z, class: 'corner-text' });
      label.textContent = i + 1;
      parts.push(label, svgElement('circle', { cx: x, cy: z, r: 70, class: 'grab', 'data-corner': i }));
    });
    svg.replaceChildren(...parts);
    this.onChange?.(this);
  }
}
