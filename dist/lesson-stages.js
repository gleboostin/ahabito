// The six stages every pack lesson goes through. The course engine calls them
// blocks (course.js coursePlan): rules, easy tasks, worked examples, independent
// work, theory recall and the result. The interface names them briefly.
import { currentCourseStep } from './course.js';

export const LESSON_STAGES = Object.freeze(['Теория', 'Разминка', 'Разбор', 'Практика', 'По памяти', 'Итог']);

const draftOf = (state, lessonId) => state?.drafts?.[lessonId] ?? (state?.draft?.lessonId === lessonId ? state.draft : null);

/**
 * Where the learner stands in a lesson: `index` is the current stage (0–5),
 * `done` how many stages are behind them, `started` whether a saved attempt
 * exists. Reads the saved draft only; never creates or changes one.
 */
export function lessonStage(state, lesson) {
  const none = { index: 0, done: 0, started: false, label: LESSON_STAGES[0] };
  if (!lesson) return none;
  const draft = draftOf(state, lesson.id);
  if (!draft || draft.resultSaved) return none;
  let index = 0;
  try {
    const step = draft.course ? currentCourseStep(draft.course, lesson) : null;
    if (Number.isInteger(step?.blockIndex)) index = Math.max(0, Math.min(LESSON_STAGES.length - 1, step.blockIndex));
  } catch { index = 0; }
  return { index, done: index, started: true, label: LESSON_STAGES[index] };
}

/** Share of the lesson behind the learner, for progress bars (0–100). */
export const stagePercent = stage => Math.round((stage?.done ?? 0) / LESSON_STAGES.length * 100);
