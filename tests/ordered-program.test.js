import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lessons } from '../dist/content.js';
import { skills } from '../dist/adaptive.js';
import { orderedCourseLessons, curriculumOrder, lessonReady, searchLessons } from '../dist/curriculum.js';
import { buildPersonalPlan } from '../dist/personal-plan.js';
import { getLearningPlan } from '../dist/learner.js';

const at = new Date(2026, 9, 25, 12).getTime();
const learnerFor = (grade, focus = 'algebra', overrides = {}, fallback = 'ready') => ({
  profile: { name: 'Алия', grade, focus, goal: 'understand', minutes: 10, country: '' },
  assessment: { version: 2, grade, focus, completedAt: at,
    skills: skills.filter(skill => skill.grade <= grade).map(skill => ({
      id: skill.id, status: overrides[skill.id] ?? fallback,
      correct: (overrides[skill.id] ?? fallback) === 'ready' ? 2 : 0,
      total: (overrides[skill.id] ?? fallback) === 'unseen' ? 0 : 2,
    })),
  },
});
const ids = plan => plan.steps.map(step => step.lessonId);
const goodCourse = (time = at + 1000) => ({ version: 1, at: time, total: 7, correct: 7, helped: 0 });
const oldEvidence = (time = at + 1000, correct = 3) => ({ at: time, total: 3, correct, helped: 0, mode: 'learn', bank: 'base' });

test('unasked earlier grades and unrelated gaps do not flood the route', () => {
  const unknown = buildPersonalPlan({}, lessons, learnerFor(10, 'algebra', {}, 'unseen'));
  assert.ok(unknown.recommended.every(lesson => lesson.grade === 10));
  const unrelated = buildPersonalPlan({}, lessons, learnerFor(10, 'algebra', { systems: 'gap' }));
  assert.ok(unrelated.recommended.every(lesson => lesson.grade === 10));
  const fresh = getLearningPlan({ grade: 11 }, lessons);
  assert.ok(fresh.recommended.every(lesson => lesson.grade === 11));
});

test('more recent difficulty reopens a full course, while an earlier failed review does not overwrite new learning', () => {
  const first = orderedCourseLessons(lessons, { grade: 7, subject: 'algebra' })[0];
  const progress = { courseEvidence: goodCourse(at + 2000), evidence: oldEvidence(at + 1000, 1) };
  assert.equal(lessonReady(progress, first), true);
  progress.evidence = oldEvidence(at + 3000, 2);
  assert.equal(lessonReady(progress, first), false);
  progress.evidence = { ...oldEvidence(at + 3000), helped: 1 };
  assert.equal(lessonReady(progress, first), false);
  progress.courseEvidence = goodCourse(at + 4000);
  assert.equal(lessonReady(progress, first), true);
});

test('saved mastery flags, incomplete practice and hints cannot mark an expanded course ready', () => {
  const lesson = lessons[0];
  for (const courseEvidence of [
    { ...goodCourse(), total: 3, correct: 3 },
    { ...goodCourse(), correct: 6, mastered: true },
    { ...goodCourse(), helped: 1, independent: true },
    { ...goodCourse(), version: 99 },
    { ...goodCourse(), at: NaN },
    { ...goodCourse(), correct: 99 },
    { ...goodCourse(), total: 6.5, correct: 6.5 },
  ]) assert.equal(lessonReady({ courseEvidence }, lesson), false);
  assert.equal(lessonReady({ courseEvidence: goodCourse() }, lesson, at + 2000), false);
  assert.equal(lessonReady({ courseEvidence: goodCourse(), evidence: { at: at + 3000, correct: 0, total: -1 } }, lesson), true);
});

test('search remains free to open later topics without changing the ordered learning route', () => {
  const learner = learnerFor(7);
  const state = { learner, progress: {}, xp: 0 };
  const before = ids(buildPersonalPlan(state, lessons, learner));
  const results = searchLessons(lessons, { query: 'производная', grade: '11', subject: 'algebra' });
  assert.ok(results.length > 0);
  assert.deepEqual(ids(buildPersonalPlan(state, lessons, learner)), before);
});
