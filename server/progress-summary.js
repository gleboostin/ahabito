import { lessons } from '../dist/content.js';
import { readState } from '../dist/model.js';
import { lessonReady } from '../dist/curriculum.js';
import { assertProgressBudget } from './progress-budget.js';

export const SUMMARY_VERSION = 1;
const grades = new Set([7, 8, 9, 10, 11]);
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const timestamp = value => Number.isSafeInteger(value) && value > 0 ? value : null;
const lessonDto = lesson => ({ id: lesson.id, title: lesson.title, grade: lesson.grade, subject: lesson.subject });

export function parseProgress(raw) {
  try { const value = JSON.parse(raw); return object(value) ? value : null; } catch { return null; }
}

/** Input is the result of server validation, never a browser-provided summary. */
/** The knowledge test as the admin sees it: when, score, known topics and gaps. */
function testSummary(input) {
  const result = input?.learner?.assessment;
  if (!result || !Number.isFinite(result.completedAt)) return null;
  const skills = Array.isArray(result.skills) ? result.skills : [];
  return { completedAt: timestamp(result.completedAt), correct: Number(result.correct) || 0, total: Number(result.total) || 0,
    known: skills.filter(item => item?.status === 'ready').length, gaps: skills.filter(item => ['gap', 'unlearned'].includes(item?.status)).length };
}
export function deriveProgressSummary(state, input = state) {
  const entries = {};
  let completedCount = 0;
  for (const lesson of lessons) {
    const progress = state?.progress?.[lesson.id];
    const draft = input?.drafts?.[lesson.id]?.lessonId === lesson.id ? input.drafts[lesson.id]
      : input?.draft?.lessonId === lesson.id ? input.draft : null;
    if (!progress && !draft) continue;
    const completed = lessonReady(progress, lesson);
    if (completed) completedCount++;
    entries[lesson.id] = {
      status: completed ? 'completed' : 'in_progress',
      completedAt: completed ? timestamp(progress?.courseEvidence?.at) : null,
      dueAt: timestamp(progress?.dueAt),
      updatedAt: Math.max(...[progress?.completedAt, progress?.courseEvidence?.at, progress?.evidence?.at, draft?.updatedAt].map(value => timestamp(value) || 0)) || null,
      reviewCount: Number.isSafeInteger(progress?.reviewCount) ? progress.reviewCount : 0,
    };
  }
  return { grade: grades.has(input?.grade) ? input.grade : null, completedCount, entries, test: testSummary(input) };
}

/** The interactive report never replays history. Missing proof is explicit. */
export function displayProgressSummary(raw, cached, detailed = false) {
  let value = cached && parseProgress(cached), pending = false;
  if (!value || !object(value.entries)) {
    const input = parseProgress(raw);
    const progress = {};
    for (const lesson of lessons) {
      const entry = input?.progress?.[lesson.id];
      if (!object(entry)) continue;
      if (Array.isArray(entry.courseEvidence?.transcript) && entry.courseEvidence.transcript.length) pending = true;
      const { courseEvidence, ...metadata } = entry;
      progress[lesson.id] = metadata;
    }
    // Metadata reconstruction contains no course transcript and cannot grant
    // completion. Legacy malformed proof must never inflate report counts.
    const state = readState(JSON.stringify({ version: input?.version, grade: input?.grade, progress }), lessons);
    value = deriveProgressSummary(state, input);
  }
  const completed = lessons.filter(lesson => value.entries[lesson.id]?.status === 'completed');
  const inProgress = lessons.filter(lesson => value.entries[lesson.id]?.status === 'in_progress');
  return {
    grade: value.grade, completedCount: pending ? null : completed.length,
    completedLessons: pending ? null : completed.length, inProgressLessons: detailed ? inProgress.length : 0,
    totalLessons: lessons.length, summaryPending: pending,
    // Summaries cached before the test existed are completed from the raw state when it is at hand.
    ...(value.test !== undefined ? { test: value.test } : raw ? { test: testSummary(parseProgress(raw)) } : {}),
    subjects: ['algebra', 'geometry'].map(subject => ({ subject,
      completedCount: pending ? null : completed.filter(lesson => lesson.subject === subject).length,
      totalLessons: lessons.filter(lesson => lesson.subject === subject).length,
    })),
    ...(detailed ? { lessons: lessons.map(lesson => ({ ...lessonDto(lesson),
      ...(value.entries[lesson.id] || { status: 'not_started', completedAt: null, dueAt: null, updatedAt: null, reviewCount: 0 }),
    })) } : {}),
  };
}

export function summaryStatement(db, { userId, revision, state, now, afterWrite = false, summary = deriveProgressSummary(state) }) {
  return db.prepare(`INSERT INTO progress_summaries(user_id,progress_revision,validator_version,completed_count,summary_json,updated_at)
    SELECT ?,?,?,?,?,? WHERE ${afterWrite ? 'changes() = 1 AND ' : ''}EXISTS(SELECT 1 FROM progress WHERE user_id=? AND revision=?)
    ON CONFLICT(user_id) DO UPDATE SET progress_revision=excluded.progress_revision,validator_version=excluded.validator_version,
      completed_count=excluded.completed_count,summary_json=excluded.summary_json,updated_at=excluded.updated_at`)
    .bind(userId, revision, SUMMARY_VERSION, summary.completedCount, JSON.stringify(summary), now, userId, revision);
}

/** One legacy row per explicit admin request; no learner data is rewritten. */
export async function rebuildProgressSummary(db, { afterId = '', now, authorization }) {
  const row = await db.prepare(`SELECT p.user_id,p.state_json,p.revision FROM progress p
    LEFT JOIN progress_summaries s ON s.user_id=p.user_id AND s.progress_revision=p.revision AND s.validator_version=?
    WHERE p.user_id>? AND s.user_id IS NULL ORDER BY p.user_id LIMIT 1`).bind(SUMMARY_VERSION, afterId).first();
  if (!row) return { processed: 0, nextCursor: null };
  const input = parseProgress(row.state_json);
  assertProgressBudget(input, { includeDrafts: false });
  const state = readState(JSON.stringify({ version: input?.version, grade: input?.grade, progress: input?.progress }), lessons);
  const summary = deriveProgressSummary(state, input);
  const guard = authorization();
  const result = await db.prepare(`INSERT INTO progress_summaries(user_id,progress_revision,validator_version,completed_count,summary_json,updated_at)
    SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM progress WHERE user_id=? AND revision=? AND state_json=?) AND ${guard.sql}
    ON CONFLICT(user_id) DO UPDATE SET progress_revision=excluded.progress_revision,validator_version=excluded.validator_version,
      completed_count=excluded.completed_count,summary_json=excluded.summary_json,updated_at=excluded.updated_at`)
    .bind(row.user_id, row.revision, SUMMARY_VERSION, summary.completedCount, JSON.stringify(summary), now, row.user_id, row.revision, row.state_json, ...guard.args).run();
  return { processed: result.meta.changes, nextCursor: result.meta.changes ? row.user_id : afterId, userId: row.user_id };
}
