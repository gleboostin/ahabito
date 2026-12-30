import test from 'node:test';
import assert from 'node:assert/strict';
import { lessons } from '../dist/content.js';
import { reviewQuestions } from '../dist/review-content.js';
import { generateQuestionVariant, variantCoverage } from '../dist/exercise-variants.js';
import { evaluateAnswer } from '../dist/answer-check.js';
import { lessonOrStub } from './helpers/lesson-stub.js';

const lesson = lessonOrStub;
const variant = (id, seed = 1, extra = {}) => { const l = lesson(id); return generateQuestionVariant(l, l.questions[0], seed, { difficulty: 'hard', ...extra }); };
const numbers = text => [...text.matchAll(/\d+(?:[.,]\d+)?/g)].map(match => Number(match[0].replace(',', '.')));

test('every pack lesson has deterministic valid questions without mutating authored material', () => {
  assert.ok(lessons.length >= 12);
  for (const item of lessons) {
    const before = JSON.stringify(item);
    for (const seed of [0, 7, 'learner-A']) {
      const a = generateQuestionVariant(item, item.questions[0], seed, { difficulty: 'hard', index: 2 });
      const b = generateQuestionVariant(item, item.questions[0], seed, { difficulty: 'hard', index: 2 });
      assert.deepEqual(a, b, item.id);
      assert.ok(a.prompt && a.explanation, item.id);
      assert.equal(new Set(a.options).size, a.options.length, item.id);
      assert.ok(Number.isInteger(a.answer) && a.answer >= 0 && a.answer < a.options.length, item.id);
      if (a.inputMode === 'text') assert.equal(evaluateAnswer(a, a.expectedAnswer).correct, true, item.id);
    }
    assert.equal(JSON.stringify(item), before, item.id);
  }
});

test('every pack lesson family generates at least 20 distinct conditions across 256 seeds; conceptual fallback stays honest', () => {
  const parameterized = lessons.filter(item => variantCoverage(item).kind === 'parameterized');
  assert.equal(parameterized.length, lessons.length, 'every lesson in the pack has a generator family');
  for (const item of parameterized) {
    const conditions = new Set();
    for (let seed = 0; seed < 256; seed++) {
      const q = generateQuestionVariant(item, item.questions[seed % item.questions.length], seed, { difficulty: seed % 2 ? 'hard' : 'easy', index: seed % 4 });
      conditions.add(q.prompt);
      assert.equal(q.variant.kind, 'parameterized', item.id);
      assert.ok(typeof q.answerSpec.value === 'number' ? Number.isFinite(q.answerSpec.value) : q.answerSpec.kind === 'short-answer', item.id);
      assert.equal(q.source.generated, true, item.id);
      assert.equal(q.source.exercise, undefined, item.id);
      assert.equal(q.source.page, undefined, item.id);
      if (q.inputMode === 'text') assert.equal(evaluateAnswer(q, q.options[q.answer]).correct, true, item.id);
    }
    assert.ok(conditions.size >= 20, `${item.id}: ${conditions.size} distinct conditions`);
  }
  for (const item of lessons.filter(item => variantCoverage(item).kind === 'authored')) {
    const q = generateQuestionVariant(item, item.questions[0], 13);
    const bank = [...item.questions, ...(reviewQuestions[item.id] || [])];
    assert.ok(bank.some(authored => authored.prompt === q.prompt), item.id);
    assert.equal(q.variant.kind, 'authored');
    assert.notEqual(q.source?.generated, true);
  }
});

test('authored preservation retains subskills, converts simple math, and retries use a different authored prompt', () => {
  const item = lesson('geometry-8-trapezoid');
  const original = item.questions[2];
  const first = generateQuestionVariant(item, original, 4, { difficulty: 'hard', preserveAuthored: true });
  const retry = generateQuestionVariant(item, original, 100, { difficulty: 'hard', preserveAuthored: true, retryAttempt: 1 });
  assert.equal(first.prompt, original.prompt);
  assert.equal(first.inputMode, 'text');
  assert.equal(evaluateAnswer(first, original.options[original.answer]).correct, true);
  assert.notEqual(retry.prompt, first.prompt);
  const polynomial = generateQuestionVariant(item, { prompt: 'Раскрой скобки.', options: ['3x²', '6x²', 'x'], answer: 0, explanation: '3x²' }, 4, { difficulty: 'hard', preserveAuthored: true });
  assert.equal(polynomial.inputMode, 'text');
  assert.equal(evaluateAnswer(polynomial, 'x*x*3').correct, true);
  const roots = generateQuestionVariant(item, { prompt: 'Найди корни уравнения.', options: ['−2 и 2', '0'], answer: 0 }, 5, { difficulty: 'hard', preserveAuthored: true });
  assert.equal(evaluateAnswer(roots, '2; -2').correct, true);
  const proof = generateQuestionVariant(item, { prompt: 'Почему прямые параллельны?', options: ['По равенству накрест лежащих углов', 'По рисунку'], answer: 0 }, 5, { difficulty: 'hard', preserveAuthored: true });
  assert.equal(proof.inputMode, 'written');
  assert.equal(proof.answerSpec.kind, 'self-check');
  assert.equal(proof.expectedAnswer, undefined);
});

test('text answers accept mobile arithmetic and declared units; incorrect values remain wrong', () => {
  for (const id of ['geometry-8-trapezoid', 'algebra-8-root-transformations', 'geometry-11-pyramid-volume', 'algebra-10-fractional-powers']) {
    const q = variant(id, 79);
    const value = q.answerSpec.value;
    assert.equal(evaluateAnswer(q, `(${value}*2)/2`).correct, true, id);
    assert.equal(evaluateAnswer(q, String(value + 1)).correct, false, id);
    if (q.answerSpec.unit) assert.equal(evaluateAnswer(q, `${value} ${q.answerSpec.unit}`).correct, true, id);
  }
});

test('numeric families agree with independently computed formulae across changing seeds', () => {
  for (let seed = 0; seed < 64; seed++) {
    let q = variant('geometry-8-trapezoid', seed); let [midline, first] = numbers(q.prompt);
    assert.equal(q.answerSpec.value, 2 * midline - first);
    q = variant('geometry-8-trapezoid', seed, { difficulty: 'easy' }); let [angle] = numbers(q.prompt);
    assert.equal(q.answerSpec.value, 180 - angle); assert.ok(q.answerSpec.value > 0 && q.answerSpec.value < 180);
    q = variant('geometry-8-triangle-area', seed); let [base, height] = numbers(q.prompt);
    assert.equal(q.answerSpec.value, base * height / 2);
    q = variant('geometry-8-three-sides-area', seed); let [a, b, c] = numbers(q.prompt); let p = (a + b + c) / 2;
    assert.equal(q.answerSpec.value, Math.sqrt(p * (p - a) * (p - b) * (p - c)));
    q = variant('geometry-10-cube', seed); [a, b, c] = numbers(q.prompt);
    assert.equal(q.answerSpec.value, Math.sqrt(a * a + b * b + c * c));
    q = variant('geometry-11-pyramid-volume', seed); [base, height] = numbers(q.prompt);
    assert.equal(q.answerSpec.value, base * height / 3);
    q = variant('geometry-11-sphere-plane', seed); let [radius, distance] = numbers(q.prompt);
    assert.equal(q.answerSpec.value, Math.sqrt(radius ** 2 - distance ** 2));
    q = variant('algebra-8-quadratic-formula', seed); let [sum, product] = numbers(q.prompt);
    assert.equal(q.answerSpec.value ** 2 - sum * q.answerSpec.value + product, 0);
    q = variant('algebra-8-root-transformations', seed); let [radicand, coefficient, d] = numbers(q.prompt);
    assert.equal(q.answerSpec.value, Math.sqrt(radicand / d) + coefficient);
    q = variant('algebra-10-fractional-powers', seed); let [powerBase, numerator, denominator] = numbers(q.prompt);
    assert.ok(Math.abs(q.answerSpec.value - powerBase ** (numerator / denominator)) < 1e-7);
    q = variant('algebra-11-probability-product', seed); [a, b] = numbers(q.prompt);
    assert.ok(a >= 0 && a <= 1 && b >= 0 && b <= 1); assert.ok(Math.abs(q.answerSpec.value - a * b) < 1e-12);
  }
});

test('earlier chapters and closely related concepts use their own prerequisites', () => {
  assert.match(variant('geometry-7-equal-figures').prompt, /середина отрезка/);
  assert.doesNotMatch(variant('geometry-7-equal-figures').prompt, /медиан/);
  assert.doesNotMatch(variant('geometry-7-distance-to-line').explanation, /Пифагор|²|√/);
  assert.match(variant('geometry-8-central-symmetry').explanation, /обе координаты/);
  assert.doesNotMatch(variant('geometry-8-triangle-area').explanation, /sin/);
  assert.match(variant('geometry-9-vector-coordinates').prompt, /\(i,j\)/);
  assert.doesNotMatch(variant('geometry-10-vectors').prompt, /координат/);
  assert.match(variant('algebra-10-tan-graph').prompt, /tg/);
  assert.match(variant('algebra-10-cos-graph').prompt, /cos/);
  assert.match(variant('algebra-9-induction').prompt, /индукци/);
  assert.match(variant('algebra-10-exponential-systems').prompt, /систему/);
  assert.match(variant('geometry-11-euler-line').prompt, /Эйлера/);
});

test('all authored hard tasks require text or honest written self-check; canonical short answers remain accepted', () => {
  let written=0;
  for(const item of lessons) for(const original of [...item.questions,...(reviewQuestions[item.id]||[])]) {
    const q=generateQuestionVariant(item,original,7,{difficulty:'hard',preserveAuthored:true});
    assert.ok(['text','written'].includes(q.inputMode), item.id+': '+q.prompt);
    if(q.inputMode==='written') {
      written++;
      assert.equal(q.answerSpec.kind,'self-check');
      assert.equal(q.expectedAnswer,undefined);
      assert.ok(q.solutionExample && q.inputHint.includes('проверяешь ты'));
    } else assert.equal(evaluateAnswer(q,original.options[original.answer]).correct,true,item.id+': '+original.prompt);
  }
  assert.ok(written>0, 'Open reasoning is not silently graded by exact phrase matching');
});

test('cube classification has all66 actual edge pairs and the known18 parallel,24 meeting,24 skew incidences', () => {
  const pairs=new Map();
  for(let seed=0;seed<3000;seed++) {
    const q=variant('geometry-10-skew-lines',seed); const {first,second,relation}=q.variant.facts;
    pairs.set([first,second].sort().join('|'),relation);
    assert.equal(q.expectedAnswer,relation);
    assert.equal(evaluateAnswer(q,relation.toLowerCase()).correct,true);
  }
  assert.equal(pairs.size,66);
  const relations=[...pairs.values()];
  assert.equal(relations.filter(x=>x==='Параллельны').length,18);
  assert.equal(relations.filter(x=>x==='Пересекаются').length,24);
  assert.equal(relations.filter(x=>x==='Скрещиваются').length,24);
});

test('cube edge-face family distinguishes lying in a plane from strict parallelism and perpendicularity', () => {
  for(const id of ['geometry-10-line-plane-parallel','geometry-10-perpendicular-plane']) {
    const pairs=new Map();
    for(let seed=0;seed<3000;seed++) {
      const q=variant(id,seed); const facts=q.variant.facts;
      pairs.set(facts.edge+'|'+facts.face,facts.relation);
      assert.equal(q.expectedAnswer,(id.endsWith('parallel')?facts.relation==='parallel':facts.relation==='perpendicular')?'Да':'Нет');
    }
    assert.equal(pairs.size,72);
    for(const relation of ['parallel','contained','perpendicular']) assert.equal([...pairs.values()].filter(x=>x===relation).length,24);
  }
});

test('new application families maintain construction, space, and logic conditions', () => {
  for(let seed=0;seed<128;seed++) {
    let q=variant('geometry-7-triangle-constructions',seed);let [a,b]=numbers(q.prompt);const side=q.answerSpec.value;
    assert.ok(side>Math.abs(a-b)&&side<a+b);assert.ok(side+1>=a+b);
    q=variant('geometry-10-polyhedral-angles',seed);[a,b]=numbers(q.prompt);const angle=q.answerSpec.value;
    assert.ok(angle<a+b && angle>Math.abs(a-b));assert.ok(a+b+angle<360);
    q=variant('geometry-10-geometric-body',seed);const {radius,distance}=q.variant.facts;
    assert.equal(q.expectedAnswer,distance<radius?'Внутренняя':distance===radius?'Граничная':'Внешняя');
    q=variant('algebra-11-logic',seed);[a,b]=numbers(q.prompt);const counterexample=q.answerSpec.value;
    assert.equal(counterexample%a,0);assert.notEqual(counterexample%b,0);assert.equal(counterexample,a);
    q=variant('geometry-7-parallel-axiom',seed);[a]=numbers(q.prompt);assert.equal(q.answerSpec.value,a-1);
  }
});

test('written analysis shows one proposed answer, never an option list, and explicitly distinguishes correct and incorrect proposals', () => {
  const item=lesson('algebra-8-real-numbers');
  const original={prompt:'Какое число иррационально?',options:['√3','14/7','0,5','−8'],answer:0,explanation:'√3 не представляется отношением целых чисел.'};
  const proposals=new Set(),verdicts=new Set();
  for(let seed=0;seed<64;seed++) {
    const q=generateQuestionVariant(item,original,seed,{difficulty:'hard',preserveAuthored:true});
    assert.equal(q.inputMode,'written');assert.equal(q.answerSpec.kind,'self-check');
    assert.match(q.prompt,/Ученик ответил/);assert.match(q.prompt,/Проверь его ответ/);
    assert.doesNotMatch(q.prompt,/Рассмотри записи|Разбери утверждения|1\)|2\)|3\)|4\)/);
    const proposal=q.writtenProposal;
    assert.equal(proposal.text,original.options[proposal.index]);
    assert.equal(proposal.correct,proposal.index===original.answer);
    assert.match(q.explanation,proposal.correct?/Предложенный ответ верен\./:/Предложенный ответ неверен\./);
    for(const option of original.options) if(option!==proposal.text)assert.ok(!q.prompt.includes(option),q.prompt);
    proposals.add(proposal.text);verdicts.add(proposal.correct);
  }
  assert.equal(proposals.size,4);assert.equal(verdicts.size,2);
});

test('parallel planes, three perpendiculars, and conic surfaces practice the named theorem rather than a neighbouring topic', () => {
  for(let seed=0;seed<128;seed++) {
    let q=variant('geometry-10-parallel-planes',seed);
    assert.doesNotMatch(q.prompt,/пирамид|площад/);assert.match(q.explanation,/AB=CD/);
    let [coefficient,offset,distance]=numbers(q.prompt);
    assert.equal(coefficient*q.answerSpec.value+offset,distance);
    q=variant('geometry-10-three-perpendiculars',seed);let [height,projection]=numbers(q.prompt);
    assert.equal(q.answerSpec.value,Math.hypot(height,projection));assert.match(q.explanation,/трёх перпендикулярах/);
    q=variant('geometry-11-conic-sections',seed);const {theta,phi}=q.variant.facts;
    assert.match(q.prompt,/не проходит через вершину/);
    assert.equal(q.expectedAnswer,phi>theta?'Эллипс':phi===theta?'Парабола':'Гипербола');
    assert.doesNotMatch(q.prompt,/площад/);
    q=variant('geometry-11-conic-sections',seed,{difficulty:'easy'});let[radius,d]=numbers(q.prompt);
    assert.equal(q.answerSpec.value,d<radius?2:d===radius?1:0);
  }
});
