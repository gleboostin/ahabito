import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lessons } from '../dist/content.js';
import { recapQuestion } from '../dist/recap.js';
import { recapView } from '../dist/recap-ui.js';
import { esc } from '../dist/ui.js';
import { lessonText } from '../dist/content-copy.js';
import { learnerTheory } from '../dist/learner-guides.js';

const source = lessons.find(lesson => lesson.id === 'algebra-8-root-transformations');
const target = lessons.find(lesson => lesson.id === 'algebra-11-derivative');
const gate = overrides => ({ sourceLessonId: source.id, targetLessonId: target.id, round: 0, phase: 'intro', step: 0, selected: null, checked: false, answers: [], failures: 0, createdAt: 1792926000000, ...overrides });
const render = stage => recapView(stage, source, target, lessons);

test('new-topic entry starts with recall and does not disclose the previous answer', () => {
  const html = render(gate());
  assert.match(html, /Повторение прошлого урока/);
  assert.match(html, /data-action="recap-begin"/);
  assert.ok(html.includes(source.title));
  assert.ok(!html.includes(source.theory.body));
  assert.doesNotMatch(html, /data-action="(?:recap-continue|start-questions)"|data-lesson=/);
});

test('recall options carry current-question identity and checking requires a selection', () => {
  const stage = gate({ phase: 'question' });
  const question = recapQuestion(stage, lessons);
  assert.ok(question?.id);
  const html = render(stage);
  const buttons = [...html.matchAll(/<button[^>]*data-recap-answer="(\d+)"[^>]*>/g)].map(match => match[0]);
  assert.equal(buttons.length, question.options.length);
  assert.ok(buttons.every(button => button.includes(`data-recap-question="${question.id}"`)));
  assert.match(html, /data-action="recap-check"[^>]*disabled/);
  assert.match(html, /data-action="recap-help"/);
  assert.doesNotMatch(html, /data-action="recap-continue"/);
  const selected = render({ ...stage, selected: question.answer });
  assert.doesNotMatch(selected, /data-action="recap-check"[^>]*disabled/);
});

test('repair teaches the old topic and offers retry or pause, never the new lesson', () => {
  const stage = gate({ phase: 'repair', checked: true, failures: 1 });
  const html = render(stage);
  assert.match(html, /Повторим правило/);
  assert.ok(html.includes(esc(lessonText(recapQuestion(stage, lessons).explanation))));
  assert.ok(html.includes(esc(lessonText(source.theory.example))));
  assert.match(html, /data-action="recap-retry"/);
  assert.match(html, /data-action="leave-lesson"/);
  assert.doesNotMatch(html, /data-action="(?:recap-continue|start-questions)"|data-lesson=/);
});

test('rules drawn from deeper theory are explained visibly, without needing to expand details', () => {
  let subsectionChecks = 0;
  for (const lesson of lessons) {
    const stage = gate({ sourceLessonId: lesson.id, phase: 'repair', checked: true, failures: 1 });
    const question = recapQuestion(stage, lessons);
    const index = question.source.field.match(/^theory\.sections\.(\d+)\.body$/)?.[1];
    if (index == null) continue;
    const subsection = learnerTheory(lesson).sections[Number(index)];
    const html = recapView(stage, lesson, target, lessons);
    const visible = html.split('<details')[0];
    assert.ok(visible.includes(esc(lessonText(subsection.body))), `Expected visible explanation from ${lesson.id}: ${question.source.field}`);
    assert.ok(visible.includes(esc(lessonText(subsection.heading))));
    subsectionChecks++;
  }
  assert.ok(subsectionChecks > 0);
});

test('new lesson becomes available only on the completed-recall view', () => {
  const html = render(gate({ phase: 'ready', step: 1, checked: true }));
  assert.match(html, /data-action="recap-continue"/);
  assert.ok(html.includes(target.title));
  assert.match(html, /aria-valuenow="2"/);
  assert.match(html, /Оба задания решены верно/);
});

test('a failed example keeps visible credit for the rule and promises only one new example', () => {
  const stage = gate({ phase: 'repair', step: 1, checked: true, failures: 1, answers: [{ correct: true }, { correct: false }] });
  const html = render(stage);
  assert.match(html, /Решение задачи/);
  assert.match(html, /Ответ по теории сохранён/);
  assert.match(html, /Решить другой пример/);
  assert.match(html, /aria-valuenow="1"/);
  assert.doesNotMatch(html, /снова проверим правило и его применение/);
});
