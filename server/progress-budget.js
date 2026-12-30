import { lessons } from '../dist/content.js';
import { HttpError } from './http.js';

// Keep the persisted 20,000-event course format. Bound total replay work across
// a submission, including the second evidence/recipe validation pass.
export const MAX_COURSE_EVENTS = 20000;
export const MAX_PROGRESS_REPLAY_WORK = 40000;
const lessonIds = new Set(lessons.map(lesson => lesson.id));

export function assertProgressBudget(input, { includeDrafts = true } = {}) {
  let work = 0;
  const charge = events => {
    if (!Array.isArray(events)) return;
    if (events.length > MAX_COURSE_EVENTS || (work += events.length * 2) > MAX_PROGRESS_REPLAY_WORK) {
      throw new HttpError(413, 'progress_too_complex', 'История занятий слишком велика для одного сохранения. Сохранённые данные не изменены.');
    }
  };
  for (const lesson of lessons) charge(input?.progress?.[lesson.id]?.courseEvidence?.transcript);
  if (includeDrafts) {
    for (const [id, draft] of Object.entries(input?.drafts || {})) {
      if (lessonIds.has(id) && draft?.lessonId === id) charge(draft.course?.events);
    }
    if (lessonIds.has(input?.draft?.lessonId)) charge(input.draft.course?.events);
  }
  return work;
}
