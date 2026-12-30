import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lessons } from '../dist/content.js';
import { theoryCopy } from '../dist/theory-copy.js';

const text = id => {
  const copy = theoryCopy(lessons.find(lesson => lesson.id === id));
  assert.ok(copy, `Missing introduction: ${id}`);
  return [copy.heading, ...copy.paragraphs, copy.formula, ...(copy.terms ?? []).flatMap(term => [term.term, term.meaning])].join('\n');
};

test('short introductions cover both subjects in every grade without modifying source lessons', () => {
  const before = JSON.stringify(lessons);
  const covered = lessons.filter(lesson => theoryCopy(lesson));
  assert.ok(covered.length > 0);
  // Every grade and subject the pack teaches has at least one short introduction.
  for (const { grade, subject } of lessons) {
    assert.ok(covered.some(lesson => lesson.grade === grade && lesson.subject === subject), `${grade}: ${subject}`);
  }
  for (const lesson of covered) {
    const copy = theoryCopy(lesson);
    assert.equal(typeof copy.heading, 'string');
    assert.ok(copy.heading.trim().length > 0);
    assert.ok(copy.paragraphs.length >= 2 && copy.paragraphs.length <= 4);
    assert.ok(copy.paragraphs.every(paragraph => typeof paragraph === 'string' && paragraph.trim() && paragraph.length < 320), lesson.id);
    assert.equal(new Set(copy.paragraphs).size, copy.paragraphs.length);
    assert.ok(!/[<>][a-z/]/i.test(text(lesson.id)), lesson.id);
    for (const term of copy.terms ?? []) assert.ok(term.term.trim() && term.meaning.trim());
  }
  assert.equal(JSON.stringify(lessons), before);
});

test('unknown lessons use the original presentation and returned copies cannot alter other visits', () => {
  for (const lesson of [null, undefined, {}, { id: 'missing' }, { id: '__proto__' }, { id: 'constructor' }]) {
    assert.equal(theoryCopy(lesson), null);
  }
  const lesson = lessons.find(item => item.id === 'algebra-8-square-roots');
  const first = theoryCopy(lesson);
  const saved = structuredClone(first);
  first.paragraphs.splice(0);
  first.terms[0].meaning = 'changed';
  assert.deepEqual(theoryCopy(lesson), saved);
});
