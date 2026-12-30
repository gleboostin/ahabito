import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { lessons } from '../dist/content.js';
import { evaluateAnswer } from '../dist/answer-check.js';
import * as c from '../dist/course.js';
import { freshState, readState, finishCourse, storeDraft } from '../dist/model.js';
const lesson = id => lessons.find(l => l.id === id);
function tick(course, item) {
  if (course.phase === 'theory') return c.continueCourseTheory(course, item);
  if (course.phase === 'question') {
    const q = c.currentCourseStep(course, item).question;
    const input = q.inputMode === 'written' ? 'Записываю правило, подставляю данные и проверяю вывод.' : q.inputMode === 'text' ? q.expectedAnswer : q.answer;
    return c.checkCourse(c.selectCourseAnswer(course, input, item, q.id), item, q.id);
  }
  if (course.phase === 'self-check') return c.confirmCourseWritten(course, item);
  if (course.phase === 'feedback') return c.advanceCourse(course, item);
  if (course.phase === 'repair') return c.retryCourse(course, item);
  if (course.phase === 'ready') return c.completeCourse(course, item);
  return course;
}
function finish(course, item) {
  for (let i = 0; i < 100 && course.phase !== 'complete'; i++) course = tick(course, item);
  assert.equal(course.phase, 'complete', item.id);
  return course;
}
const session = course => ({lessonId:course.lessonId, mode:'learn', bank:'base', step:-1, answers:[], selected:null, hint:false, checked:false, showTheory:false, resultSaved:false, course});
const reload = state => readState(JSON.stringify(state), lessons);

test('migration preserves the old retry generator and written self-check, never reinterprets an in-progress answer', () => {
  // One lesson with a choice retry and one whose seeded plan contains written reasoning.
  const writtenLesson = lessons.find(l => c.coursePlan(l, 71, 2, 0).steps.some(s => s.question?.inputMode === 'written'));
  for (const id of [lessons[0].id, writtenLesson.id]) {
    const item = lesson(id);
    let old = c.readCourse({version:2,lessonId:id,seed:71,events:[]}, item);
    old = c.continueCourseTheory(old, item);
    old = c.helpCourse(old, item);
    const upgraded = c.upgradeCourseRecipes(old, item);
    assert.equal(upgraded.phase, 'repair');
    assert.deepEqual(c.currentCourseStep(c.retryCourse(old,item),item).question, c.currentCourseStep(c.retryCourse(upgraded,item),item).question);
    assert.deepEqual(c.courseEvidence(finish(upgraded,item),item).errors, old.errors);
  }
  const item = writtenLesson;
  let old = c.readCourse({version:2,lessonId:item.id,seed:71,events:[]}, item);
  for (let i = 0; i < 70 && old.phase !== 'self-check'; i++) old = tick(old, item);
  assert.equal(old.phase, 'self-check');
  const upgraded = c.upgradeCourseRecipes(old,item);
  assert.equal(upgraded.selected, old.selected);
  assert.deepEqual(c.currentCourseStep(upgraded,item).question,c.currentCourseStep(old,item).question);
  assert.ok(c.courseEvidence(finish(upgraded,item),item).writtenCount > 0);
});

test('linear equations exercise eight different mathematical forms and fresh numerical sets', () => {
  const item = lesson('algebra-7-linear-equations'), sets = new Set();
  for (let seed = 0; seed < 32; seed++) {
    const questions = c.coursePlan(item,seed).steps.filter(s=>s.question?.kind==='practice').map(s=>s.question);
    assert.equal(new Set(questions.map(q=>q.prompt)).size,8);
    assert.equal(new Set(questions.map(q=>q.variant.format)).size,8);
    assert.ok(questions.slice(4).every(q=>q.inputMode==='text'));
    sets.add(questions.map(q=>q.prompt).join('\n'));
  }
  assert.equal(sets.size,32);
});

test('every new lesson keeps valid answer controls and generated answers satisfy the answer checker', () => {
  for (const item of lessons) for (const seed of [1,28,319]) {
    const plan = c.coursePlan(item,seed);
    assert.ok(plan,item.id);
    const prompts = plan.steps.filter(s=>s.question?.kind==='practice').map(s=>s.question.prompt);
    assert.equal(new Set(prompts).size, prompts.length, item.id);
    for (const {question:q} of plan.steps.filter(s=>s.question)) {
      assert.ok(q.options.length>=2 && q.options.length<=4, item.id);
      assert.equal(new Set(q.options).size,q.options.length,item.id);
      if(q.inputMode==='written') continue;
      const input=q.inputMode==='text'?q.expectedAnswer:q.answer;
      assert.equal(evaluateAnswer(q,input).correct,true,`${item.id}: ${q.prompt}`);
    }
  }
});

test('unknown recipe revisions and invalid migration boundaries cannot reinterpret stored evidence', () => {
  const item=lesson('algebra-7-linear-equations'), initial=c.createCourse(item,12);
  for(const fields of [{recipeRevision:2},{legacyStepCount:-1},{legacyStepCount:1.5},{legacyStepCount:15},{recipeRevision:0,legacyStepCount:2}]) assert.equal(c.readCourse({...initial,...fields},item),null);
});
