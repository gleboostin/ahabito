import test from 'node:test';
import assert from 'node:assert/strict';
import { lessons } from '../dist/content.js';
import { addDays, dayKey, freshState, readState, storeDraft, finishCourse } from '../dist/model.js';
import {
  coursePlan, createCourse, currentCourseStep, continueCourseTheory, selectCourseAnswer,
  checkCourse, helpCourse, advanceCourse, retryCourse, completeCourse,
} from '../dist/course.js';

const lesson = lessons.find(item => item.id === 'algebra-8-square-roots');
const now = new Date(2026, 9, 25, 12).getTime();
const clone = value => JSON.parse(JSON.stringify(value));
const reload = state => readState(JSON.stringify(state), lessons);

function solvedCourse({ assisted = false, stop = 'complete' } = {}) {
  let course = createCourse(lesson, 7241);
  if (assisted) {
    course = continueCourseTheory(course, lesson);
    course = helpCourse(course, lesson, currentCourseStep(course, lesson).question.id);
  }
  for (let safety = 0; safety < 100 && course.phase !== stop; safety++) {
    if (course.phase === 'theory') course = continueCourseTheory(course, lesson);
    else if (course.phase === 'question') {
      const q = currentCourseStep(course, lesson).question;
      course = checkCourse(selectCourseAnswer(course, q.inputMode === 'text' ? String(q.expectedAnswer ?? q.answerSpec?.value ?? q.options[q.answer]) : q.answer, lesson, q.id), lesson, q.id);
    } else if (course.phase === 'feedback') course = advanceCourse(course, lesson);
    else if (['repair', 'reinforcement'].includes(course.phase)) course = retryCourse(course, lesson);
    else if (course.phase === 'ready') course = completeCourse(course, lesson);
    else assert.fail(`Unexpected course phase: ${course.phase}`);
  }
  assert.equal(course.phase, stop);
  return course;
}

function session(course = solvedCourse(), overrides = {}) {
  return {
    lessonId: lesson.id, mode: 'learn', bank: 'base', step: -1, answers: [],
    selected: null, hint: false, checked: false, checkedHelped: false,
    showTheory: false, resultSaved: false, course, ...overrides,
  };
}

test('finishCourse requires the complete verified transcript before writing progress or XP', () => {
  for (const course of [
    createCourse(lesson),
    solvedCourse({ stop: 'ready' }),
    { ...createCourse(lesson), phase: 'complete', mastered: true, answers: Array(7).fill({ correct: true, helped: false }) },
    { ...solvedCourse(), events: [] },
  ]) {
    const state = freshState(), draft = session(course), before = clone(draft);
    assert.equal(finishCourse(state, draft, lesson, now), state);
    assert.deepEqual(state, freshState());
    assert.deepEqual(draft, before, 'an unverified completion cannot mark the session saved');
  }
});

test('a completed course awards 20 XP exactly once and schedules its first delayed review', () => {
  const draft = session();
  const result = finishCourse(freshState(), draft, lesson, now);
  assert.equal(result.xp, 20);
  assert.equal(draft.resultSaved, true);
  assert.equal(draft.earned, 20);
  assert.equal(result.progress[lesson.id].completedAt, now);
  assert.equal(result.progress[lesson.id].dueAt, addDays(now, 1));
  assert.equal(result.progress[lesson.id].reviewCount, 0);
  assert.deepEqual(result.activity, [dayKey(new Date(now))]);
  assert.equal(result.draft, null);
  assert.equal(finishCourse(result, draft, lesson, now + 1000), result);
  const restored = reload(result);
  assert.equal(restored.drafts[lesson.id].resultSaved, true);
  assert.equal(finishCourse(restored, restored.drafts[lesson.id], lesson, now + 2000), restored);
  assert.equal(finishCourse(restored, session(), lesson, now + 3000).xp, 20, 'a fresh replay does not earn the first-completion award again');
});

test('reload retains complete course evidence and real first-attempt assistance history', () => {
  const course = solvedCourse({ assisted: true });
  const result = finishCourse(freshState(), session(course), lesson, now);
  const evidence = result.progress[lesson.id].courseEvidence;
  assert.equal(evidence.total, coursePlan(lesson, course.seed).distinctQuestions);
  assert.equal(evidence.correct, coursePlan(lesson, course.seed).distinctQuestions);
  assert.equal(evidence.helped, 0, 'final independent checks are separate from earlier assistance');
  assert.equal(evidence.firstAttemptCorrect, 10);
  assert.equal(evidence.helpRequests, 1);
  assert.equal(evidence.reinforcementRounds, 0);
  const restored = reload(result);
  assert.deepEqual(restored.progress[lesson.id].courseEvidence, evidence);
  assert.deepEqual(restored.drafts[lesson.id].course.events, course.events);
});

test('stored totals and mastery flags cannot inflate the result of a valid transcript', () => {
  const result = finishCourse(freshState(), session(solvedCourse({ assisted: true })), lesson, now);
  const forged = clone(result);
  Object.assign(forged.progress[lesson.id].courseEvidence, {
    total: 999, correct: 999, helped: 0, firstAttemptCorrect: 999,
    errors: -10, helpRequests: 0, reinforcementRounds: 0, mastered: true, phase: 'complete',
  });
  const evidence = reload(forged).progress[lesson.id].courseEvidence;
  assert.deepEqual(evidence, result.progress[lesson.id].courseEvidence);
  assert.equal(evidence.mastered, undefined);
  assert.equal(evidence.phase, undefined);
});

test('missing, incomplete, illegal and answer-tampered transcripts cannot grant course evidence', () => {
  const result = finishCourse(freshState(), session(), lesson, now);
  const cases = [undefined, [], solvedCourse({ stop: 'ready' }).events];
  const badAnswer = clone(result.progress[lesson.id].courseEvidence.transcript);
  const answerEvent = badAnswer.find(event => event.type === 'answer');
  answerEvent.choice = (answerEvent.choice + 1) % 4;
  cases.push(badAnswer, result.progress[lesson.id].courseEvidence.transcript.slice(1));
  for (const transcript of cases) {
    const forged = clone(result);
    Object.assign(forged.progress[lesson.id].courseEvidence, { transcript, mastered: true, phase: 'complete', total: 7, correct: 7 });
    const restored = reload(forged);
    assert.equal(restored.progress[lesson.id].courseEvidence, undefined);
    assert.equal(restored.progress[lesson.id].completedAt, now, 'legacy completion is preserved separately from structured-course evidence');
    assert.equal(restored.xp, 20);
  }
});

test('expanding an already completed lesson preserves its original completion date and earned XP', () => {
  const originalTime = addDays(now, -10);
  const originalDate = dayKey(new Date(originalTime));
  const state = { ...freshState(), xp: 180, progress: {
    [lesson.id]: { completedAt: originalTime, dueAt: addDays(now, 5), stage: 3, reviewCount: 4, lastAwardDate: originalDate },
  } };
  const draft = session();
  const result = finishCourse(state, draft, lesson, now);
  assert.equal(result.xp, 180);
  assert.equal(draft.earned, 0);
  assert.equal(result.progress[lesson.id].completedAt, originalTime);
  assert.equal(result.progress[lesson.id].lastAwardDate, originalDate);
  assert.equal(result.progress[lesson.id].reviewCount, 4);
  assert.equal(result.progress[lesson.id].courseEvidence.at, now);
  const restored = reload(result);
  assert.equal(restored.xp, 180);
  assert.equal(restored.progress[lesson.id].completedAt, originalTime);
  assert.deepEqual(restored.progress[lesson.id].courseEvidence, result.progress[lesson.id].courseEvidence);
});

test('immediate course success does not grant or retain delayed recall credit', () => {
  const result = finishCourse(freshState(), session(), lesson, now);
  assert.equal(result.progress[lesson.id].retentionEvidence, undefined);
  assert.equal(reload(result).progress[lesson.id].retentionEvidence, undefined);
  const completedAt = addDays(now, -5), reviewedAt = addDays(now, -2);
  const evidence = { at: reviewedAt, correct: 3, total: 3, helped: 0, independent: true, bank: 'review', mode: 'review' };
  const state = { ...freshState(), xp: 30, progress: {
    [lesson.id]: { completedAt, dueAt: addDays(now, 3), stage: 2, reviewCount: 1,
      lastAwardDate: dayKey(new Date(reviewedAt)), evidence, retentionEvidence: { ...evidence } },
  } };
  assert.ok(reload(state).progress[lesson.id].retentionEvidence, 'the fixture has valid prior delayed-recall evidence');
  const expanded = finishCourse(state, session(), lesson, now);
  assert.equal(expanded.progress[lesson.id].retentionEvidence, undefined);
  assert.equal(expanded.progress[lesson.id].stage, 0);
  assert.equal(expanded.progress[lesson.id].dueAt, addDays(now, 1));
  assert.equal(reload(expanded).progress[lesson.id].retentionEvidence, undefined);
});

test('legacy single drafts and migrated structured drafts preserve earlier answers and assistance', () => {
  const legacy = session(undefined, {
    step: 1, answers: [{ correct: false, helped: true }], selected: 2,
    checked: true, hint: true, showTheory: true, updatedAt: now,
  });
  delete legacy.course;
  delete legacy.checkedHelped;
  let state = reload({ ...freshState(), xp: 40, draft: legacy });
  const prior = state.drafts[lesson.id];
  assert.equal(prior.step, 1);
  assert.deepEqual(prior.answers, legacy.answers);
  assert.equal(prior.checkedHelped, true);
  assert.equal(prior.selected, 2);
  assert.equal(prior.course, undefined);
  // The controller attaches the new course while retaining the old draft fields.
  const migrated = { ...prior, course: createCourse(lesson), courseMigrated: true };
  state = reload(storeDraft(state, migrated, now + 1000));
  const restored = state.drafts[lesson.id];
  assert.equal(restored.step, 1);
  assert.deepEqual(restored.answers, legacy.answers);
  assert.equal(restored.checkedHelped, true);
  assert.equal(restored.selected, 2);
  assert.equal(restored.courseMigrated, true);
  assert.equal(restored.course.phase, 'theory');
  assert.deepEqual(restored.course.answers, [], 'legacy answers do not complete the new seven-question course');
  assert.equal(state.xp, 40);
  assert.equal(state.progress[lesson.id], undefined);
});

test('an invalid saved course resets only the new course and cannot mark the draft finished', () => {
  const draft = session({ ...createCourse(lesson), events: [{ type: 'complete', stepId: 'invented' }], phase: 'complete' }, {
    step: 1, answers: [{ correct: true, helped: false }], courseMigrated: true, resultSaved: true,
  });
  const restored = reload(storeDraft(freshState(), draft, now));
  assert.equal(restored.drafts[lesson.id].course.phase, 'theory');
  assert.equal(restored.drafts[lesson.id].resultSaved, false);
  assert.deepEqual(restored.drafts[lesson.id].answers, draft.answers);
  assert.equal(restored.draft.lessonId, lesson.id);
  assert.equal(restored.xp, 0);
});

test('course evidence predating the lesson completion or attached to another lesson is rejected', () => {
  const result = finishCourse(freshState(), session(), lesson, now);
  const earlier = clone(result);
  earlier.progress[lesson.id].courseEvidence.at = now - 1;
  assert.equal(reload(earlier).progress[lesson.id].courseEvidence, undefined);
  const other = lessons.find(item => item.id !== lesson.id);
  const misattributed = clone(result);
  misattributed.progress[other.id] = clone(result.progress[lesson.id]);
  assert.equal(reload(misattributed).progress[other.id].courseEvidence, undefined);
});

test('reading position survives reload without writing answer events, XP or completion', () => {
  const course = createCourse(lesson, 7241), step = currentCourseStep(course, lesson);
  const draft = session(course, { theoryPage: { stepId: step.id, index: 1 } });
  const initial = { ...freshState(), xp: 40 };
  const before = clone(draft);
  const restored = reload(storeDraft(initial, draft, now));
  assert.deepEqual(restored.drafts[lesson.id].theoryPage, draft.theoryPage);
  assert.deepEqual(restored.drafts[lesson.id].course.events, course.events);
  assert.equal(restored.drafts[lesson.id].course.phase, 'theory');
  assert.equal(restored.drafts[lesson.id].course.stepIndex, 0);
  assert.equal(restored.drafts[lesson.id].resultSaved, false);
  assert.equal(restored.xp, 40);
  assert.deepEqual(restored.progress, initial.progress);
  assert.deepEqual(draft, before);
});

test('invalid reading-position metadata is discarded while the verified course remains intact', () => {
  const course = createCourse(lesson, 7241), step = currentCourseStep(course, lesson);
  for (const cursor of [undefined, null, {}, { stepId: step.id, index: -1 },
    { stepId: step.id, index: 1.5 }, { stepId: step.id, index: '1' },
    { stepId: step.id, index: 100 }, { stepId: step.id, index: 1000000 },
    { stepId: 'different-lesson:theory:foundation', index: 1 },
    { stepId: `${lesson.id}:theory:deeper`, index: 1 }]) {
    const restored = reload(storeDraft(freshState(), session(course, {theoryPage:cursor}), now));
    assert.equal(restored.drafts[lesson.id].theoryPage, undefined);
    assert.deepEqual(restored.drafts[lesson.id].course.events, course.events);
    assert.equal(restored.drafts[lesson.id].course.phase, 'theory');
    assert.equal(restored.xp, 0);
  }
});

test('a saved reading position cannot carry over into practice or another theory stage', () => {
  const initial = createCourse(lesson, 7241), foundation = currentCourseStep(initial, lesson);
  const oldCursor = {stepId:foundation.id,index:1};
  let course = continueCourseTheory(initial, lesson);
  const practice = reload(storeDraft(freshState(), session(course, {theoryPage:oldCursor}), now));
  assert.equal(practice.drafts[lesson.id].theoryPage, undefined);
  assert.deepEqual(practice.drafts[lesson.id].course.events, course.events);
  for (let safety = 0; safety < 30 && course.phase !== 'theory'; safety++) {
    if (course.phase === 'question') {
      const q = currentCourseStep(course, lesson).question;
      const choice = q.inputMode === 'text' ? String(q.expectedAnswer ?? q.answerSpec?.value ?? q.options[q.answer]) : q.answer;
      course = checkCourse(selectCourseAnswer(course,choice,lesson,q.id),lesson,q.id);
    } else if (course.phase === 'feedback') course = advanceCourse(course,lesson);
    else assert.fail(`Unexpected phase: ${course.phase}`);
  }
  assert.equal(currentCourseStep(course,lesson).blockIndex, 2);
  const deeper = reload(storeDraft(freshState(), session(course, {theoryPage:oldCursor}), now));
  assert.equal(deeper.drafts[lesson.id].theoryPage, undefined);
  assert.deepEqual(deeper.drafts[lesson.id].course.events, course.events);
  assert.equal(deeper.xp, 0);
  assert.equal(deeper.progress[lesson.id], undefined);
});
