import test from 'node:test';
import assert from 'node:assert/strict';
import { createD1 } from './helpers/d1.js';
import { handleAdmin, publicGuides } from '../server/admin.js';
import { lessons } from '../dist/content.js';
import { createApiHandler } from '../server/api.js';
import { signIn } from '../server/auth.js';

const NOW = 1_800_000_000_000;
const admin = { id: 'admin', role: 'admin', status: 'active' };
const student = { id: 'student', role: 'student', status: 'active' };

async function seed(db, id, role = 'student', name = id, time = NOW) {
  await db.prepare(`INSERT INTO users (id, display_name, email, password_hash, role, status, created_at, last_seen_at)
    VALUES (?, ?, ?, 'private-password-hash', ?, 'active', ?, ?)`).bind(id, name, `${id}@example.com`, role, time, time).run();
}

async function setup() {
  const db = createD1();
  await seed(db, admin.id, 'admin');
  await seed(db, student.id);
  const env = { ACCOUNTS_DB: db };
  async function call(path, { method = 'GET', body, user = admin } = {}) {
    const request = new Request(`https://ahabito.example/api/admin${path}`, { method });
    const response = await handleAdmin(request, env, { user, body, url: new URL(request.url), now: NOW });
    assert.equal(response.headers.get('cache-control'), 'no-store');
    return response.json();
  }
  return { db, env, call };
}

test('every admin route refuses anonymous, student, and blocked administrator contexts', async () => {
  const { call } = await setup();
  for (const path of ['/overview', '/users', '/users/student', '/users/student/profile', '/users/student/revoke-sessions', '/audit', '/lessons', `/lessons/${lessons[0].id}`]) {
    await assert.rejects(call(path, { user: null }), error => error.status === 401);
    await assert.rejects(call(path, { user: student }), error => error.status === 403);
    await assert.rejects(call(path, { user: { ...admin, status: 'blocked' } }), error => error.status === 403);
  }
  await assert.rejects(call('/users/admin', { user: student, method: 'PATCH', body: { status: 'blocked' } }), error => error.status === 403);
});

test('administrators can find a nickname that differs from the learner profile name', async () => {
  const { db, call } = await setup();
  await db.prepare('UPDATE users SET username = ?, display_name = ? WHERE id = ?')
    .bind('math_learner', 'Алия', student.id).run();
  const list = await call('/users?q=MATH_learner');
  assert.equal(list.total, 1);
  assert.equal(list.users[0].id, student.id);
  assert.equal(list.users[0].username, 'math_learner');
  assert.equal(list.users[0].displayName, 'Алия');
  assert.equal((await call('/users/student')).user.username, 'math_learner');
  assert.doesNotMatch(JSON.stringify(list), /password_hash|private-password-hash/);
});

test('user DTOs contain no password hash or complete learner state; malformed mastery cannot inflate progress', async () => {
  const { db, call } = await setup();
  const lesson = lessons[0];
  const state = { version: 1, grade: 9, role: 'admin', password: 'secret', progress: {
    [lesson.id]: { completedAt: NOW, dueAt: NOW, courseEvidence: { version: 2, at: NOW, total: 999, correct: 999, helped: 0, transcript: [] } },
  } };
  await db.prepare('INSERT INTO progress (user_id, state_json, revision, updated_at) VALUES (?, ?, 1, ?)').bind(student.id, JSON.stringify(state), NOW).run();
  const list = await call('/users');
  const found = list.users.find(user => user.id === student.id);
  assert.equal(found.grade, 9);
  assert.equal(found.completedCount, 0);
  assert.equal(found.role, 'student');
  assert.doesNotMatch(JSON.stringify(list), /private-password-hash|courseEvidence|"password"|state_json/);
  const detail = await call('/users/student');
  assert.equal(detail.progress.totalLessons, lessons.length);
  assert.equal(detail.progress.completedCount, 0);
  assert.equal(detail.progress.subjects.length, 2);
  assert.equal(detail.progress.subjects.reduce((sum, subject) => sum + subject.totalLessons, 0), lessons.length);
  const overview = await call('/overview');
  assert.equal(overview.totalUsers, 2);
  assert.equal(overview.adminUsers, 1);
  assert.equal(overview.completedLessons, 0);
});

test('blocking a student revokes every session and records an audit; administrator accounts are protected', async () => {
  const { db, call } = await setup();
  for (const [token, userId] of [['first', student.id], ['second', student.id], ['admin-token', admin.id]]) {
    await db.prepare('INSERT INTO sessions (token_hash, user_id, csrf_hash, created_at, expires_at) VALUES (?, ?, ?, ?, ?)').bind(token, userId, 'csrf', NOW, NOW + 10000).run();
  }
  const result = await call('/users/student', { method: 'PATCH', body: { status: 'blocked' } });
  assert.equal(result.user.status, 'blocked');
  assert.equal((await db.prepare('SELECT COUNT(*) AS count FROM sessions WHERE user_id = ?').bind(student.id).first()).count, 0);
  assert.equal((await db.prepare('SELECT COUNT(*) AS count FROM sessions WHERE user_id = ?').bind(admin.id).first()).count, 1);
  const audit = await db.prepare('SELECT actor_id, action, target_id FROM audit_log').all();
  assert.deepEqual(audit.results.map(row => ({ ...row })), [{ actor_id: admin.id, action: 'user.blocked', target_id: student.id }]);
  await assert.rejects(call('/users/admin', { method: 'PATCH', body: { status: 'blocked' } }), error => error.status === 403);
  await assert.rejects(call('/users/student', { method: 'PATCH', body: { status: 'active', role: 'admin' } }), error => error.status === 400);
  const restored = await call('/users/student', { method: 'PATCH', body: { status: 'active' } });
  assert.equal(restored.user.role, 'student');
  assert.equal(restored.user.status, 'active');
});

test('user searches bind SQL, escape wildcards, and paginate stable equal-timestamp results', async () => {
  const { db, call } = await setup();
  for (let index = 0; index < 52; index++) await seed(db, `user-${index.toString().padStart(2, '0')}`);
  await seed(db, 'literal', 'student', '100%_literal');
  const exact = await call('/users?q=%25_');
  assert.equal(exact.total, 1);
  assert.equal(exact.users[0].id, 'literal');
  const injection = await call(`/users?q=${encodeURIComponent("' OR 1=1 --")}`);
  assert.equal(injection.total, 0);
  const first = await call('/users');
  const second = await call(`/users?cursor=${encodeURIComponent(first.nextCursor)}`);
  assert.equal(first.users.length, 50);
  assert.equal(second.users.length, 5);
  assert.equal(new Set([...first.users, ...second.users].map(user => user.id)).size, 55);
  assert.equal(second.nextCursor, null);
  await assert.rejects(call('/users?cursor=not-json'), error => error.status === 400);
});

test('guide publication is atomic, preserves source examples, and exposes versioned public overrides', async () => {
  const { db, env, call } = await setup();
  const lesson = lessons[0];
  const initial = await call(`/lessons/${lesson.id}`);
  const guide = { ...initial.guide, heading: 'Новое объяснение', paragraphs: ['Первый абзац.'], example: { check: 'tampered' } };
  guide.sections = initial.guide.sections.map(section => ({ ...section, formula: 'tampered' }));
  const saved = await call(`/lessons/${lesson.id}`, { method: 'PUT', body: { guide, expectedVersion: 0 } });
  assert.equal(saved.version, 1);
  assert.equal(saved.guide.heading, guide.heading);
  assert.deepEqual(saved.guide.example, initial.guide.example);
  assert.ok(saved.guide.sections.every(section => section.formula !== 'tampered'));
  const published = await (await publicGuides(env)).json();
  assert.equal(published.revision, 1);
  assert.deepEqual(published.overrides[lesson.id], saved.guide);
  const edits = await db.prepare('SELECT actor_id, version FROM guide_revisions').all();
  assert.deepEqual(edits.results.map(row => ({ ...row })), [{ actor_id: admin.id, version: 1 }]);
  assert.equal((await call('/lessons')).lessons.find(item => item.id === lesson.id).version, 1);
});

test('a stale concurrent guide save changes neither content, global revision, audit, nor immutable history', async () => {
  const { db, env, call } = await setup();
  const path = `/lessons/${lessons[0].id}`;
  const initial = await call(path);
  const first = await call(path, { method: 'PUT', body: { guide: { ...initial.guide, heading: 'Первый редактор' }, expectedVersion: 0 } });
  await assert.rejects(call(path, { method: 'PUT', body: { guide: { ...initial.guide, heading: 'Устаревшая копия' }, expectedVersion: 0 } }), error => error.status === 409);
  assert.deepEqual(await call(path), first);
  assert.equal((await (await publicGuides(env)).json()).revision, 1);
  assert.equal((await db.prepare('SELECT COUNT(*) AS count FROM guide_revisions').first()).count, 1);
  assert.equal((await db.prepare('SELECT COUNT(*) AS count FROM audit_log').first()).count, 1);
  const second = await call(path, { method: 'PUT', body: { guide: { ...first.guide, heading: 'Свежая версия' }, expectedVersion: 1 } });
  assert.equal(second.version, 2);
  assert.equal((await (await publicGuides(env)).json()).revision, 2);
  assert.equal((await db.prepare('SELECT COUNT(*) AS count FROM guide_revisions').first()).count, 2);
});

test('editor validates section count, required text, text caps, unknown lessons, and explicit versions before writing', async () => {
  const { db, call } = await setup();
  const path = `/lessons/${lessons[0].id}`;
  const { guide } = await call(path);
  for (const invalid of [
    { ...guide, sections: [] }, { ...guide, paragraphs: [] }, { ...guide, heading: '   ' },
    { ...guide, heading: 'x'.repeat(241) }, { ...guide, paragraphs: ['x'.repeat(5001)] },
    { ...guide, sections: guide.sections.map(section => ({ ...section, body: '\u0000' })) },
  ]) {
    await assert.rejects(call(path, { method: 'PUT', body: { guide: invalid, expectedVersion: 0 } }), error => error.status === 400);
  }
  await assert.rejects(call(path, { method: 'PUT', body: { guide } }), error => error.status === 400);
  await assert.rejects(call(path, { method: 'PUT', body: { guide, expectedVersion: 12 } }), error => error.status === 409);
  await assert.rejects(call('/lessons/unknown', { method: 'PUT', body: { guide, expectedVersion: 0 } }), error => error.status === 404);
  assert.equal((await db.prepare('SELECT COUNT(*) AS count FROM lesson_guides').first()).count, 0);
  assert.equal((await db.prepare('SELECT COUNT(*) AS count FROM guide_revisions').first()).count, 0);
  assert.equal((await db.prepare('SELECT revision FROM content_meta WHERE id = 1').first()).revision, 0);
});

async function saveState(db, state, revision = 1) {
  await db.prepare('INSERT INTO progress(user_id,state_json,revision,updated_at) VALUES(?,?,?,?)')
    .bind(student.id, JSON.stringify(state), revision, NOW - 100).run();
}

const profileBody = detail => ({
  username: detail.user.username, displayName: detail.user.displayName, grade: detail.progress.grade,
  expectedProfileVersion: detail.user.profileVersion, expectedProgressRevision: detail.progress.revision,
});

async function addSession(db, token, userId = student.id, expires = NOW + 1000) {
  await db.prepare('INSERT INTO sessions(token_hash,user_id,csrf_hash,created_at,expires_at) VALUES(?,?,?,?,?)')
    .bind(token, userId, 'private-csrf-hash', NOW - 100, expires).run();
}

function beforeNextBatch(db, change) {
  const batch = db.batch.bind(db);
  db.batch = async statements => {
    db.batch = batch;
    await change();
    return batch(statements);
  };
}

test('directory combines status, role, grade and literal search filters; missing or malformed grade remains null', async () => {
  const { db, call } = await setup();
  await seed(db, 'pending-user');
  await seed(db, 'blocked-user');
  await db.prepare("UPDATE users SET status='pending' WHERE id='pending-user'").run();
  await db.prepare("UPDATE users SET status='blocked' WHERE id='blocked-user'").run();
  await saveState(db, { version: 1, grade: 9, progress: {} });
  await db.prepare("INSERT INTO progress VALUES('blocked-user','not-json',1,?)").bind(NOW).run();
  assert.equal((await call('/users?status=active&role=student&grade=9&q=student')).total, 1);
  assert.equal((await call('/users?status=active&role=student&grade=8')).total, 0);
  assert.equal((await call('/users?status=pending')).users[0].id, 'pending-user');
  const absent = await call('/users?grade=none');
  assert.equal(absent.total, 3);
  assert.ok(absent.users.every(user => user.grade === null));
  assert.equal((await call('/users/admin')).progress.grade, null);
  for (const query of ['status=deleted', 'role=owner', 'grade=12', 'grade=09', 'grade=9 OR 1=1']) {
    await assert.rejects(call(`/users?${query}`), error => error.code === 'invalid_filter');
  }
});

test('detail exposes only safe lesson summaries, exact dates, live session count and protected capabilities', async () => {
  const { db, call } = await setup(), lesson = lessons[0];
  await saveState(db, {
    version: 1, grade: 8, learner: { profile: { country: 'private country', notes: 'private profile' } },
    drafts: { [lesson.id]: { lessonId: lesson.id, updatedAt: NOW - 50, notes: 'private notes', answers: ['private answer'] } },
    progress: { [lessons[1].id]: { completedAt: NOW - 100, dueAt: NOW + 100, reviewCount: 3 } },
  }, 7);
  await addSession(db, 'private-token-one');
  await addSession(db, 'private-token-two');
  await addSession(db, 'expired-token', student.id, NOW);
  const detail = await call('/users/student');
  assert.equal(detail.user.createdAt, NOW);
  assert.equal(detail.user.lastSeenAt, NOW);
  assert.equal(detail.progress.updatedAt, NOW - 100);
  assert.equal(detail.progress.revision, 7);
  assert.equal(detail.sessions.activeCount, 2);
  assert.equal(detail.progress.completedLessons, 0);
  assert.equal(detail.progress.inProgressLessons, 2);
  const started = detail.progress.lessons.find(item => item.id === lesson.id);
  assert.equal(started.status, 'in_progress');
  assert.equal(started.updatedAt, NOW - 50);
  assert.equal(started.completedAt, null);
  assert.equal(detail.progress.lessons.find(item => item.id === lessons[1].id).reviewCount, 3);
  assert.deepEqual(detail.capabilities, { canEdit: true, canChangeStatus: true, canRevokeSessions: true, canResetPassword: false, canDelete: true });
  assert.deepEqual((await call('/users/admin')).capabilities, { canEdit: false, canChangeStatus: false, canRevokeSessions: false, canResetPassword: false, canDelete: false });
  assert.doesNotMatch(JSON.stringify(detail), /private-|private notes|private answer|private country|private profile|password_hash|csrf_hash|token_hash|transcript|state_json|"drafts"|"answers"/);
});

test('profile edit preserves complete stored state while keeping name and grade coherent and invalidating stale learner writes', async () => {
  const { db, call } = await setup();
  const state = {
    version: 1, grade: 7, progress: { saved: { evidence: ['untouched'] } },
    learner: {
      onboarded: true, profile: { name: 'Before', grade: 7, country: 'KG', goal: 'habit' },
      setup: { name: 'Before', grade: 7, step: 4 },
      assessment: { grade: 7, answers: [1, 2] }, assessmentDraft: { grade: 7, answers: [3] },
    },
    drafts: { saved: { notes: { line: 'private note' }, answers: [0, 3], course: { events: ['untouched'] } } },
    draft: { lessonId: 'legacy', notes: 'untouched' }, futureField: { retained: true },
  };
  await saveState(db, state, 4);
  const before = await call('/users/student');
  const body = { ...profileBody(before), username: '  New_Nick  ', displayName: '  Алия  ', grade: 9 };
  const saved = await call('/users/student/profile', { method: 'PATCH', body });
  assert.equal(saved.user.username, 'new_nick');
  assert.equal(saved.user.displayName, 'Алия');
  assert.equal(saved.user.role, 'student');
  assert.equal(saved.user.profileVersion, before.user.profileVersion + 1);
  assert.equal(saved.progress.revision, 5);
  assert.equal(saved.progress.grade, 9);
  const stored = JSON.parse((await db.prepare('SELECT state_json FROM progress WHERE user_id=?').bind(student.id).first()).state_json);
  const expected = structuredClone(state);
  expected.grade = 9;
  for (const field of ['profile', 'setup']) Object.assign(expected.learner[field], { name: 'Алия', grade: 9 });
  assert.deepEqual(stored, expected);
  const audit = await call('/audit?targetId=student');
  assert.equal(audit.entries[0].action, 'user.profile_updated');
  assert.deepEqual(audit.entries[0].changes, {
    username: { before: null, after: 'new_nick' }, displayName: { before: 'student', after: 'Алия' }, grade: { before: 7, after: 9 },
  });
  assert.equal(audit.entries[0].actor.name, 'admin');
  assert.equal(audit.entries[0].target.name, 'Алия');
  assert.doesNotMatch(JSON.stringify(audit), /private note|untouched|answers|futureField/);
  const oldSave = await db.prepare('UPDATE progress SET state_json=? WHERE user_id=? AND revision=?').bind('{}', student.id, 4).run();
  assert.equal(oldSave.meta.changes, 0);
});

test('legacy empty profiles retain null fields; a chosen grade creates initial state without onboarding the user', async () => {
  const { db, call } = await setup();
  let detail = await call('/users/student');
  assert.equal(detail.progress.revision, 0);
  detail = await call('/users/student/profile', { method: 'PATCH', body: { ...profileBody(detail), displayName: 'Legacy learner' } });
  assert.equal(detail.user.username, null);
  assert.equal(detail.progress.grade, null);
  assert.equal(detail.progress.revision, 0);
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM progress').first()).n, 0);
  detail = await call('/users/student/profile', { method: 'PATCH', body: { ...profileBody(detail), grade: 10 } });
  assert.equal(detail.progress.revision, 1);
  const state = JSON.parse((await db.prepare('SELECT state_json FROM progress WHERE user_id=?').bind(student.id).first()).state_json);
  assert.equal(state.grade, 10);
  assert.equal(state.learner.setup.grade, 10);
  assert.equal(state.learner.setup.name, 'Legacy learner');
  assert.equal(state.learner.onboarded, false);
});

test('profile validation rejects privilege fields, bad names/grades/nicknames and protected administrators without mutations', async () => {
  const { db, call } = await setup(), initial = await call('/users/student');
  const valid = { ...profileBody(initial), username: 'student_nick', grade: 7 };
  for (const extra of [
    { role: 'admin' }, { status: 'blocked' }, { displayName: '' }, { displayName: 'x'.repeat(41) },
    { displayName: 'name\nline' }, { grade: 12 }, { grade: '7' }, { username: 'bad/name' },
    { username: '用户' }, { expectedProfileVersion: -1 }, { expectedProgressRevision: 0.5 },
  ]) await assert.rejects(call('/users/student/profile', { method: 'PATCH', body: { ...valid, ...extra } }), error => error.status === 400);
  await assert.rejects(call('/users/admin/profile', { method: 'PATCH', body: { ...profileBody(await call('/users/admin')), username: 'admin_nick' } }), error => error.code === 'admin_protected');
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM audit_log').first()).n, 0);
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM progress').first()).n, 0);
  assert.equal((await call('/users/student')).user.profileVersion, initial.user.profileVersion);
});

test('profile stale versions and a racing learner save cause no partial account edit or audit', async () => {
  const { db, call } = await setup();
  await saveState(db, { version: 1, grade: 7, drafts: {} });
  const detail = await call('/users/student'), body = { ...profileBody(detail), username: 'race_nick', displayName: 'Changed', grade: 8 };
  await db.prepare('UPDATE users SET display_name=? WHERE id=?').bind('Other administrator', student.id).run();
  await assert.rejects(call('/users/student/profile', { method: 'PATCH', body }), error => error.code === 'user_changed');
  const next = { ...body, ...profileBody(await call('/users/student')), displayName: 'Changed', grade: 8 };
  beforeNextBatch(db, () => db.prepare('UPDATE progress SET revision=revision+1,state_json=? WHERE user_id=?')
    .bind(JSON.stringify({ version: 1, grade: 7, drafts: { fresh: { notes: 'new learner work' } } }), student.id).run());
  await assert.rejects(call('/users/student/profile', { method: 'PATCH', body: next }), error => error.code === 'revision_conflict');
  const after = await call('/users/student');
  assert.equal(after.user.displayName, 'Other administrator');
  assert.equal(after.user.username, null);
  assert.equal(after.progress.revision, 2);
  assert.equal(after.progress.grade, 7);
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM audit_log').first()).n, 0);
  assert.match((await db.prepare('SELECT state_json FROM progress').first()).state_json, /new learner work/);
});

test('a progress write failure rolls back profile changes and audit in the same transaction', async () => {
  const { db, call } = await setup(), detail = await call('/users/student');
  await db.exec("CREATE TRIGGER fail_progress BEFORE INSERT ON progress BEGIN SELECT RAISE(ABORT, 'test write failure'); END;");
  await assert.rejects(call('/users/student/profile', { method: 'PATCH', body: { ...profileBody(detail), username: 'rollback_nick', grade: 8 } }), /test write failure/);
  const user = await db.prepare('SELECT username,profile_version FROM users WHERE id=?').bind(student.id).first();
  assert.equal(user.username, null);
  assert.equal(user.profile_version, detail.user.profileVersion);
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM audit_log').first()).n, 0);
});

test('nickname collision includes a concurrent unique-index race, and credential writer changes invalidate admin versions', async () => {
  const { db, call } = await setup();
  await seed(db, 'other');
  const detail = await call('/users/student'), body = { ...profileBody(detail), username: 'Taken_Nick' };
  beforeNextBatch(db, () => db.prepare('UPDATE users SET username=? WHERE id=?').bind('taken_nick', 'other').run());
  await assert.rejects(call('/users/student/profile', { method: 'PATCH', body }), error => error.status === 409 && error.code === 'username_taken');
  assert.equal((await call('/users/student')).user.username, null);
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM audit_log').first()).n, 0);
  await db.prepare('UPDATE users SET username=? WHERE id=?').bind('self_changed', student.id).run();
  const changed = await call('/users/student');
  assert.equal(changed.user.profileVersion, detail.user.profileVersion + 1);
  await assert.rejects(call('/users/student/profile', { method: 'PATCH', body: { ...body, username: 'different_nick' } }), error => error.code === 'user_changed');
});

test('explicit session revocation deletes all target sessions, reports live count and audits without blocking or touching other users', async () => {
  const { db, call } = await setup();
  await addSession(db, 'student-live');
  await addSession(db, 'student-expired', student.id, NOW - 1);
  await addSession(db, 'admin-live', admin.id);
  const result = await call('/users/student/revoke-sessions', { method: 'POST', body: {} });
  assert.equal(result.revokedSessions, 1);
  assert.equal(result.sessions.activeCount, 0);
  assert.equal(result.user.status, 'active');
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM sessions WHERE user_id=?').bind(student.id).first()).n, 0);
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM sessions WHERE user_id=?').bind(admin.id).first()).n, 1);
  const event = (await call('/audit?action=user.sessions_revoked')).entries[0];
  assert.deepEqual(event.metadata, { revokedSessions: 1 });
  assert.equal(event.target.id, student.id);
  assert.doesNotMatch(JSON.stringify(event), /student-live|student-expired|csrf|token/);
  await assert.rejects(call('/users/admin/revoke-sessions', { method: 'POST', body: {} }), error => error.code === 'admin_protected');
  await assert.rejects(call('/users/student/revoke-sessions', { method: 'POST', body: { role: 'admin' } }), error => error.status === 400);
});

test('fresh database role and live-session checks reject stale admin contexts', async () => {
  const { db, call } = await setup();
  await db.prepare("UPDATE users SET role='student' WHERE id='admin'").run();
  await assert.rejects(call('/users'), error => error.code === 'admin_required');
  await db.prepare("UPDATE users SET role='admin' WHERE id='admin'").run();
  await assert.rejects(call('/audit', { user: { ...admin, token_hash: 'missing-session' } }), error => error.code === 'admin_required');
  await addSession(db, 'expired-admin', admin.id, NOW);
  await assert.rejects(call('/overview', { user: { ...admin, token_hash: 'expired-admin' } }), error => error.code === 'admin_required');
});

test('actor demotion or session revocation during each admin mutation prevents every write', async () => {
  for (const action of ['profile', 'status', 'revoke', 'guide']) {
    const { db, call } = await setup();
    await addSession(db, 'admin-session', admin.id);
    await addSession(db, 'student-session');
    const user = { ...admin, token_hash: 'admin-session' };
    const detail = await call('/users/student'), lessonPath = `/lessons/${lessons[0].id}`;
    const guide = (await call(lessonPath)).guide;
    beforeNextBatch(db, () => action === 'guide'
      ? db.prepare("UPDATE users SET role='student' WHERE id='admin'").run()
      : db.prepare("DELETE FROM sessions WHERE token_hash='admin-session'").run());
    const requests = {
      profile: ['/users/student/profile', 'PATCH', { ...profileBody(detail), displayName: 'Never saved', grade: 9 }],
      status: ['/users/student', 'PATCH', { status: 'blocked' }],
      revoke: ['/users/student/revoke-sessions', 'POST', {}],
      guide: [lessonPath, 'PUT', { guide, expectedVersion: 0 }],
    };
    const [path, method, body] = requests[action];
    await assert.rejects(call(path, { method, body, user }), error => error.code === 'admin_required', action);
    const target = await db.prepare('SELECT display_name,status,profile_version FROM users WHERE id=?').bind(student.id).first();
    assert.equal(target.display_name, 'student', action);
    assert.equal(target.status, 'active', action);
    assert.equal(target.profile_version, 0, action);
    assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM sessions WHERE user_id=?').bind(student.id).first()).n, 1, action);
    for (const table of ['audit_log', 'lesson_guides', 'guide_revisions', 'progress']) {
      assert.equal((await db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first()).n, 0, `${action}: ${table}`);
    }
    assert.equal((await db.prepare('SELECT revision FROM content_meta WHERE id=1').first()).revision, 0);
  }
});

test('a student promoted during a pending mutation gains administrator protection before any changes', async () => {
  const { db, call } = await setup(), detail = await call('/users/student');
  await addSession(db, 'student-session');
  beforeNextBatch(db, () => db.prepare("UPDATE users SET role='admin' WHERE id='student'").run());
  await assert.rejects(call('/users/student/profile', { method: 'PATCH', body: { ...profileBody(detail), displayName: 'Never saved', grade: 9 } }), error => error.code === 'admin_protected');
  assert.equal((await db.prepare('SELECT display_name FROM users WHERE id=?').bind(student.id).first()).display_name, 'student');
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM audit_log').first()).n, 0);
});

test('audit pagination handles equal timestamps, filters and old entries while dropping arbitrary secret metadata', async () => {
  const { db, call } = await setup();
  for (let index = 0; index < 54; index++) {
    await db.prepare('INSERT INTO audit_log(actor_id,action,target_id,created_at,metadata_json) VALUES(?,?,?,?,?)')
      .bind(admin.id, index % 2 ? 'user.profile_updated' : 'account_credentials_updated', student.id, NOW,
        JSON.stringify({ password: 'never disclose', token: 'never disclose', changes: { password: { before: 'private hash', after: 'private new hash' }, displayName: { before: 'Old', after: 'New' } }, revokedSessions: 3 })).run();
  }
  await db.prepare('INSERT INTO audit_log(actor_id,action,target_id,created_at) VALUES(NULL,?,?,?)').bind('legacy_event', 'unknown', NOW - 1).run();
  const first = await call('/audit'), second = await call(`/audit?cursor=${encodeURIComponent(first.nextCursor)}`);
  assert.equal(first.entries.length, 50);
  assert.equal(second.entries.length, 5);
  assert.equal(first.total, 55);
  assert.equal(new Set([...first.entries, ...second.entries].map(event => event.id)).size, 55);
  assert.equal(second.nextCursor, null);
  assert.equal(second.entries.at(-1).actor, null);
  assert.deepEqual(second.entries.at(-1).changes, {});
  assert.equal((await call('/audit?action=user.profile_updated&targetId=student')).total, 27);
  assert.equal((await call('/audit?targetId=unknown')).total, 1);
  assert.doesNotMatch(JSON.stringify(first), /password|token|never disclose|private hash/);
  await assert.rejects(call('/audit?cursor=bad'), error => error.code === 'invalid_cursor');
  await assert.rejects(call('/audit?action=a%20b'), error => error.code === 'invalid_filter');
  const lessonPath = `/lessons/${lessons[0].id}`, initial = await call(lessonPath);
  await call(lessonPath, { method: 'PUT', body: { ...initial, expectedVersion: 0 } });
  const event = (await call('/audit?action=guide.publish')).entries[0];
  assert.equal(event.target.title, lessons[0].title);
  assert.equal(event.target.username, undefined);
  assert.deepEqual(event.metadata, { previousVersion: 0, version: 1 });
});

test('outer API requires authenticated admin, same origin and CSRF on every new mutation', async () => {
  const { db, env, call } = await setup();
  const origin = 'https://ahabito.example';
  env.APP_ORIGIN = origin;
  const api = createApiHandler({ now: () => NOW });
  async function session(id) {
    const user = await db.prepare('SELECT * FROM users WHERE id=?').bind(id).first();
    const response = await signIn(user, env, NOW), body = await response.json();
    return { cookie: response.headers.getSetCookie().map(value => value.split(';')[0]).join('; '), csrf: body.csrfToken };
  }
  const owner = await session(admin.id), learner = await session(student.id);
  const mutations = [
    ['/api/admin/users/student/profile', 'PATCH', { ...profileBody(await call('/users/student')), displayName: 'API change', grade: 9 }],
    ['/api/admin/users/student/revoke-sessions', 'POST', {}],
    ['/api/admin/users/student', 'PATCH', { status: 'blocked' }],
  ];
  async function request(path, method = 'GET', body, identity = owner, extra = {}) {
    const response = await api(new Request(`${origin}${path}`, {
      method, headers: { cookie: identity?.cookie || '', origin, 'content-type': 'application/json', 'x-csrf-token': identity?.csrf || '', ...extra },
      ...(body ? { body: JSON.stringify(body) } : {}),
    }), env);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    return response;
  }
  for (const [path, method, body] of mutations) {
    assert.equal((await request(path, method, body, owner, { 'x-csrf-token': '' })).status, 403);
    assert.equal((await request(path, method, body, owner, { origin: 'https://attacker.example' })).status, 403);
    assert.equal((await request(path, method, body, learner)).status, 403);
  }
  assert.equal((await request('/api/admin/audit', 'GET', undefined, null)).status, 401);
  assert.equal((await request('/api/admin/audit', 'GET', undefined, learner)).status, 403);
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM audit_log').first()).n, 0);
  const [path, method, body] = mutations[0];
  const response = await request(path, method, body);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).user.displayName, 'API change');
  assert.equal((await request('/api/admin/audit')).status, 200);
  await db.prepare("UPDATE users SET role='student' WHERE id='admin'").run();
  assert.equal((await request('/api/admin/audit')).status, 403);
});

test('admin profile editing shares Unicode canonicalization, search and collision rules with registration', async () => {
  const { db, call } = await setup();
  const before = await call('/users/student');
  const saved = await call('/users/student/profile', { method: 'PATCH', body: { ...profileBody(before), username: '  Анна   Иванова ', displayName: 'Анна' } });
  assert.equal(saved.user.username, 'анна иванова');
  assert.equal(saved.capabilities.canResetPassword, true);
  assert.equal((await call(`/users?q=${encodeURIComponent('АННА ИВАНОВА')}`)).users[0].id, student.id);
  await seed(db, 'second');
  await assert.rejects(call('/users/second/profile', { method: 'PATCH', body: { ...profileBody(await call('/users/second')), username: 'АННА ИВАНОВА' } }), error => error.code === 'username_taken');
  assert.equal((await call('/users/second')).user.username, null);
});
