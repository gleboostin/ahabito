import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lessons } from '../dist/content.js';
import { reviewQuestions } from '../dist/review-content.js';
import { freshLearner, readLearner, getDiagnostic, evaluateDiagnostic, getLearningPlan, getSubjectLearningPlans } from '../dist/learner.js';

const now = new Date(2026, 9, 21, 12).getTime();
const profile = { name: 'Айдана', grade: 8, country: 'Кыргызстан', goal: 'understand', focus: 'both', minutes: 10 };
const answered = grade => getDiagnostic(grade).map(question => question.answer);

test('missing learner data migrates to an unfinished setup in the existing class', () => {
  for (const raw of [undefined, null, 'null', '{broken', '[]', 42]) assert.deepEqual(readLearner(raw, 10), freshLearner(10));
  assert.equal(freshLearner(99).setup.grade, 7);
  assert.equal(readLearner(undefined, 9).onboarded, false);
});

test('profile validation preserves Unicode names and optional country while rejecting invalid required data', () => {
  const restored = readLearner({ onboarded: true, profile: { ...profile, name: '  Айдана 李  ', country: '' } });
  assert.equal(restored.onboarded, true);
  assert.equal(restored.profile.name, 'Айдана 李');
  assert.equal(restored.profile.country, '');
  for (const change of [{name:'   '}, {grade:6}, {goal:'unknown'}, {focus:'science'}, {country:42}]) {
    const invalid = readLearner({ onboarded: true, profile: { ...profile, ...change } });
    assert.equal(invalid.profile, null);
    assert.equal(invalid.onboarded, false);
  }
  const limited = readLearner({ onboarded: true, profile: { ...profile, name: '🙂'.repeat(50), country: 'я'.repeat(80) } });
  assert.equal(Array.from(limited.profile.name).length, 40);
  assert.equal(limited.profile.country.length, 60);
});

test('partly completed setup survives reload and corrupt fields reset independently', () => {
  const learner = readLearner(JSON.stringify({setup:{flowVersion:2,step:2,name:'  Амир ',grade:11,country:' Кыргызстан ',goal:'exams',focus:'geometry',minutes:20}}), 7);
  assert.deepEqual(learner.setup, {flowVersion:3,step:2,name:'Амир',grade:11,country:'Кыргызстан',goal:'exams',focus:'geometry'});
  const invalid = readLearner({ setup:{step:100,name:'Амир',grade:99,minutes:-1,goal:null,focus:'bad'} },9);
  assert.equal(invalid.setup.name, 'Амир');
  assert.equal(invalid.setup.grade, 9);
  assert.equal(invalid.setup.step, 0);
  assert.equal('minutes' in invalid.setup, false);
});

test('legacy setup screens migrate without losing identity, choices or diagnostic progress', () => {
  const choices = {name:'Амир',grade:8,country:'Кыргызстан',goal:'exams',focus:'geometry'};
  const {minutes, ...migratedProfile} = profile;
  const assessment = evaluateDiagnostic(8,answered(8),now);
  const assessmentDraft = {grade:8,answers:[null,1],selected:2};
  for (const flowVersion of [undefined,1,'2',2]) {
    const mappings = flowVersion === 2 ? [[0,0],[1,1],[2,2],[3,3],[4,4],[5,4],[6,5]] : [[0,0],[1,2],[2,4],[3,5]];
    for (const [oldStep,newStep] of mappings) {
      const restored = readLearner({onboarded:true,profile,setup:{...choices,minutes:20,flowVersion,step:oldStep},assessment,assessmentDraft});
      assert.deepEqual(restored.setup,{...choices,flowVersion:3,step:newStep});
      assert.deepEqual(restored.profile,migratedProfile);
      assert.equal(restored.onboarded,true);
      assert.deepEqual(restored.assessment,assessment);
      assert.deepEqual(restored.assessmentDraft,assessmentDraft);
      assert.deepEqual(readLearner(JSON.stringify(restored)),restored);
    }
  }
});

test('version three resumes each of six screens and invalid steps reset independently', () => {
  for (let step=0;step<=5;step++) {
    const restored = readLearner({setup:{...freshLearner(10).setup,step}});
    assert.equal(restored.setup.flowVersion,3);
    assert.equal(restored.setup.step,step);
    assert.equal(restored.setup.grade,10);
  }
  for (const flowVersion of [undefined,1,2,3]) {
    const max = flowVersion === 3 ? 5 : flowVersion === 2 ? 6 : 3;
    for (const step of [-1,max+1,2.5,'3',null,undefined]) {
      const restored = readLearner({setup:{flowVersion,step}},9);
      assert.equal(restored.setup.step,0);
      assert.equal(restored.setup.flowVersion,3);
      assert.equal(restored.setup.grade,9);
    }
  }
  assert.equal(freshLearner().setup.flowVersion,3);
});

test('old daily time preferences are ignored and new profiles do not require them', () => {
  const {minutes, ...withoutTime} = profile;
  for (const oldMinutes of [undefined,5,10,20,999,'broken',null]) {
    const restored = readLearner({onboarded:true,profile:{...withoutTime,minutes:oldMinutes}});
    assert.equal(restored.onboarded,true);
    assert.deepEqual(restored.profile,withoutTime);
    const plan = getLearningPlan({grade:8,learner:restored},lessons);
    assert.equal(plan.durationLabel,'30–45 мин');
    assert.equal(plan.lessonTarget,1);
    assert.equal('minutes' in plan,false);
  }
});

test('unknown answers count as attempted but incomplete or malformed results cannot create an assessment', () => {
  const result = evaluateDiagnostic(7, [null,null,null,null,null,null], now);
  assert.equal(result.correct, 0);
  assert.equal(result.total, 6);
  assert.equal(result.subjects.every(subject => subject.correct === 0), true);
  for (const answers of [[], [null], [null,null,null,null,null], new Array(6), [0,1,2,3,4,0], [0,1,2,3,undefined,0], [...answered(7),0]]) {
    assert.equal(evaluateDiagnostic(7, answers, now), null);
  }
  assert.equal(evaluateDiagnostic(99, answered(7), now), null);
  assert.equal(evaluateDiagnostic(7, answered(7), -1), null);
});

test('restoration recomputes scores and ignores forged assessment metadata', () => {
  const learner = readLearner({ assessment: { grade:7, answers:[null,null,null,null,null,null], completedAt:now, correct:6, total:99, recommendations:['unknown'] } });
  assert.equal(learner.assessment.correct, 0);
  assert.equal(learner.assessment.total, 6);
  assert.equal(learner.assessment.recommendations.length, 2);
  assert.ok(learner.assessment.recommendations.every(id => lessons.some(lesson => lesson.id === id)));
  assert.equal(readLearner({assessment:{grade:7,answers:[0],completedAt:now}}).assessment, null);
  assert.equal(readLearner({assessment:{grade:7,answers:answered(7)}}).assessment, null);
});

test('partial assessment retains explicit unknown answers and a pending selection without inventing completion', () => {
  const draft = {grade:8,answers:[null,1,2],selected:3};
  const learner = readLearner({assessmentDraft:draft});
  assert.deepEqual(learner.assessmentDraft,draft);
  assert.equal(learner.assessment,null);
  assert.equal(learner.onboarded,false);
  assert.equal(readLearner({assessmentDraft:{...draft,answers:[0,9]}}).assessmentDraft,null);
  assert.equal(readLearner({assessmentDraft:{...draft,selected:99}}).assessmentDraft.selected,null);
});

test('a six-answer draft recovers as a completed diagnostic without a seventh question', () => {
  const beforeRecovery = Date.now();
  const completeDraft = readLearner({assessmentDraft:{grade:8,answers:answered(8),selected:2}});
  assert.equal(completeDraft.assessment.correct,6);
  assert.equal(completeDraft.assessment.grade,8);
  assert.ok(completeDraft.assessment.completedAt >= beforeRecovery);
  assert.equal(completeDraft.assessmentDraft,null);
  assert.equal(completeDraft.onboarded,false);
  const unknownDraft = readLearner({assessmentDraft:{grade:8,answers:Array(6).fill(null),selected:null}});
  assert.equal(unknownDraft.assessment.correct,0);
  assert.equal(unknownDraft.assessmentDraft,null);
});

test('changing profile class invalidates old diagnostics and drafts', () => {
  const assessment = evaluateDiagnostic(7,answered(7),now);
  for (const answers of [[null,1],answered(7)]) {
    const restored = readLearner({onboarded:true,profile,assessment,assessmentDraft:{grade:7,answers,selected:2}});
    assert.equal(restored.profile.grade,8);
    assert.equal(restored.onboarded,true);
    assert.equal(restored.assessment,null);
    assert.equal(restored.assessmentDraft,null);
  }
  const current = readLearner({profile,assessment:evaluateDiagnostic(8,answered(8),now),assessmentDraft:{grade:8,answers:[null],selected:0}});
  assert.equal(current.assessment.grade,8);
  assert.equal(current.assessmentDraft.grade,8);
  const legacy = readLearner({assessment,assessmentDraft:{grade:7,answers:[null],selected:null}},8);
  assert.equal(legacy.assessment.grade,7);
  assert.equal(legacy.assessmentDraft.grade,7);
});

test('plan respects subject focus and textbook order; browsing another class preserves the learner program', () => {
  const answers = getDiagnostic(8).map(question => question.subject === 'algebra' ? question.answer : null);
  const assessment = evaluateDiagnostic(8, answers, now);
  assert.deepEqual(assessment.recommendations,['geometry-8-pythagoras']);
  const state = {grade:8, learner:{onboarded:true,profile:{...profile,focus:'algebra',minutes:20},assessment}};
  const snapshot = JSON.stringify(state);
  const plan = getLearningPlan(state,lessons);
  assert.equal(plan.recommended[0].id,'algebra-8-rational-expressions');
  assert.ok(plan.recommended.every(lesson => lesson.subject === 'algebra'));
  assert.equal(plan.durationLabel,'30–45 мин');
  assert.equal(plan.lessonTarget,1);
  assert.equal(JSON.stringify(state),snapshot);
  const nextGrade = getLearningPlan({...state,grade:9},lessons);
  assert.equal(nextGrade.recommended[0].subject,'algebra');
  assert.ok(nextGrade.recommended.every(lesson => lesson.grade === 8));
  const focused = getLearningPlan({grade:8,learner:{profile:{...profile,focus:'geometry'}}},lessons);
  assert.equal(focused.recommended[0].subject,'geometry');
  assert.equal(getLearningPlan({grade:11},lessons).lessonTarget,1);
});

test('a perfect diagnostic does not mark lessons complete or mutate lesson content', () => {
  const state = {grade:7,xp:0,progress:{},learner:{...freshLearner(7),assessment:evaluateDiagnostic(7,answered(7),now)}};
  const snapshot = JSON.stringify(state);
  assert.deepEqual(state.learner.assessment.recommendations,[]);
  getLearningPlan(state,lessons);
  assert.equal(JSON.stringify(state),snapshot);
  assert.deepEqual(state.progress,{});
  assert.equal(state.xp,0);
  const questions = getDiagnostic(7);
  questions[0].options[0] = 'changed';
  assert.notEqual(getDiagnostic(7)[0].options[0],'changed');
});

test('subject plans stay independently selectable even with a single-subject profile preference', () => {
  const state = {grade:8,learner:{onboarded:true,profile:{...profile,focus:'algebra'}}};
  const snapshot = JSON.stringify(state);
  const plans = getSubjectLearningPlans(state,lessons);
  for (const subject of ['algebra','geometry']) {
    assert.ok(plans[subject].recommended.length > 0);
    assert.ok(plans[subject].recommended.every(lesson => lesson.subject === subject));
    assert.deepEqual(plans[subject],getLearningPlan(state,lessons,subject));
    assert.equal(plans[subject].durationLabel,'30–45 мин');
  }
  assert.equal(plans.geometry.focusLabel,'Геометрия');
  assert.equal(JSON.stringify(state),snapshot);
});

test('birthday validation and account setup resume preserve existing learner data', async () => {
  const {validBirthDate,prepareAccountSetup}=await import('../dist/learner.js');
  const clock=new Date(2026,10,6);
  for(const value of ['2008-02-29','2011-06-15','2026-11-06'])assert.equal(validBirthDate(value,clock),true,value);
  for(const value of ['2009-02-29','2026-11-07','1900-01-01','2011-13-01','2011-6-1','',null])assert.equal(validBirthDate(value,clock),false,String(value));
  const original=freshLearner(9);original.setup.step=3;original.assessmentDraft={grade:9,answers:[1],selected:null};
  const prepared=prepareAccountSetup(original,{id:'student',displayName:'Алия Петрова',username:'алия петрова'});
  assert.equal(prepared.setup.name,'Алия Петрова');assert.equal(prepared.setup.step,3);
  assert.equal(prepared.setup.birthDatePending,true);assert.equal(original.setup.name,'');
  assert.deepEqual(prepared.assessmentDraft,original.assessmentDraft);
  assert.equal(prepareAccountSetup(prepared,{id:'student',displayName:'Different'}),prepared);
  prepared.setup.birthDate='2010-06-15';prepared.setup.birthDatePending=false;
  const restored=readLearner(JSON.stringify(prepared),9);
  assert.equal(restored.setup.birthDate,'2010-06-15');assert.equal(restored.setup.birthDatePending,false);
  const profiled=readLearner({onboarded:true,profile:{...profile,birthDate:'2010-06-15'}});
  assert.equal(profiled.profile.birthDate,'2010-06-15');assert.equal(profiled.onboarded,true);
  const legacy=readLearner({onboarded:true,profile});assert.equal(legacy.onboarded,true);assert.equal(legacy.profile.birthDate,undefined);
  assert.equal(prepareAccountSetup(legacy,{id:'student'}),legacy);
  const malformed={...freshLearner(),setup:{...freshLearner().setup,accountSetup:true,name:'',step:0}};
  const repaired=prepareAccountSetup(malformed,{id:'student',displayName:'Алия'});
  assert.equal(repaired.setup.name,'Алия');assert.equal(repaired.setup.step,1);
  const noName=prepareAccountSetup({...malformed,setup:{...malformed.setup,step:3}},{id:'student'});
  assert.equal(noName.setup.step,0,'A missing server name must remain editable instead of looping at completion');
});
