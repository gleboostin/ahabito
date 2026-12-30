import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lessons } from '../dist/content.js';
import {
  createRecap, readRecap, recapQuestion, beginRecap, selectRecapAnswer,
  checkRecap, failRecap, advanceRecap, retryRecap, completeRecap, isRecapBlocking,
  resolveRecap, rememberRecapPass, readRecapPasses,
} from '../dist/recap.js';

const now = new Date(2026, 9, 25, 12).getTime();
const source = lessons.find(lesson => lesson.id === 'algebra-8-square-roots');
const target = lessons.find(lesson => lesson.id === 'algebra-11-derivative');
const previous = lessons.find(lesson => lesson.id === 'algebra-7-numerical-expressions');
const geometrySource = lessons.find(lesson => lesson.id === 'geometry-7-triangle-angles');
const geometryTarget = lessons.find(lesson => lesson.id === 'geometry-8-trapezoid');
const state = () => ({ xp: 50, activity: ['2026-10-24'], progress: {
  [source.id]: { completedAt: now - 1000, dueAt: now + 10000, stage: 0 },
} });
const gate = () => createRecap(state(), target, lessons, now);
const restore = value => readRecap(JSON.parse(JSON.stringify(value)), target.id, lessons);
function correctAnswer(value) {
  const question = recapQuestion(value, lessons);
  return checkRecap(selectRecapAnswer(value, question.answer, lessons, question.id), lessons, question.id);
}
function ready() {
  return correctAnswer(advanceRecap(correctAnswer(beginRecap(gate())), lessons));
}

test('first-ever lesson and completed targets do not require a new-lesson recap', () => {
  assert.equal(createRecap({ progress: {} }, target, lessons, now), null);
  assert.equal(createRecap({ progress: { [target.id]: { completedAt: now - 1 } } }, target, lessons, now), null);
  assert.equal(createRecap(state(), { id: 'missing' }, lessons, now), null);
});

test('source is the latest actual first completion within the selected subject, across grades', () => {
  const input = state();
  input.progress[previous.id] = { completedAt: now - 500, dueAt: now + 50000 };
  input.progress[geometrySource.id] = { completedAt: now - 100, dueAt: now + 50000 };
  input.progress[source.id].evidence = { at: now + 5000 };
  input.progress.unknown = { completedAt: now + 10000 };
  const created = createRecap(input, target, lessons, now);
  assert.equal(created.sourceLessonId, previous.id);
  assert.equal(created.targetLessonId, target.id);
  assert.equal(created.phase, 'intro');
  assert.equal(created.createdAt, now);
  assert.equal(createRecap(input, geometryTarget, lessons, now).sourceLessonId, geometrySource.id);
});

test('a correct rule and a correct example are both required before opening the new lesson', () => {
  let current = gate();
  assert.equal(isRecapBlocking(current, lessons), true);
  assert.deepEqual(completeRecap(current, lessons), current);
  current = beginRecap(current);
  assert.equal(current.step, 0);
  current = correctAnswer(current);
  assert.equal(current.phase, 'question');
  assert.equal(current.checked, true);
  assert.equal(current.answers.length, 1);
  assert.equal(isRecapBlocking(current, lessons), true);
  assert.deepEqual(completeRecap(current, lessons), current);
  current = advanceRecap(current, lessons);
  assert.equal(current.step, 1);
  assert.equal(current.selected, null);
  assert.equal(current.checked, false);
  current = correctAnswer(current);
  assert.equal(current.phase, 'ready');
  assert.equal(isRecapBlocking(current, lessons), true);
  current = completeRecap(current, lessons);
  assert.equal(current.phase, 'complete');
  assert.equal(isRecapBlocking(current, lessons), false);
  assert.deepEqual(restore(current), current);
});

test('an error at either step sends the learner to explanation and never unlocks new content', () => {
  for (const step of [0, 1]) {
    let current = beginRecap(gate());
    if (step) current = advanceRecap(correctAnswer(current), lessons);
    const question = recapQuestion(current, lessons);
    const wrong = (question.answer + 1) % question.options.length;
    current = checkRecap(selectRecapAnswer(current, wrong, lessons, question.id), lessons, question.id);
    assert.equal(current.phase, 'repair');
    assert.equal(current.step, step);
    assert.equal(current.failures, 1);
    assert.equal(current.answers.at(-1).correct, false);
    assert.equal(recapQuestion(current, lessons).id, question.id);
    assert.equal(isRecapBlocking(current, lessons), true);
    assert.deepEqual(advanceRecap(current, lessons), current);
    assert.deepEqual(completeRecap(current, lessons), current);
    assert.deepEqual(restore(current), current);
  }
});

test('help or not remembering requires relearning, even after selecting a correct option', () => {
  let current = beginRecap(gate());
  const question = recapQuestion(current, lessons);
  current = selectRecapAnswer(current, question.answer, lessons, question.id);
  current = failRecap(current, lessons, question.id);
  assert.equal(current.phase, 'repair');
  assert.equal(current.selected, null);
  assert.equal(current.checked, true);
  assert.deepEqual(current.answers, [{ questionId: question.id, round: 0, choice: null, correct: false }]);
  assert.deepEqual(restore(current), current);
});

test('retry requires a fresh pair and stale events from the previous round cannot answer it', () => {
  let current = beginRecap(gate());
  const oldQuestion = recapQuestion(current, lessons);
  current = retryRecap(failRecap(current, lessons, oldQuestion.id));
  const newQuestion = recapQuestion(current, lessons);
  assert.equal(current.round, 1);
  assert.equal(current.failures, 1);
  assert.equal(current.phase, 'question');
  assert.equal(current.step, 0);
  assert.deepEqual(current.answers, []);
  assert.notEqual(newQuestion.id, oldQuestion.id);
  assert.deepEqual(selectRecapAnswer(current, oldQuestion.answer, lessons, oldQuestion.id), current);
  assert.deepEqual(checkRecap(current, lessons, oldQuestion.id), current);
  assert.deepEqual(failRecap(current, lessons, oldQuestion.id), current);
  current = correctAnswer(current);
  current = advanceRecap(current, lessons);
  current = correctAnswer(current);
  assert.equal(completeRecap(current, lessons).phase, 'complete');
});

test('repeated failures remain recoverable and never fall through to the new lesson', () => {
  let current = beginRecap(gate());
  for (let attempt = 1; attempt <= 15; attempt++) {
    const question = recapQuestion(current, lessons);
    current = failRecap(current, lessons, question.id);
    assert.equal(current.failures, attempt);
    assert.equal(isRecapBlocking(current, lessons), true);
    current = retryRecap(restore(current));
    assert.equal(current.round, attempt);
  }
  current = correctAnswer(advanceRecap(correctAnswer(current), lessons));
  assert.equal(completeRecap(current, lessons).phase, 'complete');
});

test('selected and checked feedback survive reload without counting an answer twice', () => {
  let current = beginRecap(gate());
  const firstQuestion = recapQuestion(current, lessons);
  current = selectRecapAnswer(current, firstQuestion.answer, lessons, firstQuestion.id);
  assert.deepEqual(restore(current), current);
  current = checkRecap(restore(current), lessons, firstQuestion.id);
  assert.deepEqual(restore(current), current);
  assert.deepEqual(checkRecap(current, lessons, firstQuestion.id), current);
  assert.deepEqual(selectRecapAnswer(current, 0, lessons, firstQuestion.id), current);
  assert.deepEqual(failRecap(current, lessons, firstQuestion.id), current);
  current = advanceRecap(restore(current), lessons);
  assert.deepEqual(advanceRecap(current, lessons), current);
  assert.deepEqual(restore(current), current);
  assert.deepEqual(checkRecap(current, lessons, firstQuestion.id), current);
});

test('missing, out-of-range and stale selections cannot be checked', () => {
  const current = beginRecap(gate());
  const question = recapQuestion(current, lessons);
  assert.deepEqual(checkRecap(current, lessons, question.id), current);
  for (const choice of [-1, 4, 100, '1', 0.5, null, undefined]) {
    assert.deepEqual(selectRecapAnswer(current, choice, lessons, question.id), current);
  }
  assert.deepEqual(selectRecapAnswer(current, question.answer, lessons, 'missing-question'), current);
  assert.deepEqual(selectRecapAnswer(current, question.answer, lessons), current);
  assert.deepEqual(checkRecap(current, lessons), current);
});

test('restore rejects incompatible sources, targets, versions and corrupt question history', () => {
  const valid = ready();
  const cases = [null, {}, { ...valid, version: 99 }, { ...valid, sourceLessonId: 'unknown' },
    { ...valid, sourceLessonId: target.id }, { ...valid, targetLessonId: source.id },
    { ...valid, round: -1 }, { ...valid, round: 0.5 }, { ...valid, step: 2 },
    { ...valid, failures: -1 }, { ...valid, createdAt: Infinity },
    { ...valid, answers: [null] }, { ...valid, answers: [...valid.answers, valid.answers[1]] },
    { ...valid, answers: [{ ...valid.answers[0], questionId: 'old-bank' }, valid.answers[1]] },
    { ...valid, answers: [{ ...valid.answers[0], choice: 99 }, valid.answers[1]] },
    { ...valid, answers: [{ ...valid.answers[0], choice: null }, valid.answers[1]] }];
  for (const invalid of cases) assert.equal(readRecap(invalid, target.id, lessons), null);
});

test('serialized correctness or completion flags alone never grant a pass', () => {
  assert.equal(restore({ ...gate(), phase: 'complete' }), null);
  assert.equal(restore({ ...gate(), phase: 'ready', step: 1 }), null);
  const valid = ready();
  const wrongFirst = { ...valid.answers[0], choice: (valid.answers[0].choice + 1) % recapQuestion(gate(), lessons).options.length, correct: true };
  assert.equal(restore({ ...valid, answers: [wrongFirst, valid.answers[1]] }), null);
  assert.deepEqual(restore({ ...valid, answers: valid.answers.map(answer => ({ ...answer, correct: false })) }), valid);
  assert.equal(isRecapBlocking({ ...gate(), phase: 'complete' }, lessons), true);
  assert.equal(completeRecap({ ...valid, answers: [wrongFirst, valid.answers[1]] }, lessons).phase, 'ready');
});

test('the recap is isolated from lesson progress, normal answers, spaced review and XP', () => {
  const input = state();
  const session = { lessonId: target.id, step: -1, answers: [], earned: 0, resultSaved: false };
  const snapshot = structuredClone({ input, session });
  let current = createRecap(input, target, lessons, now);
  const originalGate = structuredClone(current);
  current = beginRecap(current);
  current = correctAnswer(advanceRecap(correctAnswer(current), lessons));
  current = completeRecap(current, lessons);
  assert.equal(current.phase, 'complete');
  assert.deepEqual({ input, session }, snapshot);
  assert.equal(originalGate.phase, 'intro');
  assert.equal(originalGate.answers.length, 0);
  assert.deepEqual(Object.keys(current).sort(), Object.keys(originalGate).sort());
});

test('a missed example retries only the example and retains the independently passed rule across reloads', () => {
  let current = advanceRecap(correctAnswer(beginRecap(gate())), lessons);
  const ruleEvidence = structuredClone(current.answers[0]);
  const firstExample = recapQuestion(current, lessons);
  for (let attempt = 0; attempt < 4; attempt++) {
    const question = recapQuestion(current, lessons);
    current = failRecap(current, lessons, question.id);
    assert.equal(current.phase, 'repair');
    current = retryRecap(restore(current), lessons);
    assert.equal(current.step, 1);
    assert.equal(current.phase, 'question');
    assert.deepEqual(current.answers, [ruleEvidence]);
    assert.deepEqual(restore(current), current);
    assert.notEqual(recapQuestion(current, lessons).id, question.id);
    assert.notEqual(recapQuestion(current, lessons).prompt, question.prompt);
  }
  assert.deepEqual(checkRecap(current, lessons, firstExample.id), current);
  current = correctAnswer(current);
  assert.equal(current.phase, 'ready');
  assert.equal(completeRecap(restore(current), lessons).phase, 'complete');
});

test('legacy v1 drafts migrate without losing a passed rule or resetting a completed entry check', () => {
  const asLegacy = current => {
    const { sourceCompletedAt, ...old } = current;
    return { ...old, version: 1, answers: old.answers.map(({ round, ...answer }) => answer) };
  };
  let current = advanceRecap(correctAnswer(beginRecap(gate())), lessons);
  current = failRecap(current, lessons, recapQuestion(current, lessons).id);
  const restored = restore(asLegacy(current));
  assert.equal(restored.version, 2);
  assert.equal(restored.sourceCompletedAt, 0);
  const resumed = resolveRecap(state(), target.id, restored, lessons, now);
  assert.equal(resumed.sourceCompletedAt, state().progress[source.id].completedAt);
  assert.equal(retryRecap(resumed, lessons).step, 1);
  const passed = completeRecap(ready(), lessons);
  const migrated = resolveRecap(state(), target.id, asLegacy(passed), lessons, now);
  assert.equal(migrated.phase, 'complete');
  assert.equal(isRecapBlocking(migrated, lessons), false);
  assert.ok(rememberRecapPass(state(), migrated, lessons).recapPasses[source.id]);
});

test('a validated entry pass survives leaving for another new lesson and clearing target drafts', () => {
  const initial = state();
  const completed = completeRecap(ready(), lessons);
  const remembered = rememberRecapPass(initial, completed, lessons);
  const reloaded = { ...initial, drafts: {}, recapPasses: readRecapPasses(JSON.parse(JSON.stringify(remembered.recapPasses)), lessons) };
  const another = lessons.find(lesson => lesson.id === 'algebra-8-rational-expressions');
  assert.ok(reloaded.recapPasses[source.id]);
  assert.equal(createRecap(reloaded, another, lessons, now), null);
  assert.equal(resolveRecap(reloaded, another.id, null, lessons, now), null);
  assert.equal(resolveRecap(reloaded, target.id, completed, lessons, now).phase, 'complete');
  assert.deepEqual(remembered.progress, initial.progress);
  assert.equal(remembered.xp, initial.xp);
  assert.deepEqual(remembered.activity, initial.activity);
});

test('opening a stale unfinished target does not repeat a check already passed in another target', () => {
  const another = lessons.find(lesson => lesson.id === 'algebra-8-rational-expressions');
  const stale = beginRecap(createRecap(state(), another, lessons, now));
  const remembered = rememberRecapPass(state(), completeRecap(ready(), lessons), lessons);
  assert.equal(resolveRecap(remembered, another.id, stale, lessons, now), null);
});

test('a newer learned source or a new full completion of the same source requires its own entry check', () => {
  const remembered = rememberRecapPass(state(), completeRecap(ready(), lessons), lessons);
  const newerSource = { ...remembered, progress: { ...remembered.progress, [previous.id]: { completedAt: now + 1 } } };
  assert.equal(resolveRecap(newerSource, target.id, ready(), lessons, now + 2).sourceLessonId, previous.id);
  const refreshed = { ...remembered, progress: { ...remembered.progress, [source.id]: { ...remembered.progress[source.id], courseEvidence: { at: now + 1 } } } };
  const next = resolveRecap(refreshed, target.id, completeRecap(ready(), lessons), lessons, now + 2);
  assert.equal(next.phase, 'intro');
  assert.equal(next.sourceCompletedAt, now + 1);
  assert.equal(rememberRecapPass(refreshed, completeRecap(ready(), lessons), lessons), refreshed);
});

test('ordinary spaced-review activity does not reopen an already passed entry check', () => {
  const remembered = rememberRecapPass(state(), completeRecap(ready(), lessons), lessons);
  const reviewed = { ...remembered, progress: { ...remembered.progress, [source.id]: { ...remembered.progress[source.id], evidence: { at: now + 1000 }, reviewCount: 9, dueAt: now + 5000 } } };
  assert.equal(createRecap(reviewed, target, lessons, now + 2000), null);
});

test('incomplete or tampered passes cannot suppress entry checks', () => {
  const initial = state();
  for (const value of [gate(), ready(), { ...gate(), phase: 'complete' }, { ...completeRecap(ready(), lessons), sourceCompletedAt: 0 }]) {
    assert.equal(rememberRecapPass(initial, value, lessons), initial);
    assert.deepEqual(readRecapPasses({ [source.id]: value }, lessons), {});
    assert.ok(createRecap({ ...initial, recapPasses: { [source.id]: value } }, target, lessons, now));
  }
  const valid = completeRecap(ready(), lessons);
  const changedAnswer = { ...valid, answers: valid.answers.map(answer => ({ ...answer, choice: null, correct: true })) };
  assert.deepEqual(readRecapPasses({ [source.id]: changedAnswer }, lessons), {});
  assert.ok(createRecap({ ...initial, recapPasses: { [source.id]: changedAnswer } }, target, lessons, now));
});

test('every lesson can recover from a failed example without requiring its rule again', () => {
  for (const lesson of lessons) {
    const targetLesson = lessons.find(candidate => candidate.id !== lesson.id && candidate.subject === lesson.subject);
    const input = { progress: { [lesson.id]: { completedAt: now - 1 } } };
    let current = createRecap(input, targetLesson, lessons, now);
    current = advanceRecap(correctAnswer(beginRecap(current)), lessons);
    current = failRecap(current, lessons, recapQuestion(current, lessons).id);
    current = retryRecap(readRecap(current, targetLesson.id, lessons), lessons);
    assert.equal(current.step, 1, lesson.id);
    assert.equal(current.answers.length, 1, lesson.id);
    current = correctAnswer(current);
    assert.equal(completeRecap(current, lessons).phase, 'complete', lesson.id);
  }
});

test('the first lesson in a subject does not recall the other subject', () => {
  const initial = state();
  assert.equal(createRecap(initial, geometryTarget, lessons, now), null);
  assert.equal(resolveRecap(initial, geometryTarget.id, null, lessons, now), null);
  assert.equal(createRecap({ progress: { [geometrySource.id]: { completedAt: now - 1 } } }, target, lessons, now), null);
});

test('switching subjects preserves each unfinished recap even after a newer completion in the other subject', () => {
  const initial = state();
  let algebra = correctAnswer(beginRecap(createRecap(initial, target, lessons, now)));
  const mixed = { ...initial, progress: {
    ...initial.progress, [geometrySource.id]: { completedAt: now + 1000 },
  } };
  let geometry = beginRecap(createRecap(mixed, geometryTarget, lessons, now + 2000));
  const geometryQuestion = recapQuestion(geometry, lessons);
  geometry = selectRecapAnswer(geometry, geometryQuestion.answer, lessons, geometryQuestion.id);
  algebra = readRecap(JSON.parse(JSON.stringify(algebra)), target.id, lessons);
  geometry = readRecap(JSON.parse(JSON.stringify(geometry)), geometryTarget.id, lessons);
  assert.deepEqual(resolveRecap(mixed, target, algebra, lessons, now + 3000), algebra);
  const withMoreAlgebra = { ...mixed, progress: {
    ...mixed.progress, [previous.id]: { completedAt: now + 4000 },
  } };
  assert.deepEqual(resolveRecap(withMoreAlgebra, geometryTarget, geometry, lessons, now + 5000), geometry);
});

test('stale cross-subject drafts and passes are discarded without resetting valid same-subject evidence', () => {
  const initial = state();
  const passedAlgebra = completeRecap(ready(), lessons);
  // Older versions allowed an algebra check to be attached to a new geometry lesson.
  const oldCrossSubjectPass = { ...passedAlgebra, targetLessonId: geometryTarget.id };
  const oldCrossSubjectDraft = { ...beginRecap(gate()), targetLessonId: geometryTarget.id };
  assert.equal(readRecap(oldCrossSubjectDraft, geometryTarget.id, lessons), null);
  assert.equal(readRecap(oldCrossSubjectPass, geometryTarget.id, lessons), null);
  assert.deepEqual(readRecapPasses({ [source.id]: oldCrossSubjectPass }, lessons), {});
  assert.equal(rememberRecapPass(initial, oldCrossSubjectPass, lessons), initial);

  const mixed = { ...initial, progress: {
    ...initial.progress, [geometrySource.id]: { completedAt: now + 1000 },
  }, recapPasses: { [source.id]: passedAlgebra } };
  const savedProgress = structuredClone(mixed.progress);
  const repaired = resolveRecap(mixed, geometryTarget, oldCrossSubjectDraft, lessons, now + 2000);
  assert.equal(repaired.sourceLessonId, geometrySource.id);
  assert.equal(repaired.phase, 'intro');
  assert.equal(resolveRecap(mixed, target, null, lessons, now + 2000), null, 'Valid algebra pass still suppresses its own repeat');
  assert.deepEqual(readRecapPasses(mixed.recapPasses, lessons), mixed.recapPasses);
  assert.deepEqual(mixed.progress, savedProgress);
});
