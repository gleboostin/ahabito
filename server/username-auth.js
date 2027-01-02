import { HttpError, json } from './http.js';
import { normalizeUsername, formatUsername } from '../dist/username.js';
import { randomToken, passwordHash, verifyPassword } from './crypto.js';
import { authLimit, rateLimit, clientIp, dailyAddressLimit, loginThrottle, requirePasswordAuth, signIn, validatePassword } from './auth.js';
import { initialLearnerState, mergeGuestProgress } from '../dist/account-fields.js';
import { MESSAGES, loginErrors, usernameErrors, newPasswordErrors, studentProfileErrors, teacherProfileErrors, firstErrorField,
  cleanDisplayName, cleanSchool } from '../dist/auth-validation.js';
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

const fieldCode = field => field === 'username' ? 'invalid_username' : field === 'password' ? 'invalid_password'
  : field === 'accountType' ? 'invalid_account_type' : ['displayName', 'school'].includes(field) ? 'invalid_teacher_profile' : 'invalid_profile';
function rejectFields(errors, accountType) {
  const field = firstErrorField(accountType, errors);
  if (field) throw Object.assign(new HttpError(400, fieldCode(field), errors[field]), { details: errors });
}

/** Lightweight availability check for the first registration step. */
export async function usernameAvailable(request, env, { url, now }) {
  requirePasswordAuth(env);
  await rateLimit(env, `username-available:ip:${clientIp(request)}`, 60, 60 * 1000, now);
  await dailyAddressLimit(request, env, 'username-available', 600, now);
  const raw = url.searchParams.get('username') ?? '';
  const errors = usernameErrors(raw);
  if (errors.username) return json({ available: false, error: 'invalid_username', message: errors.username });
  const taken = await env.ACCOUNTS_DB.prepare('SELECT 1 AS taken FROM users WHERE username=?').bind(normalizeUsername(raw)).first();
  return json(taken ? { available: false, error: 'username_taken', message: MESSAGES.usernameTaken } : { available: true });
}

export async function usernameAuth(request, env, { url, body, user: session, now, clock = () => now, fetchImpl }) {
  requirePasswordAuth(env);
  const action = url.pathname.endsWith('/register') ? 'register' : 'login';
  return action === 'register'
    ? register(request, env, { body, session, now, clock, fetchImpl })
    : login(request, env, { body, now, clock, fetchImpl });
}

async function register(request, env, { body, session, now, clock, fetchImpl }) {
  // One browser session belongs to one account: sign out before creating another.
  if (session) throw new HttpError(409, 'already_signed_in', 'Ты уже вошёл в аккаунт. Выйди, чтобы создать новый.');
  const accountType = body.accountType ?? 'student';
  if (!['student', 'teacher'].includes(accountType)) throw new HttpError(400, 'invalid_account_type', MESSAGES.accountType);
  const teacher = accountType === 'teacher';
  // Older clients may create a bare account; any profile field sent must be complete.
  const withProfile = !teacher && ['grade', 'birthDate', 'goal', 'source'].some(key => body[key] !== undefined);
  const errors = { ...usernameErrors(body.username), ...newPasswordErrors(body.password),
    ...(withProfile ? studentProfileErrors(body, new Date(now)) : {}),
    ...(teacher && (body.displayName !== undefined || body.school !== undefined)
      ? teacherProfileErrors({ displayName: body.displayName ?? formatUsername(body.username) ?? '', school: body.school }) : {}) };
  rejectFields(errors, accountType);
  const username = normalizeUsername(body.username), password = body.password;
  // Guest progress moves into the new account in the same request.
  const guest = !teacher && body.importGuest != null ? body.importGuest : null;
  if (guest !== null && (typeof guest !== 'object' || Array.isArray(guest))) throw new HttpError(400, 'invalid_progress', 'Не удалось перенести занятия. Обнови страницу и попробуй снова.');
  await authLimit(request, env, 'username-register', username, now, 5);
  // Many accounts from one address is how blocked users come back.
  await dailyAddressLimit(request, env, 'username-register', 20, now);
  const db = env.ACCOUNTS_DB;
  await usernameConflict(db, username);
  const displayName = teacher && body.displayName !== undefined ? cleanDisplayName(body.displayName) : formatUsername(body.username);
  let state = null;
  if (withProfile) {
    state = cleanLearningState(initialLearnerState(freshState, { name: formatUsername(body.username), grade: body.grade, birthDate: body.birthDate, goal: body.goal }));
  }
  if (guest) {
    try { state = cleanLearningState(state ? mergeGuestProgress(guest, state) : guest); }
    catch { throw new HttpError(400, 'invalid_progress', 'Не удалось перенести занятия. Обнови страницу и попробуй снова.'); }
  }
  const hash = await passwordHash(password, env, fetchImpl), finishedAt = clock(), id = randomToken(18);
  try {
    const statements = [
      db.prepare("INSERT INTO users(id,display_name,username,password_hash,status,role,created_at,last_seen_at,grade,birth_date,referral_source,registration_type) VALUES(?,?,?,?,'active','student',?,?,?,?,?,?)")
        .bind(id, displayName, username, hash, finishedAt, finishedAt, withProfile ? Number(body.grade) : null, withProfile ? body.birthDate : null, withProfile ? body.source : null, accountType),
    ];
    if (teacher) statements.push(db.prepare("INSERT INTO teacher_access_requests(user_id,status,requested_at,school) VALUES (?,'pending',?,?)")
      .bind(id, finishedAt, cleanSchool(body.school) || null));
    if (state) statements.push(
      db.prepare('INSERT INTO progress(user_id,state_json,revision,updated_at) VALUES(?,?,1,?)').bind(id, JSON.stringify(state), finishedAt),
      summaryStatement(db, { userId: id, revision: 1, state, now: finishedAt }));
    await db.batch(statements);
  } catch (error) {
    await usernameConflict(db, username);
    throw error;
  }
  const user = await db.prepare('SELECT * FROM users WHERE id=?').bind(id).first();
  return signIn(user, env, finishedAt, null, { expectedPasswordHash: hash, responseStatus: 201 });
}

async function login(request, env, { body, now, clock, fetchImpl }) {
  const errors = loginErrors(body);
  rejectFields(errors, 'student');
  const username = normalizeUsername(body.username);
  // A shared address limit slows spraying across many accounts; the
  // (account, address) delay stops guessing without locking the owner out.
  await rateLimit(env, `username-login:ip:${clientIp(request)}`, 60, 15 * 60 * 1000, now);
  await rateLimit(env, `username-login:account:${username}`, 100, 15 * 60 * 1000, now);
  const throttle = await loginThrottle(request, env, username, now);
  const db = env.ACCOUNTS_DB;
  const user = await db.prepare('SELECT * FROM users WHERE username=?').bind(username).first();
  // Unknown names still perform the approved remote derivation. Neither email
  // nor Telegram handles are searched or linked to a nickname.
  const matches = await verifyPassword(body.password, user?.password_hash, env, fetchImpl);
  if (!user || !matches) { await throttle.failed(); throw new HttpError(401, 'invalid_credentials', 'Неверный никнейм или пароль.'); }
  if (user.status !== 'active') throw new HttpError(403, 'account_blocked');
  await throttle.succeeded();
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
