import test from 'node:test';
import assert from 'node:assert/strict';
import { lessons } from '../dist/content.js';
import { buildAlgebraPractice, supportedAlgebraPracticeIds } from '../dist/practice-algebra.js';
import { lessonOrStub } from './helpers/lesson-stub.js';

const lessonById = new Map(lessons.map(lesson => [lesson.id, lesson]));
const numbers = text => [...text.matchAll(/\d+/g)].map(match => Number(match[0]));
function build(id, slot, { a = 3, b = 4, x = 5, pickIndex = 0 } = {}) {
  return buildAlgebraPractice({ lesson: lessonById.has(id) || !supportedAlgebraPracticeIds.includes(id) ? lessonById.get(id) || { id } : lessonOrStub(id), a, b, x,
    hard: slot >= 4, index: slot % 4, recipeIndex: slot % 4,
    pick: values => values[pickIndex % values.length], int: min => min });
}

test('each supported algebra topic has eight distinct mathematical forms and valid changing conditions', () => {
  assert.ok(supportedAlgebraPracticeIds.length >= 30);
  assert.equal(new Set(supportedAlgebraPracticeIds).size, supportedAlgebraPracticeIds.length);
  for (const id of supportedAlgebraPracticeIds) {
    const questions = Array.from({ length: 8 }, (_, slot) => build(id, slot));
    assert.equal(new Set(questions.map(q => q.format)).size, 8, id);
    assert.equal(new Set(questions.map(q => q.prompt)).size, 8, id);
    for (let index = 0; index < 40; index++) for (let slot = 0; slot < 8; slot++) {
      const q = build(id, slot, { a: 2 + index % 8, b: 2 + (index * 3) % 8, x: 2 + index % 11, pickIndex: index });
      assert.ok(q.prompt && q.label && q.explanation && q.hint && q.steps.length, `${id}/${slot}`);
      assert.ok(Number.isFinite(q.value), `${id}/${q.format}`);
      assert.doesNotMatch(q.prompt, /undefined|NaN|Infinity/, id);
      assert.deepEqual(q, build(id, slot, { a: 2 + index % 8, b: 2 + (index * 3) % 8, x: 2 + index % 11, pickIndex: index }));
    }
  }
  assert.equal(build('unknown-topic', 0), null);
});

test('every linear-equation form agrees with numbers read from the displayed condition', () => {
  for (let index = 0; index < 64; index++) {
    const params = { a: 2 + index % 8, b: 2 + (index * 3) % 8, x: 2 + index % 11 };
    for (let slot = 0; slot < 8; slot++) {
      const q = build('algebra-7-linear-equations', slot, params);
      const n = numbers(q.prompt), value = q.value;
      switch (slot) {
        case 0: assert.equal(n[0] * value + n[1], n[2]); break;
        case 1: assert.equal(n[1] * n[0] + value, n[2]); break;
        case 2: assert.equal(value, n[1] * n[0] + n[2] - n[3]); break;
        case 3: assert.equal(value, n[2] + n[1]); break;
        case 4: assert.equal(n[0] * (value + n[1]), n[2]); break;
        case 5: assert.equal((value - n[0]) / n[1], n[2]); break;
        case 6: assert.equal(n[0] * value + n[1], n[2]); break;
        case 7: assert.equal(n[0] * value + n[1], value + n[2]); assert.ok(value < 0); break;
      }
    }
  }
});

test('square roots and radical transformations preserve nonnegative roots and coefficient arithmetic', () => {
  for (let index = 0; index < 32; index++) {
    const params = { a: 2 + index % 8, b: 2 + (index * 3) % 8, x: 2 + index % 11, pickIndex: index };
    for (let slot = 0; slot < 8; slot++) {
      const q = build('algebra-8-square-roots', slot, params), n = numbers(q.prompt);
      const expected = [
        () => Math.sqrt(n[0]), () => n[0] ** 2, () => Math.sqrt(n[0]), () => Math.sqrt(n[0]),
        () => Math.sqrt(n[0]) + Math.sqrt(n[1]) - n[2], () => Math.sqrt(n[0]),
        () => (n[1] - n[0]) ** 2, () => Math.sqrt(n[0]) - Math.sqrt(n[1]),
      ][slot]();
      assert.equal(q.value, expected, q.prompt);
      const r = build('algebra-8-root-transformations', slot, params), m = numbers(r.prompt);
      const radicalExpected = [
        () => Math.sqrt(m[0] / m[1]), () => m[0] + m[2], () => m[0] ** 2 * m[1], () => m[3] - m[1],
        () => Math.sqrt(m[0] / m[2]) + m[1], () => Math.sqrt(m[0] / m[2]) - Math.sqrt(m[1] / m[2]),
        () => m[0] * (Math.sqrt(m[1] / m[3]) + m[2]), () => m[0] ** 2 * m[2],
      ][slot]();
      assert.equal(r.value, radicalExpected, r.prompt);
    }
  }
});

test('quadratic variants satisfy their displayed equations, factoring identities and length constraints', () => {
  for (let i = 0; i < 40; i++) {
    const params = { a: 2 + i % 8, b: 2 + (i * 3) % 8, x: 2 + i % 11 };
    for (let slot = 0; slot < 8; slot++) {
      const q = build('algebra-8-quadratic-formula', slot, params), n = numbers(q.prompt), v = q.value;
      switch (slot) {
        case 0: assert.equal(v * v - n[0] * v + n[1], 0); assert.ok(v > n[0] / 2); break;
        case 1: assert.equal(v, n[0] ** 2 - 4 * n[1]); break;
        case 2: assert.equal(v, n[2] ** 2 - n[0] * n[2] + n[1]); break;
        case 3: assert.equal(n[2] + v, n[0]); assert.equal(n[2] * v, n[1]); break;
        case 4: assert.equal(n[0] * v * v - n[1] * v + n[2], 0); assert.ok(v < n[1] / (2 * n[0])); break;
        case 5: assert.equal(v * v + n[0] * v - n[1], 0); assert.ok(v < 0); break;
        case 6: assert.equal(v * (v + n[1]), n[0]); assert.ok(v > 0); break;
        case 7: assert.equal(n[0] ** 2 - n[1] * n[0] + v, 0); break;
      }
    }
  }
});

test('progressions use a term index for n−1 transitions and elapsed steps for n transitions', () => {
  for (let i = 0; i < 32; i++) {
    const params = { a: 2 + i % 8, b: 2 + i % 7, x: 2 + i % 11, pickIndex: i };
    for (let slot = 0; slot < 8; slot++) {
      const q = build('algebra-9-arithmetic-progression', slot, params), n = numbers(q.prompt);
      // a₁/a₂ are Unicode subscripts, so the numeric parser reads only the data.
      const expected = [
        () => n[2] + (n[1] - n[0]), () => n[1] - n[0], () => n[0] + (n[2] - 1) * n[1],
        () => (n[0] + n[1]) / 2, () => n[2] - (n[1] - 1) * n[0],
        () => (n[2] - n[0]) / n[1] + 1, () => n[0] - (n[2] - 1) * n[1],
        () => (n[2] - n[0]) / (n[1] - 2),
      ][slot]();
      assert.equal(q.value, expected, q.prompt);
      const r = build('algebra-9-geometric-progression', slot, params), m = numbers(r.prompt);
      const geometricExpected = [
        () => m[2] * m[1] / m[0], () => m[1] / m[0], () => m[0] * m[1] ** (m[2] - 1),
        () => Math.sqrt(m[0] * m[1]), () => m[2] / m[0] ** (m[1] - 1),
        () => -m[0] * m[1] ** 3, () => m[0] * m[2] ** m[1],
        () => m[1] ** (m[2] - m[3]),
      ][slot]();
      assert.equal(r.value, geometricExpected, r.prompt);
    }
  }
});

test('early topics do not rely on later notation or impossible contextual data', () => {
  for (let slot = 0; slot < 8; slot++) {
    const q = build('algebra-7-variables', slot);
    assert.doesNotMatch(q.prompt, /f\(|[xy] = .*c|Найди c|При каком x/);
    const power = build('algebra-7-power-product-quotient', slot, { a: 9, b: 2, x: 2 });
    assert.ok(power.value > 0, power.prompt);
    const introRoot = build('algebra-8-square-roots', slot);
    assert.doesNotMatch(introRoot.prompt, /k√|Внеси|Вынеси/);
  }
  const mistake = build('algebra-7-power-product-quotient', 3, { a: 2, b: 2, x: 2 });
  const n = numbers(mistake.prompt);
  assert.notEqual(n[2], mistake.value, 'the proposed incorrect exponent must really be wrong');
  const purchase = build('algebra-7-numerical-expressions', 6, { a: 2, b: 2, x: 12 });
  const [boxes, perBox, taken, added] = numbers(purchase.prompt);
  assert.ok(taken <= boxes * perBox);
  assert.equal(purchase.value, boxes * perBox - taken + added);
});

test('fraction tasks preserve denominators and vary results without more than one whole job', () => {
  for (let i = 0; i < 40; i++) {
    const params = { a: 2 + i % 8, b: 2 + (i * 3) % 8, x: 2 + i % 11 };
    const values = [];
    for (let slot = 0; slot < 8; slot++) {
      const q = build('algebra-8-same-denominator', slot, params), n = numbers(q.prompt);
      const expected = [
        () => n[0] / n[1] + n[2] / n[3],
        () => n[0] / n[1] - n[2] / n[3],
        () => n[1] - n[0],
        () => n[0] / n[1] + n[2] / n[3],
        () => n[0] / n[1] + n[2] / n[3] - n[4] / n[5],
        () => n[1] / n[2] + n[3] / n[4], // The initial 0 comes from t ≠ 0.
        () => n[0] / n[1] + n[2] / n[3],
        () => n[0] - n[1] * n[3],
      ][slot]();
      assert.ok(Math.abs(q.value - expected) < 1e-12, q.prompt);
      if (slot === 6) assert.ok(q.value > 0 && q.value < 1, q.prompt);
      values.push(q.value);
    }
    assert.ok(new Set(values).size >= 3, 'the lesson is not a succession of answers equal to 1');
  }
});
