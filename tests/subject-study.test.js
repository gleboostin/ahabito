import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lessons } from '../dist/content.js';
import { freshState, readState, getStats, storeDraft } from '../dist/model.js';
import { studySubject, selectStudySubject, pendingSubjectLesson } from '../dist/subject-study.js';
import { todayView, homeSearchPrompt, learningPlanView, esc, icon, subjectName, subjectPicker } from '../dist/ui.js';
import { studyDashboardView } from '../dist/study-dashboard.js';

const profile = { name:'Алия', grade:8, country:'', goal:'understand', focus:'both' };
const initial = () => ({...freshState(), grade:8, learner:{...freshState().learner, onboarded:true, profile:{...profile}}});
const draft = id => ({lessonId:id, mode:'learn', bank:'base', step:-1, answers:[], selected:null, resultSaved:false});
const dashboard = state => studyDashboardView(state, getStats(state, lessons), lessons, {esc, icon, subjectName, subjectPicker});

test('new learners choose either subject before the lessons dashboard assigns a lesson', () => {
  const state = initial();
  assert.equal(studySubject(state, lessons), null);
  const html = dashboard(state);
  assert.equal((html.match(/data-action="choose-subject"/g) || []).length, 2);
  assert.doesNotMatch(html, /data-lesson=|минут в день|undefined/);
  assert.match(html, /Выбери предмет для начала/);
});

test('the home shows real study data from the pack without decorative renders', () => {
  const state = selectStudySubject(initial(), 'algebra');
  const html = todayView(state, getStats(state, lessons), lessons);
  assert.match(html, /class="sky-page sky-today"/);
  assert.doesNotMatch(html, /math-orbit|\.webp|mentor-subjects|data-action="choose-subject"/);
  const ids = [...html.matchAll(/data-lesson="([^"]+)"/g)].map(match => match[1]);
  assert.ok(ids.length > 0, 'the current and upcoming lessons are offered');
  assert.ok(ids.every(id => lessons.some(lesson => lesson.id === id)), 'every lesson comes from the active content pack');
  assert.match(html, /Повторить сегодня/);
  assert.match(html, /Прогресс недели/);
  assert.match(html, /id="today-leaders"/);
});

test('the home greeting prefers the account name without changing the learner profile', () => {
  const state = initial(), before = JSON.stringify(state);
  assert.equal(homeSearchPrompt(state, 'Глеб'), 'Глеб, какую тему разобрать?');
  assert.equal(homeSearchPrompt(state), 'Алия, какую тему разобрать?');
  assert.equal(homeSearchPrompt(freshState()), 'Какую тему разобрать?');
  assert.match(todayView(state, getStats(state, lessons), lessons, 'Глеб'), /Глеб, какую тему разобрать\?/);
  assert.equal(JSON.stringify(state), before);
});

test('an account display name remains plain text in the prompt and is escaped in rendered HTML', () => {
  const state = initial(), name = '<img src=x onerror=alert(1)> & "Глеб"';
  assert.equal(homeSearchPrompt(state, name), `${name}, какую тему разобрать?`);
  const html = todayView(state, getStats(state, lessons), lessons, name);
  assert.ok(html.includes(esc(`${name}, какую тему разобрать?`)));
  assert.doesNotMatch(html, /<img src=x|onerror="alert/);
  assert.match(html, /id="home-search-input" name="query" maxlength="2000" type="search"/);
});

test('old profiles recover the latest pending subject without a quota or lost drafts', () => {
  let state = initial();
  state.learner.profile.minutes = 5;
  state = storeDraft(state, draft('algebra-8-square-roots'), 1000);
  state = storeDraft(state, draft('geometry-8-trapezoid'), 2000);
  const restored = readState(JSON.stringify(state), lessons);
  assert.equal(studySubject(restored, lessons), 'geometry');
  assert.equal('minutes' in restored.learner.profile, false);
  assert.equal(Object.keys(restored.drafts).length, 2);
  for (const subject of ['algebra', 'geometry']) {
    assert.equal(pendingSubjectLesson(restored, lessons, subject).subject, subject);
  }
});

test('explicit choice wins over recency and survives reload without mutating learning records', () => {
  let state = storeDraft(initial(), draft('geometry-8-trapezoid'), 2000);
  const before = structuredClone(state);
  state = selectStudySubject(state, 'algebra');
  assert.equal(studySubject(state, lessons), 'algebra');
  assert.equal(studySubject(readState(JSON.stringify(state), lessons), lessons), 'algebra');
  assert.deepEqual({...state, studySubject:null}, before);
  assert.equal(selectStudySubject(state, 'unknown'), state);
  assert.equal(readState(JSON.stringify({...state, studySubject:'unknown'}), lessons).studySubject, null);
});

test('each chosen subject resumes its own dashboard draft; full plan only includes its ordered queue', () => {
  let state = storeDraft(initial(), draft('algebra-8-square-roots'), 1000);
  state = storeDraft(state, draft('geometry-8-trapezoid'), 2000);
  for (const subject of ['algebra', 'geometry']) {
    const chosen = selectStudySubject(state, subject);
    const html = dashboard(chosen);
    const id = html.match(/data-lesson="([^"]+)"/)[1];
    assert.equal(id, pendingSubjectLesson(chosen, lessons, subject).id);
    assert.match(html, /Примерно 30–45 мин/);
    const plan = learningPlanView(chosen, lessons);
    const links = [...plan.matchAll(/data-lesson="([^"]+)"/g)].map(match => match[1]);
    assert.ok(links.length > 0);
    assert.ok(links.every(id => lessons.find(lesson => lesson.id === id).subject === subject));
  }
});
