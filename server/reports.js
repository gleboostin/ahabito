// Reports («Пожаловаться») from the chat and the public card, and the queue an
// administrator works through in #admin. A report keeps a snapshot of the
// conversation between the two accounts at the moment it was sent, so deleting
// messages afterwards does not hide what happened.
import { HttpError, json } from './http.js';
import { rateLimit } from './auth.js';

const fail = (status, code, message = code) => { throw new HttpError(status, code, message); };
const validId = value => typeof value === 'string' && /^[A-Za-z0-9_-]{8,150}$/.test(value);
export const REPORT_REASONS = ['spam', 'scam', 'harassment', 'inappropriate', 'personal_data', 'other'];
const CONTEXT_MESSAGES = 30;
const activeSessionSql = `EXISTS(SELECT 1 FROM sessions s JOIN users u ON u.id=s.user_id
  WHERE s.token_hash=? AND s.user_id=? AND s.expires_at>? AND u.status='active')`;

function reportInput(body) {
  if (!body || typeof body !== 'object' || Object.keys(body).some(key => !['targetId', 'reason', 'details', 'messageId', 'source', 'block'].includes(key))) {
    fail(400, 'invalid_report', 'Не удалось отправить жалобу. Обнови страницу и попробуй снова.');
  }
  if (!validId(body.targetId)) fail(404, 'report_target_not_found', 'Ученик не найден.');
  if (!REPORT_REASONS.includes(body.reason)) fail(400, 'invalid_report_reason', 'Выбери причину жалобы.');
  const details = body.details === undefined ? '' : body.details;
  if (typeof details !== 'string' || details.length > 1000 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(details)) {
    fail(400, 'invalid_report_details', 'Опиши ситуацию короче: до 1000 символов.');
  }
  const messageId = body.messageId === undefined || body.messageId === null ? null : body.messageId;
  if (messageId !== null && (!Number.isSafeInteger(messageId) || messageId < 1)) fail(400, 'invalid_report', 'Сообщение не найдено.');
  const source = body.source ?? (messageId ? 'chat' : 'profile');
  if (!['chat', 'profile'].includes(source)) fail(400, 'invalid_report', 'Не удалось отправить жалобу.');
  if (body.block !== undefined && typeof body.block !== 'boolean') fail(400, 'invalid_report', 'Не удалось отправить жалобу.');
  return { targetId: body.targetId, reason: body.reason, details: details.trim(), messageId, source, block: body.block === true };
}

/** POST /api/reports — a learner reports another account. */
export async function createReport(request, env, { user, body, now }) {
  const input = reportInput(body);
  if (input.targetId === user.id) fail(400, 'invalid_report', 'Нельзя пожаловаться на себя.');
  await rateLimit(env, `report-hour:${user.id}`, 10, 3_600_000, now);
  await rateLimit(env, `report-day:${user.id}`, 30, 86_400_000, now);
  const db = env.ACCOUNTS_DB;
  const target = await db.prepare("SELECT id FROM users WHERE id=? AND status IN ('active','blocked') AND role='student'").bind(input.targetId).first();
  if (!target) fail(404, 'report_target_not_found', 'Ученик не найден.');
  if (input.messageId !== null) {
    const message = await db.prepare(`SELECT id FROM chat_messages WHERE id=? AND
      ((sender_id=? AND recipient_id=?) OR (sender_id=? AND recipient_id=?))`).bind(input.messageId, user.id, target.id, target.id, user.id).first();
    if (!message) fail(404, 'chat_message_not_found', 'Сообщение не найдено.');
  }
  // Only the reporter's own conversation with this account: nothing they could not read already.
  const context = await db.prepare(`SELECT m.id,m.sender_id,m.body,m.created_at,m.edited_at,m.deleted_at,a.file_name,a.media_type
    FROM chat_messages m LEFT JOIN chat_attachments a ON a.message_id=m.id
    WHERE (m.sender_id=? AND m.recipient_id=?) OR (m.sender_id=? AND m.recipient_id=?)
    ORDER BY m.id DESC LIMIT ?`).bind(user.id, target.id, target.id, user.id, CONTEXT_MESSAGES).all();
  const snapshot = context.results.reverse().map(row => ({ id: Number(row.id), from: row.sender_id === target.id ? 'target' : 'reporter',
    text: String(row.body || '').slice(0, 2000), createdAt: Number(row.created_at), edited: !!row.edited_at, deleted: !!row.deleted_at,
    ...(row.file_name ? { attachment: { name: row.file_name, mediaType: row.media_type } } : {}) }));
  const statements = [
    db.prepare(`INSERT INTO user_reports(reporter_id,target_id,message_id,source,reason,details,context_json,created_at)
      SELECT ?,?,?,?,?,?,?,? WHERE ${activeSessionSql}
      ON CONFLICT(reporter_id,target_id) WHERE status='open' DO UPDATE SET reason=excluded.reason,
        details=CASE WHEN excluded.details<>'' THEN excluded.details ELSE user_reports.details END,
        message_id=COALESCE(user_reports.message_id,excluded.message_id)
      RETURNING id`)
      .bind(user.id, target.id, input.messageId, input.source, input.reason, input.details, JSON.stringify(snapshot), now, user.token_hash || '', user.id, now),
  ];
  // «Пожаловаться и заблокировать» blocks in the same transaction.
  if (input.block) statements.push(db.prepare(`INSERT INTO chat_blocks(blocker_id,blocked_id,created_at) SELECT ?,?,?
    WHERE ${activeSessionSql} ON CONFLICT(blocker_id,blocked_id) DO NOTHING`).bind(user.id, target.id, now, user.token_hash || '', user.id, now));
  const [inserted] = await db.batch(statements);
  const id = inserted?.results?.[0]?.id;
  if (!id) fail(401, 'authentication_required', 'Войди в аккаунт, чтобы отправить жалобу.');
  return json({ ok: true, reportId: Number(id), blocked: input.block }, 201);
}

const adminGuard = ctx => ({
  sql: `EXISTS (SELECT 1 FROM users actor WHERE actor.id = ? AND actor.role = 'admin' AND actor.status = 'active'
    AND (? IS NULL OR EXISTS (SELECT 1 FROM sessions s WHERE s.token_hash = ? AND s.user_id = actor.id AND s.expires_at > ?)))`,
  args: [ctx.user.id, ctx.user.token_hash || null, ctx.user.token_hash || null, ctx.now],
});

function reportDto(row) {
  let context = [];
  try { const parsed = JSON.parse(row.context_json); if (Array.isArray(parsed)) context = parsed; } catch {}
  const person = prefix => ({ id: row[`${prefix}_id`], username: row[`${prefix}_username`], displayName: row[`${prefix}_name`] || row[`${prefix}_username`], status: row[`${prefix}_status`] });
  return { id: Number(row.id), source: row.source, reason: row.reason, details: row.details, messageId: row.message_id === null ? null : Number(row.message_id),
    status: row.status, createdAt: Number(row.created_at), reviewedAt: row.reviewed_at === null ? null : Number(row.reviewed_at), resolution: row.resolution,
    reporter: person('reporter'), target: { ...person('target'), openReports: Number(row.target_open_reports) || 0 }, context };
}

async function listReports(env, ctx) {
  const status = ctx.url.searchParams.get('status') || 'open';
  if (!['open', 'resolved', 'dismissed', 'all'].includes(status)) fail(400, 'invalid_filter', 'Некорректный фильтр жалоб.');
  const rows = await env.ACCOUNTS_DB.prepare(`SELECT r.*,
      rep.username AS reporter_username, rep.display_name AS reporter_name, rep.status AS reporter_status,
      tgt.username AS target_username, tgt.display_name AS target_name, tgt.status AS target_status,
      (SELECT COUNT(*) FROM user_reports o WHERE o.target_id=r.target_id AND o.status='open') AS target_open_reports
    FROM user_reports r JOIN users rep ON rep.id=r.reporter_id JOIN users tgt ON tgt.id=r.target_id
    WHERE (?='all' OR r.status=?) ORDER BY CASE r.status WHEN 'open' THEN 0 ELSE 1 END, r.created_at DESC, r.id DESC LIMIT 100`)
    .bind(status, status).all();
  const open = await env.ACCOUNTS_DB.prepare("SELECT COUNT(*) AS count FROM user_reports WHERE status='open'").first();
  return json({ reports: rows.results.map(reportDto), openCount: Number(open?.count) || 0 });
}

async function reviewReport(env, ctx) {
  const id = Number(ctx.url.pathname.match(/\/reports\/(\d+)/)?.[1]);
  const action = ctx.body?.action;
  if (!Number.isSafeInteger(id) || id < 1) fail(404, 'report_not_found', 'Жалоба не найдена.');
  if (!['resolve', 'dismiss', 'block'].includes(action) || Object.keys(ctx.body).some(key => key !== 'action')) fail(400, 'invalid_action', 'Выберите действие.');
  const db = env.ACCOUNTS_DB, guard = adminGuard(ctx);
  const report = await db.prepare('SELECT id,target_id,status FROM user_reports WHERE id=?').bind(id).first();
  if (!report) fail(404, 'report_not_found', 'Жалоба не найдена.');
  const status = action === 'dismiss' ? 'dismissed' : 'resolved';
  const resolution = action === 'block' ? 'blocked' : action === 'dismiss' ? 'dismissed' : 'resolved';
  const statements = [
    db.prepare(`UPDATE user_reports SET status=?,reviewed_at=?,reviewed_by=?,resolution=? WHERE id=? AND ${guard.sql}`)
      .bind(status, ctx.now, ctx.user.id, resolution, id, ...guard.args),
  ];
  if (action === 'block') {
    // Blocking ends every session at once and closes the target's other open reports.
    statements.push(
      db.prepare(`INSERT INTO audit_log(actor_id,action,target_id,created_at,metadata_json)
        SELECT ?, 'user.blocked', id, ?, json_object('reportId', ?, 'revokedSessions', (SELECT COUNT(*) FROM sessions WHERE user_id=users.id AND expires_at>?))
        FROM users WHERE id=? AND role='student' AND status='active' AND ${guard.sql}`)
        .bind(ctx.user.id, ctx.now, id, ctx.now, report.target_id, ...guard.args),
      db.prepare(`UPDATE users SET status='blocked',profile_version=profile_version+1 WHERE id=? AND role='student' AND status='active' AND ${guard.sql}`)
        .bind(report.target_id, ...guard.args),
      db.prepare(`DELETE FROM sessions WHERE user_id=? AND EXISTS(SELECT 1 FROM users WHERE id=? AND status='blocked')`).bind(report.target_id, report.target_id),
      db.prepare(`UPDATE user_reports SET status='resolved',reviewed_at=?,reviewed_by=?,resolution='blocked'
        WHERE target_id=? AND status='open' AND ${guard.sql}`).bind(ctx.now, ctx.user.id, report.target_id, ...guard.args),
    );
  } else {
    statements.push(db.prepare(`INSERT INTO audit_log(actor_id,action,target_id,created_at,metadata_json)
      SELECT ?, ?, ?, ?, json_object('reportId', ?) WHERE ${guard.sql}`)
      .bind(ctx.user.id, `report.${resolution}`, report.target_id, ctx.now, id, ...guard.args));
  }
  const [updated] = await db.batch(statements);
  if (!updated.meta.changes) fail(403, 'admin_required', 'Требуются действующие права администратора.');
  const row = await db.prepare(`SELECT r.*,
      rep.username AS reporter_username, rep.display_name AS reporter_name, rep.status AS reporter_status,
      tgt.username AS target_username, tgt.display_name AS target_name, tgt.status AS target_status,
      (SELECT COUNT(*) FROM user_reports o WHERE o.target_id=r.target_id AND o.status='open') AS target_open_reports
    FROM user_reports r JOIN users rep ON rep.id=r.reporter_id JOIN users tgt ON tgt.id=r.target_id WHERE r.id=?`).bind(id).first();
  return json({ report: reportDto(row) });
}

/** /api/admin/reports and /api/admin/reports/:id. The caller already checked the admin role. */
export async function handleReportsAdmin(request, env, ctx) {
  if (ctx.user.role !== 'admin' || ctx.user.status !== 'active') fail(403, 'admin_required', 'Требуются права администратора.');
  if (request.method === 'GET') return listReports(env, ctx);
  return reviewReport(env, ctx);
}
