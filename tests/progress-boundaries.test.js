import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createD1 } from './helpers/d1.js';
import { createApiHandler } from '../server/api.js';
import { signIn } from '../server/auth.js';
import { freshState } from '../dist/model.js';
import { lessons } from '../dist/content.js';
import { cleanLearningState } from '../server/progress.js';
import { assertProgressBudget, MAX_COURSE_EVENTS, MAX_PROGRESS_REPLAY_WORK } from '../server/progress-budget.js';
import { createCourse, currentCourseStep, continueCourseTheory, selectCourseAnswer, checkCourse,
  confirmCourseWritten, advanceCourse, completeCourse } from '../dist/course.js';

const ORIGIN = 'https://progress.example', NOW = 1_800_000_000_000;
async function fixture({ throughMigration = Infinity } = {}) {
  const db = createD1({ throughMigration });
  let now = NOW;
  const env = { ACCOUNTS_DB: db, APP_ORIGIN: ORIGIN };
  const api = createApiHandler({ now: () => now });
  const browsers = {};
  for (const [id, role] of [['student', 'student'], ['admin', 'admin']]) {
    await db.prepare("INSERT INTO users(id,display_name,role,status,created_at,last_seen_at) VALUES(?,?,?,'active',?,?)").bind(id, id, role, now, now).run();
    const row = await db.prepare('SELECT * FROM users WHERE id=?').bind(id).first();
    const login = await signIn(row, env, now), data = await login.json();
    const cookie = login.headers.getSetCookie().map(value => value.split(';')[0]).join('; ');
    const headers = { cookie, origin: ORIGIN, 'content-type': 'application/json', 'x-csrf-token': data.csrfToken };
    browsers[id] = { headers, async call(path, method = 'GET', body) {
      const response = await api(new Request(ORIGIN + path, { method, headers,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }) }), env);
      return { status: response.status, data: await response.json() };
    } };
  }
  return { db, api, env, ...browsers, advance: ms => { now += ms; } };
}

function completedState() {
  const lesson = lessons.find(item => item.id === 'algebra-8-square-roots');
  let course = createCourse(lesson, 123);
  for (let steps = 0; steps < 100 && course.phase !== 'complete'; steps++) {
    if (course.phase === 'theory') course = continueCourseTheory(course, lesson);
    else if (course.phase === 'question') {
      const q = currentCourseStep(course, lesson).question;
      const choice = q.inputMode === 'written' ? 'Использую подходящее правило и проверяю условия.'
        : q.inputMode === 'text' ? String(q.expectedAnswer ?? q.answerSpec?.value ?? q.acceptedAnswers[0]) : q.answer;
      course = checkCourse(selectCourseAnswer(course, choice, lesson, q.id), lesson, q.id);
    } else if (course.phase === 'self-check') course = confirmCourseWritten(course, lesson);
    else if (course.phase === 'feedback') course = advanceCourse(course, lesson);
    else if (course.phase === 'ready') course = completeCourse(course, lesson);
    else assert.fail(course.phase);
  }
  assert.equal(course.phase, 'complete');
  return { ...freshState(), grade: 8, progress: { [lesson.id]: { completedAt: NOW, dueAt: NOW + 10000,
    courseEvidence: { version: course.version, seed: course.seed, recipeRevision: course.recipeRevision,
      at: NOW, transcript: course.events } } } };
}

test('held progress bodies cannot commit after logout, revocation, blocking or expiry, on insert and update', async () => {
  for (const existing of [false, true]) for (const action of ['logout', 'revoke', 'block', 'expire']) {
    const f = await fixture();
    if (existing) assert.equal((await f.student.call('/api/account/progress', 'PUT', { state: freshState(), expectedRevision: 0 })).status, 200);
    const before = await f.db.prepare('SELECT * FROM progress WHERE user_id=?').bind('student').first();
    let signalAuthenticated;
    const authenticated = new Promise(resolve => { signalAuthenticated = resolve; });
    const prepare = f.db.prepare.bind(f.db);
    f.db.prepare = sql => {
      const wrap = statement => ({ ...statement, bind: (...args) => wrap(statement.bind(...args)),
        first: async (...args) => { const result = await statement.first(...args); signalAuthenticated(); return result; } });
      return sql.includes('SELECT u.*, s.csrf_hash') ? wrap(prepare(sql)) : prepare(sql);
    };
    let stream;
    const body = new ReadableStream({ start(controller) { stream = controller; controller.enqueue(new TextEncoder().encode('{')); } });
    const pending = f.api(new Request(ORIGIN + '/api/account/progress', { method: 'PUT', headers: f.student.headers, body, duplex: 'half' }), f.env);
    await authenticated;
    await new Promise(resolve => setImmediate(resolve));
    if (action === 'logout') assert.equal((await f.student.call('/api/auth/logout', 'POST', {})).status, 200);
    if (action === 'revoke') await f.db.prepare('DELETE FROM sessions WHERE user_id=?').bind('student').run();
    if (action === 'block') await f.db.prepare("UPDATE users SET status='blocked' WHERE id='student'").run();
    if (action === 'expire') f.advance(31 * 86400000);
    stream.enqueue(new TextEncoder().encode(JSON.stringify({ state: { ...freshState(), grade: 11 }, expectedRevision: existing ? 1 : 0 }).slice(1)));
    stream.close();
    const response = await pending;
    assert.equal(response.status, 401, `${existing}/${action}`);
    assert.deepEqual(await f.db.prepare('SELECT * FROM progress WHERE user_id=?').bind('student').first(), before);
    f.db.close();
  }
});

test('revocation and replacement sessions immediately before the batch cannot authorize the original token', async () => {
  for (const existing of [false, true]) for (const replacement of [false, true]) {
    const f = await fixture();
    if (existing) await f.student.call('/api/account/progress', 'PUT', { state: freshState(), expectedRevision: 0 });
    const before = await f.db.prepare('SELECT * FROM progress WHERE user_id=?').bind('student').first();
    const cached = await f.db.prepare('SELECT * FROM progress_summaries WHERE user_id=?').bind('student').first();
    const batch = f.db.batch.bind(f.db);
    f.db.batch = async statements => {
      f.db.batch = batch;
      await f.db.prepare('DELETE FROM sessions WHERE user_id=?').bind('student').run();
      if (replacement) await signIn(await f.db.prepare('SELECT * FROM users WHERE id=?').bind('student').first(), f.env, NOW);
      return batch(statements);
    };
    const result = await f.student.call('/api/account/progress', 'PUT', { state: { ...freshState(), grade: 11 }, expectedRevision: existing ? 1 : 0 });
    assert.equal(result.status, 401);
    assert.deepEqual(await f.db.prepare('SELECT * FROM progress WHERE user_id=?').bind('student').first(), before);
    assert.deepEqual(await f.db.prepare('SELECT * FROM progress_summaries WHERE user_id=?').bind('student').first(), cached);
    f.db.close();
  }
});

test('cumulative preflight preserves the 20k course contract and rejects aggregate/alias work before replay', () => {
  const first = lessons[0].id, second = lessons[1].id;
  const events = Array(MAX_COURSE_EVENTS).fill({ type: 'help', stepId: 'untrusted' });
  assert.equal(assertProgressBudget({ progress: { [first]: { courseEvidence: { transcript: events } } } }), MAX_PROGRESS_REPLAY_WORK);
  let inspected = false;
  const dangerousEvent = { get type() { inspected = true; throw new Error('Replay should not run'); } };
  const tooMany = { ...freshState(), progress: {
    [first]: { completedAt: NOW, dueAt: NOW, courseEvidence: { version: 2, at: NOW, transcript: Array(10001).fill(dangerousEvent) } },
    [second]: { completedAt: NOW, dueAt: NOW, courseEvidence: { version: 2, at: NOW, transcript: Array(10000).fill(dangerousEvent) } },
  } };
  assert.throws(() => cleanLearningState(tooMany), error => error.code === 'progress_too_complex');
  assert.equal(inspected, false);
  assert.throws(() => assertProgressBudget({ progress: { [first]: { courseEvidence: { transcript: Array(20001) } } } }), error => error.status === 413);
  const draft = { lessonId: first, course: { events } };
  assert.throws(() => assertProgressBudget({ drafts: { [first]: draft }, draft: { ...draft, updatedAt: 2 } }), error => error.code === 'progress_too_complex');
});

test('progress and server-derived summary commit atomically; spoofed summaries and stale writes cannot inflate counts', async () => {
  const f = await fixture(), state = completedState();
  state.summary = { completedCount: 9999 }; state.progressSummary = { completedCount: 9999 };
  const saved = await f.student.call('/api/account/progress', 'PUT', { state, expectedRevision: 0 });
  assert.equal(saved.status, 200); assert.equal(saved.data.state.summary, undefined);
  const cached = await f.db.prepare('SELECT * FROM progress_summaries').first();
  assert.equal(cached.completed_count, 1); assert.equal(cached.progress_revision, 1);
  assert.doesNotMatch(cached.summary_json, /transcript|answers|birthDate/);
  assert.equal((await f.admin.call('/api/admin/overview')).data.completedLessons, 1);
  assert.equal((await f.admin.call('/api/admin/overview')).data.progressSummariesPending, 0);
  assert.equal((await f.student.call('/api/account/progress', 'PUT', { state: freshState(), expectedRevision: 0 })).status, 409);
  assert.deepEqual(await f.db.prepare('SELECT * FROM progress_summaries').first(), cached);
  await f.db.exec("CREATE TRIGGER fail_summary BEFORE INSERT ON progress_summaries BEGIN SELECT RAISE(ABORT,'test failure'); END;");
  assert.equal((await f.student.call('/api/account/progress', 'PUT', { state: freshState(), expectedRevision: 1 })).status, 500);
  assert.equal((await f.db.prepare('SELECT revision FROM progress').first()).revision, 1);
  assert.deepEqual(await f.db.prepare('SELECT * FROM progress_summaries').first(), cached);
  f.db.close();
});

test('legacy summaries rebuild one row explicitly and overview never selects histories', async () => {
  const f = await fixture(), state = completedState();
  await f.db.prepare('INSERT INTO progress VALUES(?,?,?,?)').bind('student', JSON.stringify(state), 7, NOW).run();
  const prepare = f.db.prepare.bind(f.db), sql = [];
  f.db.prepare = query => { sql.push(query); return prepare(query); };
  const pending = await f.admin.call('/api/admin/overview');
  assert.equal(pending.data.progressSummariesPending, 1); assert.equal(pending.data.completedLessons, 0);
  assert.ok(sql.every(query => !query.includes('state_json')));
  const detail = await f.admin.call('/api/admin/users/student');
  assert.equal(detail.data.progress.summaryPending, true); assert.equal(detail.data.progress.completedCount, null);
  assert.equal((await f.student.call('/api/admin/progress-summaries/rebuild', 'POST', {})).status, 403);
  const rebuilt = await f.admin.call('/api/admin/progress-summaries/rebuild', 'POST', {});
  assert.equal(rebuilt.status, 200); assert.equal(rebuilt.data.processed, 1); assert.equal(rebuilt.data.nextCursor, 'student');
  assert.equal((await f.admin.call('/api/admin/overview')).data.completedLessons, 1);
  assert.equal((await f.admin.call('/api/admin/overview')).data.progressSummariesPending, 0);
  assert.equal((await f.admin.call('/api/admin/users/student')).data.progress.completedCount, 1);
  assert.equal((await f.admin.call('/api/admin/progress-summaries/rebuild', 'POST', { afterId: 'student' })).data.nextCursor, null);
  assert.equal((await f.db.prepare('SELECT revision FROM progress').first()).revision, 7);
  f.db.close();
});

test('summary backfill loses to a concurrent progress write and profile edits preserve the cached completion count', async () => {
  const f = await fixture(), state = completedState();
  await f.db.prepare('INSERT INTO progress VALUES(?,?,?,?)').bind('student', JSON.stringify(state), 7, NOW).run();
  const prepare = f.db.prepare.bind(f.db);
  let inject = true;
  f.db.prepare = query => {
    const wrap = statement => ({ ...statement, bind: (...args) => wrap(statement.bind(...args)), run: async () => {
      if (inject) { inject = false; await prepare('UPDATE progress SET revision=8,state_json=? WHERE user_id=?').bind(JSON.stringify(freshState()), 'student').run(); }
      return statement.run();
    } });
    return query.startsWith('INSERT INTO progress_summaries') ? wrap(prepare(query)) : prepare(query);
  };
  const lost = await f.admin.call('/api/admin/progress-summaries/rebuild', 'POST', {});
  assert.equal(lost.data.processed, 0); assert.equal((await f.db.prepare('SELECT COUNT(*) AS n FROM progress_summaries').first()).n, 0);
  assert.equal((await f.student.call('/api/account/progress', 'PUT', { state, expectedRevision: 8 })).status, 200);
  const detail = (await f.admin.call('/api/admin/users/student')).data;
  const edited = await f.admin.call('/api/admin/users/student/profile', 'PATCH', { username: null, displayName: 'New name', grade: 9,
    expectedProfileVersion: detail.user.profileVersion, expectedProgressRevision: detail.progress.revision });
  assert.equal(edited.status, 200); assert.equal(edited.data.progress.completedCount, 1); assert.equal(edited.data.progress.grade, 9);
  const cached = await f.db.prepare('SELECT * FROM progress_summaries').first();
  assert.equal(cached.progress_revision, edited.data.progress.revision); assert.equal(cached.completed_count, 1);
  f.db.close();
});

test('summary backfill rechecks original administrator authorization at the write', async () => {
  for (const change of ['revocation', 'demotion']) {
    const f = await fixture();
    await f.db.prepare('INSERT INTO progress VALUES(?,?,?,?)').bind('student', JSON.stringify(completedState()), 7, NOW).run();
    const prepare = f.db.prepare.bind(f.db);
    let injected = false;
    f.db.prepare = query => {
      const wrap = statement => ({ ...statement, bind: (...args) => wrap(statement.bind(...args)), run: async () => {
        if (!injected) {
          injected = true;
          await prepare(change === 'revocation' ? "DELETE FROM sessions WHERE user_id='admin'" : "UPDATE users SET role='student' WHERE id='admin'").run();
        }
        return statement.run();
      } });
      return query.startsWith('INSERT INTO progress_summaries') ? wrap(prepare(query)) : prepare(query);
    };
    const result = await f.admin.call('/api/admin/progress-summaries/rebuild', 'POST', {});
    assert.equal(result.status, 403);
    assert.equal((await f.db.prepare('SELECT COUNT(*) AS n FROM progress_summaries').first()).n, 0);
    assert.equal((await f.db.prepare('SELECT revision FROM progress').first()).revision, 7);
    f.db.close();
  }
});

test('additive summary migration preserves populated progress, credentials, identity and foreign keys', async () => {
  const f = await fixture({ throughMigration: 4 });
  await f.db.prepare('INSERT INTO progress VALUES(?,?,?,?)').bind('student', JSON.stringify(completedState()), 5, NOW).run();
  const before = {};
  for (const table of ['users', 'sessions', 'progress']) before[table] = f.db.sqlite.prepare(`SELECT * FROM ${table}`).all().map(row => ({ ...row }));
  f.db.sqlite.exec(readFileSync(new URL('../migrations/0005_progress_summaries.sql', import.meta.url), 'utf8'));
  for (const table of Object.keys(before)) assert.deepEqual(f.db.sqlite.prepare(`SELECT * FROM ${table}`).all().map(row => ({ ...row })), before[table]);
  assert.deepEqual(f.db.sqlite.prepare('PRAGMA foreign_key_check').all(), []);
  assert.equal((await f.db.prepare('SELECT COUNT(*) AS n FROM progress_summaries').first()).n, 0);
  f.db.close();
});
