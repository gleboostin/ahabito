import test from 'node:test';
import assert from 'node:assert/strict';
import { lessons } from '../dist/content.js';
import { coursePlan, createCourse, currentCourseStep, continueCourseTheory, selectCourseAnswer, readCourse } from '../dist/course.js';

function trackedLesson() {
  const original = lessons.find(lesson => lesson.id === 'algebra-8-square-roots');
  let reads = 0;
  const lesson = { ...original, theory: { ...original.theory,
    get body() { reads++; return original.theory.body; },
  } };
  return { lesson, reads: () => reads };
}

test('typing reuses the question recipes without granting progress or changing the current question', () => {
  const { lesson, reads } = trackedLesson();
  let course = continueCourseTheory(createCourse(lesson, 831), lesson);
  const question = currentCourseStep(course, lesson).question;
  const count = reads(), events = course.events;
  for (let index = 0; index < 100; index++) {
    assert.deepEqual(currentCourseStep(course, lesson).question, question);
    course = selectCourseAnswer(course, question.inputMode === 'text' ? String(index) : index % question.options.length, lesson, question.id);
  }
  assert.equal(reads(), count, 'A keypress must not rebuild all the theory and question variants');
  assert.deepEqual(course.events, events);
  assert.equal(course.phase, 'question');
  assert.equal(course.answers.length, 0);
  assert.equal(readCourse({ ...course, phase: 'complete', answers: [{ correct: true }] }, lesson).phase, 'question');
});

test('returned steps and public plans cannot alter a cached question or its theory', () => {
  const { lesson } = trackedLesson();
  const course = continueCourseTheory(createCourse(lesson, 932), lesson);
  const before = currentCourseStep(course, lesson);
  const edited = currentCourseStep(course, lesson);
  edited.blocks[0].sections[0].body = 'Changed by a view';
  edited.question.options[0] = 'Changed by a view';
  edited.question.answer = -1;
  if (edited.question.answerSpec) edited.question.answerSpec.value = 'Changed by a view';
  const publicPlan = coursePlan(lesson, 932);
  publicPlan.blocks[0].sections[0].body = 'Changed by a caller';
  publicPlan.steps[1].question.options[0] = 'Changed by a caller';
  assert.deepEqual(currentCourseStep(course, lesson), before);
});

test('seed, recipe revision and a replacement lesson keep independent cached plans', () => {
  const { lesson } = trackedLesson();
  for (const seed of [0, 271, 0xffffffff]) for (const recipeRevision of [0, 1]) {
    const course = readCourse({ version: 2, lessonId: lesson.id, seed, recipeRevision, events: [] }, lesson);
    const question = currentCourseStep(continueCourseTheory(course, lesson), lesson).question;
    const expected = coursePlan(lesson, seed, 2, recipeRevision).steps[1].question;
    assert.equal(question.prompt, expected.prompt);
    assert.deepEqual(question.options, expected.options);
    assert.equal(question.answer, expected.answer);
  }
  const revised = { ...lesson, theory: { ...lesson.theory, heading: 'Новое объяснение' } };
  const revisedCourse = createCourse(revised, 271);
  assert.equal(currentCourseStep(revisedCourse, revised).sections[0].heading, 'Новое объяснение');
  assert.notEqual(currentCourseStep(createCourse(lesson, 271), lesson).sections[0].heading, 'Новое объяснение');
});

test('old plans leave the bounded cache and rebuild with the same content', () => {
  const { lesson, reads } = trackedLesson();
  const first = createCourse(lesson, 17);
  const expected = currentCourseStep(first, lesson);
  for (let seed = 100; seed < 228; seed++) createCourse(lesson, seed);
  const before = reads();
  assert.deepEqual(currentCourseStep(first, lesson), expected);
  assert.ok(reads() > before, 'An old generated plan is evicted instead of accumulating forever');
});
