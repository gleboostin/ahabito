import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lessons } from '../dist/content.js';
import { reviewQuestions } from '../dist/review-content.js';
import { getRecapQuestions } from '../dist/recap-content.js';

const lessonById = id => lessons.find(lesson => lesson.id === id);
const textAt = (lesson, field) => field.split('.').reduce((value, key) => value?.[key], lesson);
const normaliseSpace = text => text.replace(/\s+/gu, ' ').trim();
const correctText = question => question.options[question.answer];

// A content contract for every lesson of the active pack, including
// authored distractors and provenance.
test('every pack lesson provides one objective rule check and one exercise', () => {
  assert.ok(lessons.length >= 12);
  const ids = new Set();
  for (const lesson of lessons) {
    for (const round of [0, 1, 2, 3, 4, 5, 6, 11]) {
      const questions = getRecapQuestions(lesson, round);
      assert.deepEqual(questions.map(question => question.kind), ['theory', 'practice'], lesson.id);
      for (const question of questions) {
        assert.equal(typeof question.id, 'string');
        assert.ok(question.id.includes(lesson.id), lesson.id);
        assert.ok(!ids.has(question.id), question.id);
        ids.add(question.id);
        assert.ok(question.prompt.trim().length > 0, question.id);
        assert.ok(question.explanation.trim().length > 0, question.id);
        assert.ok(question.hint?.trim(), question.id);
        assert.ok(question.options.length >= 2 && question.options.length <= 4, question.id);
        assert.ok(question.options.every(option => typeof option === 'string' && option.trim()), question.id);
        assert.equal(new Set(question.options).size, question.options.length, question.id);
        assert.ok(Number.isInteger(question.answer) && question.answer >= 0 && question.answer < question.options.length, question.id);
        assert.doesNotMatch(question.prompt, /undefined|\[object Object\]/u, question.id);
      }
      const rule = questions[0];
      assert.equal((rule.prompt.match(/___/gu) || []).length, 1, rule.id);
      assert.doesNotMatch(rule.prompt, /[А-Яа-яЁё]___|___[А-Яа-яЁё]/u, `A word was split: ${rule.id}`);
      assert.doesNotMatch(rule.options.join(' '), /уверен|кажется|самооценк/iu, rule.id);
      assert.ok(rule.prompt.length <= 650, `A recap rule must remain short: ${rule.id}`);
    }
  }
});

test('every rule reconstructs a real statement from its own lesson theory', () => {
  for (const lesson of lessons) {
    const rule = getRecapQuestions(lesson)[0];
    assert.equal(rule.source.lessonId, lesson.id);
    assert.match(rule.source.field, /^theory\.(body|sections\.\d+\.body)$/u);
    const source = textAt(lesson, rule.source.field);
    assert.equal(typeof source, 'string', lesson.id);
    assert.ok(normaliseSpace(source).includes(normaliseSpace(rule.source.excerpt)), lesson.id);
    assert.equal(correctText(rule), rule.source.answerText, lesson.id);
    const filled = rule.prompt.split('\n').slice(1).join('\n').replace('___', correctText(rule));
    assert.equal(filled, rule.source.excerpt, lesson.id);
    assert.equal(rule.explanation, rule.source.excerpt, lesson.id);
  }
});

test('the first easy application comes from the separate review bank', () => {
  for (const lesson of lessons) {
    const practice = getRecapQuestions(lesson)[1];
    const firstReview = reviewQuestions[lesson.id][0];
    assert.equal(practice.prompt, firstReview.prompt, lesson.id);
    assert.equal(correctText(practice), correctText(firstReview), lesson.id);
    assert.equal(practice.explanation, firstReview.explanation, lesson.id);
    assert.equal(practice.hint, firstReview.hint, lesson.id);
  }
});

test('retries change both answer positions and exercises while preserving mathematical answers', () => {
  for (const lesson of lessons) {
    const bank = [...reviewQuestions[lesson.id], ...lesson.questions];
    const uniquePrompts = new Set(bank.map(question => question.prompt));
    const observedPrompts = new Set();
    const observedRulePositions = new Set();
    for (let round = 0; round < uniquePrompts.size; round += 1) {
      const [rule, practice] = getRecapQuestions(lesson, round);
      observedPrompts.add(practice.prompt);
      observedRulePositions.add(rule.answer);
      const original = bank.find(question => question.prompt === practice.prompt);
      assert.ok(original, `${lesson.id}: unknown exercise`);
      assert.equal(correctText(practice), correctText(original), lesson.id);
      assert.equal(practice.explanation, original.explanation, lesson.id);
      assert.equal(correctText(rule), rule.source.answerText, lesson.id);
      assert.deepEqual(getRecapQuestions(lesson, round), [rule, practice], `${lesson.id}: unstable reload`);
    }
    assert.equal(observedPrompts.size, uniquePrompts.size, `${lesson.id}: repeated exercise before bank exhausted`);
    assert.ok(observedRulePositions.size >= 2, `${lesson.id}: fixed correct position`);
    assert.notEqual(getRecapQuestions(lesson, 0)[1].prompt, getRecapQuestions(lesson, 1)[1].prompt, lesson.id);
  }
});

test('question consumers cannot reorder the shared content banks', () => {
  const lesson = lessonById('algebra-8-root-transformations');
  const original = JSON.stringify({ lesson, review: reviewQuestions[lesson.id] });
  const first = getRecapQuestions(lesson);
  first[0].options.reverse();
  first[1].options.fill('changed');
  assert.equal(JSON.stringify({ lesson, review: reviewQuestions[lesson.id] }), original);
  assert.ok(!getRecapQuestions(lesson)[1].options.includes('changed'));
});

test('invalid rounds are deterministic and unauthored or stale rules fail explicitly', () => {
  const lesson = lessonById('algebra-8-square-roots');
  for (const round of [-1, 1.5, NaN, Infinity, '1', null]) {
    assert.deepEqual(getRecapQuestions(lesson, round), getRecapQuestions(lesson, 0));
  }
  for (const question of getRecapQuestions(lesson, Number.MAX_SAFE_INTEGER)) {
    assert.ok(Number.isInteger(question.answer) && question.answer >= 0 && question.answer < question.options.length);
  }
  assert.throws(() => getRecapQuestions(null), TypeError);
  assert.throws(() => getRecapQuestions({ ...lesson, id: 'future-lesson' }), /not authored/u);
  assert.throws(() => getRecapQuestions({ ...lesson, theory: { body: 'Теория изменена.' } }), /needs review/u);
});
