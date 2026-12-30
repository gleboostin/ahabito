export const STUDY_SUBJECTS = ['algebra', 'geometry'];
export const validStudySubject = subject => STUDY_SUBJECTS.includes(subject);

// A choice persists until the learner chooses another subject. Legacy users
// resume their existing work; new learners can choose either course first.
export function studySubject(state, lessons) {
  if (validStudySubject(state?.studySubject)) return state.studySubject;
  const pending = pendingSubjectLesson(state, lessons);
  if (pending) return pending.subject;
  const completed = lessons.filter(lesson => state?.progress?.[lesson.id]?.completedAt)
    .sort((a, b) => state.progress[b.id].completedAt - state.progress[a.id].completedAt)[0];
  if (completed) return completed.subject;
  return validStudySubject(state?.learner?.profile?.focus) ? state.learner.profile.focus : null;
}

export function pendingSubjectLesson(state, lessons, subject = null) {
  const pool = new Map(lessons.map(lesson => [lesson.id, lesson]));
  const drafts = Object.values(state?.drafts || {}).filter(draft => !draft.resultSaved
    && pool.has(draft.lessonId) && (!subject || pool.get(draft.lessonId).subject === subject));
  if (state?.draft && !drafts.some(draft => draft.lessonId === state.draft.lessonId)
      && !state.draft.resultSaved && pool.has(state.draft.lessonId)
      && (!subject || pool.get(state.draft.lessonId).subject === subject)) drafts.push(state.draft);
  drafts.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  return drafts.length ? pool.get(drafts[0].lessonId) : null;
}

export function selectStudySubject(state, subject) {
  return validStudySubject(subject) ? { ...state, studySubject: subject } : state;
}
