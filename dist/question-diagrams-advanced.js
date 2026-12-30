// Exercise illustrations use only the question, never the answer key.
// Coordinates are schematic except in the coordinate-plane renderer.
const esc = value => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const text = (x, y, value, anchor = 'middle', size = 14) => `<text x="${x}" y="${y}" text-anchor="${anchor}" font-size="${size}" fill="currentColor" stroke="none">${esc(value)}</text>`;
const line = (a, b, dashed = false) => `<path d="M${a.join(' ')}L${b.join(' ')}"${dashed ? ' stroke-dasharray="5 5" opacity=".65"' : ''}/>`;
const path = d => `<path d="${d}"/>`;
const dot = p => `<circle cx="${p[0]}" cy="${p[1]}" r="3" fill="currentColor" stroke="none"/>`;
const circle = (x, y, r, dash = false) => `<circle cx="${x}" cy="${y}" r="${r}"${dash ? ' stroke-dasharray="5 5" opacity=".5"' : ''}/>`;
const polygon = points => `<polygon points="${points.map(p => p.join(',')).join(' ')}"/>`;
const named = (p, name, dx = 0, dy = -12) => dot(p) + text(p[0] + dx, p[1] + dy, name);
const mid = (a, b, t = .5) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const arrow = (a, b, dashed = false) => {
  const theta = Math.atan2(b[1] - a[1], b[0] - a[0]);
  return line(a, b, dashed) + path(`M${b[0] - 9 * Math.cos(theta - .45)} ${b[1] - 9 * Math.sin(theta - .45)}L${b.join(' ')}L${b[0] - 9 * Math.cos(theta + .45)} ${b[1] - 9 * Math.sin(theta + .45)}`);
};
const result = (svg, label) => ({ svg, label });
const numberPattern = '[-−]?\\d+(?:[,.]\\d+)?(?:√\\d+)?(?:/\\d+)?';
function given(prompt, name) {
  const safe = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return prompt.match(new RegExp(`(?:^|[^A-Za-zА-Яа-я])${safe}\\s*=\\s*(${numberPattern})(?:\\s*(см²|см|°))?`))?.slice(1).filter(Boolean).join(' ') || '';
}
const valueLabel = (p, name, prompt, dx = 0, dy = 0) => { const v = given(prompt, name); return v ? text(p[0] + dx, p[1] + dy, `${name} = ${v}`) : ''; };
function conditionNotes(prompt, maximum = 3) {
  // Only explicit equalities from the condition, excluding the requested quantity.
  const lead = prompt.split(/Найди|найди|Чему|чему|Каков|каков|Вырази|вырази|Вычисли|вычисли|Какое|Какой|Сколько/)[0];
  return [...lead.matchAll(/(?:∠?[A-ZА-Я][A-Za-zА-Яа-я₁₂′]?|[a-zαφ]|[A-Z]{2}:[A-Z]{2})\s*=\s*[-−]?\d+(?:[,.]\d+)?(?:√\d+)?(?:\s*[:/]\s*\d+)?(?:\s*°)?/g)].map(m => m[0]).slice(0, maximum);
}
function noteRow(prompt) { return conditionNotes(prompt).map((s, i, a) => text(200 + (i - (a.length - 1) / 2) * 118, 246, s, 'middle', 12)).join(''); }

function triangleDrawing(prompt, kind = '') {
  let A = [185, 36], B = [70, 208], C = [325, 208];
  const fitSides = (ab, ac, bc) => {
    if (!(ab + ac > bc && ab + bc > ac && ac + bc > ab)) return;
    const x = (ab * ab + bc * bc - ac * ac) / (2 * bc), h = Math.sqrt(Math.max(0, ab * ab - x * x));
    const lo = Math.min(0, x), hi = Math.max(bc, x), scale = Math.min(245 / (hi - lo), 166 / h);
    const left = 200 - (hi - lo) * scale / 2;
    A = [left + (x - lo) * scale, 208 - h * scale]; B = [left - lo * scale, 208]; C = [left + (bc - lo) * scale, 208];
  };
  const sides = prompt.match(/(?:[Дд]ве стороны(?: треугольника)?(?: равны)?|[Сс]тороны(?: треугольника)?(?: равны)?)\s*(\d+(?:[,.]\d+)?)\s*(?:,\s*|и\s*)(\d+(?:[,.]\d+)?)(?:\s*(?:,\s*|и\s*)(\d+(?:[,.]\d+)?))?/);
  const angle = prompt.match(/угол(?: между ними)?\s*(?:равен\s*)?(\d+)°/);
  const cosine = prompt.match(/косинус угла между ними\s*([\d/]+)/);
  if (sides?.[3]) {
    const lengths = sides.slice(1, 4).map(v => Number(v.replace(',', '.'))).sort((a, b) => a - b);
    if (lengths[0] + lengths[1] <= lengths[2]) {
      return result(lengths.map((length, i) => line([65, 65 + 70 * i], [65 + 260 * length / lengths[2], 65 + 70 * i]) + text(190, 51 + 70 * i, String(length))).join(''), 'Данные отрезки: проверь, можно ли составить треугольник');
    }
  }
  if (sides) {
    const ab = Number(sides[1].replace(',', '.')), ac = Number(sides[2].replace(',', '.'));
    if (sides[3]) fitSides(ab, ac, Number(sides[3].replace(',', '.')));
    else if (angle || cosine) {
      const cos = angle ? Math.cos(Number(angle[1]) * Math.PI / 180) : cosine[1].split('/').reduce((a, b) => a / Number(b));
      fitSides(ab, ac, Math.sqrt(ab * ab + ac * ac - 2 * ab * ac * cos));
    }
  }
  const isosceles = prompt.match(/боковые стороны (\d+) см и основание (\d+)/);
  if (isosceles) fitSides(Number(isosceles[1]), Number(isosceles[1]), Number(isosceles[2]));
  if (/равносторонн/.test(prompt)) fitSides(1, 1, 1);
  if (/угол B прямой|B = 90°/.test(prompt)) A = [70, 44];
  if (/A = 90°/.test(prompt)) A = [170, 94], B = [85, 208], C = [323, 208];
  let svg = polygon([A, B, C]) + named(A, 'A', 0, -13) + named(B, 'B', -13, 16) + named(C, 'C', 13, 16);
  svg += valueLabel(mid(A, B), 'AB', prompt, -28, -8) + valueLabel(mid(A, C), 'AC', prompt, 38, -8) + valueLabel(mid(B, C), 'BC', prompt, 0, 42);
  const namedAngles = ['A', 'B', 'C'].map(n => given(prompt, n));
  for (let i = 0; i < 3; i++) if (namedAngles[i]) { const p = [A, B, C][i]; svg += text(p[0] + [0, 38, -38][i], p[1] + [38, -13, -13][i], namedAngles[i]); }
  if (sides) svg += text(mid(A, B)[0] - 20, mid(A, B)[1], sides[1]) + text(mid(A, C)[0] + 20, mid(A, C)[1], sides[2]) + (sides[3] ? text(mid(B, C)[0], 250, sides[3]) : '');
  if (isosceles) svg += text(mid(A, B)[0] - 20, mid(A, B)[1], isosceles[1]) + text(mid(A, C)[0] + 20, mid(A, C)[1], isosceles[1]) + text(200, 250, isosceles[2]);
  if (angle && !namedAngles.some(Boolean)) svg += text(A[0], A[1] + 45, `${angle[1]}°`);
  if (cosine) svg += text(200, 246, `cos ∠A = ${cosine[1]}`);
  if (/угол B прямой|B = 90°/.test(prompt)) svg += path('M70 194H84V208');
  if (kind === 'sine' && !given(prompt, 'AB') && !given(prompt, 'AC')) {
    svg += text(200, 227, given(prompt, 'a') ? `a = ${given(prompt, 'a')}` : 'a') + text(285, 124, 'b') + text(106, 124, 'c');
  }
  if (/средин|середин|медиан|биссектрис|чевиан/.test(prompt) || ['median', 'bisector', 'midline', 'ceva'].includes(kind)) {
    if (/M и N — середины/.test(prompt)) {
      const M = mid(A, B), N = mid(A, C);
      svg += line(M, N) + named(M, 'M', -17, -2) + named(N, 'N', 17, -2);
    } else {
      const bisector = /биссектрис/.test(prompt) || kind === 'bisector';
      let ratio = .5;
      const ab = parseFloat(given(prompt, 'AB')), ac = parseFloat(given(prompt, 'AC'));
      const ratioMatch = prompt.match(/AB:AC\s*=\s*(\d+):(\d+)/);
      if (bisector && ab > 0 && ac > 0) ratio = ab / (ab + ac);
      if (bisector && ratioMatch) ratio = Number(ratioMatch[1]) / (Number(ratioMatch[1]) + Number(ratioMatch[2]));
      ratio = Math.min(.75, Math.max(.25, ratio));
      const D = mid(B, C, ratio), name = /\bAD\b|\bBD\b|\bDC\b/.test(prompt) || kind === 'ceva' ? 'D' : 'M';
      svg += line(A, D) + named(D, name, 0, 19);
      if (bisector) svg += text(mid(B, D)[0], 191, given(prompt, 'BD')) + text(mid(D, C)[0], 191, given(prompt, 'DC'));
      if (kind === 'ceva') {
        const E = mid(C, A, .5), F = mid(A, B, .5);
        svg += line(B, E) + line(C, F) + named(E, 'E', 18, 0) + named(F, 'F', -18, 0);
      }
    }
  }
  if (kind === 'area-radii' && /вписан|полупериметр|Найди r/.test(prompt)) svg += circle(194, 148, 60) + line([194, 148], [194, 208]) + named([194, 148], 'O', -16, 0) + text(207, 180, 'r');
  return result(svg, 'Треугольник к условию задачи');
}

function quadrilateral(prompt) {
  const rectangle = /прямоугольник|квадрат/.test(prompt);
  const A = [65, 195], B = rectangle ? [65, 65] : [125, 65], C = [325, 65], D = rectangle ? [325, 195] : [265, 195];
  let svg = polygon([A, B, C, D]) + [A, B, C, D].map((p, i) => named(p, 'ABCD'[i], [-14, -14, 14, 14][i], [16, -10, -10, 16][i])).join('');
  const vectorNames = [...new Set([...prompt.matchAll(/([ABCD]{2})→/g)].map(m => m[1]))];
  const points = { A, B, C, D };
  for (const v of vectorNames) svg += arrow(points[v[0]], points[v[1]]);
  if (/диагональ|диагонал|\bAC→/.test(prompt)) svg += line(A, C, true);
  if (/диагонал/.test(prompt)) svg += line(B, D, true);
  svg += valueLabel(mid(A, B), 'AB', prompt, -30) + valueLabel(mid(B, C), 'BC', prompt, 0, -15) + valueLabel(mid(C, D), 'CD', prompt, 27) + valueLabel(mid(A, D), 'AD', prompt, 0, 24);
  return result(svg, rectangle ? 'Четырёхугольник с обозначениями из условия' : 'Параллелограмм с обозначениями из условия');
}

function trapezoid(prompt) {
  let svg = polygon([[65, 200], [135, 60], [265, 60], [330, 200]]) + line([100, 130], [297.5, 130]) + named([100, 130], 'M', -15, -8) + named([297.5, 130], 'N', 17, -8);
  const bases = prompt.match(/[Оо]снования трапеции(?: равны)?\s*(\d+) и (\d+)/);
  const sides = prompt.match(/[Бб]оковые стороны(?: трапеции)?(?: равны)?\s*(\d+) и (\d+)/);
  if (bases) svg += text(200, 45, bases[1]) + text(200, 223, bases[2]);
  if (sides) svg += text(64, 108, sides[1]) + text(336, 108, sides[2]);
  const midline = prompt.match(/[Сс]редняя линия(?: трапеции)?(?: равна)?\s*(\d+)/);
  svg += text(200, 118, midline ? midline[1] : 'MN — средняя линия', 'middle', 13);
  return result(svg, 'Трапеция и середины её боковых сторон');
}

function vectors(prompt, id) {
  if (/прямоугольник|параллелограмм|квадрат|AB→ \+ BC→ \+ CD→/.test(prompt)) return quadrilateral(prompt);
  if (/трапеци/.test(prompt)) return trapezoid(prompt);
  if (/треугольник|\bAC→|\bBC→|M и N — середины|M — середина BC/.test(prompt)) return triangleDrawing(prompt, id.endsWith('vector-proofs') ? 'midline' : '');
  if (/OA→|OB→/.test(prompt)) return result(arrow([90, 205], [310, 175]) + arrow([90, 205], [200, 55]) + named([90, 205], 'O', -14, 15) + named([310, 175], 'A', 15, 5) + named([200, 55], 'B') + text(210, 208, 'a⃗') + text(126, 117, 'b⃗'), 'Векторы с общим началом O');
  if (/MN→ \+ NP→/.test(prompt)) {
    const pts = [[50, 185], [130, 70], [240, 130], [345, 65]];
    return result(pts.slice(1).map((p, i) => arrow(pts[i], p)).join('') + pts.map((p, i) => named(p, 'MNPQ'[i], 0, 22)).join(''), 'Последовательные перемещения M → N → P → Q');
  }
  if (/три различные точки/.test(prompt)) return result([[75, 190], [180, 55], [325, 180]].map((p, i) => named(p, 'ABC'[i])).join(''), 'Три точки из условия');
  if (/от точки M/.test(prompt)) return result(arrow([60, 75], [225, 75]) + text(140, 57, 'a⃗') + named([140, 185], 'M'), 'Данный вектор и точка начала построения');
  if (/середины M отрезка AB/.test(prompt)) return result(line([75, 130], [325, 130]) + named([75, 130], 'A', 0, 23) + named([200, 130], 'M', 0, 23) + named([325, 130], 'B', 0, 23), 'Точка M — середина отрезка AB');
  if (/MN→/.test(prompt)) return result(arrow([80, 135], [320, 135]) + named([80, 135], 'M', 0, 25) + named([320, 135], 'N', 0, 25), 'Данный в условии вектор MN');
  const vA = prompt.match(/\|a(?:→)?\|\s*=\s*(\d+)/)?.[1] ?? prompt.match(/(?:вектора a|векторов a и b)\s*(?:равна|равны)\s*(\d+)/)?.[1];
  const vB = prompt.match(/\|b(?:→)?\|\s*=\s*(\d+)/)?.[1] ?? prompt.match(/Длины векторов a и b равны \d+ и (\d+)/)?.[1];
  if (id.endsWith('dot-product')) {
    const degree = prompt.match(/угол(?: между ними)?\s*(\d+)°/);
    const deg = degree ? Number(degree[1]) : /перпендикулярн/.test(prompt) ? 90 : 60;
    const a = [180, 200], b = [340, 200], c = [180 + 145 * Math.cos(deg * Math.PI / 180), 200 - 145 * Math.sin(deg * Math.PI / 180)];
    let svg = arrow(a, b) + arrow(a, c) + text(260, 223, vA ? `|a⃗| = ${vA}` : 'a⃗') + text(c[0] - 24, c[1] - 15, vB ? `|b⃗| = ${vB}` : 'b⃗');
    svg += text(204, 178, degree ? `${degree[1]}°` : 'α');
    return result(svg, 'Два вектора с общим началом; угол указан в условии');
  }
  let svg = arrow([75, 86], [300, 86]) + text(185, 67, vA ? `a⃗, длина ${vA}` : 'a⃗');
  if (!id.endsWith('vector-scale') && !/− a→|− a\b/.test(prompt)) {
    const opposite = /противоположно направлены|направлены противоположно/.test(prompt);
    svg += arrow(opposite ? [300, 175] : [75, 175], opposite ? [75, 175] : [300, 175]) + text(185, 156, vB ? `b⃗, длина ${vB}` : 'b⃗');
  }
  return result(svg + noteRow(prompt), /сонаправлены|противоположно|Векторы a и b равны/.test(prompt) ? 'Направления данных векторов' : 'Иллюстрация понятия: данный вектор');
}

function coordinates(prompt, id) {
  const parsed = [...prompt.matchAll(/([A-ZА-Я]{1,2}(?:[′']|→)?|[abv]→?)?\s*(?:=\s*)?\(\s*([-−]?\d+(?:[,.]\d+)?)\s*;\s*([-−]?\d+(?:[,.]\d+)?)(?:\s*;\s*0)?\s*\)/g)]
    .map((m, i) => {
      const vector = /→|^[abv]$/.test(m[1] || '') || !m[1] && /вектор|перенос|переносят|Вычисли/.test(prompt);
      const name = m[1] || (vector ? `v${i + 1}` : `P${i + 1}`);
      return { name, vector, x: Number(m[2].replace('−', '-').replace(',', '.')), y: Number(m[3].replace('−', '-').replace(',', '.')), label: `${name}(${m[2]}; ${m[3]})` };
    });
  const basis = prompt.match(/v\s*=\s*([-−]?\d+)i\s*([+−-])\s*(\d+)j/);
  if (basis && !parsed.length) parsed.push({ name: 'v⃗', x: Number(basis[1].replace('−', '-')), y: Number(basis[3]) * (basis[2] === '+' ? 1 : -1), label: basis[0] });
  const max = Math.max(3, ...parsed.flatMap(p => [Math.abs(p.x), Math.abs(p.y)]));
  const scale = 87 / max, O = [200, 130], map = p => [O[0] + p.x * scale, O[1] - p.y * scale];
  let svg = arrow([42, 130], [355, 130]) + arrow([200, 231], [200, 25]) + text(362, 149, 'x') + text(217, 30, 'y') + text(187, 147, 'O');
  // No numbered grid or unknown result coordinates: all numeric labels repeat givens.
  for (const [i, p] of parsed.entries()) {
    const xy = map(p);
    const nearAxisLabel = Math.abs(xy[0] - O[0]) < 30 && Math.abs(xy[1] - O[1]) < 45;
    const dx = p.vector ? p.x < 0 ? -14 : 14 : nearAxisLabel ? 30 : i % 2 ? 12 : -12;
    const dy = xy[1] < 65 ? 22 : p.vector ? -15 : i % 2 ? 20 : -12;
    svg += dot(xy) + text(Math.min(350, Math.max(50, xy[0] + dx)), xy[1] + dy, p.name, dx > 0 ? 'start' : 'end');
    if (p.vector || basis) svg += arrow(O, xy);
    else svg += line(xy, [xy[0], O[1]], true) + line(xy, [O[0], xy[1]], true);
  }
  const namedPoints = parsed.filter(p => !p.vector && /^[A-ZА-Я][′']?$/.test(p.name));
  if (namedPoints.length === 2 && !/перенос|поворот/.test(prompt)) svg += /AB→|Найди.*AB/.test(prompt) ? arrow(map(namedPoints[0]), map(namedPoints[1])) : line(map(namedPoints[0]), map(namedPoints[1]));
  if (parsed.length) svg += parsed.slice(0, 3).map((p, i, a) => text(200 + (i - (a.length - 1) / 2) * 120, 252, p.label, 'middle', 12)).join('');
  else if (/базис|координат|вектор|i|j/.test(prompt)) svg += arrow(O, [275, 130]) + arrow(O, [200, 58]) + text(253, 151, 'i⃗') + text(180, 77, 'j⃗');
  if (/вертикальн/.test(prompt) && parsed[0]) svg += line([map(parsed[0])[0], 35], [map(parsed[0])[0], 220]);
  if (/горизонтальн/.test(prompt) && parsed[0]) svg += line([58, map(parsed[0])[1]], [340, map(parsed[0])[1]]);
  return result(svg, 'Координатная схема: отмечены только данные условия');
}

function lineGraph(prompt, id) {
  const equations = [...prompt.matchAll(/y\s*=\s*([−-]?\d*)x(?:\s*([+−-])\s*(\d+))?/g)];
  if (!equations.length) return coordinates(prompt, id);
  const models = equations.map(m => ({ k: m[1] === '' ? 1 : /^(−|-)$/.test(m[1]) ? -1 : Number(m[1].replace('−', '-')), b: Number(m[3] || 0) * (m[2] === '+' ? 1 : -1), label: m[0] }));
  const maxY = Math.max(4, ...models.flatMap(m => [Math.abs(m.k * 3 + m.b), Math.abs(-m.k * 3 + m.b)]));
  const point = (x, y) => [200 + 42 * x, 140 - y * 95 / maxY];
  let svg = arrow([40, 140], [356, 140]) + arrow([200, 235], [200, 25]) + text(362, 158, 'x') + text(218, 29, 'y') + text(187, 159, 'O');
  models.slice(0, 2).forEach((m, i) => { svg += line(point(-3, -m.k * 3 + m.b), point(3, m.k * 3 + m.b), i > 0) + text(models.length > 1 ? 108 + i * 182 : 200, 252, m.label, 'middle', 12); });
  return result(svg, 'Прямые из условия; числовой масштаб осей не показан');
}

function coordinateCircle(prompt) {
  const x = prompt.match(/\(x\s*([+−-])\s*(\d+)\)²/), y = prompt.match(/\(y\s*([+−-])\s*(\d+)\)²/);
  const rhs = prompt.match(/(?:y²|\(y\s*[+−-]\s*\d+\)²)\s*=\s*(\d+)/);
  const center = prompt.match(/центр\s*\(([-−]?\d+);\s*([-−]?\d+)\)/);
  const cx = center ? Number(center[1].replace('−', '-')) : x ? Number(x[2]) * (x[1] === '+' ? -1 : 1) : 0;
  const cy = center ? Number(center[2].replace('−', '-')) : y ? Number(y[2]) * (y[1] === '+' ? -1 : 1) : 0;
  const radius = rhs ? Math.sqrt(Number(rhs[1])) : Number(prompt.match(/радиус\s*(\d+)/)?.[1] || 5);
  const scale = Math.min(110 / (Math.abs(cx) + radius), 91 / (Math.abs(cy) + radius));
  const O = [200, 132], C = [200 + cx * scale, 132 - cy * scale];
  let svg = arrow([40, 132], [355, 132]) + arrow([200, 232], [200, 25]) + circle(...C, radius * scale) + named(C, 'C', 12, -12) + text(362, 151, 'x') + text(217, 29, 'y');
  svg += line(C, [C[0] + radius * scale * .7, C[1] - radius * scale * Math.sqrt(.51)]) + text(C[0] + radius * scale * .45 + 12, C[1] - radius * scale * .3, 'R');
  const pointMatch = prompt.match(/точк[аи]\s*\(([-−]?\d+);\s*([-−]?\d+)\)/);
  if (pointMatch) { const P = [O[0] + Number(pointMatch[1].replace('−', '-')) * scale, O[1] - Number(pointMatch[2].replace('−', '-')) * scale]; svg += named(P, 'M', 12, -12) + text(200, 252, `M(${pointMatch[1]}; ${pointMatch[2]})`, 'middle', 12); }
  return result(svg, 'Окружность из условия; неизвестные координаты и радиус не подписаны');
}

function circleDrawing(prompt, id) {
  if (/Хорды|хорды|секущ|касательн/.test(prompt) || /chords-secants|power-of-point|circle-angles/.test(id)) return chords(prompt);
  let svg = circle(200, 125, 88) + named([200, 125], 'O', -12, 19);
  const radius = prompt.match(/[Рр]адиус(?: окружности| круга)?(?: равен)?\s*(\d+)/)?.[1] ?? given(prompt, 'R');
  const diameter = prompt.match(/[Дд]иаметр(?: окружности| круга)?(?: равен)?\s*(\d+)/)?.[1];
  if (diameter) svg += line([112, 125], [288, 125]) + text(200, 109, `d = ${diameter}`);
  else svg += line([200, 125], [269, 70]) + text(248, 113, radius ? `R = ${radius}` : 'R');
  return result(svg, 'Окружность и заданный в условии отрезок');
}

function chords(prompt) {
  const O = [224, 128], r = 88;
  let svg = circle(...O, r);
  if (/хорда BC, перпендикулярная OA/.test(prompt)) {
    const center = [170, 130], radius = 50, theta = 70 * Math.PI / 180;
    const A = [220, 130], B = [170 + radius * Math.cos(theta), 130 - radius * Math.sin(theta)], C = [B[0], 130 + radius * Math.sin(theta)], E = [170 + radius / Math.cos(theta), 130];
    svg = circle(...center, radius) + line(center, E) + line(B, C) + line(B, E) + line(A, B) + named(center, 'O', -12, 19) + named(A, 'A', 5, 20) + named(B, 'B', 0, -13) + named(C, 'C', 0, 20) + named(E, 'E', 12, 5) + text(B[0] + 13, B[1] + 30, '35°');
    return result(svg, 'Радиус OA, перпендикулярная хорда BC и касательная BE');
  }
  const hit = (P, V) => {
    const x = P[0] - O[0], y = P[1] - O[1], a = V[0] ** 2 + V[1] ** 2;
    const b = 2 * (x * V[0] + y * V[1]), c = x * x + y * y - r * r;
    const d = Math.sqrt(Math.max(0, b * b - 4 * a * c));
    return [(-b - d) / (2 * a), (-b + d) / (2 * a)].map(t => [P[0] + t * V[0], P[1] + t * V[1]]);
  };
  if (/угол.*касательной и хорды|Угол касательной и хорды/i.test(prompt)) {
    const A = [224, 216], B = [154, 75];
    svg += line([80, 216], [355, 216]) + line(A, B) + named(A, 'A', 10, 20) + named(B, 'B', -12, -10);
    const arc = prompt.match(/дугу (\d+)°/);
    if (arc) svg += text(112, 135, `${arc[1]}°`);
    return result(svg, 'Касательная в точке A и хорда AB');
  }
  const outside = /внешн|снаружи|секущ|касательн/.test(prompt) && !/пересекаются внутри|пересекающихся внутри|Хорды пересекаются внутри/.test(prompt);
  if (outside) {
    const M = [43, 178], delta = [M[0] - O[0], M[1] - O[1]], d2 = delta[0] ** 2 + delta[1] ** 2;
    const tangents = [-1, 1].map(sign => [O[0] + r * r / d2 * delta[0] + sign * r * Math.sqrt(d2 - r * r) / d2 * -delta[1], O[1] + r * r / d2 * delta[1] + sign * r * Math.sqrt(d2 - r * r) / d2 * delta[0]]);
    const T = tangents.sort((a, b) => a[1] - b[1])[0];
    const [A, B] = hit(M, [1, -.3]);
    if (/две касательные|Две касательные/.test(prompt)) {
      svg += tangents.map((p, i) => line(M, p) + named(p, i ? 'B' : 'A', i ? 12 : -10, i ? 20 : -12)).join('');
    } else {
      svg += line(M, B) + named(A, 'A', -6, -15) + named(B, 'B', 15, 0);
      if (/две секущ|Две секущ|секущие/.test(prompt)) {
        const [C, D] = hit(M, [1, .08]);
        svg += line(M, D) + named(C, 'C', 0, 21) + named(D, 'D', 13, 18);
      } else svg += line(M, T) + named(T, 'T', -4, -13);
    }
    svg += named(M, 'M', -16, 12);
    svg += valueLabel(mid(M, A), 'MA', prompt, 0, 20) + valueLabel(mid(A, B), 'AB', prompt, 20, -16) + valueLabel(mid(M, T), 'MT', prompt, -22, -12);
    return result(svg + noteRow(prompt), 'Схема касательных и секущих из внешней точки');
  }
  if (/вписанный угол|вписанного угла/.test(prompt)) {
    const onCircle = degree => [O[0] + r * Math.cos(degree * Math.PI / 180), O[1] + r * Math.sin(degree * Math.PI / 180)];
    const arc = prompt.match(/дуга.*?(\d+)°|Дуга.*?(\d+)°/);
    const measure = Number(arc?.[1] || arc?.[2] || 100);
    const A = onCircle(90 - measure / 2), B = onCircle(90 + measure / 2), C = onCircle(270);
    svg += line(C, A) + line(C, B) + named(A, 'A', 13, 12) + named(B, 'B', -13, 12) + named(C, 'C', 0, -13);
    if (arc) svg += text(224, 246, `Дуга AB: ${measure}°`);
    return result(svg, 'Вписанный угол и дуга, на которую он опирается');
  }
  const intersection = [207, 124], [A, B] = hit(intersection, [1, -.4]), [C, D] = hit(intersection, [.5, 1]);
  const name = /\bP[ABCD]|в P\b/.test(prompt) ? 'P' : /\bM[ABCD]|в M\b/.test(prompt) ? 'M' : 'E';
  svg += line(A, B) + line(C, D) + named(intersection, name, -15, -5) + [A, B, C, D].map((p, i) => named(p, 'ABCD'[i], [-14, 12, -8, 10][i], [10, -2, -12, 20][i])).join('');
  for (const [i, p] of [A, B, C, D].entries()) {
    const vertex = 'ABCD'[i], v = given(prompt, name + vertex) || given(prompt, vertex + name);
    if (v) { const m = mid(p, intersection); svg += text(m[0] + [-12, 0, 17, 22][i], m[1] + [18, -12, -5, 1][i], v, 'middle', 12); }
  }
  return result(svg, 'Две хорды и их общая точка');
}

function polygonDrawing(prompt) {
  let n = Number(prompt.match(/(\d+)-угольник/)?.[1]) || (/пятиугольник/.test(prompt) ? 5 : /десятиугольник/.test(prompt) ? 10 : /восьмиугольник/.test(prompt) ? 8 : /шестиугольник/.test(prompt) ? 6 : /четырёхугольник|квадрат|прямоугольник/.test(prompt) ? 4 : /треугольник/.test(prompt) ? 3 : 6);
  n = Math.max(3, Math.min(24, n));
  const vertices = Array.from({ length: n }, (_, i) => [200 + 88 * Math.cos(-Math.PI / 2 + i * 2 * Math.PI / n), 130 + 88 * Math.sin(-Math.PI / 2 + i * 2 * Math.PI / n)]);
  let svg = polygon(vertices);
  if (/окружност|радиус/.test(prompt)) {
    if (/описанн/.test(prompt)) svg += circle(200, 130, 88, true) + line([200, 130], vertices[0]) + text(215, 88, 'R');
    if (/вписанн|Найди r/.test(prompt)) { const point = mid(vertices[0], vertices[1]); svg += circle(200, 130, 88 * Math.cos(Math.PI / n), true) + line([200, 130], point) + text(222, 107, 'r'); }
  }
  if (/центральн/.test(prompt)) svg += line([200, 130], vertices[0]) + line([200, 130], vertices[1]) + named([200, 130], 'O', -12, 20);
  const side = prompt.match(/Сторона.*?\s(\d+) см/)?.[1];
  if (side) svg += text(280, 73, side);
  return result(svg + noteRow(prompt), /Сколько.*сторон|Сколько осей/.test(prompt) ? 'Иллюстрация многоугольника; количество сторон определяется условием' : 'Многоугольник из условия задачи');
}

function sector(prompt) {
  const O = [195, 132], A = [285, 132];
  let degrees = Number(prompt.match(/(?:сектор|дуга|с дугой|имеет угол|угол(?: равен)?)\s*(\d+)°/i)?.[1] || 65);
  const radians = prompt.match(/(?:угол равен|меру|φ\s*=|Переведи)\s*(\d*)π(?:\s*\/\s*(\d+))?/i);
  if (radians) degrees = (Number(radians[1] || 1) / Number(radians[2] || 1) * 180) % 360;
  const rad = degrees * Math.PI / 180, B = [O[0] + 90 * Math.cos(rad), O[1] - 90 * Math.sin(rad)];
  let svg = circle(...O, 90) + line(O, A) + line(O, B) + named(O, 'O', -12, 19) + path(`M${A.join(' ')}A90 90 0 ${degrees > 180 ? 1 : 0} 0 ${B.join(' ')}`);
  if (/сегмент/.test(prompt)) svg += line(A, B);
  const R = prompt.match(/[Рр]адиус(?:а|ом| окружности)?\s*(\d+)/)?.[1] || given(prompt, 'R');
  svg += text(247, 155, R ? `R = ${R}` : 'R');
  const angleLabel = radians ? `${radians[1]}π${radians[2] ? '/' + radians[2] : ''}` : prompt.match(/(\d+)°/)?.[0];
  if (angleLabel) svg += text(204, 110, angleLabel);
  return result(svg, /сегмент/.test(prompt) ? 'Дуга, хорда и круговой сегмент' : 'Радиусы, центральный угол и дуга');
}

function semicircle(prompt) {
  const angle = prompt.match(/(?:cos|sin|tg|ctg|α\s*=|равен|угла|углу)\s*(\d+)°/);
  let deg = angle ? Number(angle[1]) : 55;
  const cos = prompt.match(/cos α\s*=\s*([-−]?\d+)\/(\d+)/);
  if (cos) deg = Math.acos(Number(cos[1].replace('−', '-')) / Number(cos[2])) * 180 / Math.PI;
  else if (/90°\s*<\s*α\s*<\s*180°|тупого/.test(prompt)) deg = 125;
  const namedPair = prompt.match(/M\(([-−]?\d+);\s*([-−]?\d+)\)/);
  if (namedPair && namedPair[1] === '−1') deg = 180;
  const O = [200, 185], rad = deg * Math.PI / 180, M = [200 + 100 * Math.cos(rad), 185 - 100 * Math.sin(rad)];
  let svg = arrow([60, 185], [342, 185]) + arrow([200, 218], [200, 40]) + path('M100 185A100 100 0 0 1 300 185') + line(O, M) + named(M, 'M', M[0] < 190 ? -14 : 14, -12) + text(349, 192, 'x') + text(219, 45, 'y') + text(188, 204, 'O') + text(100, 205, '−1') + text(301, 205, '1');
  svg += text(224, 166, angle ? `${angle[1]}°` : 'α');
  return result(svg, /α/.test(prompt) ? 'Иллюстрация угла на единичной полуокружности' : 'Угол на единичной полуокружности');
}

function similar(prompt) {
  if (/треугольник.*вписан квадрат/.test(prompt)) {
    const A = [200, 65], B = [65, 200], C = [335, 200], side = 90;
    const svg = polygon([A, B, C]) + `<rect x="155" y="110" width="${side}" height="${side}"/>` + line(A, [200, 200], true) + text(200, 226, 'Основание: 6') + text(223, 91, 'h = 3') + named(A, 'A') + named(B, 'B', -13, 15) + named(C, 'C', 13, 15);
    return result(svg, 'Квадрат: нижняя сторона на основании, верхние вершины на сторонах треугольника');
  }
  if (/гомотет|коэффициентом.*переводит A|\bk\s*=/.test(prompt) && !/подоби/.test(prompt)) {
    const negative = /(?:k\s*=\s*|коэффициентом\s*)[−-]/.test(prompt);
    let svg = line([35, 175], [360, 75], true) + named([180, 130], 'O', 0, 22) + named([235, 113], 'A', 0, -14) + named(negative ? [70, 164] : [330, 84], 'A′', 0, -14);
    const oa = given(prompt, 'OA') || prompt.match(/в (\d+) см от O/)?.[1];
    if (oa) svg += text(212, 147, oa);
    return result(svg + noteRow(prompt), 'Центр гомотетии, исходная точка и направление построения');
  }
  const svg = polygon([[40, 195], [91, 100], [150, 195]]) + polygon([[212, 200], [276, 70], [356, 200]]) + text(95, 226, 'F') + text(282, 229, 'F′') + arrow([165, 144], [200, 144]);
  return result(svg + noteRow(prompt), 'Иллюстрация соответствующих фигур при подобии');
}

function observation(prompt) {
  const instrument = /Прибор|прибор/.test(prompt), A = [90, 195], B = [240, 195], C = [240, 45], ground = instrument ? 223 : 195;
  const distance = prompt.match(/в (\d+) м(?: по горизонтали)?/)?.[1] || 'd';
  let svg = line([55, ground], [320, ground]) + line([240, ground], C) + line(A, C) + line(A, B, true) + named(A, 'A', -17, -9) + named(C, 'C', 13, -9) + text(160, 217, `${distance} м`) + text(132, 184, '45°');
  if (instrument) svg += line(A, [90, ground]) + text(63, 220, '1 м');
  return result(svg, instrument ? 'Прибор, горизонталь и линия наблюдения вершины башни' : 'Основание дерева и линия наблюдения его вершины');
}

function transformation(prompt, id) {
  if (/A\(|B\(|\(\s*[−-]?\d+\s*;/.test(prompt)) return coordinates(prompt, id);
  if (/квадрат|пятиугольник|шестиугольник|треугольник|прямоугольник/.test(prompt)) return polygonDrawing(prompt);
  if (/отраж|B′/.test(prompt)) return result(line([45, 145], [355, 145]) + text(347, 133, 'l') + named([115, 65], 'A') + named([285, 75], 'B') + named([285, 215], 'B′', 0, 20) + line([285, 75], [285, 215], true), 'Прямая отражения и точки из условия');
  if (/окружност/.test(prompt)) return circleDrawing(prompt, id);
  if (/прямые/.test(prompt)) return result(line([60, 80], [170, 55]) + line([60, 150], [170, 125]) + line([240, 95], [340, 160]) + line([210, 145], [310, 210]) + arrow([175, 125], [220, 125]), 'Иллюстрация исходных прямых и их образов');
  if (/угла|угол/.test(prompt)) return result(path('M65 80L65 190H175') + path('M245 190L245 80L345 125') + text(105, 220, 'Исходный угол', 'middle', 12) + text(293, 220, 'Образ', 'middle', 12), 'Иллюстрация преобразования угла');
  return similar(prompt);
}

function specialQuadrilateral(prompt) {
  if (/Прямоугольная трапеция/.test(prompt)) {
    const match = prompt.match(/Основания (\d+) и (\d+)/);
    const a = Number(match?.[1] || 3), b = Number(match?.[2] || 12), h = 2 * a * b / (a + b), scale = Math.min(240 / Math.max(a, b), 150 / h);
    const A = [80, 205], B = [80, 205 - h * scale], C = [80 + a * scale, 205 - h * scale], D = [80 + b * scale, 205];
    return result(polygon([A, B, C, D]) + circle(80 + h * scale / 2, 205 - h * scale / 2, h * scale / 2) + text((B[0] + C[0]) / 2, B[1] - 14, String(a)) + text((A[0] + D[0]) / 2, 232, String(b)) + path('M80 191H94V205'), 'Прямоугольная трапеция, описанная около окружности');
  }
  const O = [200, 130];
  const cyclic = /вписан|описать вокруг|противоположные углы/.test(prompt);
  let vertices;
  if (cyclic) vertices = [145, 230, 313, 52].map(deg => [O[0] + 94 * Math.cos(deg * Math.PI / 180), O[1] + 94 * Math.sin(deg * Math.PI / 180)]);
  else {
    const angles = [20, 100, 195, 285].map(d => d * Math.PI / 180), r = 57;
    vertices = angles.map((a, i) => {
      let b = angles[(i + 1) % 4]; if (b < a) b += 2 * Math.PI;
      const t = (a + b) / 2, length = r / Math.cos((b - a) / 2);
      return [O[0] + length * Math.cos(t), O[1] + length * Math.sin(t)];
    });
  }
  let svg = polygon(vertices) + circle(...O, cyclic ? 94 : 57);
  vertices.forEach((p, i) => { svg += named(p, 'ABCD'[i], p[0] < 200 ? -13 : 13, p[1] < 130 ? -10 : 20); });
  for (let i = 0; i < 4; i++) {
    const name = 'ABCD'[i] + 'BCDA'[i], p = mid(vertices[i], vertices[(i + 1) % 4]);
    svg += valueLabel(p, name, prompt, p[0] < 200 ? -26 : 26, p[1] < 130 ? -12 : 18);
  }
  return result(svg, cyclic ? 'Четырёхугольник, вписанный в окружность' : 'Четырёхугольник, описанный около окружности');
}

function euler(prompt) {
  if (/равносторонн/.test(prompt) && !/неравносторонн/.test(prompt)) return triangleDrawing(prompt);
  const O = [90, 140], G = [165, 140], H = [315, 140];
  return result(line([45, 140], [355, 140]) + named(O, 'O', 0, -18) + named(G, 'G', 0, -18) + named(H, 'H', 0, -18) + text(90, 182, 'центр окружности', 'middle', 11) + text(176, 205, 'центроид', 'middle', 12) + text(309, 182, 'ортоцентр', 'middle', 12) + noteRow(prompt), 'Точки O, G, H на прямой Эйлера');
}

function menelaus(prompt) {
  const A = [100, 210], B = [190, 45], C = [280, 210], M = [130, 155], N = [235, 127.5], P = [340, 100];
  // Collinear transversal; intersection with AC is outside the triangle.
  const m = [145, 127.5], n = [257.5, 168.75], p = [370, 210];
  return result(polygon([A, B, C]) + line(C, [382, 210], true) + line([125, 120.16], [380, 213.67]) + named(A, 'A', -12, 19) + named(B, 'B', 0, -14) + named(C, 'C', -6, 19) + named(m, /\bF\b/.test(prompt) ? 'F' : 'M', -17, 0) + named(n, 'N', 13, -12) + named(p, 'P', 0, 21), 'Секущая пересекает две стороны и продолжение третьей');
}

function conic(prompt, id) {
  let svg = arrow([40, 140], [360, 140]) + arrow([200, 234], [200, 28]) + text(368, 145, 'x') + text(217, 32, 'y') + text(187, 158, 'O');
  if (id.endsWith('ellipse')) {
    const a = 128, b = 76, c = Math.sqrt(a * a - b * b), M = [200 + a * Math.cos(-1.13), 140 + b * Math.sin(-1.13)];
    svg += `<ellipse cx="200" cy="140" rx="${a}" ry="${b}"/>` + named([200 - c, 140], 'F₁', 0, 22) + named([200 + c, 140], 'F₂', 0, 22) + named(M, 'M', 0, -12) + line([200 - c, 140], M) + line([200 + c, 140], M);
    const distances = prompt.match(/расстояния до фокусов (\d+) и (\d+)/);
    if (distances) svg += text(158, 89, distances[1]) + text(294, 93, distances[2]);
    return result(svg + noteRow(prompt), 'Эллипс, фокусы и расстояния от точки M');
  }
  if (id.endsWith('hyperbola')) {
    const a = 55, b = 48, c = Math.hypot(a, b), M = [200 + a * Math.cosh(-.8), 140 + b * Math.sinh(-.8)];
    for (const sign of [-1, 1]) {
      const points = Array.from({ length: 41 }, (_, i) => { const t = -1.3 + i * 2.6 / 40; return [200 + sign * a * Math.cosh(t), 140 + b * Math.sinh(t)]; });
      svg += path(points.map((p, i) => `${i ? 'L' : 'M'}${p.join(' ')}`).join(''));
    }
    svg += named([200 - c, 140], 'F₁', 0, 23) + named([200 + c, 140], 'F₂', 0, 23) + named(M, 'M', 18, -8) + line([200 - c, 140], M) + line([200 + c, 140], M);
    const distances = prompt.match(/фокусов равны (\d+) и (\d+)/);
    if (distances) svg += text(177, 103, distances[1]) + text(314, 112, distances[2]);
    return result(svg + noteRow(prompt), 'Гипербола, фокусы и точка M');
  }
  const vertical = /y\s*=/.test(prompt);
  const points = Array.from({ length: 41 }, (_, i) => { const t = -100 + i * 5; return vertical ? [200 + t, 180 - t * t / 120] : [140 + t * t / 120, 130 + t]; });
  if (vertical) svg = arrow([40, 180], [360, 180]) + arrow([200, 235], [200, 28]) + path(points.map((p, i) => `${i ? 'L' : 'M'}${p.join(' ')}`).join('')) + line([55, 210], [345, 210], true) + named([200, 150], 'F', 15, 0) + text(295, 233, 'директриса', 'middle', 12) + text(368, 184, 'x') + text(216, 32, 'y');
  else svg = arrow([60, 130], [350, 130]) + arrow([140, 236], [140, 25]) + path(points.map((p, i) => `${i ? 'L' : 'M'}${p.join(' ')}`).join('')) + line([110, 35], [110, 232], true) + named([170, 130], 'F', 0, 21) + named([170, 70], 'M', 15, -8) + line([170, 70], [110, 70]) + line([170, 70], [170, 130]) + text(91, 250, 'директриса', 'middle', 12) + text(357, 145, 'x') + text(155, 28, 'y');
  const distance = prompt.match(/(?:директрисы|директрисе)\s*(?:на\s*)?(\d+)/)?.[1];
  if (distance) svg += text(140, 58, distance);
  return result(svg, 'Парабола, фокус и директриса; вспомогательная схема');
}

export function advancedQuestionDrawing(lesson, question, prompt = question?.prompt || '') {
  const id = lesson?.id || '';
  const grade9 = /^geometry-9-/.test(id);
  const extension11 = /^geometry-11-(circle-angles|power-of-point|special-quadrilaterals|triangle-medians|triangle-bisectors|triangle-area-radii|euler-line|menelaus|ceva|ellipse|hyperbola|parabola)$/.test(id);
  if (!grade9 && !extension11) return null;
  if (/ellipse|hyperbola|parabola$/.test(id)) return conic(prompt, id);
  if (/menelaus$/.test(id)) return menelaus(prompt);
  if (/ceva$/.test(id)) return triangleDrawing(prompt, 'ceva');
  if (/euler-line$/.test(id)) return euler(prompt);
  if (/triangle-medians$/.test(id)) return /параллелограмм/.test(prompt) ? quadrilateral(prompt) : triangleDrawing(prompt, 'median');
  if (/triangle-bisectors$/.test(id)) return triangleDrawing(prompt, 'bisector');
  if (/triangle-area-radii$/.test(id)) return triangleDrawing(prompt, 'area-radii');
  if (/special-quadrilaterals$/.test(id)) {
    if (/треугольник/.test(prompt)) return triangleDrawing(prompt);
    return specialQuadrilateral(prompt);
  }
  if (/circle-angles|power-of-point|chords-secants/.test(id)) return chords(prompt);
  if (/radians-arcs|sector-segment/.test(id)) return sector(prompt);
  if (/trig-semicircle|trig-identities/.test(id)) return semicircle(prompt);
  if (/triangle-sine-area|sine-rule|cosine-rule|solve-triangles/.test(id)) {
    if (/башни|дерева|Прибор/.test(prompt)) return observation(prompt);
    return /параллелограмм/.test(prompt) ? quadrilateral(prompt) : triangleDrawing(prompt, id === 'geometry-9-sine-rule' ? 'sine' : '');
  }
  if (/regular-polygons|polygon-formulas-construction/.test(id)) return polygonDrawing(prompt);
  if (/homothety|general-similarity|similar-polygons|similarity-constructions/.test(id)) return similar(prompt);
  if (/motions$|translation$|rotation$|figure-symmetry$|motion-problems$/.test(id)) return transformation(prompt, id);
  if (/line-equation|polar-slope/.test(id)) return lineGraph(prompt, id);
  if (/vector-coordinates|vector-endpoints|distance-midpoint|dot-coordinates/.test(id)) return coordinates(prompt, id);
  if (/circle-equation$/.test(id)) return coordinateCircle(prompt);
  if (/vector|dot-product/.test(id)) return vectors(prompt, id);
  return circleDrawing(prompt, id);
}
