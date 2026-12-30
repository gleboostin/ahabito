import { HttpError } from './http.js';
import { normalizeUsername, formatUsername } from '../dist/username.js';
import { randomToken, passwordHash, verifyPassword } from './crypto.js';
import { authLimit, requirePasswordAuth, signIn, validatePassword, validateExistingPassword } from './auth.js';
import { profileFieldErrors, initialLearnerState } from '../dist/account-fields.js';
import { freshState } from '../dist/model.js';
import { cleanLearningState } from './progress.js';
import { summaryStatement } from './progress-summary.js';

export function normalizedUsername(value) {
  const username = normalizeUsername(value);
  if (username === null) throw new HttpError(400, 'invalid_username', 'Никнейм: 2–32 символа. Используйте латинские или кириллические буквы, цифры, пробел, _, - или точку.');
  return username;
}

async function usernameConflict(db, username, ownId = null) {
  const existing = await db.prepare('SELECT id FROM users WHERE username=?').bind(username).first();
  if (existing && existing.id !== ownId) throw new HttpError(409, 'username_taken', 'Этот никнейм уже занят.');
}

export async function usernameAuth(request, env, { url, body, now, clock = () => now, fetchImpl }) {
  requirePasswordAuth(env);
  const action = url.pathname.endsWith('/register') ? 'register' : 'login';
  const accountType = action === 'register' ? (body.accountType ?? 'student') : 'student';
  if (!['student', 'teacher'].includes(accountType)) throw new HttpError(400,'invalid_account_type','Выберите тип аккаунта.');
  const username = normalizedUsername(body.username);
  const password = action === 'register' ? validatePassword(body.password) : validateExistingPassword(body.password);
  // New clients send the whole learner profile with registration; the account
  // and its starting progress are then created in one request.
  const withProfile = action === 'register' && accountType === 'student' && ['grade', 'birthDate', 'goal', 'source'].some(key => body[key] !== undefined);
  if (withProfile) {
    const errors = profileFieldErrors(body, new Date(now));
    if (Object.keys(errors).length) throw Object.assign(new HttpError(400, 'invalid_profile', Object.values(errors)[0]), { details: errors });
  }
  await authLimit(request, env, `username-${action}`, username, now, action === 'register' ? 5 : 12);
  const db = env.ACCOUNTS_DB;
  if (action === 'register') {
    await usernameConflict(db, username);
    const hash = await passwordHash(password, env, fetchImpl), finishedAt = clock(), id = randomToken(18);
    try {
      if (withProfile) {
        const state = cleanLearningState(initialLearnerState(freshState, { name: formatUsername(body.username), grade: body.grade, birthDate: body.birthDate, goal: body.goal }));
        await db.batch([
          db.prepare("INSERT INTO users(id,display_name,username,password_hash,status,role,created_at,last_seen_at,grade,birth_date,referral_source) VALUES(?,?,?,?,'active','student',?,?,?,?,?)")
            .bind(id, formatUsername(body.username), username, hash, finishedAt, finishedAt, Number(body.grade), body.birthDate, body.source),
          db.prepare('INSERT INTO progress(user_id,state_json,revision,updated_at) VALUES(?,?,1,?)').bind(id, JSON.stringify(state), finishedAt),
          summaryStatement(db, { userId: id, revision: 1, state, now: finishedAt }),
        ]);
      } else if (accountType === 'teacher') {
        await db.batch([
          db.prepare("INSERT INTO users(id,display_name,username,password_hash,status,role,created_at,last_seen_at,registration_type) VALUES(?,?,?,?,'active','student',?,?,'teacher')")
            .bind(id, formatUsername(body.username), username, hash, finishedAt, finishedAt),
          db.prepare("INSERT INTO teacher_access_requests(user_id,status,requested_at) VALUES (?,'pending',?)").bind(id,finishedAt),
        ]);
      } else {
        await db.prepare("INSERT INTO users(id,display_name,username,password_hash,status,role,created_at,last_seen_at) VALUES(?,?,?,?,'active','student',?,?)")
          .bind(id, formatUsername(body.username), username, hash, finishedAt, finishedAt).run();
      }
    } catch (error) {
      await usernameConflict(db, username);
      throw error;
    }
    const user = await db.prepare('SELECT * FROM users WHERE id=?').bind(id).first();
    return signIn(user, env, finishedAt, null, { expectedPasswordHash: hash, responseStatus: 201 });
  }
  const user = await db.prepare('SELECT * FROM users WHERE username=?').bind(username).first();
  // Unknown names still perform the approved remote derivation. Neither email
  // nor Telegram handles are searched or linked to a nickname.
  const matches = await verifyPassword(password, user?.password_hash, env, fetchImpl);
  if (!user || !matches) throw new HttpError(401, 'invalid_credentials', 'Неверный никнейм или пароль.');
  if (user.status !== 'active') throw new HttpError(403, 'account_blocked');
  return signIn(user, env, clock(), null, { expectedPasswordHash: user.password_hash });
}

export async function accountCredentials(request, env, { user, body, now, clock = () => now, fetchImpl }) {
  if (!user) throw new HttpError(401, 'authentication_required');
  const expectedUser = request.headers.get('x-account-id');
  if (expectedUser !== null && expectedUser !== user.id) throw new HttpError(409, 'account_changed', 'Аккаунт изменился в другой вкладке. Обновите страницу.');
  requirePasswordAuth(env);
  const username = normalizedUsername(body.username), password = validatePassword(body.password);
  await authLimit(request, env, 'account-credentials', user.id, now, 5);
  if (user.password_hash) {
    if (typeof body.currentPassword !== 'string' || !body.currentPassword) throw new HttpError(400, 'current_password_required');
    if (body.currentPassword.length > 128
      || !await verifyPassword(body.currentPassword, user.password_hash, env, fetchImpl)) {
      throw new HttpError(401, 'invalid_credentials', 'Текущий пароль неверен.');
    }
  }
  const db = env.ACCOUNTS_DB;
  await usernameConflict(db, username, user.id);
  const hash = await passwordHash(password, env, fetchImpl), finishedAt = clock();
  let result;
  try {
    result = await db.batch([
      // The active session and old credential must still match after remote KDF.
      // Logout, blocking, a competing credential update or session expiry wins.
      db.prepare("UPDATE users SET username=?,password_hash=? WHERE id=? AND status='active' AND password_hash IS ? AND username IS ? AND EXISTS(SELECT 1 FROM sessions WHERE token_hash=? AND user_id=users.id AND expires_at>?)")
        .bind(username, hash, user.id, user.password_hash, user.username || null, user.token_hash, finishedAt),
      ...['sessions', 'google_logins', 'email_registrations', 'email_codes'].map(table => db.prepare(`DELETE FROM ${table} WHERE user_id=? AND EXISTS(SELECT 1 FROM users WHERE id=? AND username=? AND password_hash=?)`)
        .bind(user.id, user.id, username, hash)),
      db.prepare("INSERT INTO audit_log(actor_id,action,target_id,created_at) SELECT ?,'account_credentials_updated',?,? WHERE EXISTS(SELECT 1 FROM users WHERE id=? AND username=? AND password_hash=?)")
        .bind(user.id, user.id, finishedAt, user.id, username, hash),
    ]);
  } catch (error) {
    await usernameConflict(db, username, user.id);
    throw error;
  }
  if (!result[0].meta.changes) throw new HttpError(401, 'credentials_changed', 'Сессия или данные входа изменились. Войдите ещё раз.');
  const updated = await db.prepare('SELECT * FROM users WHERE id=?').bind(user.id).first();
  return signIn(updated, env, finishedAt, null, { expectedPasswordHash: hash });
}
