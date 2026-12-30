import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHomeData } from '../dist/redesign/home-data.js';
import { lessons } from '../dist/content.js';
import { freshState, getStats } from '../dist/model.js';
import { getLearningPlan } from '../dist/learner.js';
import { orderedCourseLessons } from '../dist/curriculum.js';
import { createAdaptiveDraft, getAdaptiveState, answerAdaptive, evaluateAdaptive } from '../dist/adaptive.js';

const now = new Date(2026, 10, 12, 12);
const at = now.getTime();
const stateFor = (grade = 8) => ({
  ...freshState(), grade,
  learner: {
    ...freshState().learner, onboarded: true,
    profile: { name: 'Алия', grade, country: '', goal: 'understand', focus: 'both' },
  },
});
const evidence = (time = at - 1000) => ({
  completedAt: time, dueAt: at + 86400000,
  courseEvidence: { version: 2, at: time, total: 6, correct: 6, helped: 0 },
});
const snapshot = (state, pool = lessons, options = {}) => createHomeData(state, pool, {
  stats: getStats(state, pool, now), ...options,
});

test('home uses the registered class and real ordered subject recommendations without choosing a subject', () => {
  const state = stateFor(8);
  state.grade = 11;
  const before = structuredClone(state);
  const data = snapshot(state, lessons, { name: 'Имя аккаунта' });
  assert.equal(data.grade, 8);
  assert.equal(data.name, 'Имя аккаунта');
  assert.equal(data.completed, 0);
  assert.equal(data.currentLesson, null);
  for (const subject of data.subjects) {
    const course = orderedCourseLessons(lessons, { grade: 8, subject: subject.id });
    assert.equal(subject.next.id, course[0].id);
    assert.equal(subject.next.grade, 8);
    assert.equal(subject.next.resuming, false);
    assert.equal(subject.href, `#subject/${subject.id}`);
    assert.equal(subject.total, course.length);
    assert.equal(subject.mastered, 0);
    assert.equal(subject.percent, 0);
  }
  assert.deepEqual(state, before);
});

test('completed history is distinct from mastery and activity comes from actual study dates', () => {
  const state = stateFor();
  const algebra = orderedCourseLessons(lessons, { grade: 8, subject: 'algebra' });
  const earlier = lessons.find(lesson => lesson.grade === 7);
  state.progress[algebra[0].id] = { completedAt: at - 2000, dueAt: at - 1000 };
  state.progress[algebra[1].id] = evidence();
  state.progress[earlier.id] = evidence();
  state.progress['no-longer-in-catalogue'] = evidence();
  state.activity = ['2026-11-10', '2026-11-11', '2026-11-12'];
  const data = snapshot(state);
  assert.equal(data.completed, 3, 'Only completed lessons still in the catalogue are counted');
  assert.equal(data.subjects[0].mastered, 1, 'Legacy completion and earlier-grade lessons do not inflate current mastery');
  assert.equal(data.subjects[0].percent, Math.round(100 / algebra.length));
  assert.equal(data.dueCount, 1);
  assert.equal(data.streak, 3);
  assert.equal(data.week.filter(day => day.active).length, 3);
  assert.equal(data.week.filter(day => day.today).length, 1);
  assert.ok(data.week.find(day => day.today).active);
});

test('finished programmes stay finished and only due reviews reappear', () => {
  const state = stateFor(8);
  state.studySubject = 'algebra';
  for (const lesson of lessons.filter(lesson => lesson.grade <= 8)) state.progress[lesson.id] = evidence();
  let data = snapshot(state);
  assert.equal(data.currentLesson, null);
  assert.ok(data.subjects.every(subject => subject.mastered === subject.total && subject.percent === 100 && subject.next === null));
  state.progress['algebra-8-square-roots'].dueAt = at - 1;
  data = snapshot(state);
  assert.equal(data.subjects[0].next.id, 'algebra-8-square-roots');
  assert.equal(data.currentLesson.id, 'algebra-8-square-roots');
  assert.equal(data.dueCount, 1);
});

test('an empty catalogue has honest empty values and the model excludes account and profile secrets', () => {
  const state = stateFor();
  state.learner.profile.birthDate = '2012-01-01';
  state.account = { email: 'private@example.test', token: 'private-token' };
  const before = structuredClone(state);
  const data = snapshot(state, []);
  assert.equal(data.name, 'Алия');
  assert.equal(data.currentLesson, null);
  assert.ok(data.subjects.every(subject => subject.next === null && subject.total === 0 && subject.percent === 0));
  assert.doesNotMatch(JSON.stringify(data), /2012-01-01|private@example|private-token/);
  assert.deepEqual(state, before);
  data.week[0].label = 'changed';
  assert.deepEqual(state, before);
});
