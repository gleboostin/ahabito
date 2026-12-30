import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lessons } from '../dist/content.js';
import { reviewQuestions } from '../dist/review-content.js';
import { addDays, dayKey, freshState, readState, getStats, finishSession, storeDraft, clearFinishedDrafts, markAnswerChecked } from '../dist/model.js';

const now = new Date(2026,9,20,12).getTime();
const lessonId = lessons[0].id;
const completedSession = (overrides={}) => ({
  lessonId, mode:'learn', bank:'base', step:3,
  answers:[{correct:true,helped:false},{correct:true,helped:false},{correct:true,helped:false}],
  selected:null, hint:false, checked:false, showTheory:false, resultSaved:false,
  ...overrides,
});
test('first lesson awards XP once and schedules tomorrow',()=>{
  const s=completedSession();
  const result=finishSession(freshState(),s,now);
  assert.equal(result.xp,20);
  assert.equal(result.progress[lessonId].dueAt,addDays(now,1));
  assert.deepEqual(result.activity,[dayKey(new Date(now))]);
  assert.equal(finishSession(result,s,now).xp,20);
  const restored=readState(JSON.stringify(result),lessons);
  assert.equal(restored.drafts[lessonId].resultSaved,true);
  assert.equal(restored.draft,null);
});
test('early practice does not farm XP or push the review away',()=>{
  const state=finishSession(freshState(),completedSession(),now);
  const after=finishSession(state,completedSession({mode:'review',bank:'review'}),now+3600000);
  assert.equal(after.xp,20);
  assert.equal(after.progress[lessonId].dueAt,addDays(now,1));
  assert.equal(after.progress[lessonId].reviewCount,0);
});
test('independent scheduled review lengthens interval',()=>{
  const state=finishSession(freshState(),completedSession(),now);
  const later=addDays(now,1);
  const after=finishSession(state,completedSession({mode:'review',bank:'review'}),later);
  assert.equal(after.xp,30);
  assert.equal(after.progress[lessonId].dueAt,addDays(later,3));
  assert.equal(after.progress[lessonId].reviewCount,1);
  assert.equal(getStats(after,lessons,new Date(later)).streak,2);
});
test('assistance or errors keep review close',()=>{
  const state=finishSession(freshState(),completedSession(),now);
  const later=addDays(now,1);
  const after=finishSession(state,completedSession({mode:'review',bank:'review',answers:[{correct:true,helped:true},{correct:false,helped:false},{correct:true,helped:false}]}),later);
  assert.equal(after.progress[lessonId].dueAt,addDays(later,1));
  assert.equal(after.progress[lessonId].stage,0);
});
test('an early mistake resets the interval stage before the next successful review',()=>{
  const state=finishSession(freshState(),completedSession(),now);
  state.progress[lessonId]={...state.progress[lessonId],stage:5,dueAt:addDays(now,60)};
  const afterMistake=finishSession(state,completedSession({
    mode:'review',bank:'review',
    answers:[{correct:false,helped:false},{correct:true,helped:false},{correct:true,helped:false}],
  }),now+3600000);
  const nextDue=addDays(now+3600000,1);
  assert.equal(afterMistake.progress[lessonId].stage,0);
  assert.equal(afterMistake.progress[lessonId].dueAt,nextDue);
  const afterSuccess=finishSession(afterMistake,completedSession({mode:'review',bank:'review'}),nextDue);
  assert.equal(afterSuccess.progress[lessonId].stage,1);
  assert.equal(afterSuccess.progress[lessonId].dueAt,addDays(nextDue,3));
});
test('streak remains yesterday until today is finished; a gap breaks it',()=>{
  const state={...freshState(),activity:[dayKey(new Date(addDays(now,-2))),dayKey(new Date(addDays(now,-1)))]};
  assert.equal(getStats(state,lessons,new Date(now)).streak,2);
  assert.equal(getStats(state,lessons,new Date(addDays(now,1))).streak,0);
});
test('checked answer and unfinished lesson survive reload',()=>{
  const state=freshState();
  state.draft={...completedSession(),step:1,answers:[{correct:true,helped:false}],selected:2,checked:true,resultSaved:false};
  const decoded=readState(JSON.stringify(state),lessons);
  assert.equal(decoded.draft.step,1);
  assert.equal(decoded.draft.selected,2);
  assert.equal(decoded.draft.checked,true);
  assert.equal(decoded.drafts[lessonId],decoded.draft);
});
test('two unfinished lessons survive reload and finishing one preserves the other',()=>{
  const first={...completedSession(),step:1,answers:[{correct:true,helped:false}]};
  const second={...completedSession({lessonId:lessons[1].id}),step:0,answers:[]};
  let state=storeDraft(freshState(),first,now);
  state=storeDraft(state,second,now+1000);
  state=readState(JSON.stringify(state),lessons);
  assert.equal(state.drafts[lessonId].step,1);
  assert.equal(state.drafts[lessons[1].id].step,0);
  assert.equal(state.draft.lessonId,lessons[1].id);
  state=finishSession(state,completedSession({lessonId:lessons[1].id}),now+2000);
  assert.equal(state.draft.lessonId,lessonId);
  assert.equal(state.drafts[lessons[1].id].resultSaved,true);
  state=clearFinishedDrafts(state);
  assert.equal(state.drafts[lessons[1].id],undefined);
  assert.equal(state.draft.step,1);
});
test('invalid per-topic drafts do not discard a valid saved lesson',()=>{
  const valid={...completedSession(),step:1,answers:[{correct:true,helped:false}]};
  const input={
    ...freshState(),
    drafts:{
      [lessonId]:valid,
      [lessons[1].id]:{...valid,lessonId:lessons[1].id,answers:[null]},
    },
    draft:{...valid,step:99},
  };
  const decoded=readState(JSON.stringify(input),lessons);
  assert.equal(decoded.draft.lessonId,lessonId);
  assert.equal(decoded.drafts[lessonId].step,1);
  assert.equal(decoded.drafts[lessons[1].id],undefined);
});
test('opening theory after checking an independent answer does not change its score',()=>{
  const checked=markAnswerChecked({
    ...completedSession(),step:0,answers:[],selected:1,hint:false,showTheory:false,
  });
  checked.showTheory=true;
  const restored=readState(JSON.stringify(storeDraft(freshState(),checked,now)),lessons).draft;
  assert.equal(restored.checkedHelped,false);
  const state=finishSession(freshState(),completedSession(),now);
  const after=finishSession(state,completedSession({
    mode:'review',bank:'review',
    answers:[{correct:true,helped:restored.checkedHelped},{correct:true,helped:false},{correct:true,helped:false}],
  }),addDays(now,1));
  assert.equal(after.progress[lessonId].stage,1);
  const assisted=markAnswerChecked({...checked,checked:false,hint:true,showTheory:false});
  assisted.hint=false;
  assert.equal(assisted.checkedHelped,true);
});
test('legacy checked drafts retain assistance when migrated',()=>{
  const state=freshState();
  state.draft={...completedSession(),step:0,answers:[],selected:1,checked:true,hint:true};
  const restored=readState(JSON.stringify(state),lessons);
  assert.equal(restored.draft.checkedHelped,true);
});
test('invalid saved state falls back safely',()=>{
  assert.deepEqual(readState('{broken',lessons),freshState());
  assert.deepEqual(readState('null',lessons),freshState());
  const state=readState(JSON.stringify({version:1,grade:99,xp:-8,progress:{unknown:{dueAt:2}},draft:{lessonId,step:99}}),lessons);
  assert.equal(state.grade,7);
  assert.equal(state.xp,0);
  assert.equal(state.draft,null);
});
test('every lesson and review bank contains three complete unique-choice tasks',()=>{
  assert.ok(lessons.length > 10);
  assert.equal(new Set(lessons.map(l=>l.id)).size,lessons.length);
  for(const lesson of lessons) {
    assert.ok(lesson.theory.heading && lesson.theory.body && lesson.theory.formula && lesson.theory.example);
    for(const bank of [lesson.questions,reviewQuestions[lesson.id]]) {
      assert.equal(bank.length,3);
      for(const q of bank) {
        assert.equal(q.options.length,4);
        assert.equal(new Set(q.options).size,4);
        assert.ok(q.answer>=0 && q.answer<4);
        assert.ok(q.prompt && q.explanation && q.hint);
      }
    }
    assert.ok(reviewQuestions[lesson.id].every(q=>!lesson.questions.some(old=>old.prompt === q.prompt)));
  }
});
