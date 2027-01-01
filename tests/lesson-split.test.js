import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lessons } from '../dist/content.js';
import { createCourse, currentCourseStep, continueCourseTheory, selectCourseAnswer, checkCourse, advanceCourse, retryCourse } from '../dist/course.js';
import { courseView, lessonNotesView } from '../dist/course-ui.js';
import { lessonTutorDraft } from '../dist/lesson-tutor.js';
import { LESSON_STAGES } from '../dist/lesson-stages.js';

const lesson = lessons.find(item => item.id === 'geometry-8-pythagoras');
const render = course => courseView({ lessonId: lesson.id, course }, lesson, {});
function until(predicate) {
  let course = createCourse(lesson, 41);
  for (let i = 0; i < 120 && !predicate(course); i++) {
    if (course.phase === 'theory') course = continueCourseTheory(course, lesson);
    else if (course.phase === 'question') { const q = currentCourseStep(course, lesson).question; const choice = q.inputMode === 'text' ? String(q.expectedAnswer ?? q.answerSpec?.value ?? q.options[q.answer]) : q.answer; course = checkCourse(selectCourseAnswer(course, choice, lesson, q.id), lesson, q.id); }
    else if (course.phase === 'feedback') course = advanceCourse(course, lesson);
    else if (course.phase === 'repair') course = retryCourse(course, lesson);
    else break;
  }
  assert.ok(predicate(course)); return course;
}

test('the lesson header names the lesson and offers back, the tutor and the theme', () => {
  const html = render(createCourse(lesson, 41));
  assert.match(html, /<small>Геометрия · 8 класс<\/small><strong>Теорема Пифагора<\/strong>/);
  assert.match(html, /data-action="leave-lesson" aria-label="Выйти и сохранить урок"/);
  assert.match(html, /data-action="lesson-tutor" aria-haspopup="dialog"/);
  assert.match(html, /data-theme-toggle/);
});

test('six stage tabs mark done, current and upcoming stages without acting as links', () => {
  const first = render(createCourse(lesson, 41));
  const names = [...first.matchAll(/<span class="sky-stepper__name">([^<]+)<\/span>/g)].map(match => match[1]);
  assert.deepEqual(names, LESSON_STAGES);
  const nav = first.match(/<nav class="sky-stepper"[\s\S]*?<\/nav>/)[0];
  assert.equal((nav.match(/aria-current="step"/g) || []).length, 1);
  assert.doesNotMatch(nav, /<a |<button /);
  const practice = until(course => course.phase === 'question' && currentCourseStep(course, lesson).blockIndex === 3);
  const html = render(practice);
  assert.equal((html.match(/sky-stepper__step is-done/g) || []).length, 3);
  assert.match(html, /sky-stepper__step is-current" aria-current="step"><span class="sky-stepper__mark" aria-hidden="true">4<\/span><span class="sky-stepper__name">Практика/);
});

test('theory reads full width; task stages keep the summary beside the task', () => {
  const theory = render(createCourse(lesson, 41));
  assert.doesNotMatch(theory, /class="lesson-page course-page sky-lesson is-split"/);
  assert.doesNotMatch(theory, /class="sky-notes"/);
  // «Разбор» (stage 3) is a worked-example reading in the course engine: full width.
  const worked = until(value => value.phase === 'theory' && currentCourseStep(value, lesson).blockIndex === 2);
  assert.doesNotMatch(render(worked), /sky-lesson is-split/);
  for (const stage of [1, 3, 4]) {
    const course = until(value => ['question', 'feedback'].includes(value.phase) && currentCourseStep(value, lesson).blockIndex === stage);
    const html = render(course);
    assert.match(html, /sky-lesson is-split/, `stage ${stage + 1} is split`);
    assert.ok(html.indexOf('class="sky-notes"') < html.indexOf('class="sky-lesson__work"'), 'summary first in reading order on wide screens');
    assert.match(html, /data-course-question=/);
  }
});

test('the summary comes from the lesson of the active pack: rule, formula, figure and mistakes', () => {
  const html = lessonNotesView(lesson);
  assert.match(html, /Конспект/);
  assert.ok(html.includes(lesson.theory.formula.replace(/&/g, '&amp;').replace(/</g, '&lt;')));
  if (lesson.diagram) assert.match(html, /<svg/);
  for (const mistake of lesson.mistakes.slice(0, 3)) assert.ok(html.includes(mistake.slice(0, 12)));
});

test('the tutor draft names the lesson and task and asks for a hint, not the answer', () => {
  const practice = until(course => course.phase === 'question');
  const question = currentCourseStep(practice, lesson).question;
  const draft = lessonTutorDraft(lesson, practice);
  assert.match(draft, /^Урок «Теорема Пифагора»\. Задание: /);
  assert.ok(draft.includes(question.prompt.slice(0, 20)));
  assert.match(draft, /не называй ответ/);
  assert.doesNotMatch(draft, new RegExp(`Ответ: ${question.options?.[question.answer] ?? 'zzz'}`));
  assert.match(lessonTutorDraft(lesson, createCourse(lesson, 41)), /Объясни эту тему/);
  assert.ok(lessonTutorDraft(lesson, null).length <= 2000);
});
