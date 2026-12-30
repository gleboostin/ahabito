import test from 'node:test';
import assert from 'node:assert/strict';
import { lessons } from '../dist/content.js';
import { skills, ADAPTIVE_MAX_QUESTIONS, createAdaptiveDraft, getAdaptiveState, answerAdaptive,
  evaluateAdaptive, sanitizeAdaptiveDraft, restoreAdaptiveResult, skillForLesson } from '../dist/adaptive.js';

const epoch = 1_700_000_000_000;
const current = draft => getAdaptiveState(draft).question;
const pass = draft => answerAdaptive(draft, current(draft).answer);
const fail = draft => answerAdaptive(draft, (current(draft).answer + 1) % current(draft).options.length);
function finish(draft, choose = pass) {
  const limit = getAdaptiveState(draft).maxQuestions;
  for (let i = 0; i < limit + 1; i++) {
    if (getAdaptiveState(draft).complete) return draft;
    draft = choose(draft);
  }
  assert.fail('Diagnostic did not stop at its question budget');
}

test('each skill has three separate diagnostic items with unique, valid answer keys', () => {
  const ids = new Set();
  const prompts = new Set();
  const lessonPrompts = new Set(lessons.flatMap(lesson => lesson.questions.map(question => question.prompt)));
  for (const item of skills) {
    assert.equal(item.questions.length, 3, item.id);
    for (const question of item.questions) {
      assert.ok(!ids.has(question.id)); ids.add(question.id);
      assert.ok(!prompts.has(question.prompt)); prompts.add(question.prompt);
      assert.ok(!lessonPrompts.has(question.prompt), `Diagnostic must not reuse a lesson prompt: ${question.id}`);
      assert.equal(new Set(question.options).size, question.options.length);
      assert.ok(question.options.length >= 3);
      assert.ok(Number.isInteger(question.answer) && question.answer >= 0 && question.answer < question.options.length);
      assert.ok(typeof question.explanation === 'string' && question.explanation.trim());
    }
  }
  // Independent mathematical checks of the cross-grade radical items.
  const roots = skills.find(item => item.id === 'radical-sums').questions;
  assert.equal(roots[0].options[roots[0].answer], '8√7');
  assert.equal(roots[1].options[roots[1].answer], '3√3');
  assert.equal(roots[2].options[roots[2].answer], '11√2');
  assert.ok(Math.abs(Math.sqrt(75) - Math.sqrt(12) - 3 * Math.sqrt(3)) < 1e-12);
  assert.ok(Math.abs(2 * Math.sqrt(18) + Math.sqrt(50) - 11 * Math.sqrt(2)) < 1e-12);
});

test('single-subject grade 10 and 11 checks probe grade-8 radical addition and its foundations', () => {
  for (const grade of [10, 11]) {
    let draft = createAdaptiveDraft(grade, 'algebra', epoch);
    assert.equal(current(draft).skillId, 'radical-sums');
    assert.equal(current(draft).grade, 8);
    draft = fail(draft);
    assert.equal(getAdaptiveState(draft).skills.find(item => item.id === 'radical-sums').status, 'uncertain');
    assert.equal(current(draft).skillId, 'radical-sums');
    draft = fail(draft);
    assert.equal(getAdaptiveState(draft).skills.find(item => item.id === 'radical-sums').status, 'gap');
    assert.equal(current(draft).skillId, 'square-roots');
    draft = fail(fail(draft));
    assert.equal(current(draft).skillId, 'powers');
  }
});

test('a guessed first answer is never sufficient and mixed evidence requests a third item', () => {
  let draft = createAdaptiveDraft(10, 'algebra', epoch);
  draft = pass(draft);
  let entry = getAdaptiveState(draft).skills.find(item => item.id === 'radical-sums');
  assert.equal(entry.status, 'uncertain');
  assert.equal(entry.total, 1);
  draft = fail(draft);
  assert.equal(current(draft).skillId, 'radical-sums');
  assert.equal(current(draft).id, 'radical-sums-3');
  draft = pass(draft);
  entry = getAdaptiveState(draft).skills.find(item => item.id === 'radical-sums');
  assert.equal(entry.status, 'uncertain');
  assert.equal(entry.correct, 2);
  assert.equal(entry.total, 3);
  assert.notEqual(current(draft).skillId, 'radical-sums');
});

test('two independent correct answers give provisional readiness without marking prerequisites learned', () => {
  let draft = createAdaptiveDraft(10, 'algebra', epoch);
  draft = pass(pass(draft));
  const entries = getAdaptiveState(draft).skills;
  assert.equal(entries.find(item => item.id === 'radical-sums').status, 'ready');
  assert.equal(entries.find(item => item.id === 'square-roots').status, 'unseen');
  assert.equal(entries.find(item => item.id === 'expressions').status, 'unseen');
});

test('not studied and cannot recall are different evidence, never a correct answer', () => {
  let unknown = createAdaptiveDraft(10, 'algebra', epoch);
  unknown = answerAdaptive(unknown, null, 'unknown');
  unknown = answerAdaptive(unknown, null, 'unknown');
  const gap = getAdaptiveState(unknown).skills.find(item => item.id === 'radical-sums');
  assert.equal(gap.status, 'gap'); assert.equal(gap.correct, 0);
  let unlearned = createAdaptiveDraft(10, 'algebra', epoch);
  unlearned = answerAdaptive(unlearned, null, 'not-studied');
  unlearned = answerAdaptive(unlearned, null, 'not-studied');
  const newTopic = getAdaptiveState(unlearned).skills.find(item => item.id === 'radical-sums');
  assert.equal(newTopic.status, 'unlearned'); assert.equal(newTopic.correct, 0);
  assert.throws(() => answerAdaptive(createAdaptiveDraft(10), null), RangeError);
});

test('all grades, focuses, and response patterns terminate within budget without unsupported mastery', () => {
  for (let grade = 7; grade <= 11; grade++) {
    for (const focus of ['both', 'algebra', 'geometry']) {
      for (const choose of [pass, fail, draft => answerAdaptive(draft, null, 'unknown'),
        draft => answerAdaptive(draft, null, 'not-studied'),
        draft => draft.answers.length % 2 ? fail(draft) : pass(draft)]) {
        const draft = finish(createAdaptiveDraft(grade, focus, epoch), choose);
        const result = evaluateAdaptive(draft, epoch + 60_000);
        assert.ok(result);
        assert.equal(result.total, ADAPTIVE_MAX_QUESTIONS);
        assert.equal(result.format, 'quick');
        assert.equal(getAdaptiveState(draft).complete, true);
        assert.equal(getAdaptiveState(draft).question, null);
        for (const entry of result.skills) {
          assert.ok(entry.grade <= grade);
          if (entry.total === 0) assert.equal(entry.status, 'unseen');
          if (entry.status === 'ready') assert.ok(entry.total >= 2 && entry.correct === entry.total);
        }
        if (focus === 'both') assert.ok(result.subjects.every(subject => subject.total >= 2), `Both subjects need evidence in grade ${grade}`);
      }
    }
  }
});

test('subject focus permits prerequisite checks across subjects without unrelated anchors', () => {
  const start = createAdaptiveDraft(11, 'geometry', epoch);
  delete start.format; // Former longer sessions keep their original cross-subject branches.
  const draft = finish(start, fail);
  const result = evaluateAdaptive(draft, epoch + 60_000);
  assert.ok(result.subjects.find(item => item.id === 'algebra').total > 0, 'Geometry may need algebra foundations');
  assert.equal(result.skills.some(item => item.id === 'logarithms'), false);
  assert.ok(result.skills.some(item => item.id === 'square-roots'));
});

test('restoring a draft replays question order and preserves a valid pending choice', () => {
  let draft = createAdaptiveDraft(10, 'both', epoch);
  draft = fail(fail(draft));
  draft.selected = 2;
  assert.deepEqual(sanitizeAdaptiveDraft(JSON.parse(JSON.stringify(draft))), draft);
  const invalids = [
    { ...draft, grade: 20 }, { ...draft, focus: 'anything' }, { ...draft, startedAt: Infinity },
    { ...draft, startedAt: Date.now() + 86_400_000 }, { ...draft, selected: 99 },
    { ...draft, answers: [...draft.answers].reverse() },
    { ...draft, answers: [{ ...draft.answers[0], questionId: 'made-up' }] },
    { ...draft, answers: [{ ...draft.answers[0], skillId: 'powers' }] },
    { ...draft, answers: [{ ...draft.answers[0], choice: 99 }] },
    { ...draft, answers: [{ ...draft.answers[0], choice: null, reason: null }] },
    { ...draft, answers: [{ ...draft.answers[0], reason: 'not-studied' }] },
  ];
  for (const invalid of invalids) assert.equal(sanitizeAdaptiveDraft(invalid), null);
});

test('results reject incomplete or corrupted transcripts and recompute all derived scores', () => {
  const start = createAdaptiveDraft(10, 'both', epoch);
  assert.equal(evaluateAdaptive(start, epoch + 1), null);
  const draft = finish(start, fail);
  const result = evaluateAdaptive(draft, epoch + 60_000);
  const tampered = { ...result, correct: 999, total: 1, skills: [{ id: 'radical-sums', status: 'ready' }], recommendations: ['made-up'] };
  assert.deepEqual(restoreAdaptiveResult(tampered), result);
  assert.equal(restoreAdaptiveResult({ ...result, completedAt: epoch - 1 }), null);
  assert.equal(restoreAdaptiveResult({ ...result, completedAt: Infinity }), null);
  assert.equal(restoreAdaptiveResult({ ...result, answers: result.answers.slice(0, -1) }), null);
  assert.equal(restoreAdaptiveResult({ ...result, answers: [...result.answers, result.answers[0]] }), null);
  assert.deepEqual(answerAdaptive(draft, 0), draft, 'A completed diagnostic cannot gain another answer');
});

test('recommendations repair earlier grades in prerequisite order while retaining unseen status', () => {
  const draft = finish(createAdaptiveDraft(10, 'algebra', epoch), fail);
  const result = evaluateAdaptive(draft, epoch + 60_000);
  const position = id => result.recommendations.indexOf(id);
  assert.ok(position('algebra-7-numerical-expressions') >= 0);
  assert.ok(position('algebra-7-natural-powers') > position('algebra-7-numerical-expressions'));
  assert.ok(position('algebra-8-square-roots') > position('algebra-7-natural-powers'));
  assert.ok(position('algebra-8-root-transformations') > position('algebra-8-square-roots'));
  assert.equal(skillForLesson('algebra-8-root-transformations').id, 'radical-sums');
  assert.equal(skillForLesson('not-a-lesson'), null);
  assert.equal(result.provisional, true);
  assert.equal(result.coverage.checked, result.skills.filter(item => item.total >= 2).length);
});


test('both-focus explicitly reserves a second subject before an extended prerequisite branch', () => {
  let draft = createAdaptiveDraft(11, 'both', epoch);
  // Two failures must not use the whole short test on algebra foundations.
  for (let i = 0; i < 2; i++) draft = fail(draft);
  assert.equal(current(draft).subject, 'geometry');
  draft = fail(fail(draft));
  const checked = getAdaptiveState(draft).skills.filter(item => item.total >= 2);
  assert.ok(checked.some(item => item.subject === 'algebra'));
  assert.ok(checked.some(item => item.subject === 'geometry'));
});


test('mixed evidence still samples both subjects before the sixth and final answer', () => {
  for (const grade of [7,8,9,10,11]) {
    let draft = createAdaptiveDraft(grade,'both',epoch);
    draft = pass(fail(pass(draft)));
    assert.equal(draft.answers.length,3);
    assert.equal(current(draft).subject,'geometry');
    assert.equal(getAdaptiveState(draft).skills.find(item => item.id === draft.answers[0].skillId).status,'uncertain');
    draft = finish(draft, d => d.answers.length % 2 ? pass(d) : fail(d));
    const result = evaluateAdaptive(draft,epoch + 1_000);
    assert.equal(result.total,6);
    assert.deepEqual(result.subjects.map(subject=>subject.total),[3,3]);
    assert.ok(result.skills.filter(item=>item.total).every(item=>item.status !== 'ready'));
  }
});

test('diagnostic skill graph is acyclic and lessons present in the active pack match their skill', () => {
  const lessonMap = new Map(lessons.map(lesson => [lesson.id, lesson]));
  const skillMap = new Map(skills.map(item => [item.id, item]));
  assert.equal(skillMap.size, skills.length);
  const visiting = new Set(), visited = new Set();
  function visit(item) {
    assert.ok(!visiting.has(item.id), `Cycle through ${item.id}`);
    if (visited.has(item.id)) return;
    visiting.add(item.id);
    for (const prerequisite of item.prerequisites) {
      assert.ok(skillMap.has(prerequisite), `Missing prerequisite ${prerequisite}`);
      assert.ok(skillMap.get(prerequisite).grade <= item.grade);
      visit(skillMap.get(prerequisite));
    }
    for (const lesson of item.lessonIds.map(id => lessonMap.get(id)).filter(Boolean)) {
      assert.equal(lesson.grade, item.grade, lesson.id);
      assert.equal(lesson.subject, item.subject, lesson.id);
    }
    visiting.delete(item.id);
    visited.add(item.id);
  }
  skills.forEach(visit);
});
