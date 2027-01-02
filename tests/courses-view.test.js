import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lessons } from '../dist/content.js';
import { freshState } from '../dist/model.js';
import { coursesView, courseModules, coursesGrade } from '../dist/courses-view.js';
import { activeNavIndex } from '../dist/gooey-nav.js';

const state = () => { const value = freshState(); value.learner.profile = { name: 'Алия', grade: 8 }; return value; };
const grade8 = lessons.filter(lesson => lesson.grade === 8);

test('courses pick the class from the route and fall back to the registered class', () => {
  assert.equal(coursesGrade('courses', 8), 8);
  assert.equal(coursesGrade('courses/10', 8), 10);
  assert.equal(coursesGrade('courses/12', 8), 8);
  assert.equal(coursesGrade('courses', undefined), 7);
  for (const route of ['courses', 'courses/9']) assert.equal(activeNavIndex(route), 1);
});

test('modules are the chapters of the active pack with every lesson of the class', () => {
  const modules = courseModules(state(), lessons, { grade: 8 });
  const ids = modules.flatMap(module => module.rows.map(row => row.id)).sort();
  assert.deepEqual(ids, grade8.map(lesson => lesson.id).sort(), 'no lesson is lost or invented');
  assert.ok(modules.every(module => module.percent === 0 && module.rows.every(row => row.status.key === 'new')));
  const geometry = courseModules(state(), lessons, { grade: 8, course: 'geometry' });
  assert.ok(geometry.length > 0 && geometry.every(module => module.subject === 'geometry'));
});

test('lesson status follows stored progress and drafts', () => {
  const value = state();
  const [done, active] = grade8.filter(lesson => lesson.subject === 'algebra');
  value.progress[done.id] = { completedAt: Date.now() - 20 * 864e5, dueAt: Date.now() + 864e5, stage: 3, reviewCount: 3, lastAwardDate: '' };
  value.drafts[active.id] = { lessonId: active.id, mode: 'learn', step: 0, answers: [], resultSaved: false, updatedAt: Date.now() };
  const rows = courseModules(value, lessons, { grade: 8, course: 'algebra' }).flatMap(module => module.rows);
  const byId = Object.fromEntries(rows.map(row => [row.id, row.status]));
  assert.equal(byId[active.id].action, 'Продолжить');
  assert.match(byId[active.id].text, /^Этап 1 из 6/);
  assert.ok(['Повторить', 'Закрепить'].includes(byId[done.id].action));
});

test('courses page links exam courses to the trainer, marks IELTS as coming and offers all classes', () => {
  const html = coursesView(state(), lessons, { grade: 8, course: '', ownGrade: 8 });
  assert.match(html, /data-course-filter="" aria-pressed="true">Все/);
  assert.match(html, /data-course-filter="algebra" aria-pressed="false"/);
  assert.match(html, /href="#adaptive" title="Курс тренажёра">SAT Math/);
  assert.match(html, /href="#adaptive" title="Курс тренажёра">ОРТ/);
  assert.match(html, /disabled title="Материалы готовятся">IELTS</);
  for (const grade of [7, 8, 9, 10, 11]) assert.match(html, new RegExp(`<option value="${grade}"`));
  assert.match(html, /<select data-courses-grade aria-label="Другие классы">/);
  assert.match(html, /<option value="8" selected>8 класс · мой/);
  assert.match(coursesView(state(), lessons, { grade: 9, ownGrade: 8 }), /href="#courses\/8">Вернуться в свой класс/);
  assert.equal((html.match(/data-lesson="/g) || []).length, grade8.length);
  assert.match(html, />Другие классы</);
  assert.match(coursesView(state(), lessons, { grade: 11, ownGrade: 8 }), lessons.some(lesson => lesson.grade === 11) ? /sky-module/ : /пока нет уроков для 11 класса/);
});
