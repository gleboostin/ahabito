import { getRecapQuestions } from './recap-content.js';

const phases = new Set(['intro', 'question', 'repair', 'ready', 'complete']);
const safeCount = value => Number.isSafeInteger(value) && value >= 0;
const validChoice = (choice, question) => Number.isInteger(choice) && choice >= 0 && choice < question.options.length;

function questionPair(sourceId, round, lessons) {
  const source = lessons?.find(lesson => lesson.id === sourceId);
  if (!source || !safeCount(round)) return null;
  try {
    const questions = getRecapQuestions(source, round);
    if (!Array.isArray(questions) || questions.length !== 2
        || !questions.every(question => question && typeof question.id === 'string' && question.id
          && Array.isArray(question.options) && question.options.length >= 2 && question.options.length <= 4
          && question.options.every(option => typeof option === 'string')
          && new Set(question.options).size === question.options.length
          && validChoice(question.answer, question))
        || questions[0].id === questions[1].id) return null;
    return questions;
  } catch {
    // A missing or changed content entry cannot validate an old saved attempt.
    return null;
  }
}

function completionTime(progress) {
  if (!Number.isFinite(progress?.completedAt) || progress.completedAt <= 0) return 0;
  const courseTime = Number.isFinite(progress.courseEvidence?.at) ? progress.courseEvidence.at : 0;
  return Math.max(progress.completedAt, courseTime);
}

function previousCompletion(state, targetId, lessons) {
  const target = lessons?.find(lesson => lesson.id === targetId);
  if (!target) return null;
  let result = null;
  for (const lesson of lessons || []) {
    const at = completionTime(state?.progress?.[lesson.id]);
    if (lesson.id !== targetId && lesson.subject === target.subject && at > (result?.at || 0)) result = { lesson, at };
  }
  return result;
}

function passedCompletion(state, sourceId, at, lessons) {
  const raw = state?.recapPasses?.[sourceId];
  const pass = readRecap(raw, raw?.targetLessonId, lessons);
  return pass?.phase === 'complete' && pass.sourceLessonId === sourceId && pass.sourceCompletedAt === at;
}

/** Each subject recalls its own last completed unit; ordinary reviews do not change chronology. */
export function createRecap(state, targetLesson, lessons, now = Date.now()) {
  const targetId = typeof targetLesson === 'string' ? targetLesson : targetLesson?.id;
  if (!lessons?.some(lesson => lesson.id === targetId) || completionTime(state?.progress?.[targetId])) return null;
  const source = previousCompletion(state, targetId, lessons);
  if (!source || passedCompletion(state, source.lesson.id, source.at, lessons)
      || !questionPair(source.lesson.id, 0, lessons)) return null;
  return {
    version: 2, sourceLessonId: source.lesson.id, targetLessonId: targetId, sourceCompletedAt: source.at,
    round: 0, phase: 'intro', step: 0, selected: null, checked: false,
    answers: [], failures: 0, createdAt: Number.isFinite(now) && now >= 0 ? now : Date.now(),
  };
}

/** Restore each step against the bank it was answered from, including v1 drafts. */
export function readRecap(raw, targetId, lessons) {
  const target = lessons?.find(lesson => lesson.id === targetId);
  const source = lessons?.find(lesson => lesson.id === raw?.sourceLessonId);
  if (!raw || ![1, 2].includes(raw.version) || raw.targetLessonId !== targetId
      || raw.sourceLessonId === targetId || !target || !source || source.subject !== target.subject
      || !phases.has(raw.phase) || ![0, 1].includes(raw.step)
      || !safeCount(raw.round) || !safeCount(raw.failures)
      || !Number.isFinite(raw.createdAt) || raw.createdAt < 0
      || !Array.isArray(raw.answers) || raw.answers.length > 2) return null;
  const sourceCompletedAt = raw.version === 1 ? 0 : raw.sourceCompletedAt;
  if (!Number.isFinite(sourceCompletedAt) || sourceCompletedAt < 0) return null;
  const questions = questionPair(raw.sourceLessonId, raw.round, lessons);
  if (!questions) return null;
  const answers = [];
  for (let index = 0; index < raw.answers.length; index++) {
    const answer = raw.answers[index];
    const round = raw.version === 1 ? raw.round : answer?.round;
    if (!safeCount(round)) return null;
    const question = questionPair(raw.sourceLessonId, round, lessons)?.[index];
    if (!answer || !question || answer.questionId !== question.id
        || (answer.choice !== null && !validChoice(answer.choice, question))
        || (index > 0 && !answers[index - 1].correct)) return null;
    answers.push({ questionId: question.id, round, choice: answer.choice, correct: answer.choice === question.answer });
  }
  let selected = null, checked = false;
  const last = answers.at(-1);
  if (raw.phase === 'intro') {
    if (answers.length || raw.step !== 0) return null;
  } else if (raw.phase === 'repair') {
    if (!last || last.correct || raw.step !== answers.length - 1 || raw.failures < 1 || last.round !== raw.round) return null;
    selected = last.choice;
    checked = true;
  } else if (raw.phase === 'ready' || raw.phase === 'complete') {
    if (answers.length !== 2 || !answers.every(answer => answer.correct) || raw.step !== 1 || last.round !== raw.round) return null;
    selected = last.choice;
    checked = true;
  } else {
    if ((answers.length === 0 && raw.step !== 0)
        || answers.length > 1 || (last && !last.correct)) return null;
    checked = answers.length === 1 && raw.step === 0;
    if (checked && last.round !== raw.round) return null;
    selected = checked ? last.choice : validChoice(raw.selected, questions[raw.step]) ? raw.selected : null;
  }
  return {
    version: 2, sourceLessonId: raw.sourceLessonId, targetLessonId: targetId, sourceCompletedAt,
    round: raw.round, phase: raw.phase, step: raw.step, selected, checked,
    answers, failures: raw.failures, createdAt: raw.createdAt,
  };
}

/** A passed entry check survives leaving its target draft, but not a newly learned unit. */
export function readRecapPasses(raw, lessons) {
  const passes = {};
  for (const lesson of lessons || []) {
    const saved = raw?.[lesson.id];
    const gate = readRecap(saved, saved?.targetLessonId, lessons);
    if (gate?.phase === 'complete' && gate.sourceLessonId === lesson.id && gate.sourceCompletedAt > 0) passes[lesson.id] = gate;
  }
  return passes;
}

export function rememberRecapPass(state, raw, lessons) {
  const gate = readRecap(raw, raw?.targetLessonId, lessons);
  if (!gate || gate.phase !== 'complete' || gate.sourceCompletedAt <= 0
      || completionTime(state?.progress?.[gate.sourceLessonId]) !== gate.sourceCompletedAt) return state;
  const passes = readRecapPasses(state?.recapPasses, lessons);
  return { ...state, recapPasses: { ...passes, [gate.sourceLessonId]: gate } };
}

/** Share entry behavior across direct links, reloads and the lesson button. */
export function resolveRecap(state, targetLesson, raw, lessons, now = Date.now()) {
  const targetId = typeof targetLesson === 'string' ? targetLesson : targetLesson?.id;
  if (!lessons?.some(lesson => lesson.id === targetId) || completionTime(state?.progress?.[targetId])) return null;
  const source = previousCompletion(state, targetId, lessons);
  if (!source) return null;
  const saved = readRecap(raw, targetId, lessons);
  if (saved && saved.sourceLessonId === source.lesson.id
      && (saved.sourceCompletedAt === source.at || (saved.sourceCompletedAt === 0 && saved.createdAt >= source.at))) {
    if (saved.phase !== 'complete' && passedCompletion(state, source.lesson.id, source.at, lessons)) return null;
    // v1 never recorded the source completion. Bind only when it predates this draft.
    return saved.sourceCompletedAt === source.at ? saved : { ...saved, sourceCompletedAt: source.at };
  }
  return createRecap(state, targetId, lessons, now);
}

export function recapQuestion(gate, lessons) {
  if (!gate || ![0, 1].includes(gate.step)) return null;
  return questionPair(gate.sourceLessonId, gate.round, lessons)?.[gate.step] || null;
}

export function beginRecap(gate) {
  if (gate?.phase !== 'intro' || gate.step !== 0 || gate.answers?.length) return gate;
  return { ...gate, phase: 'question', selected: null, checked: false };
}

function activeQuestion(gate, lessons, questionId) {
  const valid = readRecap(gate, gate?.targetLessonId, lessons);
  if (!valid || valid.phase !== 'question' || valid.checked) return null;
  const question = recapQuestion(valid, lessons);
  if (!question || question.id !== questionId) return null;
  return { gate: valid, question };
}

export function selectRecapAnswer(gate, choice, lessons, questionId) {
  const active = activeQuestion(gate, lessons, questionId);
  if (!active || !validChoice(choice, active.question)) return gate;
  return { ...active.gate, selected: choice };
}

function recordAnswer(gate, question, choice) {
  const correct = choice === question.answer;
  return {
    ...gate, selected: choice, checked: true,
    answers: [...gate.answers, { questionId: question.id, round: gate.round, choice, correct }],
    phase: correct ? gate.step === 1 ? 'ready' : 'question' : 'repair',
    failures: correct ? gate.failures : Math.min(Number.MAX_SAFE_INTEGER, gate.failures + 1),
  };
}

export function checkRecap(gate, lessons, questionId) {
  const active = activeQuestion(gate, lessons, questionId);
  if (!active || !validChoice(active.gate.selected, active.question)) return gate;
  return recordAnswer(active.gate, active.question, active.gate.selected);
}

/** Asking for help is useful learning, but does not count as independent recall. */
export function failRecap(gate, lessons, questionId) {
  const active = activeQuestion(gate, lessons, questionId);
  return active ? recordAnswer(active.gate, active.question, null) : gate;
}

export function advanceRecap(gate, lessons) {
  const valid = lessons ? readRecap(gate, gate?.targetLessonId, lessons) : gate;
  if (!valid || valid.phase !== 'question' || valid.step !== 0 || !valid.checked
      || valid.answers?.length !== 1 || !valid.answers[0].correct) return gate;
  return { ...valid, step: 1, selected: null, checked: false };
}

export function retryRecap(gate, lessons) {
  const valid = lessons ? readRecap(gate, gate?.targetLessonId, lessons) : gate;
  if (valid?.phase !== 'repair' || !safeCount(valid.round) || !valid.answers?.length
      || valid.answers.at(-1).correct) return gate;
  // Keep independently passed steps. A practice error must not restart the rule check.
  // Banks cycle, while each attempt has a fresh identity to reject stale button events.
  const round = valid.round < Number.MAX_SAFE_INTEGER ? valid.round + 1 : 0;
  const answers = valid.answers.slice(0, valid.step);
  return { ...valid, round, phase: 'question', selected: null, checked: false, answers };
}

export function completeRecap(gate, lessons) {
  const valid = lessons ? readRecap(gate, gate?.targetLessonId, lessons) : gate;
  if (!valid || valid.phase !== 'ready' || valid.step !== 1 || !valid.checked
      || valid.answers?.length !== 2 || !valid.answers.every(answer => answer.correct && answer.choice !== null)
      || valid.answers[0].questionId === valid.answers[1].questionId) return gate;
  return { ...valid, phase: 'complete' };
}

export function isRecapBlocking(gate, lessons) {
  if (!gate) return false;
  const valid = lessons ? readRecap(gate, gate.targetLessonId, lessons) : gate;
  return !valid || valid.phase !== 'complete' || valid.answers?.length !== 2
    || !valid.answers.every(answer => answer.correct && answer.choice !== null);
}
