import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lessons } from '../dist/content.js';
import { notebookExample, notebookLines } from '../dist/notebook-content.js';

const lesson = id => lessons.find(item => item.id === id);

test('every lesson has a concrete sourced notebook example with its own diagram question', () => {
  const before = JSON.stringify(lessons);
  for (const item of lessons) {
    const example = notebookExample(item);
    assert.ok(example, item.id);
    assert.ok(item.questions.includes(example.question), item.id);
    assert.equal(example.prompt, example.question.prompt, item.id);
    assert.equal(example.answer, String(example.question.options[example.question.answer]), item.id);
    assert.ok(example.steps.length > 0, item.id);
    assert.ok(example.steps.every(line => typeof line.write === 'string' && line.write.trim()), item.id);
    if (item.subject === 'geometry') {
      assert.ok(Array.isArray(example.given), item.id);
      assert.ok(example.find, item.id);
      assert.match(example.findLabel, /^(Найти|Доказать|Объяснить|Определить)$/, item.id);
    }
    if (!example.curated) assert.equal(example.steps.map(line => line.write).join(' '), example.question.explanation.replace(/\s+/g, ' ').trim(), item.id);
  }
  assert.equal(JSON.stringify(lessons), before, 'notebook presentation must not change exercise generation or saved answers');
});

test('every grade and subject of the pack includes worked multi-line records with explanations', () => {
  const pairs = new Map(lessons.map(item => [`${item.grade}/${item.subject}`, item]));
  for (const { grade, subject } of pairs.values()) {
    const topics = lessons.filter(item => item.grade === grade && item.subject === subject);
    const examples = topics.map(notebookExample).filter(item => item.curated);
    assert.ok(examples.length >= Math.min(2, topics.length), `${grade}/${subject}`);
    assert.ok(examples.every(item => item.steps.length >= 2), `${grade}/${subject}`);
    assert.ok(examples.some(item => item.steps.some(line => line.note)), `${grade}/${subject}`);
  }
});

test('sentence layout preserves decimal dots, abbreviations, coordinate separators and full statements', () => {
  assert.deepEqual(notebookLines('r = 3.5 см. Найди площадь.'), ['r = 3.5 см.', 'Найди площадь.']);
  assert.deepEqual(notebookLines('Это т. е. пояснение. Далее вычисляем.'), ['Это т. е. пояснение.', 'Далее вычисляем.']);
  assert.deepEqual(notebookLines('См. рис. 2. Точка A(1; 2; 3).'), ['См. рис. 2.', 'Точка A(1; 2; 3).']);
  assert.deepEqual(notebookLines('x = 2.5; y = 3,5.\nОтвет: (2.5; 3,5).'), ['x = 2.5; y = 3,5.', 'Ответ: (2.5; 3,5).']);
});

test('each output is independent and malformed lessons fail without fabricated material', () => {
  const item = lesson('geometry-8-trapezoid');
  const record = notebookExample(item);
  record.steps[0].write = 'changed'; record.given[0] = 'changed';
  assert.notEqual(notebookExample(item).steps[0].write, 'changed');
  assert.notEqual(notebookExample(item).given[0], 'changed');
  for (const bad of [undefined, {}, { questions: [] }, { questions: [{ prompt: 'Q', options: ['A'], answer: 9, explanation: 'E' }] }]) assert.equal(notebookExample(bad), null);
});
