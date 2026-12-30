import test from 'node:test';
import assert from 'node:assert/strict';
import { lessons } from '../dist/content.js';
import { reviewQuestions } from '../dist/review-content.js';
import { buildRecallPractice } from '../dist/practice-recall.js';

test('new recall checks retain authored answers or explicitly reviewed theory passages', () => {
  let covered = 0;
  for (const lesson of lessons) {
    const before = JSON.stringify(lesson);
    for (const seed of [0, 1, 12345]) {
      const questions = buildRecallPractice(lesson, seed);
      assert.deepEqual(questions, buildRecallPractice(lesson, seed), lesson.id);
      if (!questions) continue;
      if (seed === 0) covered++;
      assert.equal(questions.length, 3, lesson.id);
      assert.equal(new Set(questions.map(question => question.prompt)).size, 3, lesson.id);
      for (const question of questions) {
        assert.equal(question.kind, 'theory');
        assert.equal(question.inputMode, 'choice');
        assert.equal(new Set(question.options).size, question.options.length);
        assert.ok(question.answer >= 0 && question.answer < question.options.length);
        if (question.recallFocus === 'authored-concept') {
          const bank = question.source.authoredBank === 'base' ? lesson.questions : reviewQuestions[lesson.id];
          const original = bank[question.source.authoredIndex];
          assert.equal(question.prompt, original.prompt);
          assert.equal(question.options[question.answer], original.options[original.answer]);
          assert.equal(question.explanation, original.explanation);
        } else if (question.recallFocus === 'reviewed-concept') {
          const passage = question.source.field.split('.').reduce((value, key) => value?.[key], lesson);
          assert.ok(passage.includes(question.source.excerpt), lesson.id);
        }
      }
    }
    assert.equal(JSON.stringify(lesson), before, 'source content stays unchanged');
  }
  assert.ok(covered >= Math.ceil(lessons.length / 4), `authored concept coverage: ${covered} of ${lessons.length}`);
});

test('linear equation recall checks different rules, with alternatives on a fresh session', () => {
  const lesson = lessons.find(item => item.id === 'algebra-7-linear-equations');
  const concepts = new Set();
  for (let seed = 0; seed < 32; seed++) {
    const questions = buildRecallPractice(lesson, seed);
    assert.equal(questions.length, 3);
    assert.equal(questions.filter(question => question.recallFocus === 'reviewed-concept').length, 2);
    questions.slice(1).forEach(question => concepts.add(question.prompt));
  }
  assert.equal(concepts.size, 3);
});

test('square root checks preserve sign conditions and forbid generalizing root addition', () => {
  const lesson = lessons.find(item => item.id === 'algebra-8-square-roots');
  const questions = buildRecallPractice(lesson, 9);
  const modulus = questions.find(question => question.prompt.includes('√(b²)'));
  assert.equal(modulus.options[modulus.answer], '|b|');
  const sum = questions.find(question => question.prompt.includes('√a + √b'));
  assert.equal(sum.options[sum.answer], 'Нет, такого общего правила нет');
});

test('missing or edited theory fails back to the established recall bank', () => {
  assert.equal(buildRecallPractice(null), null);
  const lesson = structuredClone(lessons.find(item => item.id === 'algebra-7-linear-equations'));
  lesson.theory.sections = [];
  assert.equal(buildRecallPractice(lesson), null);
});
