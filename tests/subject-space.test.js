import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lessons } from '../dist/content.js';
import { freshState, getStats, storeDraft } from '../dist/model.js';
import { getLearningPlan } from '../dist/learner.js';
import { orderedCourseLessons } from '../dist/curriculum.js';
import { createRecap } from '../dist/recap.js';
import { createAdaptiveDraft, getAdaptiveState, answerAdaptive, evaluateAdaptive } from '../dist/adaptive.js';
import { subjectSpaceView } from '../dist/subject-space.js';

const initial = (grade = 8) => {
  const state = freshState();
  return { ...state, grade, learner: { ...state.learner, onboarded: true,
    profile: { name: 'Алия', grade, country: '', goal: 'understand', focus: 'both' } } };
};
const draft = id => ({ lessonId: id, mode: 'learn', bank: 'base', step: -1, answers: [], selected: null, resultSaved: false });
const completion = (at = 100000) => ({ completedAt: at, dueAt: Date.now() + 86400000, stage: 0,
  courseEvidence: { version: 2, at, correct: 6, total: 6, helped: 0 } });
const view = (state, subject) => subjectSpaceView(state, getStats(state, lessons), lessons, subject);
const current = html => html.match(/<section[^>]*data-subject-current[\s\S]*?<\/section>/)?.[0] ?? '';
const history = html => html.match(/<section[^>]*data-subject-history[\s\S]*?<\/section>/)?.[0] ?? '';
const catalog = html => html.slice(html.indexOf('<details class="subject-catalog"'));
const lessonIds = html => [...html.matchAll(/data-lesson="([^"]+)"/g)].map(match => match[1]);
const rows = html => [...html.matchAll(/<li class="subject-material[\s\S]*?<\/li>/g)].map(match => match[0]);

function assessment(grade, wrongSkill, at = 200000) {
  let session = createAdaptiveDraft(grade, 'both', at);
  // This fixture exercises an earlier full diagnostic with a specific prerequisite gap.
  delete session.format;
  while (!getAdaptiveState(session).complete) {
    const question = getAdaptiveState(session).question;
    const wrong = wrongSkill === 'all' || question.skillId === wrongSkill;
    session = answerAdaptive(session, wrong ? (question.answer + 1) % question.options.length : question.answer);
  }
  return evaluateAdaptive(session, at + 1000);
}

test('each subject resumes its own latest lesson without mutating progress or the other draft', () => {
  let state = storeDraft(initial(), draft('algebra-8-square-roots'), 1000);
  state = storeDraft(state, draft('geometry-8-trapezoid'), 2000);
  const before = structuredClone(state);
  for (const [subject, id] of [['algebra', 'algebra-8-square-roots'], ['geometry', 'geometry-8-trapezoid']]) {
    const html = view(state, subject);
    assert.deepEqual(lessonIds(current(html)), [id]);
    assert.match(current(html), /Продолжить урок/);
    assert.match(current(html), /30–45 мин/);
    assert.ok(lessonIds(catalog(html)).every(id => lessons.find(lesson => lesson.id === id).subject === subject));
  }
  assert.deepEqual(state, before);
});

test('completed material is subject-specific and distinguishes history from independent mastery', () => {
  const state = initial();
  state.progress['algebra-8-rational-expressions'] = { completedAt: 110000, dueAt: Date.now() + 86400000 };
  state.progress['algebra-8-square-roots'] = completion(120000);
  state.progress['geometry-8-trapezoid'] = completion(130000);
  const algebra = view(state, 'algebra');
  assert.deepEqual(lessonIds(history(algebra)), ['algebra-8-square-roots', 'algebra-8-rational-expressions']);
  assert.match(rows(history(algebra))[0], /Закреплено/);
  assert.match(rows(history(algebra))[1], /Нужно закрепить/);
  assert.deepEqual(lessonIds(history(view(state, 'geometry'))), ['geometry-8-trapezoid']);
  assert.ok(algebra.indexOf('data-subject-history') < algebra.indexOf('id="subject-upcoming-title"'));
});

test('new learners see an honest empty history; all-complete plans offer no new assignment', () => {
  const state = initial();
  assert.equal(lessonIds(history(view(state, 'algebra'))).length, 0);
  assert.match(history(view(state, 'algebra')), /Здесь появятся завершённые уроки/);
  for (const lesson of lessons.filter(lesson => lesson.subject === 'algebra' && lesson.grade <= 8)) {
    state.progress[lesson.id] = completion();
  }
  let html = view(state, 'algebra');
  assert.deepEqual(lessonIds(current(html)), []);
  assert.match(current(html), /Темы 8 класса закреплены/);
  state.progress['algebra-8-square-roots'].dueAt = Date.now() - 1000;
  html = current(view(state, 'algebra'));
  assert.deepEqual(lessonIds(html), ['algebra-8-square-roots']);
  assert.match(html, /Повторить тему/);
  assert.match(html, /3 задания/);
});

test('a newer failed diagnostic removes reassigned topics from mastery but keeps their history', () => {
  const state = initial();
  const course = orderedCourseLessons(lessons, { subject: 'algebra', grade: 8 });
  for (const lesson of course) state.progress[lesson.id] = completion(100000);
  state.learner.assessment = assessment(8, 'all');
  const assigned = new Set(getLearningPlan(state, lessons, 'algebra').recommended.map(lesson => lesson.id));
  const reassigned = course.filter(lesson => assigned.has(lesson.id));
  assert.ok(reassigned.length > 0);
  const html = view(state, 'algebra');
  assert.ok(html.includes(`Закреплено ${course.length - reassigned.length} из ${course.length}`));
  for (const lesson of reassigned) {
    const row = rows(history(html)).find(row => row.includes(`data-lesson="${lesson.id}"`));
    assert.ok(row);
    assert.match(row, /Нужно закрепить/);
    assert.doesNotMatch(row, /is-mastered|· Закреплено/);
  }
});

test('a geometry prerequisite from algebra stays ahead of geometry and is explicitly identified', () => {
  const state = initial();
  state.learner.assessment = assessment(8, 'square-roots');
  const plan = getLearningPlan(state, lessons, 'geometry');
  const bridgeIndex = plan.recommended.findIndex(lesson => lesson.subject === 'algebra');
  assert.ok(bridgeIndex >= 0);
  const bridge = plan.recommended[bridgeIndex];
  for (const lesson of plan.recommended.slice(0, bridgeIndex)) state.progress[lesson.id] = completion(300000);
  assert.equal(getLearningPlan(state, lessons, 'geometry').recommended[0].id, bridge.id);
  const html = view(state, 'geometry');
  assert.deepEqual(lessonIds(current(html)), [bridge.id]);
  assert.match(current(html), /Подготовка к геометрии/);
  assert.match(current(html), /Алгебра · 8 класс/);
  assert.ok(lessonIds(history(html)).every(id => lessons.find(lesson => lesson.id === id).subject === 'geometry'));
  assert.ok(lessonIds(catalog(html)).every(id => lessons.find(lesson => lesson.id === id).subject === 'geometry'));
});
