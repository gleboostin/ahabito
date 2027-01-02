import { HttpError, json, cookie, setCookie, appendCookies } from './http.js';
import { randomToken, sha256, equal } from './crypto.js';

export const SESSION_COOKIE = '__Host-ahabito_session';
export const CSRF_COOKIE = '__Host-ahabito_csrf';
// `__Host-` cookies need HTTPS. Local testing from a phone over plain http on
// the LAN may opt out with DEV_INSECURE_COOKIES=1; production never does.
export const insecureCookies = env => env?.DEV_INSECURE_COOKIES === '1' && env.NODE_ENV !== 'production' && !env.RAILWAY_ENVIRONMENT;
export const sessionCookie = env => insecureCookies(env) ? 'ahabito_session' : SESSION_COOKIE;
export const csrfCookie = env => insecureCookies(env) ? 'ahabito_csrf' : CSRF_COOKIE;
const authCookie = (env, name, value, maxAge, sameSite = 'Lax') => setCookie(name, value, maxAge, sameSite, { secure: !insecureCookies(env) });
// Session replies carry the teacher approval state. Databases migrated before
// classrooms existed simply report no teacher state.
async function withTeacherState(db, row) {
  if (!row) return row;
  try {
    const state = await db.prepare(`SELECT (SELECT status FROM teacher_access_requests WHERE user_id=?) AS teacher_request,
      EXISTS(SELECT 1 FROM classroom_teachers WHERE user_id=?) AS classroom_teacher`).bind(row.id, row.id).first();
    return { ...row, ...state };
  } catch { return row; }
}
const teacherStatus = row => row.classroom_teacher ? 'approved' : row.teacher_request || null;
export const GOOGLE_PENDING_COOKIE = '__Host-ahabito_google_pending';
const REGISTRATION_COOKIE = '__Host-ahabito_registration';
const SESSION_SECONDS = 30 * 24 * 60 * 60;
export const dto = row => row ? ({ id: row.id, displayName: row.display_name, email: row.email || null,
  telegramUsername: row.telegram_username || null, username: row.username || null,
  hasPassword: !!row.password_hash, role: row.role, status: row.status, accountType: row.registration_type || 'student',
  teacherStatus: teacherStatus(row) }) : null;
export const passwordAuthEnabled = env => env.PASSWORD_AUTH_ENABLED === 'true';
export function requirePasswordAuth(env) {
  if (!passwordAuthEnabled(env)) throw new HttpError(503,'passwords_unavailable','Вход по паролю пока недоступен. Продолжите без аккаунта или попробуйте позже.');
}
/** Whether the AI tutor can answer: it needs a configured model provider. */
export const tutorConfigured = env => env.TUTOR_ENABLED === 'true' && typeof env.AI?.run === 'function';
export const providers = env => ({
  username: passwordAuthEnabled(env),
  telegram: false, emailLogin: false, email: false, google: false,
  tutor: tutorConfigured(env),
});
export function appOrigin(request, env) {
  try { return new URL(env.APP_ORIGIN || request.url).origin; } catch { throw new HttpError(503, 'configuration_error'); }
}
export async function getSession(request, env, now) {
  const token = cookie(request, sessionCookie(env));
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const hash = await sha256(token);
  const row = await withTeacherState(env.ACCOUNTS_DB, await env.ACCOUNTS_DB.prepare('SELECT u.*, s.csrf_hash, s.token_hash FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>? AND u.status=?').bind(hash, now, 'active').first());
  if (!row) return null;
  if (now - row.last_seen_at > 5 * 60 * 1000) await env.ACCOUNTS_DB.prepare('UPDATE users SET last_seen_at=? WHERE id=?').bind(now, row.id).run();
  return row;
}
/** The account's saved learning state, sent with sign-in and session replies
 * so the client does not need a second round trip before it can render. */
export async function progressFor(env, userId) {
  const row = await env.ACCOUNTS_DB.prepare('SELECT state_json,revision FROM progress WHERE user_id=?').bind(userId).first();
  return { userId, state: row ? JSON.parse(row.state_json) : null, revision: row?.revision || 0 };
}
export async function sessionInfo(request, env, now) {
  const user = await getSession(request, env, now);
  let csrfToken = cookie(request, csrfCookie(env));
  if (!/^[A-Za-z0-9_-]{43}$/.test(csrfToken) || (user && !equal(await sha256(csrfToken), user.csrf_hash))) {
    csrfToken = randomToken();
    if (user) await env.ACCOUNTS_DB.prepare('UPDATE sessions SET csrf_hash=? WHERE token_hash=?').bind(await sha256(csrfToken), user.token_hash).run();
  }
  return appendCookies(json({ user: dto(user), csrfToken, providers: providers(env), googlePending: null, ...(user ? { progress: await progressFor(env, user.id) } : {}) }), [authCookie(env, csrfCookie(env), csrfToken, SESSION_SECONDS, 'Strict')]);
}
export async function googlePending(request, env, now) {
  const token = cookie(request, GOOGLE_PENDING_COOKIE);
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  return env.ACCOUNTS_DB.prepare("SELECT u.*,g.token_hash AS pending_hash FROM google_logins g JOIN users u ON u.id=g.user_id WHERE g.token_hash=? AND g.expires_at>? AND g.attempts<5 AND u.status='active'").bind(await sha256(token),now).first();
}
export async function checkMutation(request, env, user, {allowMissingOrigin = false} = {}) {
  const origin = request.headers.get('origin');
  const allowed = origin === appOrigin(request, env)
    || (env.TRUST_REQUEST_ORIGIN === 'true' && origin === new URL(request.url).origin)
    || (allowMissingOrigin && origin === null);
  const site = request.headers.get('sec-fetch-site');
  if (!allowed || site === 'cross-site' || (allowMissingOrigin && site === 'same-site')) throw new HttpError(403, 'origin_rejected');
  const header = request.headers.get('x-csrf-token') || '';
  const stored = cookie(request, csrfCookie(env));
  if (!/^[A-Za-z0-9_-]{43}$/.test(header) || !equal(header, stored) || (user && !equal(await sha256(header), user.csrf_hash))) throw new HttpError(403, 'csrf_rejected');
}
export async function signIn(user, env, now, response = null, {expectedPasswordHash, responseStatus = 200} = {}) {
  if (user.status !== 'active') throw new HttpError(403, user.status === 'blocked' ? 'account_blocked' : 'email_unverified');
  const token = randomToken(), csrfToken = randomToken();
  const tokenHash=await sha256(token);
  const result=await env.ACCOUNTS_DB.batch([
    // Credential verification can await another service. Recheck the exact
    // authenticated credential inside the insert so reset/block wins the race.
    env.ACCOUNTS_DB.prepare("INSERT INTO sessions(token_hash,user_id,csrf_hash,created_at,expires_at) SELECT ?,id,?,?,? FROM users WHERE id=? AND status='active' AND (?=0 OR (password_hash IS ? AND (username IS NOT NULL OR email_verified_at IS NOT NULL)))").bind(tokenHash,await sha256(csrfToken),now,now+SESSION_SECONDS*1000,user.id,expectedPasswordHash===undefined?0:1,expectedPasswordHash??null),
    env.ACCOUNTS_DB.prepare('UPDATE users SET last_seen_at=? WHERE id=? AND EXISTS(SELECT 1 FROM sessions WHERE token_hash=?)').bind(now,user.id,tokenHash),
    env.ACCOUNTS_DB.prepare('DELETE FROM sessions WHERE user_id=? AND expires_at<=?').bind(user.id, now),
  ]);
  if(!result[0].meta.changes) {
    const current=await env.ACCOUNTS_DB.prepare('SELECT status FROM users WHERE id=?').bind(user.id).first();
    if(current?.status==='blocked')throw new HttpError(403,'account_blocked');
    throw new HttpError(401,'credentials_changed','Данные входа изменились. Войдите ещё раз.');
  }
  user=await withTeacherState(env.ACCOUNTS_DB, await env.ACCOUNTS_DB.prepare('SELECT * FROM users WHERE id=?').bind(user.id).first());
  return appendCookies(response || json({ user: dto(user), csrfToken, progress: await progressFor(env, user.id) }, responseStatus), [authCookie(env, sessionCookie(env), token, SESSION_SECONDS), authCookie(env, csrfCookie(env), csrfToken, SESSION_SECONDS, 'Strict')]);
}
export async function rateLimit(env, key, limit, windowMs, now) {
  const hash = await sha256(key);
  const bucket = `${hash}:${Math.floor(now / windowMs)}`;
  const row = await env.ACCOUNTS_DB.prepare('INSERT INTO rate_limits(key,count,expires_at) VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET count=count+1 RETURNING count').bind(bucket, now + windowMs * 2).first();
  if (row.count > limit) throw new HttpError(429, 'rate_limited');
  // A bounded fraction of traffic removes expired buckets; no user identifiers are stored.
  if (crypto.getRandomValues(new Uint8Array(1))[0] === 0) await env.ACCOUNTS_DB.prepare('DELETE FROM rate_limits WHERE expires_at<?').bind(now).run();
}
export function clientIp(request) { return request.headers.get('cf-connecting-ip') || 'local'; }
/** Loopback: the local dev server and end-to-end tests, never a Railway client. */
export const loopbackClient = request => ['local', '127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(clientIp(request));
/** Daily cap per address for actions a spammer repeats: new accounts, name probes, class joins. */
export async function dailyAddressLimit(request, env, action, limit, now) {
  if (loopbackClient(request) && env.NODE_ENV !== 'production' && !env.RAILWAY_ENVIRONMENT && !env.RAILWAY_ENVIRONMENT_NAME) return;
  await rateLimit(env, `${action}:day:ip:${clientIp(request)}`, limit, 86_400_000, now);
}
const LOGIN_FAILURE_WINDOW = 15 * 60 * 1000, FREE_LOGIN_FAILURES = 4, MAX_LOGIN_DELAY = 15 * 60 * 1000;
/** Wait required after `count` failures from one address for one account. */
export const loginDelayMs = count => count <= FREE_LOGIN_FAILURES ? 0 : Math.min(MAX_LOGIN_DELAY, 1000 * 2 ** (count - FREE_LOGIN_FAILURES));
/** Progressive delay keyed by (account, address). The owner signing in from
 * another address is never slowed by someone else's wrong guesses. */
export async function loginThrottle(request, env, accountKey, now) {
  const db = env.ACCOUNTS_DB, key = await sha256(`login:${accountKey}:${clientIp(request)}`);
  let row;
  try { row = await db.prepare('SELECT count,last_failed_at FROM login_failures WHERE key=? AND expires_at>?').bind(key, now).first(); }
  catch (error) {
    // A database not yet migrated to 0030 keeps the shared address and account limits.
    if (/no such table/i.test(String(error?.message))) return { failed: async () => {}, succeeded: async () => {} };
    throw error;
  }
  const wait = row ? row.last_failed_at + loginDelayMs(row.count) - now : 0;
  if (wait > 0) throw Object.assign(new HttpError(429, 'rate_limited', 'Слишком много попыток. Подожди немного и попробуй снова.'), { retryAfter: Math.ceil(wait / 1000) });
  if (crypto.getRandomValues(new Uint8Array(1))[0] === 0) await db.prepare('DELETE FROM login_failures WHERE expires_at<?').bind(now).run();
  return {
    failed: () => db.prepare(`INSERT INTO login_failures(key,count,last_failed_at,expires_at) VALUES(?,1,?,?)
      ON CONFLICT(key) DO UPDATE SET count=CASE WHEN login_failures.expires_at>excluded.last_failed_at THEN login_failures.count+1 ELSE 1 END,
      last_failed_at=excluded.last_failed_at,expires_at=excluded.expires_at`).bind(key, now, now + LOGIN_FAILURE_WINDOW).run(),
    succeeded: () => db.prepare('DELETE FROM login_failures WHERE key=?').bind(key).run(),
  };
}
export async function authLimit(request, env, action, accountKey, now, limit = 12) {
  await rateLimit(env, `${action}:ip:${clientIp(request)}`, limit * 3, 15 * 60 * 1000, now);
  if (accountKey) await rateLimit(env, `${action}:account:${accountKey}`, limit, 15 * 60 * 1000, now);
}
export function normalizedEmail(value) {
  if (typeof value !== 'string') throw new HttpError(400, 'invalid_email');
  const email = value.trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'invalid_email');
  return email;
}
export function validatePassword(value) {
  if (typeof value !== 'string' || value.length < 12 || value.length > 128) throw new HttpError(400, 'invalid_password', 'Пароль должен содержать от 12 до 128 символов.');
  return value;
}
// Verification must accept an existing credential independently of today's
// public password-creation policy (including operator-provisioned accounts).
export function validateExistingPassword(value) {
  if (typeof value !== 'string' || value.length < 1 || value.length > 128) throw new HttpError(400, 'invalid_password', 'Введите пароль длиной до 128 символов.');
  return value;
}
export async function logout(request, env, {user: session}) {
  if (session) await env.ACCOUNTS_DB.prepare('DELETE FROM sessions WHERE token_hash=?').bind(session.token_hash).run();
  const pending=cookie(request,GOOGLE_PENDING_COOKIE),registration=cookie(request,REGISTRATION_COOKIE),oauth=cookie(request,'__Host-ahabito_oauth');
  if(pending)await env.ACCOUNTS_DB.prepare('DELETE FROM google_logins WHERE token_hash=?').bind(await sha256(pending)).run();
  if(registration)await env.ACCOUNTS_DB.prepare('DELETE FROM email_registrations WHERE token_hash=?').bind(await sha256(registration)).run();
  if(oauth)await env.ACCOUNTS_DB.prepare('DELETE FROM oauth_states WHERE binding_hash=?').bind(await sha256(oauth)).run();
  return appendCookies(json({ok: true, clearLocalData: true}), [authCookie(env, sessionCookie(env), '', 0), authCookie(env, csrfCookie(env), '', 0, 'Strict'),setCookie(GOOGLE_PENDING_COOKIE,'',0),setCookie(REGISTRATION_COOKIE,'',0),setCookie('__Host-ahabito_oauth','',0)]);
}
export async function identityUser(env, provider, subject, profile, now) {
  let user = await env.ACCOUNTS_DB.prepare('SELECT u.* FROM users u JOIN identities i ON i.user_id=u.id WHERE i.provider=? AND i.subject=?').bind(provider, subject).first();
  if (user) {
    if (user.status !== 'active') throw new HttpError(403, 'account_blocked');
    return user;
  }
  // Matching email addresses never implicitly join provider identities to existing accounts.
  if (profile.email && await env.ACCOUNTS_DB.prepare('SELECT id FROM users WHERE email=?').bind(profile.email).first()) throw new HttpError(409, 'account_exists');
  const id = randomToken(18);
  try {
    await env.ACCOUNTS_DB.batch([
      env.ACCOUNTS_DB.prepare('INSERT INTO users(id,display_name,email,email_verified_at,telegram_username,role,status,created_at,last_seen_at) VALUES(?,?,?,?,?,?,?,?,?)').bind(id, profile.name.slice(0,100), profile.email || null, profile.email ? now : null, profile.telegramUsername || null, 'student', 'active', now, now),
      env.ACCOUNTS_DB.prepare('INSERT INTO identities(provider,subject,user_id) VALUES(?,?,?)').bind(provider, subject, id),
    ]);
  } catch (error) {
    user = await env.ACCOUNTS_DB.prepare('SELECT u.* FROM users u JOIN identities i ON i.user_id=u.id WHERE i.provider=? AND i.subject=?').bind(provider, subject).first();
    if (user?.status === 'active') return user;
    if (user) throw new HttpError(403, 'account_blocked');
    if (profile.email && await env.ACCOUNTS_DB.prepare('SELECT id FROM users WHERE email=?').bind(profile.email).first()) throw new HttpError(409, 'account_exists');
    throw error;
  }
  return env.ACCOUNTS_DB.prepare('SELECT * FROM users WHERE id=?').bind(id).first();
}
