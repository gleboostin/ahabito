import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lessons } from '../dist/content.js';
import { freshState, getStats } from '../dist/model.js';
import { createCourse, currentCourseStep } from '../dist/course.js';
import { LESSON_STAGES, lessonStage, stagePercent } from '../dist/lesson-stages.js';
import { createTodayData, skyTodayView, leadersMarkup, mountTodayLeaders, todayDateLabel } from '../dist/today-view.js';

const learner = (grade = 8) => {
  const state = freshState();
  state.learner.onboarded = true;
  state.learner.profile = { name: 'Алия', grade, country: '', goal: 'understand', focus: 'both' };
  state.grade = grade;
  return state;
};
const lessonAt = (grade, subject) => lessons.find(lesson => lesson.grade === grade && lesson.subject === subject);
function draftAtStage(lesson, stage) {
  const course = createCourse(lesson, 7);
  for (let stepIndex = 0; stepIndex < 80; stepIndex++) {
    const candidate = { ...course, stepIndex, phase: 'question' };
    if (currentCourseStep(candidate, lesson)?.blockIndex === stage) return { lessonId: lesson.id, mode: 'learn', step: 0, answers: [], resultSaved: false, updatedAt: Date.now(), course: candidate };
  }
  throw new Error('stage not found');
}

test('lesson stage follows the saved course draft and never invents progress', () => {
  const lesson = lessonAt(8, 'algebra');
  const state = learner();
  assert.deepEqual(lessonStage(state, lesson), { index: 0, done: 0, started: false, label: 'Теория' });
  state.drafts[lesson.id] = draftAtStage(lesson, 2);
  const stage = lessonStage(state, lesson);
  assert.equal(stage.index, 2);
  assert.equal(stage.label, LESSON_STAGES[2]);
  assert.equal(stage.started, true);
  assert.equal(stagePercent(stage), 33);
  state.drafts[lesson.id].resultSaved = true;
  assert.equal(lessonStage(state, lesson).started, false, 'a finished attempt is not resumed');
  assert.equal(lessonStage(state, null).started, false);
});

test('today data takes the current lesson, reviews and plan from stored records and the pack', () => {
  const state = learner();
  const algebra = lessonAt(8, 'algebra'), geometry = lessonAt(8, 'geometry');
  state.studySubject = 'algebra';
  state.drafts[algebra.id] = draftAtStage(algebra, 3);
  state.progress[geometry.id] = { completedAt: Date.now() - 2 * 864e5, dueAt: Date.now() - 1000, stage: 0, reviewCount: 0, lastAwardDate: '' };
  const before = JSON.stringify(state);
  const data = createTodayData(state, lessons, { stats: getStats(state, lessons), name: 'Глеб' });
  assert.equal(data.name, 'Глеб');
  assert.equal(data.grade, 8);
  assert.equal(data.current.id, algebra.id);
  assert.equal(data.current.stage.index, 3);
  assert.deepEqual(data.due.map(item => item.id), [geometry.id]);
  assert.ok(data.upcoming.length > 0 && data.upcoming.length <= 4);
  assert.ok(data.upcoming.every(item => item.id !== algebra.id && lessons.some(lesson => lesson.id === item.id)));
  assert.equal(data.week.length, 7);
  assert.equal(JSON.stringify(state), before, 'building the page does not change learning data');

  const filtered = createTodayData(state, lessons, { stats: getStats(state, lessons), course: 'algebra' });
  assert.deepEqual(filtered.due, [], 'the course filter hides geometry reviews');
  assert.ok(filtered.upcoming.every(item => item.subject === 'algebra'));

  const html = skyTodayView(data, { askForm: '<form id="home-search-form"></form>', now: new Date('2027-01-02T10:00:00') });
  assert.match(html, /Этап 4 из 6/);
  assert.match(html, /Продолжить занятие/);
  assert.match(html, new RegExp(`data-lesson="${algebra.id}"`));
  assert.match(html, new RegExp(`data-review="${geometry.id}"`));
  assert.match(html, /aria-valuenow="3"/);
  assert.match(html, /Суббота, 2 января/);
  assert.match(html, /id="home-search-form"/);
});

test('today escapes the learner name and shows an honest empty state', () => {
  const data = createTodayData(learner(), lessons, { stats: getStats(learner(), lessons), name: '<img src=x onerror=alert(1)>' });
  const html = skyTodayView({ ...data, current: null, upcoming: [], due: [], dueCount: 0 });
  assert.doesNotMatch(html, /<img src=x/);
  assert.match(html, /Привет, &lt;img src=x/);
  assert.match(html, /Все уроки плана завершены/);
  assert.match(html, /Сегодня повторять нечего/);
  assert.match(html, /В плане больше нет уроков/);
  assert.equal(todayDateLabel(new Date('2027-01-04T10:00:00')), 'Понедельник, 4 января');
});

test('leaders show the top five from the rating API, escaped, each opening the public card', () => {
  const rankings = Array.from({ length: 7 }, (_, i) => ({ id: `user_${i}`, place: 7 - i, points: (7 - i) * 100, displayName: i === 0 ? '<b>x</b>' : `Ученик ${i}`, isCurrent: i === 3 }));
  const html = leadersMarkup({ rankings, total: 7 });
  const places = [...html.matchAll(/aria-label="Место (\d)"/g)].map(match => Number(match[1]));
  assert.deepEqual(places, [1, 2, 3, 4, 5]);
  assert.equal((html.match(/data-student-card="/g) || []).length, 5);
  assert.match(html, /aria-current="true"/);
  assert.doesNotMatch(html, /<b>x<\/b>/);
  assert.match(leadersMarkup({ rankings: [] }), /Рейтинг пока пуст/);
});

test('leaders ask guests to sign in without calling the API', () => {
  let called = false;
  const host = { innerHTML: '' };
  const root = { querySelector: selector => selector === '#today-leaders' ? host : null, addEventListener() {}, removeEventListener() {} };
  mountTodayLeaders(root, { api: () => { called = true; }, user: null }).destroy();
  assert.equal(called, false);
  assert.match(host.innerHTML, /href="#auth"/);
});

test('leaders load the rating once for a signed-in learner', async () => {
  const calls = [];
  const host = { innerHTML: '', contains: () => true };
  const root = { querySelector: selector => selector === '#today-leaders' ? host : null, addEventListener() {}, removeEventListener() {} };
  const view = mountTodayLeaders(root, { api: async path => { calls.push(path); return { rankings: [{ id: 'user_1', place: 1, points: 20, displayName: 'Амина' }] }; }, user: { id: 'user_1' } });
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.deepEqual(calls, ['/api/rating']);
  assert.match(host.innerHTML, /Амина/);
  view.destroy();
});
