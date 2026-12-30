import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lessons } from '../dist/content.js';
import { createCourse, coursePlan } from '../dist/course.js';
import { courseView } from '../dist/course-ui.js';
import { LESSON_DURATION_LABEL } from '../dist/learning-format.js';

const algebra = lessons.find(lesson => lesson.subject === 'algebra');
const geometry = lessons.find(lesson => lesson.id === 'geometry-8-trapezoid');
const render = (lesson, phase, saved = false, next = null) => courseView({
  course: { ...createCourse(lesson, 41), phase }, resultSaved: saved,
}, lesson, {}, next);

test('only a saved completed topic offers the other subject as a voluntary choice', () => {
  for (const [lesson, subject, title] of [[algebra, 'geometry', 'Геометрия'], [geometry, 'algebra', 'Алгебра']]) {
    const html = render(lesson, 'complete', true);
    assert.match(html, new RegExp(`data-action="choose-subject" data-subject="${subject}"`));
    assert.ok(html.includes(`<h2 id="subject-reminder-title">${title}</h2>`));
    assert.match(html, /Если хочешь сменить предмет/);
    assert.equal((html.match(/class="course-subject-reminder"/g) || []).length, 1);
    assert.doesNotMatch(render(lesson, 'complete', false), /course-subject-reminder|choose-subject/);
    assert.doesNotMatch(render(lesson, 'ready', true), /course-subject-reminder|choose-subject/);
  }
});

test('the reminder never interrupts theory, questions, feedback or repair', () => {
  const course = createCourse(geometry, 41);
  const plan = coursePlan(geometry, course.seed);
  for (let stepIndex = 0; stepIndex < plan.steps.length; stepIndex++) {
    const step = plan.steps[stepIndex];
    const phases = step.type === 'theory' ? ['theory'] : ['question', 'feedback', 'repair'];
    for (const phase of phases) {
      const html = courseView({ course: { ...course, stepIndex, phase }, resultSaved: true }, geometry, {});
      assert.doesNotMatch(html, /course-subject-reminder|choose-subject/, `step ${stepIndex}, ${phase}`);
    }
  }
  assert.doesNotMatch(render(geometry, 'reinforcement', true), /course-subject-reminder|choose-subject/);
});

test('the primary next-topic action stays in the same subject', () => {
  const next = lessons.find(lesson => lesson.subject === 'geometry' && lesson.id !== geometry.id);
  const html = render(geometry, 'complete', true, next);
  assert.ok(html.includes(`data-lesson="${next.id}"`));
  assert.ok(html.indexOf(`data-lesson="${next.id}"`) < html.indexOf('class="course-subject-reminder"'));
  const wrongSubject = render(geometry, 'complete', true, algebra);
  assert.ok(!wrongSubject.includes(`data-lesson="${algebra.id}"`));
  assert.match(wrongSubject, /data-action="choose-subject" data-subject="algebra"/);
});

test('the introductory theory describes the whole lesson duration and allows pauses', () => {
  const course = createCourse(geometry, 41);
  const session = { course, solutionNotes: { note: 'сохранённый черновик' } };
  const snapshot = structuredClone(session);
  const html = courseView(session, geometry, {});
  assert.match(html, /<details class="course-outline">/);
  assert.ok(html.includes(`Около ${LESSON_DURATION_LABEL}`));
  assert.match(html, /Можно прерваться — место в уроке и записи сохраняются/);
  assert.deepEqual(session, snapshot);
});
