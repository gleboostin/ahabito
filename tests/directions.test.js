import test from 'node:test';
import assert from 'node:assert/strict';
import { DIRECTIONS, DIRECTION_GROUPS, EXAM_STUB_IDS, directionById, directionsInGroup, examRoute } from '../dist/directions.js';
import { examView } from '../dist/exam-space.js';
import { createHomeData } from '../dist/redesign/home-data.js';
import { freshState } from '../dist/model.js';
import { lessons } from '../dist/content.js';

test('the catalogue has the school subjects and every exam direction in two groups', () => {
  assert.deepEqual(DIRECTION_GROUPS.map(group => group.id), ['school', 'exam']);
  assert.deepEqual(directionsInGroup('school').map(item => item.id), ['algebra', 'geometry']);
  assert.deepEqual(directionsInGroup('exam').map(item => item.title), ['SAT Math', 'НЦТ', 'ОРТ', 'IELTS', 'SAT Verbal']);
  assert.equal(new Set(DIRECTIONS.map(item => item.id)).size, DIRECTIONS.length, 'ids are unique');
  for (const item of DIRECTIONS) {
    assert.ok(['active', 'soon'].includes(item.status));
    assert.match(item.href, /^#/);
    if (item.group === 'exam') assert.ok(Array.isArray(item.sections), `${item.id} has a sections slot for its future programme`);
  }
});

test('announced exams have no programme yet; SAT Math opens the adaptive practice', () => {
  assert.deepEqual(EXAM_STUB_IDS, ['nct', 'ort', 'ielts', 'sat-verbal']);
  for (const id of EXAM_STUB_IDS) {
    assert.equal(directionById(id).status, 'soon');
    assert.deepEqual(directionById(id).sections, [], 'no topics are invented for unpublished directions');
    assert.equal(examRoute(id), `exam/${id}`);
  }
  assert.equal(directionById('sat-math').href, '#adaptive');
  assert.equal(examRoute('sat-math'), 'adaptive', 'the SAT Math card leads to the adaptive sat-math course');
  assert.equal(examRoute('algebra'), null);
  assert.equal(examRoute('unknown'), null);
});

test('the stub page announces the exam without lessons, tasks or theory', () => {
  for (const id of EXAM_STUB_IDS) {
    const html = examView(id);
    const direction = directionById(id);
    assert.match(html, new RegExp(`<h1 id="exam-title">${direction.title}</h1>`));
    assert.match(html, /exam-badge--soon">Скоро</);
    assert.match(html, /Программа в разработке/);
    assert.match(html, /href="#adaptive"/, 'links to what is already available');
    assert.match(html, /href="#subject\/algebra"/);
    assert.doesNotMatch(html, /data-lesson=|data-topic-id=|#lesson\/|#theory\//);
  }
  assert.equal(examView('missing'), '');
});

test('the home data lists the exam directions with their status', () => {
  const data = createHomeData(freshState(), lessons);
  assert.deepEqual(data.exams.map(item => [item.id, item.statusLabel]), [
    ['sat-math', 'Доступно'], ['nct', 'Скоро'], ['ort', 'Скоро'], ['ielts', 'Скоро'], ['sat-verbal', 'Скоро'],
  ]);
  assert.equal(data.groups.school.title, 'Школьная программа');
  assert.equal(data.groups.exam.title, 'Подготовка к экзаменам');
  assert.deepEqual(data.subjects.map(item => item.id), ['algebra', 'geometry'], 'school subjects keep their progress cards');
});
