import { clashes, settle, switchLayout } from '../plan/layout.js';
import { Editor } from './editor.js';

const get = id => document.getElementById(id);
const TURN = 45;
const NUDGE = .05;
const SIZES = { width: [5, 2000], depth: [5, 2000], height: [1, 500] };
const HISTORY = 100;

/** The furniture screen. onChange(plan) is called after every finished change. */
export class PlanScreen {
  constructor(onChange) {
    this.onChange = onChange;
    this.editor = new Editor(get('plan-view'), {
      onSelect: id => this.select(id),
      onMove: (now, before) => this.commit(now, before)
    });
    get('turn-left').addEventListener('click', () => this.change({ turn: this.item.turn + TURN }));
    get('turn-right').addEventListener('click', () => this.change({ turn: this.item.turn - TURN }));
    get('undo').addEventListener('click', () => this.undo());
    get('plan-home').addEventListener('click', () => this.editor.home());
    get('piece').addEventListener('change', event => this.select(event.target.value === '' ? null : Number(event.target.value)));
    for (const [side, [low, high]] of Object.entries(SIZES)) {
      get(`piece-${side}`).addEventListener('change', event => {
        const value = Number(event.target.value);
        if (value >= low && value <= high) this.change({ [side]: value / 100, measured: true });
        else this.describe();
      });
    }
    for (const button of get('layouts').children) button.addEventListener('click', () => this.switchTo(Number(button.value)));
    for (const side of ['time', 'lamps']) {
      get(side).addEventListener('input', event => {
        this.plan.light = { ...this.plan.light, [side]: event.target.value / 100 };
        this.editor.light(this.plan.light);
      });
      get(side).addEventListener('change', () => this.onChange(this.plan));
    }
    get('plan-view').addEventListener('keydown', event => this.key(event));
  }

  get item() {
    return this.plan.items.find(({ id }) => id === this.selected);
  }

  open(plan) {
    this.plan = plan;
    this.past = [];
    this.editor.show(plan);
    get('piece').replaceChildren(new Option('가구를 고르세요', ''), ...plan.items.map(({ id, name }) => new Option(name, id)));
    get('room-size').textContent = `방 크기 ${Math.round(plan.room.width * 100)} × ${Math.round(plan.room.depth * 100)} cm`;
    for (const side of ['time', 'lamps']) get(side).value = Math.round(plan.light[side] * 100);
    this.markLayout();
    this.select(null);
  }

  markLayout() {
    for (const button of get('layouts').children) button.setAttribute('aria-pressed', Number(button.value) === this.plan.active);
  }

  switchTo(next) {
    if (next === this.plan.active) return;
    // The editor holds the same plan object, so it is changed in place.
    Object.assign(this.plan, switchLayout(this.plan, next));
    this.past = [];
    for (const item of this.plan.items) this.editor.place(item);
    this.markLayout();
    this.select(this.selected);
    this.onChange(this.plan);
  }

  close() {
    this.editor.clear();
  }

  select(id) {
    this.selected = id;
    this.editor.select(id);
    this.describe();
  }

  change(values) {
    const before = this.item;
    if (!before) return;
    const now = settle(this.plan.room, { ...before, ...values });
    now.turn = (now.turn % 360 + 360) % 360;
    this.commit(now, before);
  }

  commit(now, before) {
    this.past = [...this.past.slice(1 - HISTORY), before];
    this.put(now);
  }

  put(item) {
    this.plan.items = this.plan.items.map(one => (one.id === item.id ? item : one));
    this.editor.place(item);
    this.describe();
    this.onChange(this.plan);
  }

  undo() {
    const before = this.past.pop();
    if (!before) return;
    this.select(before.id);
    this.put(before);
  }

  key(event) {
    const step = { ArrowLeft: { x: -NUDGE }, ArrowRight: { x: NUDGE }, ArrowUp: { z: -NUDGE }, ArrowDown: { z: NUDGE } }[event.key];
    if (!step || !this.item) return;
    event.preventDefault();
    const { x, z } = this.item;
    // A piece sitting flush against a wall must be able to step out of the pull of that wall.
    const free = settle(this.plan.room, { ...this.item, x: x + (step.x ?? 0), z: z + (step.z ?? 0) });
    const stuck = free.x === x && free.z === z;
    this.change({ x: x + (step.x ?? 0) * (stuck ? 2 : 1), z: z + (step.z ?? 0) * (stuck ? 2 : 1) });
  }

  describe() {
    const { item } = this;
    get('undo').disabled = !this.past.length;
    get('piece').value = item?.id ?? '';
    get('piece-tools').hidden = !item;
    get('plan-hint').hidden = Boolean(item);
    if (!item) return;
    for (const side of Object.keys(SIZES)) get(`piece-${side}`).value = Math.round(item[side] * 100);
    get('piece-source').textContent = item.measured ? '직접 넣은 크기입니다.' : '추정한 크기입니다. 재서 넣으면 정확해집니다.';
    const touching = clashes(this.plan.items, item).map(({ name }) => name);
    get('piece-message').textContent = touching.length ? `겹치는 가구: ${touching.join(', ')}` : '';
  }
}
