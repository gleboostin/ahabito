import { lessonText } from '../content-copy.js';
import { getSubjectLearningPlans } from '../learner.js';
import { lessonReady, orderedCourseLessons } from '../curriculum.js';
import { getStats } from '../model.js';
import { pendingSubjectLesson, studySubject } from '../subject-study.js';
import { DIRECTION_GROUPS, directionsInGroup, STATUS_LABELS } from '../directions.js';

const completed = progress => Number.isFinite(progress?.completedAt) && progress.completedAt > 0;
const nameText = value => typeof value === 'string' ? value.trim() : '';

function lessonSummary(lesson, state) {
  if (!lesson) return null;
  const draft = state.drafts?.[lesson.id] ?? (state.draft?.lessonId === lesson.id ? state.draft : null);
  return {
    id: lesson.id,
    title: lessonText(lesson.title),
    grade: lesson.grade,
    subject: lesson.subject,
    href: `#lesson/${lesson.id}`,
    resuming: Boolean(draft && !draft.resultSaved),
  };
}

/** A presentation snapshot of existing records; never awards or writes progress. */
export function createHomeData(state = {}, lessons = [], { stats, name = '' } = {}) {
  const progress = state.progress ?? {};
  const activity = Array.isArray(state.activity) ? state.activity : [];
  const source = { ...state, progress, activity };
  const summary = stats ?? getStats(source, lessons);
  const plans = getSubjectLearningPlans(source, lessons);
  const grade = plans.algebra.grade;
  const due = Array.isArray(summary.due) ? summary.due : [];
  const subjects = ['algebra', 'geometry'].map(id => {
    const plan = plans[id];
    const course = orderedCourseLessons(lessons, { grade, subject: id });
    const assigned = new Set(plan.recommended.map(lesson => lesson.id));
    const mastered = course.filter(lesson => lessonReady(progress[lesson.id], lesson) && !assigned.has(lesson.id)).length;
    const next = pendingSubjectLesson(source, lessons, id) || plan.recommended[0]
      || due.find(lesson => lesson.subject === id && lesson.grade <= grade);
    return {
      id,
      title: id === 'algebra' ? 'Алгебра' : 'Геометрия',
      href: `#subject/${id}`,
      mastered,
      total: course.length,
      percent: course.length ? Math.round(mastered / course.length * 100) : 0,
      next: lessonSummary(next, source),
    };
  });
  const selected = studySubject(source, lessons);
  return {
    name: nameText(name) || nameText(source.learner?.profile?.name),
    grade,
    completed: lessons.filter(lesson => completed(progress[lesson.id])).length,
    streak: Number.isSafeInteger(summary.streak) && summary.streak >= 0 ? summary.streak : 0,
    dueCount: due.length,
    due: due.slice(0, 4).map(lesson => lessonSummary(lesson, source)).filter(Boolean),
    week: (Array.isArray(summary.week) ? summary.week : []).map(day => ({
      label: String(day.label ?? ''), active: day.active === true, today: day.today === true,
    })),
    subjects,
    // Exam directions from the shared catalogue; only presentation fields.
    exams: directionsInGroup('exam').map(({ id, title, fullTitle, summary, href, status, tone }) => ({ id, title, fullTitle, summary, href, status, tone, statusLabel: STATUS_LABELS[status] })),
    groups: Object.fromEntries(DIRECTION_GROUPS.map(group => [group.id, { title: group.title, lead: group.lead }])),
    currentLesson: subjects.find(subject => subject.id === selected)?.next ?? null,
  };
}
