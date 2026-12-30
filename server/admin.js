import { lessons } from '../dist/content.js';
import { learnerGuide } from '../dist/learner-guides.js';
import { freshState } from '../dist/model.js';
import { json, HttpError } from './http.js';
import { normalizedUsername } from './username-auth.js';
import { authLimit, requirePasswordAuth, validatePassword } from './auth.js';
import { SUMMARY_VERSION, displayProgressSummary, rebuildProgressSummary, summaryStatement } from './progress-summary.js';
import { passwordHash } from './crypto.js';
import { normalizeUsername } from '../dist/username.js';
import { drainChatAttachmentCleanup } from './chat-files.js';

const lessonById = new Map(lessons.map(lesson => [lesson.id, lesson]));
const PAGE_SIZE = 50;
const userColumns = 'u.id, u.username, u.display_name, u.email, u.telegram_username, u.role, u.status, u.created_at, u.last_seen_at, u.profile_version, u.birth_date, u.referral_source';
const fail = (status, code, message) => { throw new HttpError(status, code, message); };

const grades = [7, 8, 9, 10, 11];
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
// CASE keeps malformed legacy JSON from throwing while filtering the directory.
const gradeSql = "CASE WHEN json_valid(p.state_json) THEN CASE WHEN json_type(p.state_json, '$.grade') = 'integer' AND json_extract(p.state_json, '$.grade') BETWEEN 7 AND 11 THEN json_extract(p.state_json, '$.grade') END END";

function parseState(raw) {
  try { const value = JSON.parse(raw); return object(value) ? value : null; } catch { return null; }
}
function userDto(row) {
  return {
    id: row.id,
    username: row.username,
    name: row.display_name,
    displayName: row.display_name,
    email: row.email,
    telegramUsername: row.telegram_username,
    role: row.role,
    status: row.status,
    createdAt: row.created_at,
    lastSeenAt: row.last_seen_at,
    profileVersion: row.profile_version,
    birthDate: row.birth_date ?? null,
    referralSource: row.referral_source ?? null,
  };
}

function lessonDto(lesson) {
  return { id: lesson.id, title: lesson.title, subject: lesson.subject, grade: lesson.grade };
}

function defaultGuide(lesson) {
  return learnerGuide(lesson) || {
    heading: lesson.theory?.heading || lesson.title,
    paragraphs: [lesson.theory?.body || lesson.description || lesson.title],
    sections: (lesson.theory?.sections || []).map(section => ({ heading: section.heading || lesson.title, body: section.body || '' })),
  };
}

function textField(value, maximum, label) {
  if (typeof value !== 'string' || !value.trim() || value.length > maximum || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)) {
    fail(400, 'invalid_guide', `${label}: укажите текст допустимой длины.`);
  }
  return value.trim();
}

// Only explanation text is editable. Examples, formulae, and source metadata are
// copied from the curriculum, never accepted from an administrator's payload.
export function validateGuide(input, lesson) {
  if (!input || Array.isArray(input) || typeof input !== 'object') fail(400, 'invalid_guide', 'Неверный формат объяснения.');
  const source = defaultGuide(lesson);
  const heading = textField(input.heading, 240, 'Заголовок');
  if (!Array.isArray(input.paragraphs) || input.paragraphs.length < 1 || input.paragraphs.length > 20) {
    fail(400, 'invalid_guide', 'Добавьте от 1 до 20 абзацев.');
  }
  const paragraphs = input.paragraphs.map(value => textField(value, 5000, 'Абзац'));
  if (paragraphs.join('\n').length > 30000) fail(400, 'invalid_guide', 'Введение слишком длинное.');
  const sectionCount = (lesson.theory?.sections || []).length;
  if (!Array.isArray(input.sections) || input.sections.length !== sectionCount || sectionCount > 40) {
    fail(400, 'invalid_guide', 'Сохраните количество и порядок разделов урока.');
  }
  const sections = input.sections.map((section, index) => {
    if (!section || Array.isArray(section) || typeof section !== 'object') fail(400, 'invalid_guide', 'Неверный формат раздела.');
    return {
      ...(source.sections?.[index] || {}),
      heading: textField(section.heading, 240, 'Заголовок раздела'),
      body: textField(section.body, 12000, 'Объяснение раздела'),
    };
  });
  const guide = { ...source, heading, paragraphs, sections };
  if (new TextEncoder().encode(JSON.stringify(guide)).length > 180000) fail(400, 'invalid_guide', 'Объяснение слишком длинное.');
  return guide;
}

function decodeCursor(value, numericId = false) {
  if (!value) return null;
  try {
    if (value.length > 500) throw new Error();
    const cursor = JSON.parse(atob(value.replace(/-/g, '+').replace(/_/g, '/')));
    if (!Array.isArray(cursor) || cursor.length !== 2 || !Number.isSafeInteger(cursor[0]) || (numericId ? !Number.isSafeInteger(cursor[1]) || cursor[1] < 1 : typeof cursor[1] !== 'string' || cursor[1].length > 150)) throw new Error();
    return cursor;
  } catch { fail(400, 'invalid_cursor', 'Некорректная страница списка.'); }
}

function encodeCursor(row) {
  return btoa(JSON.stringify([row.created_at, row.id])).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function pathId(value) {
  try { return decodeURIComponent(value); }
  catch { fail(400, 'invalid_path', 'Некорректный адрес.'); }
}

async function overview(db) {
  const counts = await db.prepare(`SELECT COUNT(*) AS totalUsers,
    SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) AS activeUsers,
    SUM(CASE WHEN status = 'blocked' THEN 1 ELSE 0 END) AS blockedUsers,
    SUM(CASE WHEN role = 'admin' THEN 1 ELSE 0 END) AS adminUsers FROM users`).first();
  const progress = await db.prepare(`SELECT COALESCE(SUM(s.completed_count),0) AS completed,
    SUM(CASE WHEN s.user_id IS NULL THEN 1 ELSE 0 END) AS pending
    FROM progress p LEFT JOIN progress_summaries s ON s.user_id=p.user_id
      AND s.progress_revision=p.revision AND s.validator_version=?`).bind(SUMMARY_VERSION).first();
  const guides = await db.prepare('SELECT COUNT(*) AS count FROM lesson_guides').first();
  return json({
    totalUsers: counts.totalUsers || 0,
    activeUsers: counts.activeUsers || 0,
    blockedUsers: counts.blockedUsers || 0,
    adminUsers: counts.adminUsers || 0,
    completedLessons: progress.completed,
    progressSummariesPending: progress.pending || 0,
    totalLessons: lessons.length,
    publishedGuides: guides.count,
  });
}

async function listUsers(db, url) {
  const query = (url.searchParams.get('q') || '').trim();
  if (query.length > 150) fail(400, 'invalid_query', 'Поисковый запрос слишком длинный.');
  const cursor = decodeCursor(url.searchParams.get('cursor'));
  const pattern = `%${query.replace(/[\\%_]/g, value => `\\${value}`)}%`;
  const canonicalPattern = `%${(normalizeUsername(query) || query.normalize('NFKC').toLowerCase()).replace(/[\\%_]/g, value => `\\${value}`)}%`;
  const filters = [], args = [];
  if (query) {
    filters.push("(u.username LIKE ? ESCAPE '\\' OR u.display_name LIKE ? ESCAPE '\\' OR u.email LIKE ? ESCAPE '\\' OR u.telegram_username LIKE ? ESCAPE '\\')");
    args.push(canonicalPattern, pattern, pattern, pattern);
  }
  for (const [field, allowed] of [['status', ['active', 'blocked', 'pending']], ['role', ['student', 'admin']]]) {
    const value = url.searchParams.get(field);
    if (!value) continue;
    if (!allowed.includes(value)) fail(400, 'invalid_filter', 'Некорректный фильтр пользователей.');
    filters.push(`u.${field} = ?`); args.push(value);
  }
  const grade = url.searchParams.get('grade');
  if (grade) {
    if (grade === 'none') filters.push(`(${gradeSql}) IS NULL`);
    else {
      if (!/^(7|8|9|10|11)$/.test(grade)) fail(400, 'invalid_filter', 'Укажите класс от 7 до 11.');
      filters.push(`(${gradeSql}) = ?`); args.push(Number(grade));
    }
  }
  const where = filters.join(' AND ') || '1 = 1';
  const pageWhere = cursor ? `${where} AND (u.created_at < ? OR (u.created_at = ? AND u.id < ?))` : where;
  const pageArgs = cursor ? [...args, cursor[0], cursor[0], cursor[1]] : args;
  const [rows, count] = await db.batch([
    db.prepare(`SELECT ${userColumns}, CASE WHEN s.user_id IS NULL THEN p.state_json END AS state_json, s.summary_json FROM users u
      LEFT JOIN progress p ON p.user_id = u.id
      LEFT JOIN progress_summaries s ON s.user_id=p.user_id AND s.progress_revision=p.revision AND s.validator_version=${SUMMARY_VERSION}
      WHERE ${pageWhere}
      ORDER BY u.created_at DESC, u.id DESC LIMIT ?`).bind(...pageArgs, PAGE_SIZE + 1),
    db.prepare(`SELECT COUNT(*) AS count FROM users u LEFT JOIN progress p ON p.user_id = u.id WHERE ${where}`).bind(...args),
  ]);
  const page = rows.results.slice(0, PAGE_SIZE);
  return json({
    users: page.map(row => {
      const progress = displayProgressSummary(row.state_json, row.summary_json);
      return { ...userDto(row), grade: progress.grade, completedCount: progress.completedCount, summaryPending: progress.summaryPending };
    }),
    nextCursor: rows.results.length > PAGE_SIZE ? encodeCursor(page.at(-1)) : null,
    total: count.results[0].count,
  });
}

function capabilities(row, actorId) {
  const allowed = row.role === 'student' && row.id !== actorId;
  return { canEdit: allowed, canChangeStatus: allowed, canRevokeSessions: allowed, canResetPassword: allowed && !!row.username, canDelete: allowed };
}

async function targetUser(db, id, now, includeState = false) {
  const row = await db.prepare(`SELECT ${userColumns}, ${includeState ? 'p.state_json' : 'CASE WHEN s.user_id IS NULL THEN p.state_json END AS state_json'}, s.summary_json, p.revision AS progress_revision, p.updated_at AS progress_updated_at,
    (SELECT COUNT(*) FROM sessions s WHERE s.user_id = u.id AND s.expires_at > ?) AS active_sessions
    FROM users u LEFT JOIN progress p ON p.user_id = u.id
    LEFT JOIN progress_summaries s ON s.user_id=p.user_id AND s.progress_revision=p.revision AND s.validator_version=${SUMMARY_VERSION}
    WHERE u.id = ?`).bind(now, id).first();
  if (!row) fail(404, 'user_not_found', 'Пользователь не найден.');
  return row;
}

async function getUser(db, id, ctx) {
  const row = await targetUser(db, id, ctx.now, true);
  return {
    user: userDto(row),
    progress: { ...displayProgressSummary(row.state_json, row.summary_json, true), revision: row.progress_revision || 0, updatedAt: row.progress_updated_at || null },
    sessions: { activeCount: row.active_sessions },
    capabilities: capabilities(row, ctx.user.id),
  };
}

function requireEditable(target, ctx) {
  if (!capabilities(target, ctx.user.id).canEdit) fail(403, 'admin_protected', 'Аккаунт администратора защищён от этих изменений.');
}

// API sessions are checked again inside mutations, after any preceding reads.
// Direct unit callers have no token; the production API always supplies one.
function actorGuard(ctx) {
  return {
    sql: `EXISTS (SELECT 1 FROM users actor WHERE actor.id = ? AND actor.role = 'admin' AND actor.status = 'active'
      AND (? IS NULL OR EXISTS (SELECT 1 FROM sessions s WHERE s.token_hash = ? AND s.user_id = actor.id AND s.expires_at > ?)))`,
    args: [ctx.user.id, ctx.user.token_hash || null, ctx.user.token_hash || null, ctx.clock ? ctx.clock() : ctx.now],
  };
}

async function assertAdmin(db, ctx) {
  const guard = actorGuard(ctx);
  const allowed = await db.prepare(`SELECT 1 AS allowed WHERE ${guard.sql}`).bind(...guard.args).first();
  if (!allowed) fail(403, 'admin_required', 'Требуются действующие права администратора.');
}

async function mutationConflict(db, ctx, id, expectedProgress) {
  await assertAdmin(db, ctx);
  const target = await targetUser(db, id, ctx.now);
  requireEditable(target, ctx);
  if (expectedProgress !== undefined && (target.progress_revision || 0) !== expectedProgress) {
    fail(409, 'revision_conflict', 'Прогресс уже изменился. Обновите карточку пользователя.');
  }
  fail(409, 'user_changed', 'Пользователь изменился. Обновите карточку.');
}

async function setUserStatus(db, ctx, id) {
  if (!object(ctx.body) || !['active', 'blocked'].includes(ctx.body.status) || Object.keys(ctx.body).some(key => key !== 'status')) {
    fail(400, 'invalid_status', 'Допустимые статусы: active и blocked.');
  }
  const target = await targetUser(db, id, ctx.now);
  requireEditable(target, ctx);
  if (target.status === ctx.body.status) return json(await getUser(db, id, ctx));
  const status = ctx.body.status, guard = actorGuard(ctx);
  const metadata = JSON.stringify({ changes: { status: { before: target.status, after: status } } });
  const statements = [
    db.prepare(`UPDATE users SET status = ?, profile_version = profile_version + 1
      WHERE id = ? AND role = 'student' AND profile_version = ? AND ${guard.sql}`)
      .bind(status, id, target.profile_version, ...guard.args),
    db.prepare(`INSERT INTO audit_log (actor_id, action, target_id, created_at, metadata_json)
      SELECT ?, ?, ?, ?, json_set(?, '$.revokedSessions',
        CASE WHEN ? = 'blocked' THEN (SELECT COUNT(*) FROM sessions WHERE user_id = ? AND expires_at > ?) ELSE 0 END)
      WHERE changes() = 1`).bind(ctx.user.id, `user.${status}`, id, ctx.now, metadata, status, id, ctx.now),
  ];
  if (status === 'blocked') statements.push(db.prepare('DELETE FROM sessions WHERE user_id = ? AND changes() = 1').bind(id));
  const result = await db.batch(statements);
  if (!result[0].meta.changes) await mutationConflict(db, ctx, id);
  return json(await getUser(db, id, ctx));
}

function expectedVersion(value) {
  if (!Number.isSafeInteger(value) || value < 0 || value >= Number.MAX_SAFE_INTEGER) {
    fail(400, 'invalid_version', 'Укажите текущие версии профиля и прогресса.');
  }
  return value;
}

async function setUserProfile(db, ctx, id) {
  const body = ctx.body;
  const fields = ['username', 'displayName', 'grade', 'expectedProfileVersion', 'expectedProgressRevision'];
  if (!object(body) || fields.some(field => !Object.hasOwn(body, field)) || Object.keys(body).some(field => !fields.includes(field))) {
    fail(400, 'invalid_profile', 'Неверный формат профиля.');
  }
  const expectedProfile = expectedVersion(body.expectedProfileVersion), expectedProgress = expectedVersion(body.expectedProgressRevision);
  const target = await targetUser(db, id, ctx.now, true);
  requireEditable(target, ctx);
  if (target.profile_version !== expectedProfile) fail(409, 'user_changed', 'Профиль уже изменился. Обновите карточку.');
  if ((target.progress_revision || 0) !== expectedProgress) fail(409, 'revision_conflict', 'Прогресс уже изменился. Обновите карточку.');
  const username = body.username === null && target.username === null ? null : normalizedUsername(body.username);
  if (typeof body.displayName !== 'string' || !body.displayName.trim() || Array.from(body.displayName.trim()).length > 40
      || /[\u0000-\u001f\u007f]/.test(body.displayName)) fail(400, 'invalid_profile', 'Имя: от 1 до 40 символов.');
  const name = body.displayName.trim(), original = parseState(target.state_json);
  const previousGrade = grades.includes(original?.grade) ? original.grade : null;
  if (!grades.includes(body.grade) && !(body.grade === null && previousGrade === null)) fail(400, 'invalid_profile', 'Укажите класс от 7 до 11.');
  if (target.state_json !== null && !original) fail(409, 'progress_unreadable', 'Сохранённый прогресс требует проверки. Изменения не внесены.');
  if (username !== null) {
    const occupied = await db.prepare('SELECT id FROM users WHERE username = ? AND id <> ?').bind(username, id).first();
    if (occupied) fail(409, 'username_taken', 'Этот никнейм уже занят.');
  }
  // Edit only these profile fields. Preserve drafts, notes, evidence, historical
  // assessment grades and all unknown future fields exactly as stored.
  const state = original || (body.grade !== null ? freshState() : null);
  if (state) {
    if (body.grade !== null) state.grade = body.grade;
    if (object(state.learner)) {
      for (const field of ['profile', 'setup']) if (object(state.learner[field])) {
        state.learner[field].name = name;
        if (body.grade !== null) state.learner[field].grade = body.grade;
      }
    }
  }
  const changes = {};
  for (const [field, before, after] of [['username', target.username, username], ['displayName', target.display_name, name], ['grade', previousGrade, body.grade]]) {
    if (before !== after) changes[field] = { before, after };
  }
  const guard = actorGuard(ctx);
  const statements = [db.prepare(`UPDATE users SET username = ?, display_name = ?, profile_version = profile_version + 1
    WHERE id = ? AND role = 'student' AND profile_version = ?
    AND COALESCE((SELECT revision FROM progress WHERE user_id = users.id), 0) = ? AND ${guard.sql}`)
    .bind(username, name, id, expectedProfile, expectedProgress, ...guard.args)];
  if (state) statements.push(db.prepare(`INSERT INTO progress (user_id, state_json, revision, updated_at)
    SELECT ?, ?, ?, ? WHERE changes() = 1
    ON CONFLICT(user_id) DO UPDATE SET state_json = excluded.state_json, revision = excluded.revision, updated_at = excluded.updated_at`)
    .bind(id, JSON.stringify(state), expectedProgress + 1, ctx.now));
  statements.push(db.prepare(`INSERT INTO audit_log (actor_id, action, target_id, created_at, metadata_json)
    SELECT ?, 'user.profile_updated', ?, ?, ? WHERE changes() = 1`)
    .bind(ctx.user.id, id, ctx.now, JSON.stringify({ changes })));
  // A profile edit changes no transcript. Carry only the existing, revision-
  // matched server summary across the same guarded transaction.
  const cachedSummary = parseState(target.summary_json);
  if (state && (cachedSummary || !original)) statements.push(summaryStatement(db, {
    userId: id, revision: expectedProgress + 1, state, now: ctx.now, afterWrite: true,
    ...(cachedSummary ? { summary: { ...cachedSummary, grade: grades.includes(state.grade) ? state.grade : null } } : {}),
  }));
  let result;
  try { result = await db.batch(statements); }
  catch (error) {
    if (username !== null && await db.prepare('SELECT id FROM users WHERE username = ? AND id <> ?').bind(username, id).first()) {
      fail(409, 'username_taken', 'Этот никнейм уже занят.');
    }
    throw error;
  }
  if (!result[0].meta.changes) await mutationConflict(db, ctx, id, expectedProgress);
  return json(await getUser(db, id, ctx));
}

async function revokeSessions(db, ctx, id) {
  if (!object(ctx.body) || Object.keys(ctx.body).length) fail(400, 'invalid_request', 'Неверный формат запроса.');
  const target = await targetUser(db, id, ctx.now);
  requireEditable(target, ctx);
  const guard = actorGuard(ctx);
  const result = await db.batch([
    db.prepare(`UPDATE users SET profile_version = profile_version + 1 WHERE id = ? AND role = 'student' AND profile_version = ? AND ${guard.sql}`)
      .bind(id, target.profile_version, ...guard.args),
    db.prepare(`INSERT INTO audit_log (actor_id, action, target_id, created_at, metadata_json)
      SELECT ?, 'user.sessions_revoked', ?, ?, json_object('revokedSessions',
        (SELECT COUNT(*) FROM sessions WHERE user_id = ? AND expires_at > ?))
      WHERE changes() = 1 RETURNING metadata_json`).bind(ctx.user.id, id, ctx.now, id, ctx.now),
    db.prepare('DELETE FROM sessions WHERE user_id = ? AND changes() = 1').bind(id),
  ]);
  if (!result[0].meta.changes) await mutationConflict(db, ctx, id);
  return json({ ...await getUser(db, id, ctx), revokedSessions: JSON.parse(result[1].results[0].metadata_json).revokedSessions });
}

async function resetPassword(request, env, ctx, id) {
  const db = env.ACCOUNTS_DB, body = ctx.body;
  if (!object(body) || Object.keys(body).length !== 2 || !Object.hasOwn(body, 'password') || !Object.hasOwn(body, 'expectedProfileVersion')) {
    fail(400, 'invalid_request', 'Укажите новый пароль и текущую версию профиля.');
  }
  const expected = expectedVersion(body.expectedProfileVersion), password = validatePassword(body.password);
  const target = await db.prepare(`SELECT ${userColumns}, u.password_hash FROM users u WHERE u.id = ?`).bind(id).first();
  if (!target) fail(404, 'user_not_found', 'Пользователь не найден.');
  requireEditable(target, ctx);
  if (!target.username) fail(400, 'username_required', 'Сначала задайте пользователю никнейм.');
  if (target.profile_version !== expected) fail(409, 'user_changed', 'Профиль уже изменился. Обновите карточку.');
  requirePasswordAuth(env);
  await authLimit(request, env, 'admin-password-reset', ctx.user.id, ctx.now, 5);
  const hash = await passwordHash(password, env, ctx.fetchImpl);
  const finishedAt = ctx.clock ? ctx.clock() : ctx.now, completed = { ...ctx, now: finishedAt };
  const guard = actorGuard(completed);
  const credentialGuard = `EXISTS (SELECT 1 FROM users u WHERE u.id = ? AND u.password_hash = ? AND u.profile_version = ?)`;
  const credentialArgs = [id, hash, expected + 1];
  const result = await db.batch([
    // The administrator, their session and the original target credential must
    // still match after the remote KDF. A competing reset/change/block wins.
    db.prepare(`UPDATE users SET password_hash = ?, profile_version = profile_version + 1
      WHERE id = ? AND role = 'student' AND profile_version = ? AND password_hash IS ? AND status = ? AND ${guard.sql}`)
      .bind(hash, id, expected, target.password_hash, target.status, ...guard.args),
    db.prepare(`INSERT INTO audit_log (actor_id, action, target_id, created_at, metadata_json)
      SELECT ?, 'user.password_reset', ?, ?, json_object('revokedSessions',
        (SELECT COUNT(*) FROM sessions WHERE user_id = ? AND expires_at > ?))
      WHERE changes() = 1 RETURNING metadata_json`).bind(ctx.user.id, id, finishedAt, id, finishedAt),
    ...['sessions', 'email_codes', 'email_registrations', 'google_logins'].map(table =>
      db.prepare(`DELETE FROM ${table} WHERE user_id = ? AND ${credentialGuard}`).bind(id, ...credentialArgs)),
    db.prepare(`DELETE FROM telegram_challenges WHERE (user_id = ? OR telegram_id IN
      (SELECT subject FROM identities WHERE user_id = ? AND provider = 'telegram')) AND ${credentialGuard}`)
      .bind(id, id, ...credentialArgs),
  ]);
  if (!result[0].meta.changes) await mutationConflict(db, completed, id);
  return json({ ...await getUser(db, id, completed), revokedSessions: JSON.parse(result[1].results[0].metadata_json).revokedSessions });
}

async function deleteUser(db, ctx, id, chatFiles) {
  const body = ctx.body;
  if (!object(body) || Object.keys(body).length !== 2 || !Object.hasOwn(body, 'confirmation') || !Object.hasOwn(body, 'expectedProfileVersion')) {
    fail(400, 'invalid_request', 'Укажите подтверждение и текущую версию профиля.');
  }
  const expected = expectedVersion(body.expectedProfileVersion);
  const target = await targetUser(db, id, ctx.now);
  requireEditable(target, ctx);
  if (target.profile_version !== expected) fail(409, 'user_changed', 'Профиль уже изменился. Обновите карточку.');
  if (typeof body.confirmation !== 'string' || (body.confirmation !== target.id && body.confirmation !== target.username)) {
    fail(400, 'confirmation_required', 'Введите точный никнейм или ID удаляемого пользователя.');
  }
  const guard = actorGuard(ctx);
  const attachments = await db.prepare('SELECT object_key FROM chat_attachments WHERE owner_id=? OR recipient_id=?').bind(id,id).all();
  const result = await db.batch([
    // This insert is the authorization/CAS gate. The following delete and its
    // cleanup/FK actions share the same transaction, so neither can stand alone.
    db.prepare(`INSERT INTO audit_log (actor_id, action, target_id, created_at, metadata_json)
      SELECT ?, 'user.deleted', u.id, ?, json_object('targetSnapshot',
        json_object('id', u.id, 'username', u.username, 'name', u.display_name))
      FROM users u WHERE u.id = ? AND u.role = 'student' AND u.profile_version = ?
      AND (u.id = ? OR u.username = ?) AND ${guard.sql}`)
      .bind(ctx.user.id, ctx.now, id, expected, body.confirmation, body.confirmation, ...guard.args),
    db.prepare('DELETE FROM users WHERE id = ? AND changes() = 1').bind(id),
    ...attachments.results.map(({object_key})=>db.prepare(`INSERT OR IGNORE INTO chat_attachment_cleanup(object_key,created_at)
      SELECT ?,? WHERE NOT EXISTS(SELECT 1 FROM users WHERE id=?) AND EXISTS(
        SELECT 1 FROM audit_log WHERE actor_id=? AND target_id=? AND action='user.deleted' AND created_at=?)`)
      .bind(object_key,ctx.now,id,ctx.user.id,id,ctx.now)),
  ]);
  if (!result[0].meta.changes) await mutationConflict(db, ctx, id);
  await drainChatAttachmentCleanup(db,chatFiles);
  return json({ deleted: true, userId: id });
}

function auditSnapshot(value) {
  if (!object(value) || typeof value.id !== 'string' || value.id.length > 150
    || !(value.username === null || (typeof value.username === 'string' && Array.from(value.username).length <= 32))
    || typeof value.name !== 'string' || value.name.length > 100) return null;
  return { id: value.id, username: value.username, name: value.name, deleted: true };
}

function auditMetadata(raw) {
  const input = parseState(raw) || {}, changes = {}, metadata = {};
  for (const field of ['username', 'displayName', 'grade', 'status']) {
    const change = input.changes?.[field];
    const safe = value => value === null || (typeof value === 'string' && value.length <= 100) || (Number.isSafeInteger(value) && grades.includes(value));
    if (object(change) && safe(change.before) && safe(change.after)) changes[field] = { before: change.before, after: change.after };
  }
  for (const field of ['revokedSessions', 'version', 'previousVersion']) {
    if (Number.isSafeInteger(input[field]) && input[field] >= 0) metadata[field] = input[field];
  }
  return { changes, metadata, actorSnapshot: auditSnapshot(input.actorSnapshot), targetSnapshot: auditSnapshot(input.targetSnapshot) };
}

async function listAudit(db, url) {
  const cursor = decodeCursor(url.searchParams.get('cursor'), true), filters = [], args = [];
  const target = url.searchParams.get('targetId'), action = url.searchParams.get('action');
  if (target) {
    if (target.length > 150 || /[\u0000-\u001f\u007f]/.test(target)) fail(400, 'invalid_filter', 'Некорректный пользователь.');
    filters.push('l.target_id = ?'); args.push(target);
  }
  if (action) {
    if (!/^[a-zA-Z0-9_.-]{1,80}$/.test(action)) fail(400, 'invalid_filter', 'Некорректный тип события.');
    filters.push('l.action = ?'); args.push(action);
  }
  const where = filters.join(' AND ') || '1 = 1';
  const pageWhere = cursor ? `${where} AND (l.created_at < ? OR (l.created_at = ? AND l.id < ?))` : where;
  const pageArgs = cursor ? [...args, cursor[0], cursor[0], cursor[1]] : args;
  const [rows, count] = await db.batch([
    db.prepare(`SELECT l.id, l.actor_id, l.action, l.target_id, l.created_at, l.metadata_json,
      actor.username AS actor_username, actor.display_name AS actor_name,
      target.username AS target_username, target.display_name AS target_name, target.id AS target_user_id
      FROM audit_log l LEFT JOIN users actor ON actor.id = l.actor_id
      LEFT JOIN users target ON target.id = l.target_id AND l.action NOT LIKE 'guide.%'
      WHERE ${pageWhere} ORDER BY l.created_at DESC, l.id DESC LIMIT ?`).bind(...pageArgs, PAGE_SIZE + 1),
    db.prepare(`SELECT COUNT(*) AS count FROM audit_log l WHERE ${where}`).bind(...args),
  ]);
  const page = rows.results.slice(0, PAGE_SIZE);
  return json({
    entries: page.map(row => {
      const details = auditMetadata(row.metadata_json);
      return {
        id: row.id,
        actor: row.actor_id ? { id: row.actor_id, username: row.actor_username, name: row.actor_name } : details.actorSnapshot,
        action: row.action, targetId: row.target_id, createdAt: row.created_at,
        target: row.action.startsWith('guide.') && lessonById.has(row.target_id)
          ? { id: row.target_id, title: lessonById.get(row.target_id).title }
          : row.target_user_id ? { id: row.target_id, username: row.target_username, name: row.target_name } : details.targetSnapshot,
        changes: details.changes, metadata: details.metadata,
      };
    }),
    nextCursor: rows.results.length > PAGE_SIZE ? encodeCursor(page.at(-1)) : null,
    total: count.results[0].count,
  });
}

async function listLessons(db, url) {
  const stored = await db.prepare('SELECT lesson_id, version, updated_at FROM lesson_guides').all();
  const changes = new Map(stored.results.map(row => [row.lesson_id, row]));
  const query = (url.searchParams.get('q') || '').trim().toLocaleLowerCase();
  if (query.length > 150) fail(400, 'invalid_query', 'Поисковый запрос слишком длинный.');
  return json({ lessons: lessons.filter(lesson => !query || `${lesson.title} ${lesson.id}`.toLocaleLowerCase().includes(query)).map(lesson => ({
    ...lessonDto(lesson), version: changes.get(lesson.id)?.version || 0, updatedAt: changes.get(lesson.id)?.updated_at || null,
  })) });
}

async function getGuide(db, lesson) {
  const row = await db.prepare('SELECT guide_json, version FROM lesson_guides WHERE lesson_id = ?').bind(lesson.id).first();
  return { lesson: lessonDto(lesson), guide: row ? JSON.parse(row.guide_json) : defaultGuide(lesson), version: row?.version || 0 };
}

async function putGuide(db, ctx, lesson) {
  const expected = ctx.body?.expectedVersion;
  if (!Number.isSafeInteger(expected) || expected < 0 || expected >= Number.MAX_SAFE_INTEGER) fail(400, 'invalid_version', 'Укажите текущую версию объяснения.');
  const guide = validateGuide(ctx.body.guide, lesson);
  const serialized = JSON.stringify(guide);
  const version = expected + 1, guard = actorGuard(ctx);
  const result = await db.batch([
    // INSERT is allowed only for a new guide at version zero. An existing guide
    // changes only when the caller's version still matches inside this batch.
    db.prepare(`INSERT INTO lesson_guides (lesson_id, guide_json, version, updated_at, updated_by)
      SELECT ?, ?, ?, ?, ? WHERE (? = 0 OR EXISTS (SELECT 1 FROM lesson_guides WHERE lesson_id = ?)) AND ${guard.sql}
      ON CONFLICT(lesson_id) DO UPDATE SET guide_json = excluded.guide_json,
      version = excluded.version, updated_at = excluded.updated_at, updated_by = excluded.updated_by
      WHERE lesson_guides.version = ?`).bind(lesson.id, serialized, version, ctx.now, ctx.user.id, expected, lesson.id, ...guard.args, expected),
    db.prepare(`INSERT INTO guide_revisions (lesson_id, guide_json, version, actor_id, created_at)
      SELECT ?, ?, ?, ?, ? WHERE changes() = 1`).bind(lesson.id, serialized, version, ctx.user.id, ctx.now),
    db.prepare('UPDATE content_meta SET revision = revision + 1 WHERE id = 1 AND changes() = 1'),
    db.prepare(`INSERT INTO audit_log (actor_id, action, target_id, created_at, metadata_json)
      SELECT ?, 'guide.publish', ?, ?, ? WHERE changes() = 1`).bind(ctx.user.id, lesson.id, ctx.now, JSON.stringify({ previousVersion: expected, version })),
  ]);
  if (!result[0].meta.changes) {
    await assertAdmin(db, ctx);
    fail(409, 'version_conflict', 'Объяснение уже изменилось. Загрузите свежую версию перед сохранением.');
  }
  return json({ lesson: lessonDto(lesson), guide, version });
}

export async function publicGuides(env) {
  if (!env.ACCOUNTS_DB) return json({ overrides: {}, revision: 0 });
  const db = env.ACCOUNTS_DB;
  // A single batch gives clients the guide set and its revision from one snapshot.
  const [guides, metadata] = await db.batch([
    db.prepare('SELECT lesson_id, guide_json FROM lesson_guides'),
    db.prepare('SELECT revision FROM content_meta WHERE id = 1'),
  ]);
  return json({
    overrides: Object.fromEntries(guides.results.filter(row => lessonById.has(row.lesson_id)).map(row => [row.lesson_id, JSON.parse(row.guide_json)])),
    revision: metadata.results[0]?.revision || 0,
  });
}

export async function handleAdmin(request, env, ctx) {
  if (!ctx.user) fail(401, 'authentication_required', 'Войдите в аккаунт.');
  if (ctx.user.role !== 'admin' || ctx.user.status !== 'active') fail(403, 'admin_required', 'Требуются права администратора.');
  const db = env.ACCOUNTS_DB;
  await assertAdmin(db, ctx);
  const url = ctx.url instanceof URL ? ctx.url : new URL(request.url);
  const path = url.pathname.replace(/\/$/, '');
  if (path === '/api/admin/overview' && request.method === 'GET') return overview(db);
  if (path === '/api/admin/progress-summaries/rebuild' && request.method === 'POST') {
    if (!object(ctx.body) || Object.keys(ctx.body).some(key => key !== 'afterId')
      || (ctx.body.afterId !== undefined && (typeof ctx.body.afterId !== 'string' || ctx.body.afterId.length > 150))) fail(400, 'invalid_request');
    await authLimit(request, env, 'progress-summary-rebuild', ctx.user.id, ctx.now, 60);
    const result = await rebuildProgressSummary(db, { afterId: ctx.body.afterId || '', now: ctx.clock ? ctx.clock() : ctx.now,
      authorization: () => actorGuard(ctx) });
    await assertAdmin(db, ctx);
    return json(result);
  }
  if (path === '/api/admin/users' && request.method === 'GET') return listUsers(db, url);
  if (path === '/api/admin/audit' && request.method === 'GET') return listAudit(db, url);
  if (path === '/api/admin/lessons' && request.method === 'GET') return listLessons(db, url);
  const userAction = path.match(/^\/api\/admin\/users\/([^/]{1,150})\/(profile|revoke-sessions|reset-password|delete)$/);
  if (userAction) {
    const id = pathId(userAction[1]);
    if (userAction[2] === 'profile' && request.method === 'PATCH') return setUserProfile(db, ctx, id);
    if (userAction[2] === 'revoke-sessions' && request.method === 'POST') return revokeSessions(db, ctx, id);
    if (userAction[2] === 'reset-password' && request.method === 'POST') return resetPassword(request, env, ctx, id);
    if (userAction[2] === 'delete' && request.method === 'POST') return deleteUser(db, ctx, id, env.CHAT_FILES);
    fail(405, 'method_not_allowed', 'Метод не поддерживается.');
  }
  const userRoute = path.match(/^\/api\/admin\/users\/([^/]{1,150})$/);
  if (userRoute) {
    const id = pathId(userRoute[1]);
    if (request.method === 'GET') return json(await getUser(db, id, ctx));
    if (request.method === 'PATCH') return setUserStatus(db, ctx, id);
    fail(405, 'method_not_allowed', 'Метод не поддерживается.');
  }
  const lessonRoute = path.match(/^\/api\/admin\/lessons\/([^/]{1,150})$/);
  if (lessonRoute) {
    const lesson = lessonById.get(pathId(lessonRoute[1]));
    if (!lesson) fail(404, 'lesson_not_found', 'Урок не найден.');
    if (request.method === 'GET') return json(await getGuide(db, lesson));
    if (request.method === 'PUT') return putGuide(db, ctx, lesson);
    fail(405, 'method_not_allowed', 'Метод не поддерживается.');
  }
  fail(404, 'not_found', 'Раздел не найден.');
}
