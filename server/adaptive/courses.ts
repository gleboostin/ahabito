import type { DatabaseSync } from 'node:sqlite';
import { HttpError } from '../http.js';
import { all, DEFAULT_COURSE, get } from './store.ts';

const COURSE_CODE = /^[a-z0-9][a-z0-9-]{0,63}$/;
const ordering = ['algebra-basics', 'ort', 'geometry', 'sat-math', 'sat-verbal', 'ielts', 'nct'];

function selectedCourse(db: DatabaseSync, userId: string) {
  return get<{ course_id: string }>(db, `SELECT p.course_id FROM adaptive_preferences p
    JOIN adaptive_courses c ON c.id=p.course_id WHERE p.user_id=? AND c.status<>'archived'`, userId)?.course_id;
}

function defaultCourse(db: DatabaseSync) {
  return get<{ id: string }>(db, `SELECT id FROM adaptive_courses WHERE status='active'
    ORDER BY id=? DESC, id LIMIT 1`, DEFAULT_COURSE)?.id ?? DEFAULT_COURSE;
}

export function requestedCourse(db: DatabaseSync, userId: string, url: URL) {
  const keys = [...url.searchParams.getAll('courseId'), ...url.searchParams.getAll('course_id')];
  const id = keys[0] ?? selectedCourse(db, userId) ?? defaultCourse(db);
  if (!COURSE_CODE.test(id) || keys.some(value => value !== id)) {
    throw new HttpError(400, 'invalid_course_id', 'Укажи один идентификатор курса.');
  }
  return id;
}

export function saveCourseSelection(db: DatabaseSync, userId: string, id: unknown, now: number) {
  if (typeof id !== 'string' || !COURSE_CODE.test(id)) throw new HttpError(422, 'invalid_course_id', 'Выбери курс из списка.');
  if (!get(db, "SELECT 1 FROM adaptive_courses WHERE id=? AND status<>'archived'", id)) {
    throw new HttpError(404, 'course_not_found', 'Курс не найден.');
  }
  db.prepare(`INSERT INTO adaptive_preferences(user_id,course_id,updated_at) VALUES (?,?,?)
    ON CONFLICT(user_id) DO UPDATE SET course_id=excluded.course_id,updated_at=excluded.updated_at`)
    .run(userId, id, now);
}

export function courseSelection(db: DatabaseSync, userId: string) {
  const courses = all<{ id: string; title: string; status: 'active' | 'draft' }>(db,
    "SELECT id,title,status FROM adaptive_courses WHERE status<>'archived' ORDER BY title,id");
  const priority = (id: string) => {
    const index = ordering.indexOf(id);
    return index === -1 ? ordering.length : index;
  };
  courses.sort((a, b) => priority(a.id) - priority(b.id));
  return { selectedCourseId: selectedCourse(db, userId) ?? defaultCourse(db), courses };
}
