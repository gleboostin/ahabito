import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createD1 } from './helpers/d1.js';
import { handleAdmin } from '../server/admin.js';
import { passwordHash, verifyPassword } from '../server/crypto.js';
import { createKdfHandler } from '../supabase/functions/_shared/kdf-handler.js';
import { createApiHandler } from '../server/api.js';
import { signIn } from '../server/auth.js';
import { lessons } from '../dist/content.js';

const NOW = 1_800_000_000_000, OLD_PASSWORD = 'original password value', NEW_PASSWORD = 'replacement password value';
const KDF_ENV = { PASSWORD_AUTH_ENABLED: 'true', PASSWORD_KDF_URL: 'https://abcdefghijklmnopqrst.supabase.co/functions/v1/ahabito-kdf',
  PASSWORD_PEPPER: Buffer.alloc(32, 17).toString('base64url'), KDF_SERVICE_KEY: Buffer.alloc(32, 29).toString('base64url') };
const kdfHandler = createKdfHandler();
const localKdf = (url, init) => kdfHandler(new Request(url, init), { KDF_SERVICE_KEY: KDF_ENV.KDF_SERVICE_KEY });
const OLD_HASH = await passwordHash(OLD_PASSWORD, KDF_ENV, localKdf);

async function seedUsers(db) {
  for (const [id, role, username] of [['admin', 'admin', 'owner_name'], ['student', 'student', 'student_name'], ['other', 'student', 'other_name']]) {
    await db.prepare(`INSERT INTO users(id,display_name,username,email,password_hash,role,status,created_at,last_seen_at)
      VALUES(?,?,?,?,?,?,'active',?,?)`).bind(id, `Display ${id}`, username, `${id}@private.test`, OLD_HASH, role, NOW, NOW).run();
  }
  await db.prepare('INSERT INTO sessions VALUES(?,?,?,?,?)').bind('admin-session', 'admin', 'private-admin-csrf', NOW, NOW + 10000).run();
}

async function seedLinked(db, id = 'student', { content = false } = {}) {
  for (const [provider, subject] of [['telegram', `tg-${id}`], ['google', `google-${id}`]]) {
    await db.prepare('INSERT INTO identities VALUES(?,?,?)').bind(provider, subject, id).run();
  }
  for (const [suffix, expires] of [['live', NOW + 10000], ['expired', NOW - 1]]) {
    await db.prepare('INSERT INTO sessions VALUES(?,?,?,?,?)').bind(`${id}-${suffix}`, id, 'private-csrf', NOW, expires).run();
  }
  await db.prepare('INSERT INTO progress VALUES(?,?,?,?)').bind(id, JSON.stringify({ version: 1, grade: 8,
    learner: { profile: { name: 'Private name', birthDate: '2012-02-03' } }, drafts: { notes: 'private learner draft' } }), 5, NOW).run();
  await db.prepare('INSERT INTO email_codes VALUES(?,?,?,?,?,?,?)').bind(id, 'reset', 'private-code-hash', 'private-salt', 1, NOW + 10000, NOW).run();
  await db.prepare('INSERT INTO email_registrations VALUES(?,?,?)').bind(`${id}-email-token`, id, NOW + 10000).run();
  await db.prepare('INSERT INTO google_logins VALUES(?,?,?,?)').bind(`${id}-google-token`, id, 0, NOW + 10000).run();
  for (const [suffix, userId] of [['linked', id], ['pending', null]]) {
    await db.prepare(`INSERT INTO telegram_challenges(id,poll_hash,start_hash,code,telegram_id,telegram_json,user_id,status,created_at,expires_at)
      VALUES(?,?,?,?,?,?,?,'presented',?,?)`).bind(`${id}-${suffix}`, 'private-poll', `${id}-${suffix}-start`, '123456', `tg-${id}`,
      JSON.stringify({ id: `tg-${id}`, first_name: 'Private Telegram name' }), userId, NOW, NOW + 10000).run();
  }
  await db.prepare('INSERT INTO audit_log(actor_id,action,target_id,created_at) VALUES(?,?,?,?)')
    .bind(id, 'account_credentials_updated', id, NOW).run();
  await db.prepare('INSERT INTO audit_log(actor_id,action,target_id,created_at) VALUES(?,?,?,?)')
    .bind('admin', 'user.profile_updated', id, NOW).run();
  if (content) {
    await db.prepare('INSERT INTO lesson_guides(lesson_id,guide_json,version,updated_at,updated_by) VALUES(?,?,?,?,?)')
      .bind(lessons[0].id, '{"heading":"Published explanation"}', 1, NOW, id).run();
    await db.prepare('INSERT INTO guide_revisions(lesson_id,guide_json,version,actor_id,created_at) VALUES(?,?,?,?,?)')
      .bind(lessons[0].id, '{"heading":"Published explanation"}', 1, id, NOW).run();
  }
}

async function fixture() {
  const db = createD1(); await seedUsers(db);
  const env = { ...KDF_ENV, ACCOUNTS_DB: db, APP_ORIGIN: 'https://ahabito.example' };
  let now = NOW, afterKdf = null, failKdf = false, kdfCalls = 0;
  const user = { id: 'admin', role: 'admin', status: 'active', token_hash: 'admin-session' };
  const fetchImpl = async (url, init) => {
    kdfCalls++;
    if (failKdf) return Response.json({ error: 'unavailable' }, { status: 503 });
    const response = await localKdf(url, init);
    if (afterKdf) { const action = afterKdf; afterKdf = null; await action(); }
    return response;
  };
  async function call(path, method = 'GET', body, actor = user) {
    const request = new Request(`https://ahabito.example/api/admin${path}`, { method });
    const response = await handleAdmin(request, env, { user: actor, body, now, clock: () => now, fetchImpl, url: new URL(request.url) });
    assert.equal(response.headers.get('cache-control'), 'no-store');
    return response.json();
  }
  const version = async (id = 'student') => (await db.prepare('SELECT profile_version FROM users WHERE id=?').bind(id).first()).profile_version;
  return { db, env, call, version, fetchImpl, user, after: callback => { afterKdf = callback; }, advance: ms => { now += ms; },
    failure: value => { failKdf = value; }, get kdfCalls() { return kdfCalls; } };
}

function beforeBatch(db, callback) {
  const batch = db.batch.bind(db);
  db.batch = async statements => { db.batch = batch; await callback(); return batch(statements); };
}

const count = async (db, table, id = 'student') => (await db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE user_id=?`).bind(id).first()).n;

test('column migration preserves populated users and every child table, canonical legacy names, hashes and foreign keys', async () => {
  const db = createD1({ throughMigration: 3 }); await seedUsers(db); await seedLinked(db, 'student', { content: true });
  await db.prepare('INSERT INTO oauth_states VALUES(?,?,?,?)').bind('state-hash', 'binding-hash', 'private-verifier', NOW + 10000).run();
  await db.prepare('INSERT INTO used_auth_tokens VALUES(?,?)').bind('used-hash', NOW + 10000).run();
  await db.prepare('INSERT INTO rate_limits VALUES(?,?,?)').bind('rate-hash', 1, NOW + 10000).run();
  const tables = ['users', 'identities', 'sessions', 'email_codes', 'email_registrations', 'telegram_challenges', 'oauth_states',
    'google_logins', 'used_auth_tokens', 'rate_limits', 'progress', 'lesson_guides', 'guide_revisions', 'audit_log', 'content_meta'];
  const before = Object.fromEntries(tables.map(table => [table, db.sqlite.prepare(`SELECT * FROM ${table}`).all().map(row => ({ ...row }))]));
  db.sqlite.exec('BEGIN');
  db.sqlite.exec(readFileSync(new URL('../migrations/0004_account_management.sql', import.meta.url), 'utf8'));
  db.sqlite.exec('COMMIT');
  for (const table of tables) assert.deepEqual(db.sqlite.prepare(`SELECT * FROM ${table}`).all().map(row => ({ ...row })), before[table], table);
  assert.deepEqual(db.sqlite.prepare('PRAGMA foreign_key_check').all(), []);
  await db.prepare('UPDATE users SET username=? WHERE id=?').bind('анна иванова', 'student').run();
  assert.equal((await db.prepare('SELECT profile_version FROM users WHERE id=?').bind('student').first()).profile_version, 1);
  await db.prepare('UPDATE users SET password_hash=? WHERE id=?').bind('concurrent-credential', 'student').run();
  assert.equal((await db.prepare('SELECT profile_version FROM users WHERE id=?').bind('student').first()).profile_version, 2);
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM users').first()).n, 3);
  assert.equal(await count(db, 'progress'), 1);
  assert.equal(await count(db, 'sessions'), 2);
  db.close();
});

test('admin password reset uses strong KDF, revokes all target login material and preserves status, progress, identity and other users', async () => {
  const f = await fixture(); await seedLinked(f.db); await seedLinked(f.db, 'other');
  await f.db.prepare("UPDATE users SET status='blocked' WHERE id='student'").run();
  const state = await f.db.prepare('SELECT * FROM progress WHERE user_id=?').bind('student').first();
  const original = await f.db.prepare('SELECT * FROM users WHERE id=?').bind('student').first();
  const result = await f.call('/users/student/reset-password', 'POST', { password: NEW_PASSWORD, expectedProfileVersion: await f.version() });
  assert.equal(f.kdfCalls, 1); assert.equal(result.revokedSessions, 1); assert.equal(result.sessions.activeCount, 0);
  assert.equal(result.user.status, 'blocked'); assert.equal(result.user.role, 'student');
  const saved = await f.db.prepare('SELECT * FROM users WHERE id=?').bind('student').first();
  assert.notEqual(saved.password_hash, original.password_hash);
  assert.match(saved.password_hash, /^scrypt-hmac-sha256-v1\$32768\$8\$3\$/);
  assert.equal(await verifyPassword(NEW_PASSWORD, saved.password_hash, KDF_ENV, localKdf), true);
  assert.equal(await verifyPassword(OLD_PASSWORD, saved.password_hash, KDF_ENV, localKdf), false);
  assert.equal(saved.profile_version, original.profile_version + 1);
  assert.deepEqual(await f.db.prepare('SELECT * FROM progress WHERE user_id=?').bind('student').first(), state);
  for (const table of ['sessions', 'email_codes', 'email_registrations', 'google_logins']) assert.equal(await count(f.db, table), 0, table);
  assert.equal((await f.db.prepare("SELECT COUNT(*) AS n FROM telegram_challenges WHERE telegram_id='tg-student'").first()).n, 0);
  assert.equal(await count(f.db, 'identities'), 2);
  assert.equal(await count(f.db, 'sessions', 'other'), 2);
  const audit = await f.call('/audit?action=user.password_reset');
  assert.equal(audit.entries.length, 1); assert.deepEqual(audit.entries[0].metadata, { revokedSessions: 1 });
  const rawAudit = await f.db.prepare("SELECT * FROM audit_log WHERE action='user.password_reset'").first();
  assert.doesNotMatch(JSON.stringify([result, rawAudit]), /replacement password|original password|scrypt-hmac|password_hash|private-code|private-poll|private learner/);
  f.db.close();
});

test('reset validates policy, legacy nickname, protected targets and feature flag before KDF; limiter runs before derivation', async () => {
  const f = await fixture();
  for (const password of ['', 'short_pw', 'x'.repeat(129), 3]) {
    await assert.rejects(f.call('/users/student/reset-password', 'POST', { password, expectedProfileVersion: 0 }), error => error.code === 'invalid_password');
  }
  await assert.rejects(f.call('/users/admin/reset-password', 'POST', { password: NEW_PASSWORD, expectedProfileVersion: 0 }), error => error.code === 'admin_protected');
  await f.db.prepare('UPDATE users SET username=NULL WHERE id=?').bind('student').run();
  assert.equal((await f.call('/users/student')).capabilities.canResetPassword, false);
  await assert.rejects(f.call('/users/student/reset-password', 'POST', { password: NEW_PASSWORD, expectedProfileVersion: await f.version() }), error => error.code === 'username_required');
  await f.db.prepare('UPDATE users SET username=? WHERE id=?').bind('student_name', 'student').run();
  f.env.PASSWORD_AUTH_ENABLED = 'false';
  await assert.rejects(f.call('/users/student/reset-password', 'POST', { password: NEW_PASSWORD, expectedProfileVersion: await f.version() }), error => error.code === 'passwords_unavailable');
  assert.equal(f.kdfCalls, 0); f.env.PASSWORD_AUTH_ENABLED = 'true';
  for (let index = 0; index < 5; index++) await f.call('/users/student/reset-password', 'POST', { password: NEW_PASSWORD, expectedProfileVersion: await f.version() });
  await assert.rejects(f.call('/users/student/reset-password', 'POST', { password: NEW_PASSWORD, expectedProfileVersion: await f.version() }), error => error.code === 'rate_limited');
  assert.equal(f.kdfCalls, 5);
  assert.equal((await f.db.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action='user.password_reset'").first()).n, 5);
  f.db.close();
});

test('KDF outage and a cleanup write failure leave old password, sessions, progress and audit intact', async () => {
  for (const kind of ['kdf', 'transaction']) {
    const f = await fixture(); await seedLinked(f.db);
    const before = await f.db.prepare('SELECT * FROM users WHERE id=?').bind('student').first();
    const audits = (await f.db.prepare('SELECT COUNT(*) AS n FROM audit_log').first()).n;
    if (kind === 'kdf') f.failure(true);
    else await f.db.exec("CREATE TRIGGER fail_session_delete BEFORE DELETE ON sessions WHEN OLD.user_id='student' BEGIN SELECT RAISE(ABORT, 'test cleanup failure'); END;");
    await assert.rejects(f.call('/users/student/reset-password', 'POST', { password: NEW_PASSWORD, expectedProfileVersion: await f.version() }),
      error => kind === 'kdf' ? error.code === 'passwords_unavailable' : /test cleanup failure/.test(error.message));
    assert.deepEqual(await f.db.prepare('SELECT * FROM users WHERE id=?').bind('student').first(), before);
    assert.equal(await count(f.db, 'sessions'), 2); assert.equal(await count(f.db, 'progress'), 1);
    assert.equal((await f.db.prepare('SELECT COUNT(*) AS n FROM audit_log').first()).n, audits);
    f.db.close();
  }
});

test('password reset loses to session expiry/revocation, actor demotion, target changes and concurrent password changes after KDF', async () => {
  for (const race of ['expired', 'revoked', 'actor-demoted', 'blocked', 'promoted', 'password', 'profile']) {
    const f = await fixture(); await seedLinked(f.db);
    f.after(async () => {
      if (race === 'expired') f.advance(10001);
      else if (race === 'revoked') await f.db.prepare("DELETE FROM sessions WHERE token_hash='admin-session'").run();
      else if (race === 'actor-demoted') await f.db.prepare("UPDATE users SET role='student' WHERE id='admin'").run();
      else if (race === 'blocked') await f.db.prepare("UPDATE users SET status='blocked' WHERE id='student'").run();
      else if (race === 'promoted') await f.db.prepare("UPDATE users SET role='admin' WHERE id='student'").run();
      else if (race === 'password') await f.db.prepare("UPDATE users SET password_hash='competing-password-hash' WHERE id='student'").run();
      else await f.db.prepare("UPDATE users SET display_name='Changed by someone else' WHERE id='student'").run();
    });
    await assert.rejects(f.call('/users/student/reset-password', 'POST', { password: NEW_PASSWORD, expectedProfileVersion: await f.version() }),
      error => ['admin_required', 'admin_protected', 'user_changed'].includes(error.code), race);
    assert.equal((await f.db.prepare('SELECT password_hash FROM users WHERE id=?').bind('student').first()).password_hash,
      race === 'password' ? 'competing-password-hash' : OLD_HASH, race);
    assert.equal(await count(f.db, 'sessions'), 2, race);
    assert.equal(await count(f.db, 'email_codes'), 1, race);
    assert.equal((await f.db.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action='user.password_reset'").first()).n, 0, race);
    f.db.close();
  }
});

test('a slow login with the old verified hash cannot create a session after reset', async () => {
  const f = await fixture(), old = await f.db.prepare('SELECT * FROM users WHERE id=?').bind('student').first();
  await f.call('/users/student/reset-password', 'POST', { password: NEW_PASSWORD, expectedProfileVersion: await f.version() });
  await assert.rejects(signIn(old, f.env, NOW, null, { expectedPasswordHash: old.password_hash }), error => error.code === 'credentials_changed');
  assert.equal(await count(f.db, 'sessions'), 0); f.db.close();
});

test('hard deletion removes target personal data, related chat files and credentials while retaining audit snapshots and published content', async () => {
  const f = await fixture(); await seedLinked(f.db, 'student', { content: true }); await seedLinked(f.db, 'other');
  const attachmentObjects = new Set(['chat/private-student-file']);
  f.env.CHAT_FILES = { delete: async key => attachmentObjects.delete(key) };
  await f.db.prepare(`INSERT INTO chat_messages(sender_id,recipient_id,body,created_at,attachment_id)
    VALUES('student','other','Вложение',?,'student-chat-file-id')`).bind(NOW).run();
  const message = await f.db.prepare(`SELECT id FROM chat_messages WHERE attachment_id='student-chat-file-id'`).first();
  await f.db.prepare(`INSERT INTO chat_attachments(id,message_id,owner_id,recipient_id,object_key,file_name,media_type,size_bytes,created_at)
    VALUES('student-chat-file-id',?,'student','other','chat/private-student-file','photo.png','image/png',68,?)`).bind(message.id,NOW).run();
  const otherBefore = await f.db.prepare('SELECT * FROM users WHERE id=?').bind('other').first();
  const result = await f.call('/users/student/delete', 'POST', { confirmation: 'student_name', expectedProfileVersion: await f.version() });
  assert.deepEqual(result, { deleted: true, userId: 'student' });
  assert.equal(attachmentObjects.size, 0);
  assert.equal((await f.db.prepare('SELECT COUNT(*) AS n FROM chat_attachment_cleanup').first()).n, 0);
  assert.equal((await f.db.prepare('SELECT COUNT(*) AS n FROM chat_attachments').first()).n, 0);
  assert.equal(await f.db.prepare('SELECT * FROM users WHERE id=?').bind('student').first(), null);
  for (const table of ['identities', 'sessions', 'progress', 'email_codes', 'email_registrations', 'google_logins']) assert.equal(await count(f.db, table), 0, table);
  assert.equal((await f.db.prepare("SELECT COUNT(*) AS n FROM telegram_challenges WHERE telegram_id='tg-student' OR user_id='student'").first()).n, 0);
  assert.deepEqual(await f.db.prepare('SELECT * FROM users WHERE id=?').bind('other').first(), otherBefore);
  assert.equal(await count(f.db, 'sessions', 'other'), 2); assert.equal(await count(f.db, 'progress', 'other'), 1);
  assert.equal((await f.db.prepare('SELECT updated_by FROM lesson_guides').first()).updated_by, null);
  assert.equal((await f.db.prepare('SELECT actor_id FROM guide_revisions').first()).actor_id, null);
  assert.equal((await f.db.prepare('SELECT guide_json FROM lesson_guides').first()).guide_json, '{"heading":"Published explanation"}');
  assert.deepEqual(f.db.sqlite.prepare('PRAGMA foreign_key_check').all(), []);
  const events = (await f.call('/audit?targetId=student')).entries;
  assert.equal(events.length, 3);
  const deleted = events.find(event => event.action === 'user.deleted');
  assert.deepEqual(deleted.target, { id: 'student', username: 'student_name', name: 'Display student', deleted: true });
  const selfEvent = events.find(event => event.action === 'account_credentials_updated');
  assert.deepEqual(selfEvent.actor, deleted.target);
  const rawAudit = await f.db.prepare("SELECT * FROM audit_log WHERE target_id='student'").all();
  assert.doesNotMatch(JSON.stringify(rawAudit), /scrypt-hmac|password_hash|private\.test|2012-02-03|private learner|private-verifier|private-code/);
  await assert.rejects(f.call('/users/student'), error => error.code === 'user_not_found');
  await assert.rejects(f.call('/users/student/delete', 'POST', { confirmation: 'student', expectedProfileVersion: 0 }), error => error.code === 'user_not_found');
  f.db.close();
});

test('deletion confirms exact nickname or stable ID, rejects stale versions/protected users and supports legacy null nicknames', async () => {
  const f = await fixture();
  for (const confirmation of ['', 'STUDENT_NAME', 'other_name', null, ' student_name ']) {
    await assert.rejects(f.call('/users/student/delete', 'POST', { confirmation, expectedProfileVersion: 0 }), error => error.code === 'confirmation_required');
  }
  await assert.rejects(f.call('/users/admin/delete', 'POST', { confirmation: 'admin', expectedProfileVersion: 0 }), error => error.code === 'admin_protected');
  await assert.rejects(f.call('/users/student/delete', 'POST', { confirmation: 'student', expectedProfileVersion: 99 }), error => error.code === 'user_changed');
  await assert.rejects(f.call('/users/student/delete', 'POST', { confirmation: 'student', expectedProfileVersion: 0, role: 'student' }), error => error.code === 'invalid_request');
  assert.equal((await f.db.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action='user.deleted'").first()).n, 0);
  await f.db.prepare('UPDATE users SET username=NULL WHERE id=?').bind('student').run();
  assert.deepEqual(await f.call('/users/student/delete', 'POST', { confirmation: 'student', expectedProfileVersion: await f.version() }), { deleted: true, userId: 'student' });
  f.db.close();
});

test('deletion loses to actor/target changes before its transaction and rollback prevents a false deletion audit', async () => {
  for (const race of ['actor-revoked', 'actor-demoted', 'promoted', 'renamed', 'failure']) {
    const f = await fixture(); await seedLinked(f.db, 'student', { content: true });
    beforeBatch(f.db, async () => {
      if (race === 'actor-revoked') await f.db.prepare("DELETE FROM sessions WHERE token_hash='admin-session'").run();
      else if (race === 'actor-demoted') await f.db.prepare("UPDATE users SET role='student' WHERE id='admin'").run();
      else if (race === 'promoted') await f.db.prepare("UPDATE users SET role='admin' WHERE id='student'").run();
      else if (race === 'renamed') await f.db.prepare("UPDATE users SET username='new_name' WHERE id='student'").run();
      else await f.db.exec("CREATE TRIGGER refuse_delete BEFORE DELETE ON users WHEN OLD.id='student' BEGIN SELECT RAISE(ABORT, 'test delete failure'); END;");
    });
    await assert.rejects(f.call('/users/student/delete', 'POST', { confirmation: 'student_name', expectedProfileVersion: 0 }),
      error => ['admin_required', 'admin_protected', 'user_changed'].includes(error.code) || /test delete failure/.test(error.message), race);
    assert.ok(await f.db.prepare('SELECT id FROM users WHERE id=?').bind('student').first());
    assert.equal(await count(f.db, 'progress'), 1, race); assert.equal(await count(f.db, 'sessions'), 2, race);
    assert.equal((await f.db.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action='user.deleted'").first()).n, 0, race);
    assert.deepEqual(f.db.sqlite.prepare('PRAGMA foreign_key_check').all(), [], race);
    f.db.close();
  }
});

test('reset/delete routes retain JSON, same-origin, CSRF and role protections in the real API', async () => {
  const f = await fixture(), api = createApiHandler({ now: () => NOW, fetchImpl: f.fetchImpl });
  async function identity(id) {
    const user = await f.db.prepare('SELECT * FROM users WHERE id=?').bind(id).first();
    const response = await signIn(user, f.env, NOW), data = await response.json();
    return { cookie: response.headers.getSetCookie().map(header => header.split(';')[0]).join('; '), csrf: data.csrfToken };
  }
  const admin = await identity('admin'), student = await identity('student');
  for (const [path, body] of [['reset-password', { password: NEW_PASSWORD, expectedProfileVersion: 0 }], ['delete', { confirmation: 'student_name', expectedProfileVersion: 0 }]]) {
    for (const [actor, extra, expected] of [[admin, { 'x-csrf-token': '' }, 403], [admin, { origin: 'https://attacker.test' }, 403],
      [admin, { 'content-type': 'text/plain' }, 415], [student, {}, 403]]) {
      const response = await api(new Request(`https://ahabito.example/api/admin/users/student/${path}`, { method: 'POST',
        headers: { origin: f.env.APP_ORIGIN, cookie: actor.cookie, 'x-csrf-token': actor.csrf, 'content-type': 'application/json', ...extra }, body: JSON.stringify(body) }), f.env);
      assert.equal(response.status, expected, path); assert.equal(response.headers.get('cache-control'), 'no-store');
    }
  }
  assert.equal(f.kdfCalls, 0);
  assert.equal((await f.db.prepare('SELECT COUNT(*) AS n FROM users').first()).n, 3);
  assert.equal((await f.db.prepare('SELECT COUNT(*) AS n FROM audit_log').first()).n, 0);
  f.db.close();
});
