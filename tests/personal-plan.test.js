import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lessons } from '../dist/content.js';
import { skills, createAdaptiveDraft, getAdaptiveState, answerAdaptive, evaluateAdaptive } from '../dist/adaptive.js';
import { buildPersonalPlan, buildSubjectPlans } from '../dist/personal-plan.js';
import { freshState, finishSession, readState, addDays } from '../dist/model.js';
import { getLearningPlan } from '../dist/learner.js';
import { orderedCourseLessons, lessonReady } from '../dist/curriculum.js';

const assessedAt = new Date(2026, 9, 25, 12).getTime();
const radicalIds = ['algebra-8-root-factors', 'algebra-8-root-transformations'];
const makeLearner = (overrides = {}, grade = 10, focus = 'algebra') => ({
  profile: { name: 'Алина', grade, focus, goal: 'understand', minutes: 10, country: '' },
  assessment: {
    version: 2, grade, focus, completedAt: assessedAt,
    skills: skills.filter(skill => skill.grade <= grade).map(skill => ({
      id: skill.id, status: overrides[skill.id] ?? 'ready', correct: overrides[skill.id] === 'gap' ? 0 : 2, total: 2,
    })),
  },
});
const completed = (lessonId, overrides = {}) => ({
  lessonId, mode: 'learn', bank: 'base', step: 3,
  answers: Array.from({ length: 3 }, () => ({ correct: true, helped: false })),
  selected: null, hint: false, showTheory: false, checked: false, resultSaved: false,
  ...overrides,
});
const ids = plan => plan.steps.map(step => step.lessonId);

test('perfect diagnostics never award completion or XP and keep the current-grade curriculum', () => {
  const learner = makeLearner();
  const state = { ...freshState(), grade: 10, learner };
  const before = JSON.stringify(state);
  const plan = buildPersonalPlan(state, lessons, learner);
  const current = lessons.filter(lesson => lesson.grade === 10 && lesson.subject === 'algebra');
  assert.deepEqual(new Set(ids(plan)), new Set(current.map(lesson => lesson.id)));
  assert.ok(plan.knowledge.every(skill => skill.status === 'ready'));
  assert.equal(JSON.stringify(state), before);
  assert.deepEqual(ids(plan), orderedCourseLessons(lessons, {grade:10,subject:'algebra'}).map(lesson => lesson.id));
});

test('browsing another class does not alter the personal program or include its higher-grade lessons', () => {
  const learner = makeLearner({ 'radical-sums': 'gap' });
  assert.deepEqual(
    buildPersonalPlan({ ...freshState(), grade: 7 }, lessons, learner),
    buildPersonalPlan({ ...freshState(), grade: 11 }, lessons, learner),
  );
});

test('free subject selection builds two ordered queues in every grade without changing the chosen profile', () => {
  for (const grade of [7, 8, 9, 10, 11]) {
    const learner = makeLearner({}, grade, 'algebra');
    const state = { ...freshState(), grade, learner };
    const before = JSON.stringify(state);
    const plans = buildSubjectPlans(state, lessons, learner);
    for (const subject of ['algebra', 'geometry']) {
      assert.deepEqual(ids(plans[subject]), orderedCourseLessons(lessons, { grade, subject }).map(lesson => lesson.id));
      assert.deepEqual(plans[subject], buildPersonalPlan(state, lessons, learner, subject));
    }
    assert.equal(JSON.stringify(state), before);
    assert.deepEqual(buildPersonalPlan(state, lessons, learner), plans.algebra, 'Omitted override preserves legacy focus');
  }
});

test('completing algebra advances only algebra while the geometry queue and drafts stay in place', () => {
  const learner = makeLearner({}, 8, 'both');
  const initial = { ...freshState(), grade: 8, learner, drafts: {
    'geometry-8-polygons': { lessonId: 'geometry-8-polygons', savedPosition: 3 },
  } };
  const before = buildSubjectPlans(initial, lessons, learner);
  const first = before.algebra.recommended[0];
  const state = { ...initial, progress: { [first.id]: {
    completedAt: assessedAt + 1000,
    courseEvidence: { version: 2, at: assessedAt + 1000, total: 11, correct: 11, helped: 0 },
  } } };
  const after = buildSubjectPlans(state, lessons, learner);
  assert.deepEqual(ids(after.algebra), ids(before.algebra).slice(1));
  assert.deepEqual(after.geometry, before.geometry);
  assert.deepEqual(state.drafts, initial.drafts);
  assert.ok(!after.geometry.steps.some(step => step.lessonId === first.id));
});
