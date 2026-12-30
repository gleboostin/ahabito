import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lessons } from '../dist/content.js';
import {
  coursePlan, createCourse, currentCourseStep, continueCourseTheory, selectCourseAnswer,
  checkCourse, confirmCourseWritten, reviseCourseWritten, advanceCourse, completeCourse, readCourse,
} from '../dist/course.js';
import { courseView } from '../dist/course-ui.js';
import { freshState, storeDraft, readState, finishCourse } from '../dist/model.js';
import { esc } from '../dist/ui.js';

// A geometry lesson whose seeded plan contains written reasoning.
const lesson = lessons.find(item => item.subject === 'geometry' && coursePlan(item, 41).steps.some(step => step.question?.inputMode === 'written'));
const numericLesson = lessons.find(item => item.id === 'algebra-8-square-roots');
const copy = value => JSON.parse(JSON.stringify(value));
const sessionFor = (course, extra = {}) => ({
  lessonId: course.lessonId, mode: 'learn', bank: 'base', step: -1, answers: [],
  selected: null, checked: false, hint: false, showTheory: false, resultSaved: false, course, ...extra,
});
const render = (course, source = lesson) => courseView(sessionFor(course), source, {});
const restoreState = state => readState(JSON.stringify(state), lessons);
function answerValue(question) {
  if (question.inputMode === 'written') return `Обоснование: ${question.options[question.answer]}. ${question.explanation}`;
  if (question.inputMode === 'text') return String(question.expectedAnswer ?? question.answerSpec?.value);
  return question.answer;
}
function advanceOne(course, source) {
  const question = currentCourseStep(course, source).question;
  if (course.phase === 'theory') return continueCourseTheory(course, source);
  if (course.phase === 'question') return checkCourse(selectCourseAnswer(course, answerValue(question), source, question.id), source, question.id);
  if (course.phase === 'self-check') return confirmCourseWritten(course, source, question.id);
  if (course.phase === 'feedback') return advanceCourse(course, source, question.id);
  if (course.phase === 'ready') return completeCourse(course, source);
  assert.fail(`Unexpected phase ${course.phase} in ${source.id}`);
}
function until(source, predicate, initial = createCourse(source, 41)) {
  let course = initial;
  for (let i = 0; i < 100; i++) {
    if (predicate(course, currentCourseStep(course, source))) return course;
    if (course.phase === 'complete') break;
    course = advanceOne(course, source);
  }
  assert.fail(`Requested stage was not reached in ${source.id}`);
}
const written = () => until(lesson, (course, step) => course.phase === 'question' && step.question?.inputMode === 'written');
const entered = (course, text) => selectCourseAnswer(course, text, lesson, currentCourseStep(course, lesson).question.id);

test('written practice requires a real explanation field without exposing the model solution in advance', () => {
  const course = written(), question = currentCourseStep(course, lesson).question;
  const html = render(course);
  assert.match(html, /<textarea[^>]*data-course-input[^>]*maxlength="2000"/);
  assert.match(html, /label for="course-answer"/);
  assert.doesNotMatch(html, /data-course-answer=/);
  assert.match(html, /data-action="course-check"[^>]*disabled/);
  assert.doesNotMatch(html, /Образец для самопроверки|<h2>Верно<\/h2>|В поле ответа записывай только итог/);
  assert.ok(!html.includes(esc(question.explanation)), 'The solution is revealed only after a written submission');
  const draft = 'Две прямые: <пояснение> & обоснование по правилу.';
  const selected = entered(course, draft);
  assert.ok(render(selected).includes(esc(draft)));
  assert.ok(!render(selected).includes(draft));
  assert.doesNotMatch(render(selected), /data-action="course-check"[^>]*disabled/);
  assert.equal(selected.phase, 'question');
});

test('submission reveals an honest self-check and cannot skip confirmation or manufacture a correct grade', () => {
  const initial = written(), question = currentCourseStep(initial, lesson).question;
  assert.equal(confirmCourseWritten(initial, lesson, question.id), initial);
  const selected = entered(initial, answerValue(question));
  const submitted = checkCourse(selected, lesson, question.id);
  assert.equal(submitted.phase, 'self-check');
  assert.equal(submitted.answers.length, initial.answers.length, 'Submission alone is not a completed answer');
  const html = render(submitted);
  assert.match(html, /Образец для самопроверки/);
  assert.ok(html.includes(esc(question.explanation)));
  assert.match(html, /Оценить ход решения нужно самостоятельно/);
  assert.match(html, /data-action="course-confirm-written"/);
  assert.match(html, /<textarea[^>]*readonly/);
  assert.doesNotMatch(html, /<h2>Верно<\/h2>|data-action="course-next"/);
  assert.equal(advanceCourse(submitted, lesson, question.id), submitted);
  assert.equal(confirmCourseWritten(submitted, lesson, 'old-question'), submitted);
  const confirmed = confirmCourseWritten(submitted, lesson, question.id);
  assert.equal(confirmed.phase, 'feedback');
  assert.equal(confirmed.answers.at(-1).correct, false);
  assert.equal(confirmed.answers.at(-1).selfChecked, true);
  assert.equal(confirmed.answers.at(-1).choice, selected.selected);
  assert.equal(confirmCourseWritten(confirmed, lesson, question.id), confirmed);
  const next = advanceCourse(confirmed, lesson, question.id);
  assert.equal(confirmCourseWritten(next, lesson, question.id), next, 'A stale confirmation must not affect the next exercise');
});

test('revision and saved self-check restore the actual written draft and confirmed transcript', () => {
  let course = written();
  const question = currentCourseStep(course, lesson).question;
  const original = 'Пользуюсь аксиомой о прямой, проходящей через две различные точки.';
  course = checkCourse(entered(course, original), lesson, question.id);
  let state = restoreState(storeDraft(freshState(), sessionFor(course), 2000));
  course = state.drafts[lesson.id].course;
  assert.equal(course.phase, 'self-check');
  assert.equal(course.selected, original);
  course = reviseCourseWritten(course, lesson, question.id);
  assert.equal(course.phase, 'question');
  assert.equal(course.selected, original);
  const revised = `${original}\nОтсюда две различные прямые имеют не более одной общей точки.`;
  course = entered(course, revised);
  state = restoreState(storeDraft(state, sessionFor(course), 3000));
  course = state.drafts[lesson.id].course;
  assert.equal(course.selected, revised);
  assert.ok(render(course).includes(esc(revised)), 'Reload must render the revised reasoning for continued editing');
  assert.doesNotMatch(render(course), /<textarea[^>]*readonly/);
  course = confirmCourseWritten(checkCourse(course, lesson, question.id), lesson, question.id);
  const restored = readCourse(copy(course), lesson);
  assert.deepEqual(restored, course);
  assert.equal(restored.answers.at(-1).choice, revised);
  const corruptedFlags = { ...copy(course), selected: 'Подменённый текст', phase: 'complete', answers: [{correct:true}] };
  assert.deepEqual(readCourse(corruptedFlags, lesson), course, 'Only the validated events determine confirmed reasoning and progression');
});

test('completion and reload count written work separately from automatically checked answers', () => {
  const course = until(lesson, current => current.phase === 'complete');
  const plan = coursePlan(lesson, course.seed);
  const writtenCount = plan.steps.filter(step => step.question?.inputMode === 'written').length;
  assert.ok(writtenCount > 0);
  const state = finishCourse(freshState(), sessionFor(course), lesson, 2000);
  const evidence = state.progress[lesson.id].courseEvidence;
  assert.equal(evidence.writtenCount, writtenCount);
  assert.equal(evidence.total, plan.questionCount - writtenCount);
  assert.equal(evidence.correct, evidence.total);
  assert.equal(evidence.firstAttemptCorrect, evidence.total);
  assert.equal(evidence.total + evidence.writtenCount, 11);
  assert.equal(state.xp, 20);
  const restored = restoreState(state);
  assert.deepEqual(restored.progress[lesson.id].courseEvidence, evidence);
  assert.equal(restored.drafts[lesson.id].course.answers.filter(answer => answer.selfChecked).length, writtenCount);
  assert.ok(restored.drafts[lesson.id].course.answers.filter(answer => answer.selfChecked).every(answer => !answer.correct));
  const altered = copy(state);
  Object.assign(altered.progress[lesson.id].courseEvidence, {writtenCount:0, total:999, correct:999});
  assert.deepEqual(restoreState(altered).progress[lesson.id].courseEvidence, evidence, 'Stored totals cannot turn self-check into automatic grading');
});

test('numeric and written answers enforce their separate limits on entry and restoration', () => {
  const numeric = until(numericLesson, (course, step) => course.phase === 'question' && step.question?.inputMode === 'text');
  const numericQuestion = currentCourseStep(numeric, numericLesson).question;
  assert.match(render(numeric, numericLesson), /<input[^>]*maxlength="240"/);
  const atLimit = selectCourseAnswer(numeric, '1'.repeat(240), numericLesson, numericQuestion.id);
  assert.equal(atLimit.selected.length, 240);
  assert.equal(selectCourseAnswer(numeric, '1'.repeat(241), numericLesson, numericQuestion.id), numeric);
  assert.equal(readCourse({...copy(numeric), selected:'1'.repeat(241)}, numericLesson).selected, null);
  const initial = written(), question = currentCourseStep(initial, lesson).question;
  const longText = 'а'.repeat(2000);
  const selected = entered(initial, longText);
  assert.equal(selected.selected, longText);
  assert.equal(entered(initial, 'а'.repeat(2001)), initial);
  assert.equal(readCourse({...copy(initial), selected:'а'.repeat(2001)}, lesson).selected, null);
  assert.equal(checkCourse(selected, lesson, question.id).phase, 'self-check');
  for (const tooShort of ['', ' \n ', '123456789']) {
    const draft = entered(initial, tooShort);
    assert.equal(checkCourse(draft, lesson, question.id), draft);
  }
});

test('every pack topic reaches four independent tasks with input fields and no answer-option buttons', () => {
  let hardTasks = 0, writtenTasks = 0;
  for (const source of lessons) {
    let course = createCourse(source, 19), perLesson = 0;
    for (let action = 0; action < 90 && perLesson < 4; action++) {
      const step = currentCourseStep(course, source);
      if (course.phase === 'question' && step.blockIndex === 3) {
        assert.ok(['text', 'written'].includes(step.question.inputMode), source.id);
        const html = render(course, source);
        assert.match(html, /data-course-input/, source.id);
        assert.doesNotMatch(html, /data-course-answer=/, source.id);
        if (step.question.inputMode === 'written') {
          writtenTasks++;
          assert.match(html, /<textarea[^>]*data-course-input/, source.id);
        } else assert.match(html, /<input[^>]*data-course-input/, source.id);
        hardTasks++;
        perLesson++;
      }
      if (perLesson < 4) course = advanceOne(course, source);
    }
    assert.equal(perLesson, 4, source.id);
  }
  assert.equal(hardTasks, lessons.length * 4);
  assert.ok(writtenTasks > 0);
});
