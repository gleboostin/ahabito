// The card other learners see. Only what a classmate may know is read and
// returned: no note about oneself, no email, birth date or account settings.
import { lessons } from '../dist/content.js';
import { readState } from '../dist/model.js';
import { achievements, readStrengths, strongSubjects } from '../dist/achievements.js';
import { HttpError, json } from './http.js';
import { rateLimit } from './auth.js';
import { acceptsSql } from './social.js';

const validId = value => typeof value === 'string' && /^[A-Za-z0-9_-]{8,150}$/.test(value);
const grades = new Set([7, 8, 9, 10, 11]);
const notFound = () => new HttpError(404, 'student_not_found', 'Ученик не найден.');

function learningState(raw) {
  if (typeof raw !== 'string') return null;
  try { return readState(raw, lessons); } catch { return null; }
}

/** Exactly the public fields, built one by one so nothing else can slip through. */
export function publicCard(row, state, { canMessage = false } = {}) {
  const profile = state?.learner?.onboarded ? state.learner.profile : null;
  const grade = [profile?.grade, row.grade].find(value => grades.has(value)) ?? null;
  const earned = state ? achievements(state, lessons, {}).filter(item => item.earned).map(({ id, name, detail }) => ({ id, name, detail })) : [];
  const proven = state ? strongSubjects(state, lessons) : [];
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name || row.username,
    grade,
    achievements: earned,
    strengths: readStrengths(profile?.strengths),
    confirmedSubjects: proven,
    canMessage,
  };
}

export async function publicStudent(env, { user, now, url }) {
  const id = decodeURIComponent(url.pathname.split('/')[3] || '');
  // Every lookup counts, found or not, so guessing ids is slow.
  await rateLimit(env, `public-student:${user.id}`, 60, 60_000, now);
  if (!validId(id)) throw notFound();
  const db = env.ACCOUNTS_DB;
  const row = await db.prepare(`SELECT u.id,u.username,u.display_name,u.grade,u.chat_discoverable,p.state_json,
      ${acceptsSql('u', 'me')} AS accepts,
      EXISTS(SELECT 1 FROM chat_blocks b WHERE (b.blocker_id=? AND b.blocked_id=u.id) OR (b.blocker_id=u.id AND b.blocked_id=?)) AS blocked
    FROM users u JOIN users me ON me.id=? LEFT JOIN progress p ON p.user_id=u.id
    WHERE u.id=? AND u.role='student' AND COALESCE(u.registration_type,'student')='student' AND u.status='active' AND u.username IS NOT NULL`).bind(user.id, user.id, user.id, id).first();
  // Missing, not a student, or blocked either way: the same answer.
  if (!row || row.blocked) throw notFound();
  const canMessage = user.role === 'student' && row.id !== user.id && !!row.accepts;
  return json(publicCard(row, learningState(row.state_json), { canMessage }));
}
