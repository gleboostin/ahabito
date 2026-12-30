import test from 'node:test';
import assert from 'node:assert/strict';
import { learnerGuide,setGuideOverrides } from '../dist/learner-guides.js';
import { lessons } from '../dist/content.js';

test('published copy changes explanations without changing curriculum or exposing mutable shared values',()=>{
  const lesson=lessons[0],original=learnerGuide(lesson),source=JSON.stringify(lesson);
  const edited={...original,heading:'Новый заголовок',paragraphs:['Понятное объяснение.']};
  assert.equal(setGuideOverrides({[lesson.id]:edited}),1);
  assert.equal(learnerGuide(lesson).heading,'Новый заголовок');assert.equal(JSON.stringify(lesson),source);
  assert.deepEqual(learnerGuide(lesson).example,original.example);
  const returned=learnerGuide(lesson);returned.paragraphs[0]='changed';assert.equal(learnerGuide(lesson).paragraphs[0],'Понятное объяснение.');
  setGuideOverrides({});assert.deepEqual(learnerGuide(lesson),original);
});
test('unknown lessons, invalid types and changed section structures are rejected',()=>{
  const lesson=lessons.find(l=>learnerGuide(l).sections.length),original=learnerGuide(lesson);
  assert.equal(setGuideOverrides({unknown:original,[lesson.id]:{...original,sections:[]}}),0);
  assert.deepEqual(learnerGuide(lesson),original);
  assert.equal(setGuideOverrides({[lesson.id]:{...original,paragraphs:[{}]}}),0);
});
