import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lessons } from '../dist/content.js';
import { createCourse, coursePlan, currentCourseStep } from '../dist/course.js';
import { lessonTheoryPages, currentTheoryPage, theoryParagraphs } from '../dist/theory-pages.js';
import { theoryPageView, notebookView, theoryReaderView } from '../dist/theory-ui.js';
import { esc, icon } from '../dist/ui.js';

const lesson = lessons.find(item => item.id === 'algebra-8-rational-expressions');
const helpers = { esc, icon };
const plain = value => String(value).replace(/\s+/g,' ').trim();

function theoryStep(item, blockIndex = 0) {
  const course = createCourse(item, 23), plan = coursePlan(item, 23);
  course.stepIndex = plan.steps.findIndex(step => step.type === 'theory' && step.blockIndex === blockIndex);
  return currentCourseStep(course, item);
}

test('every lesson explains the idea, models a solution, then gives the general rules before practice', () => {
  for (const item of lessons) {
    const foundation = lessonTheoryPages(theoryStep(item), item);
    assert.ok(foundation.length >= 2, item.id);
    assert.equal(foundation[0].kind, 'rule', item.id);
    assert.ok(foundation.findIndex(page => page.kind === 'notebook') > 0, item.id);
    assert.equal(foundation.filter(page => page.kind === 'notebook').length, 1, item.id);
    assert.ok(foundation.filter(page => page.kind !== 'notebook').every(page => page.kind === 'rule'), item.id);
    const deeper = lessonTheoryPages(theoryStep(item, 2), item);
    assert.ok(deeper.some(page => ['proof','example'].includes(page.kind)), item.id);
    assert.ok(deeper.every(page => page.kind !== 'notebook'), item.id);
    if (item.mistakes?.length) {
      assert.equal(deeper.at(-1).kind, 'mistakes', item.id);
      assert.deepEqual(deeper.at(-1).items, item.mistakes);
    }
  }
});

test('saved reading positions are scoped to the current theory step and checked against the actual page count', () => {
  const step = theoryStep(lesson), count = lessonTheoryPages(step, lesson).length;
  for (const index of [0, 1, count - 1]) {
    const session = { theoryPage: { stepId: step.id, index } };
    const before = structuredClone(session);
    const current = currentTheoryPage(session, step, lesson);
    assert.equal(current.index, index);
    assert.strictEqual(current.page, current.pages[index]);
    assert.deepEqual(session, before);
  }
  for (const cursor of [undefined, null, {}, { stepId: 'another-step', index: 1 },
    { stepId: step.id, index: -1 }, { stepId: step.id, index: 0.5 },
    { stepId: step.id, index: '1' }, { stepId: step.id, index: count },
    { stepId: step.id, index: 99 }, { stepId: step.id, index: Infinity }]) {
    assert.equal(currentTheoryPage({theoryPage:cursor}, step, lesson).index, 0);
  }
});

test('paragraph layout preserves mathematical restrictions, decimals, coordinates and abbreviations', () => {
  const content = 'При a > 0 и b ≠ 0 выражение имеет смысл. Число 3.14 — десятичная дробь; точка A(1; 2; 3) задана координатами. См. рис. 2. Для отрицательного основания, т. е. при a < 0, сначала нужно проверить, определена ли выбранная степень. Отрицательный показатель означает обратную величину, а не отрицательный результат.';
  const expected = plain(content);
  const original = Intl.Segmenter;
  try {
    for (const segmentation of [original, undefined]) {
      Intl.Segmenter = segmentation;
      const paragraphs = theoryParagraphs(content);
      assert.ok(paragraphs.length > 1);
      assert.equal(plain(paragraphs.join(' ')), expected);
      assert.ok(paragraphs.some(paragraph => paragraph.includes('3.14')));
      assert.ok(paragraphs.some(paragraph => paragraph.includes('A(1; 2; 3)')));
      assert.ok(paragraphs.some(paragraph => paragraph.includes('a > 0 и b ≠ 0')));
    }
  } finally { Intl.Segmenter = original; }
  assert.deepEqual(theoryParagraphs(undefined), []);
  assert.deepEqual(theoryParagraphs('  '), []);
});

test('deduplicating an overview never drops the formula, example or proof attached to the same source rule', () => {
  const item = {
    id:'test-reading-source', title:'Источник', subject:'algebra',
    theory:{heading:'Правило',body:'Правило действует только при x > 0.',formula:'x > 0'},
    questions:[{prompt:'Вычисли 2 + 2.',options:['4','5'],answer:0,explanation:'2 + 2 = 4.'}],
  };
  const sections = [{heading:'Правило',body:item.theory.body},{heading:'Полная запись',body:item.theory.body,formula:'√(x²) = x при x > 0',example:'√(2²) = 2.',proof:'При x > 0 модуль x равен x.'}];
  const foundation = lessonTheoryPages({kind:'foundation',blockIndex:0,sections,formula:item.theory.formula},item);
  const deeper = lessonTheoryPages({kind:'deeper',blockIndex:2,sections},item);
  assert.equal(foundation.filter(page => page.paragraphs?.includes(item.theory.body)).length,1);
  assert.ok(foundation.some(page => page.formula === sections[1].formula));
  assert.ok(deeper.some(page => page.kind === 'example' && page.paragraphs.includes(sections[1].example)));
  assert.ok(deeper.some(page => page.kind === 'proof' && page.paragraphs.includes(sections[1].proof)));
});

test('theory and notebook text is escaped without turning learner-visible examples into markup', () => {
  const attack = '<img src=x onerror="alert(1)">';
  const html = theoryPageView({kind:'rule',paragraphs:[attack],formula:attack,terms:[{term:attack,meaning:attack}],rule:attack},lesson,helpers);
  assert.ok(html.includes(esc(attack)));
  assert.doesNotMatch(html,/<img|<script/i);
  const item = {id:'test-escaping',subject:'algebra',questions:[{prompt:attack,options:[attack,'none'],answer:0,explanation:attack}]};
  const notebook = notebookView(item,helpers);
  assert.ok(notebook.includes(esc(attack)));
  assert.doesNotMatch(notebook,/<img|<script/i);
});

test('the standalone theory reader opens one section initially and retains the complete notebook record', () => {
  const html = theoryReaderView(lesson,helpers);
  const records = html.match(/<details class="theory-reader-part"[^>]*>/g);
  assert.ok(records.length > 1);
  assert.equal(records.filter(record => / open/.test(record)).length,1);
  assert.match(records[0],/ open/);
  assert.match(html,/class="notebook-sheet"/);
  assert.match(html,/class="notebook-lines"/);
  assert.doesNotMatch(html,/Посмотреть образец записи/);
});
