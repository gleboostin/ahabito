import type { DatabaseSync, SQLInputValue } from 'node:sqlite';
import { buildCourseGraph } from './engine.ts';
import type { Mode, Progress, Question, Skill, SkillProgress, TopicProgress } from './engine.ts';

export const DEFAULT_COURSE = 'algebra-basics';
const DAY_MS = 86_400_000;

export function all<T>(db: DatabaseSync, sql: string, ...values: SQLInputValue[]): T[] {
  return db.prepare(sql).all(...values) as unknown as T[];
}

export function get<T>(db: DatabaseSync, sql: string, ...values: SQLInputValue[]): T | undefined {
  return db.prepare(sql).get(...values) as T | undefined;
}

let savepointId = 0;

export function transaction<T>(db: DatabaseSync, write: boolean, action: () => T): T {
  const savepoint = db.isTransaction ? `adaptive_${++savepointId}` : null;
  db.exec(savepoint ? `SAVEPOINT ${savepoint}` : write ? 'BEGIN IMMEDIATE' : 'BEGIN');
  try {
    const result = action();
    db.exec(savepoint ? `RELEASE ${savepoint}` : 'COMMIT');
    return result;
  } catch (error) {
    if (savepoint) db.exec(`ROLLBACK TO ${savepoint}; RELEASE ${savepoint}`);
    else db.exec('ROLLBACK');
    throw error;
  }
}

export function timeZone(value: string | null): string {
  if (value && value.length <= 80) {
    try { return new Intl.DateTimeFormat('en', { timeZone: value }).resolvedOptions().timeZone; }
    catch { /* Use the default for an unsupported browser time zone. */ }
  }
  return 'Asia/Bishkek';
}

export function localDay(now: number, zone: string): number {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now);
  const fields = Object.fromEntries(parts.map(part => [part.type, Number(part.value)]));
  return Date.UTC(fields.year, fields.month - 1, fields.day) / DAY_MS;
}

export const isoDay = (day: number) => new Date(day * DAY_MS).toISOString().slice(0, 10);

type CourseRow = { id: string; title: string; catalog_version: number };
type SkillRow = { id: string; title: string; topic_id: string; validation_difficulty: number; theory_ref: string; theory_text: string };
type TopicRow = { id: string; module_id: string; title: string };
type ModuleRow = { id: string; title: string };
type EdgeRow = { skill_id: string; prerequisite_id: string };

export function loadCourse(db: DatabaseSync, courseId: string) {
  const course = get<CourseRow>(db, "SELECT id,title,catalog_version FROM adaptive_courses WHERE id=? AND status='active'", courseId);
  if (!course) return undefined;
  const modules = all<ModuleRow>(db, 'SELECT id,title FROM adaptive_modules WHERE course_id=? ORDER BY position', courseId);
  const topics = all<TopicRow>(db, `SELECT t.id,t.module_id,t.title FROM adaptive_topics t
    JOIN adaptive_modules m ON m.id=t.module_id WHERE t.course_id=? ORDER BY m.position,t.position`, courseId);
  const skills = all<SkillRow>(db, `SELECT s.* FROM adaptive_skills s JOIN adaptive_topics t ON t.id=s.topic_id
    JOIN adaptive_modules m ON m.id=t.module_id WHERE s.course_id=? ORDER BY m.position,t.position,s.position`, courseId);
  const prerequisites = new Map<string, string[]>();
  for (const edge of all<EdgeRow>(db, 'SELECT skill_id,prerequisite_id FROM adaptive_prerequisites WHERE course_id=? ORDER BY prerequisite_id', courseId)) {
    const list = prerequisites.get(edge.skill_id) ?? [];
    list.push(edge.prerequisite_id);
    prerequisites.set(edge.skill_id, list);
  }
  const ordered: Skill[] = skills.map(row => ({
    id: row.id, topicId: row.topic_id, prerequisiteIds: prerequisites.get(row.id) ?? [],
    validationDifficulty: row.validation_difficulty, theoryRef: row.theory_ref,
  }));
  return {
    course, modules, topics, skills: new Map(skills.map(skill => [skill.id, skill])),
    graph: buildCourseGraph(courseId, ordered), orderedIds: ordered.map(skill => skill.id),
  };
}

export type Catalog = NonNullable<ReturnType<typeof loadCourse>>;

type SkillProgressRow = { skill_id: string; mastery_score: number; review_stage: number; review_due_day: number | null };
type TopicProgressRow = {
  topic_id: string; wrong_streak: number; last_wrong_day: number | null; last_wrong_skill_id: string | null;
  recovery_skill_id: string | null; recovery_max_difficulty: number | null; recovery_correct_streak: number;
};

export function loadProgress(db: DatabaseSync, userId: string, courseId: string): Progress {
  const skills: Record<string, SkillProgress> = Object.create(null);
  const topics: Record<string, TopicProgress> = Object.create(null);
  for (const row of all<SkillProgressRow>(db, 'SELECT * FROM adaptive_skill_progress WHERE user_id=? AND course_id=?', userId, courseId)) {
    skills[row.skill_id] = { score: row.mastery_score, reviewStage: row.review_stage, reviewDueDay: row.review_due_day };
  }
  for (const row of all<TopicProgressRow>(db, 'SELECT * FROM adaptive_topic_progress WHERE user_id=? AND course_id=?', userId, courseId)) {
    topics[row.topic_id] = {
      wrongStreak: row.wrong_streak, lastWrongDay: row.last_wrong_day, lastWrongSkillId: row.last_wrong_skill_id,
      recovery: row.recovery_skill_id && row.recovery_max_difficulty !== null ? {
        sourceSkillId: row.recovery_skill_id, maxDifficulty: row.recovery_max_difficulty,
        correctStreak: row.recovery_correct_streak,
      } : null,
    };
  }
  return { skills, topics };
}

export type BankItem = Question & {
  answerType: 'choice' | 'equivalence';
  prompt: { text: string; options?: string[]; context?: {
    passage?: string; description?: string; audio?: { src: string; label?: string };
  } };
  grading: { answer: number | string; explanation: string[] };
};
type BankRow = {
  id: string; version: number; course_id: string; skill_id: string; difficulty: number; time_limit: number;
  answer_type: BankItem['answerType']; prompt_json: string; grading_json: string; modes_json: string;
};

function bankItem(row: BankRow): BankItem {
  return {
    id: row.id, version: row.version, courseId: row.course_id, skillId: row.skill_id,
    difficulty: row.difficulty, timeLimitSeconds: row.time_limit, answerType: row.answer_type,
    modes: JSON.parse(row.modes_json) as Mode[], prompt: JSON.parse(row.prompt_json) as BankItem['prompt'],
    grading: JSON.parse(row.grading_json) as BankItem['grading'],
  };
}

export function loadBank(db: DatabaseSync, courseId: string, versions?: [string, number][]): BankItem[] {
  const base = "SELECT q.* FROM adaptive_questions q WHERE q.course_id=? AND q.answer_type IN ('choice','equivalence')";
  if (!versions) return all<BankRow>(db, base + ' AND q.is_active=1', courseId).map(bankItem);
  return all<BankRow>(db, base + ` AND EXISTS (SELECT 1 FROM json_each(?) item
    WHERE json_extract(item.value,'$[0]')=q.id AND json_extract(item.value,'$[1]')=q.version)`,
  courseId, JSON.stringify(versions)).map(bankItem);
}

export function loadItem(db: DatabaseSync, courseId: string, questionId: string, version: number): BankItem {
  const row = get<BankRow>(db, "SELECT * FROM adaptive_questions WHERE course_id=? AND id=? AND version=? AND answer_type IN ('choice','equivalence')",
    courseId, questionId, version);
  if (!row) throw new Error('Assigned question unavailable');
  return bankItem(row);
}
