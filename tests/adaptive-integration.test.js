import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createAdaptiveDraft, getAdaptiveState, answerAdaptive, evaluateAdaptive} from '../dist/adaptive.js';
import {lessons} from '../dist/content.js';
import {freshState, readState, getStats, storeDraft} from '../dist/model.js';
import {getLearningPlan} from '../dist/learner.js';
import {learningPlanView, esc, icon, subjectName, subjectPicker} from '../dist/ui.js';
import {studyDashboardView} from '../dist/study-dashboard.js';
import {assessmentView} from '../dist/onboarding-ui.js';

const startedAt = Date.now() - 60_000;
const completeDraft = () => {
  let draft = createAdaptiveDraft(10, 'algebra', startedAt);
  while (!getAdaptiveState(draft).complete) {
    const question = getAdaptiveState(draft).question;
    draft = answerAdaptive(draft, question.skillId === 'radical-sums' ? (question.answer + 1) % 4 : question.answer);
  }
  return draft;
};
const stateFor = () => {
  const state = freshState();
  state.studySubject = 'algebra';
  state.grade = 8; // Catalogue browsing is intentionally different from the learner's class.
  state.learner = {...state.learner, onboarded:true, profile:{name:'Алия',grade:10,country:'',goal:'understand',focus:'algebra',minutes:10},assessment:evaluateAdaptive(completeDraft(),startedAt+1_000)};
  return state;
};
const firstLesson = html => html.match(/data-lesson="([^"]+)"/)?.[1];
const dashboard = state => studyDashboardView(state, getStats(state, lessons), lessons, {esc, icon, subjectName, subjectPicker});

test('an exhausted personal route does not resurrect a completed first assignment; due reviews remain actionable', () => {
  const state = stateFor();
  const time = Date.now();
  for (const lesson of lessons.filter(lesson=>lesson.grade<=10)) {
    state.progress[lesson.id] = {completedAt:startedAt,dueAt:time+86400000,stage:0,reviewCount:0,lastAwardDate:'',
      evidence:{at:time,correct:3,total:3,helped:0,independent:true,bank:'base',mode:'learn'},
      courseEvidence:{version:1,at:time,total:6,correct:6,helped:0}};
  }
  assert.equal(getLearningPlan(state,lessons).steps.length,0);
  let html = dashboard(state);
  assert.equal(firstLesson(html),undefined);
  assert.match(html,/Новых уроков пока нет/);
  const due = lessons.find(l=>l.id==='algebra-8-root-transformations');
  state.progress[due.id].dueAt = time-1000;
  html = dashboard(state);
  assert.equal(firstLesson(html),due.id);
});

test('interrupted final adaptive save is recovered and malformed transcripts preserve existing study progress', () => {
  const state = stateFor();
  const draft = completeDraft();
  state.learner.assessment = null;
  state.learner.assessmentDraft = draft;
  const restored = readState(JSON.stringify(state),lessons);
  assert.equal(restored.learner.assessmentDraft,null);
  assert.equal(restored.learner.assessment.version,2);
  assert.equal(restored.learner.assessment.total,draft.answers.length);
  const html = assessmentView(restored.learner,lessons,true,restored);
  assert.match(html,/Порядок уроков/);
  assert.doesNotMatch(html,/data-diagnostic-answer=/);
  const baseline = JSON.stringify(restored.progress);
  state.learner.assessmentDraft.answers[0].questionId = 'missing';
  const invalid = readState(JSON.stringify(state),lessons);
  assert.equal(invalid.learner.assessmentDraft,null);
  assert.equal(invalid.learner.assessment,null);
  assert.equal(JSON.stringify(invalid.progress),baseline);
});


test('shortened legacy drafts finish or show only the remaining questions without discarding study state', () => {
  for (const answered of [5,8,24]) {
    let draft={version:2,grade:10,focus:'both',startedAt,answers:[],selected:null};
    for (let index=0;index<answered;index++) draft=answerAdaptive(draft,null,'unknown');
    if(answered<6)draft.selected=1;
    const state=stateFor();
    state.xp=40;
    state.activity=['2026-10-20'];
    state.learner.assessment=null;
    state.learner.profile.focus='both';
    state.learner.assessmentDraft=draft;
    const restored=readState(JSON.stringify(state),lessons);
    assert.equal(restored.xp,state.xp);
    assert.deepEqual(restored.progress,state.progress);
    assert.deepEqual(restored.activity,state.activity);
    if(answered<6){
      assert.deepEqual(restored.learner.assessmentDraft.answers,draft.answers);
      assert.equal(restored.learner.assessmentDraft.selected,1);
      const html=assessmentView(restored.learner,lessons,true,restored);
      assert.match(html,/Вопрос 6 из 6/);
      assert.match(html,/Завершить тест/);
      assert.doesNotMatch(html,/30 вопросов/);
    } else {
      assert.equal(restored.learner.assessmentDraft,null);
      assert.equal(restored.learner.assessment.total,answered);
      assert.deepEqual(restored.learner.assessment.answers,draft.answers);
      const html=assessmentView(restored.learner,lessons,true,restored);
      assert.doesNotMatch(html,/data-diagnostic-answer=|30 вопросов/);
      assert.match(html,/Разобрать все ответы/);
      assert.match(html,/Тест охватывает несколько тем, а не всю программу класса/);
    }
  }
});
