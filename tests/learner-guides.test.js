import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lessons } from '../dist/content.js';
import { learnerGuide, learnerTheory, learnerSections } from '../dist/learner-guides.js';
import { notebookExample } from '../dist/notebook-content.js';
import { lessonText } from '../dist/content-copy.js';
import { lessonTheoryPages } from '../dist/theory-pages.js';
import { guides as packGuides } from '../dist/pack/index.js';

test('every pack lesson has its own complete explanation and a sourced, annotated example', () => {
  const keys = Object.keys(packGuides);
  assert.deepEqual(keys.sort(),lessons.map(item=>item.id).sort());
  const before=JSON.stringify(lessons);
  const introductions = new Set();
  for (const lesson of lessons) {
    const guide=learnerGuide(lesson);
    assert.ok(guide?.heading.trim(),lesson.id);
    assert.ok(guide.paragraphs.length>=2 && guide.paragraphs.length<=3,lesson.id);
    for(const paragraph of guide.paragraphs) assert.ok(typeof paragraph==='string' && paragraph.trim() && paragraph.length<=280,`${lesson.id}: ${paragraph}`);
    const intro=guide.paragraphs.join(' ');
    assert.ok(!introductions.has(intro),`${lesson.id}: repeated generic introduction`);
    introductions.add(intro);
    assert.equal(guide.sections.length,lesson.theory.sections?.length ?? 0,lesson.id);
    for(const section of guide.sections) {
      assert.ok(section.heading.trim() && section.body.trim(),lesson.id);
      assert.ok(section.body.length<=650,`${lesson.id}: oversized section`);
      assert.deepEqual(Object.keys(section).sort(),['body','heading']);
    }
    assert.equal(guide.example.questionIndex,0,lesson.id);
    assert.ok(guide.example.steps.length>=2 && guide.example.steps.length<=5,lesson.id);
    for(const step of guide.example.steps) assert.ok(step.write?.trim() && step.note?.trim(),`${lesson.id}: missing action or reason`);
    const example=notebookExample(lesson);
    assert.strictEqual(example.question,lesson.questions[0],lesson.id);
    assert.equal(example.answer,String(lesson.questions[0].options[lesson.questions[0].answer]),lesson.id);
    assert.deepEqual(example.steps,guide.example.steps,lesson.id);
  }
  assert.equal(JSON.stringify(lessons),before);
});

test('copy edits preserve formula, proof, example, section order and original source fields', () => {
  for(const lesson of lessons) {
    const before=structuredClone(lesson);
    const display=learnerTheory(lesson);
    assert.equal(display.formula,lesson.theory.formula,lesson.id);
    assert.equal(display.example,lesson.theory.example,lesson.id);
    for(const [index,section] of (lesson.theory.sections ?? []).entries()) {
      for(const key of ['formula','proof','example']) assert.equal(display.sections[index][key],section[key],`${lesson.id}: ${key}`);
      assert.deepEqual(learnerSections(lesson,[section])[0],display.sections[index],lesson.id);
    }
    assert.deepEqual(lesson,before);
  }
});

test('new explanations appear before practice and the worked example precedes detailed rules', () => {
  for(const lesson of lessons) {
    const guide=learnerGuide(lesson);
    const step={kind:'foundation',blockIndex:0,sections:[{heading:lesson.theory.heading,body:lesson.theory.body},...(lesson.theory.sections ?? [])],formula:lesson.theory.formula};
    const pages=lessonTheoryPages(step,lesson);
    const exampleIndex=pages.findIndex(page=>page.kind==='notebook');
    assert.ok(exampleIndex>=1 && exampleIndex<=guide.paragraphs.length,lesson.id);
    assert.equal(pages[0].title,lessonText(guide.heading),lesson.id);
    assert.equal(pages[0].formula,'',lesson.id);
    if(lesson.theory.formula)assert.equal(pages[0].referenceFormula,lesson.theory.formula,lesson.id);
    assert.equal(pages.slice(0,exampleIndex).flatMap(page=>page.paragraphs).join(' '),guide.paragraphs.join(' '),lesson.id);
    for(const section of guide.sections) assert.ok(pages.slice(exampleIndex+1).some(page=>page.title===lessonText(section.heading)),`${lesson.id}: ${section.heading}`);
  }
});

test('returned explanations cannot corrupt future visits, and unknown lessons do not borrow another guide', () => {
  const lesson=lessons[0],expected=learnerGuide(lesson),first=learnerGuide(lesson);
  first.paragraphs[0]='changed';first.sections[0].body='changed';first.example.steps[0].write='changed';
  assert.deepEqual(learnerGuide(lesson),expected);
  for(const item of [null,undefined,{},'missing','__proto__','constructor'])assert.equal(learnerGuide(item),null);
  const unknown={id:'external',theory:{heading:'Тема',body:'Дано: x > 0.',formula:'x > 0',sections:[{heading:'Условие',body:'x ≠ 0',proof:'Проверка'}]}};
  const display=learnerTheory(unknown);
  assert.equal(display.body,unknown.theory.body);
  assert.deepEqual(display.sections,unknown.theory.sections);
  assert.deepEqual(learnerSections(unknown,[{heading:'Другая часть',body:'y > 0'}]),[{heading:'Другая часть',body:'y > 0'}]);
});
