import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lessons } from '../dist/content.js';
import { paletteResults, paletteView, createSkyHeader } from '../dist/sky-header.js';
import { readCourseFilter, writeCourseFilter, filterLessons, courseLabel, COURSE_FILTER_KEY } from '../dist/course-filter.js';

test('search palette finds lessons of the active content pack and matching sections', () => {
  const sample = lessons.find(lesson => lesson.title.length > 6);
  const word = sample.title.split(/\s+/).find(part => part.length > 4) ?? sample.title;
  const found = paletteResults(lessons, word);
  assert.ok(found.lessons.length > 0 && found.lessons.length <= 8);
  assert.ok(found.lessons.every(lesson => lessons.includes(lesson)), 'no invented results');
  assert.deepEqual(paletteResults(lessons, 'рейт').sections.map(item => item.route), ['rating']);
  assert.ok(paletteResults(lessons, '').sections.some(item => item.route === 'classes'));
  const html = paletteView(lessons, word);
  assert.match(html, new RegExp(`href="#theory/${found.lessons[0].id}"`));
  assert.match(html, /data-palette-ask/);
});

test('search palette escapes the query and offers the tutor when no topic matches', () => {
  const html = paletteView(lessons, '<img src=x onerror=alert(1)> zzzqqq');
  assert.doesNotMatch(html, /<img/);
  assert.match(html, /&lt;img src=x/);
  assert.match(html, /Тема не найдена/);
  assert.match(html, /Спросить ИИ-репетитора/);
  assert.doesNotMatch(paletteView(lessons, ''), /data-palette-ask/);
});

test('course filter stores only pack subjects and narrows lessons by subject', () => {
  const store = new Map();
  const storage = { getItem: key => store.get(key) ?? null, setItem: (key, value) => store.set(key, value), removeItem: key => store.delete(key) };
  assert.equal(readCourseFilter(storage), '');
  assert.equal(writeCourseFilter('geometry', storage), 'geometry');
  assert.equal(store.get(COURSE_FILTER_KEY), 'geometry');
  assert.equal(readCourseFilter(storage), 'geometry');
  assert.equal(writeCourseFilter('ielts', storage), '');
  assert.equal(store.has(COURSE_FILTER_KEY), false);
  store.set(COURSE_FILTER_KEY, 'sat');
  assert.equal(readCourseFilter(storage), '', 'exam courses are trainer links, not lesson filters');
  assert.equal(readCourseFilter({ getItem() { throw new Error('blocked'); } }), '');
  const geometry = filterLessons(lessons, 'geometry');
  assert.ok(geometry.length > 0 && geometry.every(lesson => lesson.subject === 'geometry'));
  assert.equal(filterLessons(lessons, ''), lessons);
  assert.equal(courseLabel(''), 'Все курсы');
  assert.equal(courseLabel('algebra'), 'Алгебра');
});

test('header controller is inert without a document', () => {
  const header = createSkyHeader({ doc: null, win: null });
  assert.doesNotThrow(() => { header.sync(); header.openSearch(); header.closeMenus(); });
});
