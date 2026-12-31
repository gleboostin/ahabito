import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lessons } from '../dist/content.js';
import { freshState, readState, getStats, storeDraft } from '../dist/model.js';
import { freshLearner, readLearner, getDiagnostic, evaluateDiagnostic, getLearningPlan } from '../dist/learner.js';
import { shell, todayView, accountView, progressView, classesView } from '../dist/ui.js';
import { onboardingView, assessmentView, assessmentLoadingView, ASSESSMENT_LOADING_STAGES } from '../dist/onboarding-ui.js';

const now = new Date(2026, 9, 21, 12).getTime();
const profile = { name: 'Айдана 李', grade: 8, country: 'Кыргызстан', goal: 'understand', focus: 'both' };
const getLesson = (grade, subject) => lessons.find(lesson => lesson.grade === grade && lesson.subject === subject);
const completedId = getLesson(7, 'algebra').id;
const progress = {
  [completedId]: { completedAt: now - 86400000, dueAt: now + 86400000, stage: 1, reviewCount: 1, lastAwardDate: '2026-10-20' },
};
const draftFor = id => ({
  lessonId: id, mode: 'learn', bank: 'base', step: 1,
  answers: [{ correct: true, helped: false }], selected: 2, hint: false,
  checked: true, checkedHelped: false, showTheory: false, resultSaved: false,
  earned: 0, nextReviewLabel: '', updatedAt: now,
});
const stateFor = (grade = 8) => ({
  ...freshState(), grade,
  learner: { ...freshLearner(grade), onboarded: true, profile: { ...profile, grade } },
});
const statsFor = state => getStats(state, lessons, new Date(now));
const firstSuggestedLesson = html => html.match(/data-lesson="([^"]+)"/)?.[1];

test('saved profile and partial diagnostic round-trip independently of the class being browsed', () => {
  const state = { ...stateFor(8), grade: 11, xp: 30, activity: ['2026-10-20'], progress };
  state.learner.setup = { ...profile, flowVersion: 3, step: 4 };
  state.learner.assessmentDraft = { grade: 8, answers: [null, getDiagnostic(8)[1].answer], selected: 3 };
  const restored = readState(JSON.stringify(state), lessons);
  assert.equal(restored.grade, 11);
  assert.equal(restored.learner.profile.grade, 8);
  assert.deepEqual(restored.learner.profile, profile);
  assert.deepEqual(restored.learner.setup, state.learner.setup);
  assert.deepEqual(restored.learner.assessmentDraft, state.learner.assessmentDraft);
  assert.deepEqual(restored.progress, progress);
  assert.equal(restored.learner.assessment, null);
  assert.match(assessmentView(restored.learner, lessons), /Вопрос 3 из 6/);
  assert.match(accountView(restored, statsFor(restored), lessons), /<small>8 класс[^<]*<\/small>/);
  const before = JSON.stringify(restored);
  const classes = classesView(restored, lessons);
  assert.match(classes, /<h1>Уроки<\/h1><p>8 класс<\/p>/);
  assert.doesNotMatch(classes, /class-card|grade-tabs|Выбери класс/);
  const shownLessons = [...classes.matchAll(/class="topic-card [^"]*"[^>]*data-topic-id="([^"]+)"/g)]
    .map(match => lessons.find(lesson => lesson.id === match[1]));
  assert.ok(shownLessons.length > 0);
  assert.ok(shownLessons.every(lesson => lesson.grade === 8 && lesson.subject === 'algebra'));
  assert.equal(JSON.stringify(restored), before, 'Rendering the registered class must not change browsing, diagnostics or learning records');
});

test('progress keeps statistics, achievements and lesson history while account keeps profile and storage details', () => {
  const state = {...stateFor(8),xp:75,activity:['2026-10-20'],progress};
  const before = JSON.stringify(state);
  const stats = statsFor(state);
  const progressHtml = progressView(state,stats,lessons);
  const accountHtml = accountView(state,stats,lessons);
  assert.match(progressHtml,/<h1>Прогресс<\/h1>/);
  assert.match(progressHtml,/<strong>75<\/strong>/);
  assert.match(progressHtml,/class="badge-grid"/);
  assert.match(progressHtml,/class="profile-history"/);
  assert.match(progressHtml,new RegExp(`data-lesson="${completedId}"`));
  assert.match(progressHtml,/href="#review"/);
  assert.doesNotMatch(progressHtml,/data-action="edit-profile"|class="learner-details"/);
  assert.match(accountHtml,/<h1>Мой аккаунт<\/h1>/);
  assert.match(accountHtml,/data-action="edit-profile"/);
  assert.match(accountHtml,/class="storage-note"/);
  assert.match(accountHtml,/Айдана 李/);
  assert.doesNotMatch(accountHtml,/class="profile-history"|class="badge-grid"|class="profile-stats"/);
  assert.equal(JSON.stringify(state),before,'Viewing either section must not change saved learning data');
});

test('name and country remain escaped in form attributes and every personalised text view', () => {
  const name = '<img src=x onerror=alert(1)>';
  const country = '\"><svg onload=alert(2)>';
  const state = stateFor();
  state.learner = readLearner({
    onboarded: true, profile: { ...profile, name, country },
    setup: { ...profile, name, country, flowVersion: 3, step: 0 },
  });
  const stats = statsFor(state);
  const nameForms = [onboardingView(state.learner), onboardingView(state.learner, true)];
  const countryLearner = { ...state.learner, setup: { ...state.learner.setup, step: 4 } };
  const countryForms = [onboardingView(countryLearner), onboardingView(countryLearner, true)];
  const personalisedQuiz = [1,5].map(step => onboardingView({ ...state.learner, setup: { ...state.learner.setup, step } }));
  const textViews = [shell('today', state, stats), todayView(state, stats, lessons), accountView(state, stats, lessons)];
  for (const html of [...nameForms, ...countryForms, ...personalisedQuiz, ...textViews]) {
    assert.ok(!html.includes(name));
    assert.ok(!html.includes(country));
    assert.doesNotMatch(html, /<svg onload=|<img src=x onerror=/);
  }
  for (const html of [...nameForms, textViews[2]]) assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;'));
  for (const html of [...countryForms, textViews[2]]) assert.ok(html.includes('&quot;&gt;&lt;svg onload=alert(2)&gt;'));
  for (const html of countryForms) assert.ok(html.includes('value="&quot;&gt;&lt;svg onload=alert(2)&gt;"'));
});

test('an unfinished chosen subject lesson resumes while its ordered curriculum remains intact', () => {
  const algebra = getLesson(8, 'algebra');
  const expected = 'algebra-8-rational-expressions';
  let state = { ...stateFor(8), xp: 30, activity: ['2026-10-20'], progress };
  state.learner.profile.focus = 'algebra';
  state.learner.assessment = evaluateDiagnostic(8, getDiagnostic(8).map(question => question.subject === 'algebra' ? question.answer : null), now);
  const original = JSON.stringify(state);
  assert.equal(firstSuggestedLesson(classesView(state, lessons, statsFor(state))), expected);
  assert.equal(JSON.stringify(state), original);

  state = storeDraft(state, draftFor(algebra.id), now);
  const withDraft = JSON.stringify(state);
  const html = classesView(state, lessons, statsFor(state));
  assert.equal(firstSuggestedLesson(html), algebra.id);
  assert.match(html, /Продолжить урок/);
  assert.equal(getLearningPlan(state,lessons,'algebra').recommended[0].id,expected);
  assert.ok(html.includes(`href="#theory/${algebra.id}"`));
  assert.equal(JSON.stringify(state), withDraft);
  assert.equal(state.xp, 30);
  assert.deepEqual(state.progress, progress);
  assert.equal(state.progress[expected], undefined);
});

test('onboarding keeps explicit confirmation and optional test without the removed daily-time question', () => {
  const learner = readLearner({setup:{...profile,flowVersion:3,step:0}});
  const screens = [0,1,2,3,4,5].map(step => onboardingView({...learner,setup:{...learner.setup,step}}));
  for (const html of [...screens,onboardingView(learner,true)]) {
    assert.doesNotMatch(html,/Сколько минут|минут в день|data-setup-field="minutes"|quiz-times/);
  }
  // Sign-up has four questions: subjects are chosen only in #settings.
  for (const html of screens) assert.match(html,/aria-valuemax="4"/);
  assert.match(onboardingView(learner,true),/aria-valuemax="5"/);
  for (const html of screens) assert.doesNotMatch(html,/data-setup-field="focus"|Что хочешь изучать/);
  for (const step of [1,2]) {
    assert.match(screens[step],new RegExp(`data-action="setup-next" data-setup-step="${step}"`));
    assert.doesNotMatch(screens[step],/Нажми на вариант, чтобы перейти дальше/);
  }
  assert.match(screens[3],/name="country"/,'a saved step 3 shows the next question');
  assert.match(screens[4],/name="country"/);
  assert.match(screens[4],/data-action="setup-country-skip"/);
  assert.match(screens[5],/data-action="setup-test"/);
  assert.match(screens[5],/6 вопросов · примерно 3–5 минут/);
  assert.doesNotMatch(screens[5].replace(/<[^>]*>/g,''),/30 вопросов|100%|точно определ/);
  assert.match(screens[5],/data-action="setup-skip"/);
  assert.doesNotMatch(screens[5],/ТВОЙ ПЛАН ГОТОВ/);
  assert.match(onboardingView({...learner,setup:{...learner.setup,step:4}},true),/Сохранить/);
  assert.match(onboardingView(learner,true),/href="#account"[^>]*>Закрыть/);
});

test('invalid setup selections cannot enable Continue and preparation announces real stage text', () => {
  const learner = freshLearner();
  for (const [step,field,value,editing] of [[1,'grade',6,false],[2,'goal','missing',false],[3,'focus','missing',true]]) {
    const html=onboardingView({...learner,setup:{...learner.setup,step,[field]:value}},editing);
    const next=html.match(/<button[^>]*data-action="setup-next"[^>]*>/)?.[0];
    assert.match(next,/\sdisabled(?:\s|>)/);
  }
  for (const [index,status] of ASSESSMENT_LOADING_STAGES.entries()) {
    const html=assessmentLoadingView(index,false);
    assert.match(html,/role="status" aria-live="polite" aria-atomic="true"/);
    assert.ok(html.includes(status));
    assert.match(html,/href="#today"/);
    assert.match(html,/Сохранение в браузере недоступно/);
    assert.doesNotMatch(html,/aria-valuenow|\d+%/);
  }
});
