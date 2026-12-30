import { freshLearner, readLearner } from './learner.js';
import { readRecap, readRecapPasses } from './recap.js';
import { createCourse, readCourse, courseEvidence, upgradeCourseRecipes, currentCourseStep } from './course.js';
import { validStudySubject } from './subject-study.js';

export const STORAGE_KEY = 'ahabito.progress.v1';
export const intervals = [1, 3, 7, 14, 30, 60, 120];
export const freshState = () => ({ version: 1, grade: 7, studySubject: null, xp: 0, activity: [], progress: {}, drafts: {}, draft: null, recapPasses: {}, learner: freshLearner() });
export function dayKey(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}
export function addDays(time, days) {
  const result = new Date(time);
  result.setDate(result.getDate() + days);
  return result.getTime();
}
function latestPendingDraft(drafts) {
  return Object.values(drafts).filter(draft => !draft.resultSaved)
    .reduce((latest, draft) => !latest || draft.updatedAt >= latest.updatedAt ? draft : latest, null);
}
export function storeDraft(state, session, now = Date.now()) {
  const drafts = { ...state.drafts, [session.lessonId]: { ...session, updatedAt: now } };
  return { ...state, drafts, draft: latestPendingDraft(drafts) };
}
export function clearFinishedDrafts(state) {
  const drafts = Object.fromEntries(Object.entries(state.drafts).filter(([, draft]) => !draft.resultSaved));
  return { ...state, drafts, draft: latestPendingDraft(drafts) };
}
export function markAnswerChecked(session) {
  return { ...session, checked: true, checkedHelped: session.hint || session.showTheory };
}
function readDraft(draft, lessons) {
  const lesson = lessons.find(l => l.id === draft?.lessonId);
  if (!lesson || !['learn','review'].includes(draft.mode) || !['base','review'].includes(draft.bank)
      || !Number.isInteger(draft.step) || draft.step < -1 || draft.step > lesson.questions.length
      || !Array.isArray(draft.answers) || draft.answers.length !== Math.max(0, draft.step)
      || !draft.answers.every(a => a && typeof a.correct === 'boolean' && typeof a.helped === 'boolean')) return null;
  const selected = Number.isInteger(draft.selected) && draft.selected >= 0 && draft.selected < 4 ? draft.selected : null;
  const checked = !!draft.checked && selected != null;
  const recap = readRecap(draft.recap, lesson.id, lessons);
  const course = draft.course ? (draft.course.version === 1 && !draft.resultSaved && draft.course.events?.length === 0 ? createCourse(lesson) : upgradeCourseRecipes(draft.course, lesson)) || createCourse(lesson) : null;
  return {
    lessonId: draft.lessonId, mode: draft.mode, bank: draft.bank, step: draft.step,
    answers: draft.answers, selected,
    hint: !!draft.hint, showTheory: !!draft.showTheory, checked,
    checkedHelped: checked && (typeof draft.checkedHelped === 'boolean' ? draft.checkedHelped : !!draft.hint || !!draft.showTheory),
    resultSaved: course ? course.phase === 'complete' && !!draft.resultSaved : !!draft.resultSaved, earned: Number.isFinite(draft.earned) ? draft.earned : 0,
    nextReviewLabel: typeof draft.nextReviewLabel === 'string' ? draft.nextReviewLabel : '',
    updatedAt: Number.isFinite(draft.updatedAt) ? draft.updatedAt : 0,
    ...(recap ? { recap } : {}),
    solutionNotes: Object.fromEntries(Object.entries(draft.solutionNotes || {}).filter(([key, value]) => key.length < 250 && typeof value === 'string').slice(-100).map(([key, value]) => [key, value.slice(0, 4000)])),
    ...(course ? { course, courseMigrated: !!draft.courseMigrated } : {}),
    ...(course?.phase === 'theory' && draft.theoryPage?.stepId === currentCourseStep(course,lesson)?.id && Number.isInteger(draft.theoryPage.index) && draft.theoryPage.index >= 0 && draft.theoryPage.index < 100 ? {theoryPage:{stepId:draft.theoryPage.stepId,index:draft.theoryPage.index}} : {}),
  };
}
function validatedCourseEvidence(value, lesson, completedAt) {
  if (!value || ![1, 2].includes(value.version) || !Number.isFinite(value.at) || value.at < completedAt) return null;
  const verified = readCourse({version:value.version, seed:value.seed, recipeRevision:value.recipeRevision, legacyStepCount:value.legacyStepCount, lessonId:lesson.id, events:value.transcript}, lesson);
  const summary = verified && courseEvidence(verified, lesson);
  if (!summary) return null;
  return {
    version:verified.version, ...(verified.version === 2 ? { seed:verified.seed, ...(verified.recipeRevision ? {recipeRevision:verified.recipeRevision, ...(verified.legacyStepCount ? {legacyStepCount:verified.legacyStepCount} : {})} : {}) } : {}), at:value.at, total:summary.distinctQuestions,
    correct:summary.distinctQuestions, helped:0, writtenCount:summary.writtenCount || 0,
    firstAttemptCorrect:summary.firstAttemptCorrect, errors:summary.errors,
    helpRequests:summary.helpRequests, reinforcementRounds:summary.reinforcementRounds,
    transcript:verified.events,
  };
}
function readEvidence(value, lesson, completedAt) {
  if (!value || !Number.isFinite(value.at) || value.at < completedAt
      || !Number.isInteger(value.total) || value.total !== lesson.questions.length
      || !Number.isInteger(value.correct) || value.correct < 0 || value.correct > value.total
      || !Number.isInteger(value.helped) || value.helped < 0 || value.helped > value.total
      || !['base', 'review'].includes(value.bank) || !['learn', 'review'].includes(value.mode)) return null;
  // Derive independence from the answers; a persisted boolean cannot grant mastery.
  return {
    at: value.at, correct: value.correct, total: value.total, helped: value.helped,
    independent: value.correct === value.total && value.helped === 0,
    bank: value.bank, mode: value.mode,
  };
}
export function readState(raw, lessons) {
  const fallback = freshState();
  try {
    const input = JSON.parse(raw);
    if (!input || input.version !== 1) return fallback;
    fallback.studySubject = validStudySubject(input.studySubject) ? input.studySubject : null;
    fallback.recapPasses = readRecapPasses(input.recapPasses, lessons);
    fallback.grade = [7,8,9,10,11].includes(input.grade) ? input.grade : 7;
    fallback.learner = readLearner(input.learner, fallback.grade);
    fallback.xp = Number.isSafeInteger(input.xp) && input.xp >= 0 ? input.xp : 0;
    fallback.activity = Array.isArray(input.activity) ? [...new Set(input.activity.filter(d => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d)))].slice(-1000) : [];
    for (const lesson of lessons) {
      const p = input.progress?.[lesson.id];
      if (p && Number.isFinite(p.completedAt) && p.completedAt > 0 && Number.isFinite(p.dueAt)) {
        fallback.progress[lesson.id] = {
          completedAt: p.completedAt, dueAt: p.dueAt,
          stage: Number.isInteger(p.stage) ? Math.min(6, Math.max(0, p.stage)) : 0,
          reviewCount: Number.isInteger(p.reviewCount) ? Math.max(0, p.reviewCount) : 0,
          lastAwardDate: typeof p.lastAwardDate === 'string' ? p.lastAwardDate : '',
        };
        const evidence = readEvidence(p.evidence, lesson, p.completedAt);
        if (evidence) {
          fallback.progress[lesson.id].evidence = evidence;
          const retention = readEvidence(p.retentionEvidence, lesson, p.completedAt);
          if (evidence.independent && retention?.independent && retention.mode === 'review'
              && retention.bank === 'review' && retention.at >= addDays(p.completedAt, 1)
              && retention.at <= evidence.at) fallback.progress[lesson.id].retentionEvidence = retention;
        }
        const course = validatedCourseEvidence(p.courseEvidence, lesson, p.completedAt);
        if (course) fallback.progress[lesson.id].courseEvidence = course;
      }
    }
    for (const [id, saved] of Object.entries(input.drafts || {})) {
      const draft = readDraft(saved, lessons);
      if (draft?.lessonId === id) fallback.drafts[id] = draft;
    }
    // Migrate the first version's single draft without replacing a newer per-topic draft.
    const legacyDraft = readDraft(input.draft, lessons);
    if (legacyDraft && !fallback.drafts[legacyDraft.lessonId]) fallback.drafts[legacyDraft.lessonId] = legacyDraft;
    fallback.draft = latestPendingDraft(fallback.drafts);
    return fallback;
  } catch {
    return fallback;
  }
}
export function getStats(state, lessons, now = new Date()) {
  const today = dayKey(now);
  const dates = new Set(state.activity);
  let cursor = new Date(now);
  if (!dates.has(today)) cursor.setDate(cursor.getDate() - 1);
  let streak = 0;
  while (dates.has(dayKey(cursor))) {
    streak++;
    cursor.setDate(cursor.getDate() - 1);
  }
  const monday = new Date(now);
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  const week = ['Пн','Вт','Ср','Чт','Пт','Сб','Вс'].map((label,index) => {
    const day = new Date(monday);
    day.setDate(day.getDate() + index);
    const key = dayKey(day);
    return { label, active: dates.has(key), today: key === today };
  });
  return { streak, week, activeToday: dates.has(today), due: lessons.filter(l => state.progress[l.id]?.dueAt <= now.getTime()) };
}
export function finishSession(state, session, now = Date.now()) {
  if (session.resultSaved) return state;
  const today = dayKey(new Date(now));
  const previous = state.progress[session.lessonId];
  const independent = session.answers.length > 0 && session.answers.every(a => a.correct && !a.helped);
  const due = previous && previous.dueAt <= now;
  let earned = 0, progress;
  if (!previous) {
    earned = 20;
    progress = { completedAt: now, dueAt: addDays(now,1), reviewCount: 0, stage: 0, lastAwardDate: today };
  } else if (due) {
    const stage = independent ? Math.min(previous.stage + 1, intervals.length-1) : 0;
    earned = previous.lastAwardDate === today ? 0 : 10;
    progress = { ...previous, stage, dueAt: addDays(now, intervals[stage]), reviewCount: previous.reviewCount+1, lastAwardDate: today };
  } else {
    progress = { ...previous, stage: independent ? previous.stage : 0, dueAt: independent ? previous.dueAt : Math.min(previous.dueAt, addDays(now,1)) };
  }
  // Keep bounded evidence for personal routes without changing legacy XP or review rules.
  // Merely opening a lesson or finishing it with help does not establish independent recall.
  if (session.answers.length > 0 && session.step === session.answers.length
      && session.answers.every(answer => typeof answer.correct === 'boolean' && typeof answer.helped === 'boolean')) {
    progress.evidence = {
      at: now,
      correct: session.answers.filter(answer => answer.correct).length,
      total: session.answers.length,
      helped: session.answers.filter(answer => answer.helped).length,
      independent,
      bank: session.bank, mode: session.mode,
    };
    if (!independent) delete progress.retentionEvidence;
    else if (due && session.mode === 'review' && session.bank === 'review') {
      progress.retentionEvidence = { ...progress.evidence };
    }
  }
  session.resultSaved = true;
  session.earned = earned;
  session.nextReviewLabel = `Повторим ${new Date(progress.dueAt).toLocaleDateString('ru-RU',{day:'numeric',month:'long'})}`;
  return storeDraft({
    ...state, xp: state.xp + earned,
    activity: [...new Set([...state.activity, today])].slice(-1000),
    progress: { ...state.progress, [session.lessonId]: progress },
  }, session, now);
}

/** Full learning units award completion only after the engine validates all practice. */
export function finishCourse(state, session, lesson, now = Date.now()) {
  if (session.resultSaved || session.lessonId !== lesson.id) return state;
  const verified = readCourse(session.course, lesson);
  const summary = verified && courseEvidence(verified, lesson);
  if (!summary) return state;
  const previous = state.progress[lesson.id];
  const today = dayKey(new Date(now));
  const earned = previous ? 0 : 20;
  const progress = {
    ...previous, completedAt:previous?.completedAt || now,
    dueAt:addDays(now,1), stage:0, reviewCount:previous?.reviewCount || 0,
    lastAwardDate:earned ? today : previous.lastAwardDate,
    courseEvidence: {
      version:verified.version, ...(verified.version === 2 ? { seed:verified.seed, ...(verified.recipeRevision ? {recipeRevision:verified.recipeRevision, ...(verified.legacyStepCount ? {legacyStepCount:verified.legacyStepCount} : {})} : {}) } : {}), at:now, total:summary.distinctQuestions, correct:summary.distinctQuestions, helped:0, writtenCount:summary.writtenCount || 0,
      firstAttemptCorrect:summary.firstAttemptCorrect, errors:summary.errors,
      helpRequests:summary.helpRequests, reinforcementRounds:summary.reinforcementRounds,
      transcript:verified.events,
    },
  };
  // Immediate successful practice is not evidence of long-term retention.
  delete progress.retentionEvidence;
  session.course = verified;
  session.resultSaved = true;
  session.earned = earned;
  session.nextReviewLabel = `Повторим ${new Date(progress.dueAt).toLocaleDateString('ru-RU',{day:'numeric',month:'long'})}`;
  return storeDraft({ ...state, xp:state.xp+earned,
    activity:[...new Set([...state.activity,today])].slice(-1000),
    progress:{...state.progress,[lesson.id]:progress},
  },session,now);
}
