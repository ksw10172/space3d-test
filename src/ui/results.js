import { area, formatFtIn, formatM, wallLengths } from '../core/geometry.js';
import { grade, parseLength } from '../core/report.js';
import { drawPlan } from './plan.js';

const get = id => document.getElementById(id);
const oldResultKey = 'room-plan.result.v1';
const partsKey = 'room-plan.parts.v1';
export const draftKey = 'room-plan.draft.v1';
export const percent = value => `${Number(value.toFixed(1))}%`;

export function store(key, data) {
  try {
    localStorage.setItem(key, JSON.stringify(data));
    return true;
  } catch {
    return false;
  }
}

export function load(key) {
  try {
    return JSON.parse(localStorage.getItem(key));
  } catch {
    return null;
  }
}

// Every room or section is kept on its own, newest first.
export function loadParts() {
  const parts = load(partsKey);
  if (Array.isArray(parts)) return parts;
  const old = load(oldResultKey);
  return old?.result?.version === 1 ? [{ ...old, id: 'first', name: '첫 결과' }] : [];
}

export function savePart(part) {
  const parts = loadParts();
  const index = parts.findIndex(({ id }) => id === part.id);
  if (index < 0) parts.unshift(part);
  else parts[index] = part;
  return store(partsKey, parts);
}

export function deletePart(id) {
  return store(partsKey, loadParts().filter(part => part.id !== id));
}

export function download(name, body, type) {
  const url = URL.createObjectURL(new Blob([body], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function paragraph(text) {
  const p = document.createElement('p');
  p.textContent = text;
  return p;
}

function tapeField(label, value, id) {
  const field = document.createElement('div');
  field.className = 'tape-field';
  const wrapper = document.createElement('label');
  wrapper.textContent = label;
  const input = document.createElement('input');
  input.type = 'text';
  input.inputMode = 'text';
  input.autocomplete = 'off';
  input.value = value ?? '';
  const score = paragraph('');
  score.id = id;
  input.setAttribute('aria-describedby', id);
  wrapper.append(input);
  field.append(wrapper, score);
  return { field, input, score };
}

export function showResult(record, onScore) {
  const { result, mode } = record;
  const { corners, coverage, closure, open = [] } = result;
  const drawn = mode === 'drawing';
  const sized = !drawn || result.sized;
  get('result-title').textContent = record.name ?? (mode === 'sim' ? '가상 방 결과' : '촬영 결과');
  drawPlan(get('result-plan'), corners, coverage, true, { open, sized });
  get('grading').hidden = drawn;
  get('csv').hidden = drawn;
  get('drawing-size').hidden = !drawn;
  if (drawn) {
    get('result-stats').replaceChildren(paragraph(sized
      ? '사진과 입력한 길이 하나로 계산한 대략적인 크기입니다.'
      : '모양만 저장했습니다. 크기는 아직 정해지지 않았습니다.'));
    if (sized) {
      const list = document.createElement('ul');
      list.className = 'stats';
      wallLengths(corners).forEach((length, i) => {
        const item = document.createElement('li');
        item.textContent = `${i + 1}번 ${open[i] ? '트인 쪽' : '벽'} · 약 ${formatM(length)}`;
        list.append(item);
      });
      get('result-stats').append(list, paragraph(`넓이 약 ${area(corners).toFixed(1)} m²`));
    }
    onScore(record, null, null);
    return;
  }
  const walls = wallLengths(corners);
  const stats = document.createElement('ul');
  stats.className = 'stats';
  walls.forEach((length, i) => {
    const item = document.createElement('li');
    item.textContent = `${open[i] ? '트인 쪽' : '벽'} ${i + 1} · ${formatM(length)} (${formatFtIn(length)})`;
    stats.append(item);
  });
  const gray = coverage.walls.filter(wall => wall.ratio === 0 && !open[wall.index]).map(wall => `벽 ${wall.index + 1}`);
  const content = [
    stats,
    paragraph(`넓이 ${area(corners).toFixed(2)} m²`),
    paragraph(`채운 비율 ${percent(coverage.ratio * 100)}`),
    paragraph(gray.length ? `한 칸도 찍히지 않은 벽 · ${gray.join(', ')}` : '모든 벽이 한 칸 이상 찍혔습니다.')
  ];
  if (closure) content.push(paragraph(`첫 구석과 다시 찍은 구석 사이 ${formatM(closure.error)} (둘레의 ${percent(closure.errorPct)})`));
  get('result-stats').replaceChildren(...content);

  const wallFields = walls.map((_, i) => tapeField(`벽 ${i + 1} 줄자 값`, record.inputs?.walls?.[i], `wall-score-${i}`));
  const diagonalFields = [];
  for (let from = 0; from < corners.length; from++) {
    for (let to = from + 2; to < corners.length; to++) {
      if (from === 0 && to === corners.length - 1) continue;
      const field = tapeField(`대각선 ${from + 1}–${to + 1} 줄자 값`,
        record.inputs?.diagonals?.find(value => value.from === from && value.to === to)?.text, `diagonal-score-${from}-${to}`);
      diagonalFields.push({ ...field, from, to });
    }
  }
  const fields = [...wallFields, ...diagonalFields];
  get('tape-inputs').replaceChildren(...fields.map(({ field }) => field));

  function refresh() {
    const inputs = {
      walls: wallFields.map(({ input }) => input.value),
      diagonals: diagonalFields.map(({ from, to, input }) => ({ from, to, text: input.value }))
    };
    const tape = {
      walls: inputs.walls.map(parseLength),
      diagonals: inputs.diagonals.map(({ from, to, text }) => ({ from, to, m: parseLength(text) }))
    };
    const graded = grade(result, tape);
    const scores = [...graded.walls, ...graded.diagonals];
    fields.forEach(({ input, score }, i) => {
      const { app, errorPct, pass } = scores[i];
      const invalid = input.value.trim() !== '' && errorPct == null;
      input.setAttribute('aria-invalid', String(invalid));
      const measured = `측정 ${formatM(app)}`;
      const error = errorPct != null ? ` · 오차 ${percent(errorPct)}` : '';
      const verdict = pass == null ? '' : pass ? ' · 합격' : ' · 불합격';
      score.textContent = invalid ? `${measured} · 길이 형식을 확인하세요.` : measured + error + verdict;
    });
    get('grade-status').textContent = graded.pass == null ? '벽 줄자 값을 모두 넣으면 채점합니다.' :
      graded.pass ? '합격 · 모든 벽이 5% 이내입니다.' : '불합격 · 오차가 5%를 넘는 벽이 있습니다.';
    onScore({ ...record, inputs }, tape, graded);
  }

  fields.forEach(({ input }) => input.addEventListener('input', refresh));
  refresh();
}
