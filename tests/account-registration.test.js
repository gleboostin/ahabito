import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openRailwayDatabase, migrateRailwayDatabase, deriveLocalPasswordKey } from '../server/railway-runtime.js';
import { handleApi } from '../server/api.js';
import { ensureAdminAccount } from '../server/admin-bootstrap.js';
import { executeAdaptive } from '../server/adaptive/api.ts';

const ORIGIN = 'https://app.example';
async function environment(extra = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'ahabito-accounts-'));
  const db = openRailwayDatabase(join(dir, 'db.sqlite'));
  await migrateRailwayDatabase(db);
  return { ACCOUNTS_DB: db, APP_ORIGIN: ORIGIN, PASSWORD_AUTH_ENABLED: 'true', PASSWORD_PEPPER: 'A'.repeat(43), PASSWORD_KDF: deriveLocalPasswordKey, ...extra };
}
function browser(env) {
  const jar = new Map();
  const cookieHeader = () => [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
  async function call(path, { method = 'GET', body } = {}) {
    const headers = { cookie: cookieHeader(), 'cf-connecting-ip': '203.0.113.7' };
    if (method !== 'GET') Object.assign(headers, { origin: ORIGIN, 'content-type': 'application/json', 'x-csrf-token': jar.get('__Host-ahabito_csrf') || '' });
    const response = await handleApi(new Request(ORIGIN + path, { method, headers, body: body ? JSON.stringify(body) : undefined }), env);
    for (const line of response.headers.getSetCookie()) { const [pair] = line.split(';'); const [k, v] = pair.split('='); if (v) jar.set(k, v); else jar.delete(k); }
    return { status: response.status, data: await response.json() };
  }
  return { call, async ready() { await call('/api/auth/session'); return this; } };
}
const profile = { grade: 9, birthDate: '2010-03-04', goal: 'exams', source: 'tiktok' };

test('registration with a profile creates the account, its starting progress and admin fields in one request', async () => {
  const env = await environment();
  const b = await browser(env).ready();
  const created = await b.call('/api/auth/username/register', { method: 'POST', body: { username: 'Аня', password: 'password12345', ...profile } });
  assert.equal(created.status, 201);
  assert.equal(created.data.progress.revision, 1);
  const learner = created.data.progress.state.learner;
  assert.equal(learner.onboarded, true);
  assert.deepEqual({ ...learner.profile }, { name: 'Аня', grade: 9, country: '', goal: 'exams', focus: 'both', birthDate: '2010-03-04' });
  assert.equal(learner.assessment, null);
  const row = env.ACCOUNTS_DB.raw.prepare('SELECT grade,birth_date,referral_source FROM users WHERE username=?').get('аня');
  assert.deepEqual({ ...row }, { grade: 9, birth_date: '2010-03-04', referral_source: 'tiktok' });
  const session = await b.call('/api/auth/session');
  assert.equal(session.data.progress.revision, 1, 'the session reply carries progress, no second request needed');
  assert.ok(env.ACCOUNTS_DB.raw.prepare('SELECT 1 FROM progress_summaries WHERE user_id=?').get(created.data.user.id), 'the new learner appears in the rating');
});

test('an invalid profile is rejected before an account is created', async () => {
  const env = await environment();
  const b = await browser(env).ready();
  for (const patch of [{ grade: 12 }, { birthDate: '2030-01-01' }, { goal: 'fame' }, { source: 'radio' }]) {
    const result = await b.call('/api/auth/username/register', { method: 'POST', body: { username: 'Борис', password: 'password12345', ...profile, ...patch } });
    assert.equal(result.status, 400);
    assert.equal(result.data.error, 'invalid_profile');
  }
  assert.equal(env.ACCOUNTS_DB.raw.prepare('SELECT COUNT(*) AS n FROM users').get().n, 0);
});

test('teacher registration requests approval without granting privileges', async () => {
  const env=await environment();
  env.ADAPTIVE_API=context=>executeAdaptive(env.ACCOUNTS_DB.raw,context);
  const b=await browser(env).ready();
  const created=await b.call('/api/auth/username/register',{method:'POST',body:{username:'Учитель',password:'password12345',accountType:'teacher',role:'admin'}});
  assert.equal(created.status,201);
  assert.equal(created.data.user.accountType,'teacher');
  assert.equal(created.data.user.role,'student');
  assert.equal(env.ACCOUNTS_DB.raw.prepare('SELECT status FROM teacher_access_requests WHERE user_id=?').get(created.data.user.id).status,'pending');
  assert.equal(env.ACCOUNTS_DB.raw.prepare('SELECT count(*) n FROM classroom_teachers WHERE user_id=?').get(created.data.user.id).n,0);
  assert.equal((await b.call('/api/adaptive/classroom/classes',{method:'POST',body:{title:'9А',grade:9}})).status,403);
  const session=await b.call('/api/auth/session');
  assert.equal(session.data.user.accountType,'teacher');
  assert.equal((await b.call('/api/adaptive/classroom/classes')).data.teacherRequest,'pending');
  env.ADMIN_USERNAME='operator'; env.ADMIN_PASSWORD='admin-password-for-tests';
  await ensureAdminAccount(env,{log() {}});
  const admin=await browser(env).ready();
  assert.equal((await admin.call('/api/auth/username/login',{method:'POST',body:{username:'operator',password:env.ADMIN_PASSWORD}})).status,200);
  assert.ok((await admin.call('/api/adaptive/classroom/classes')).data.pendingTeachers.some(row=>row.username==='учитель'));
  assert.equal((await admin.call('/api/adaptive/classroom/teacher',{method:'POST',body:{username:'учитель',action:'grant'}})).status,200);
  assert.equal((await b.call('/api/adaptive/classroom/classes')).data.isTeacher,true);
  assert.equal((await b.call('/api/adaptive/classroom/classes',{method:'POST',body:{title:'9А',grade:9}})).status,200);
  env.ACCOUNTS_DB.close();
});

test('sign-in returns the saved progress with the session', async () => {
  const env = await environment();
  const first = await browser(env).ready();
  await first.call('/api/auth/username/register', { method: 'POST', body: { username: 'Вика', password: 'password12345', ...profile } });
  const b = await browser(env).ready();
  const login = await b.call('/api/auth/username/login', { method: 'POST', body: { username: 'вика', password: 'password12345' } });
  assert.equal(login.status, 200);
  assert.equal(login.data.progress.state.learner.profile.grade, 9);
  assert.equal(login.data.progress.state.learner.assessment, null, 'the client sees the test is still missing');
});

test('the admin account comes from ADMIN_USERNAME and ADMIN_PASSWORD and can open the admin API', async () => {
  const env = await environment({ ADMIN_USERNAME: 'admin', ADMIN_PASSWORD: 'admin-password-for-tests' });
  const log = [];
  assert.equal((await ensureAdminAccount(env, { log: line => log.push(line) })).status, 'created');
  assert.equal((await ensureAdminAccount(env, { log: line => log.push(line) })).status, 'unchanged');
  assert.ok(!log.join(' ').includes('admin-password-for-tests'), 'the password is never logged');
  const b = await browser(env).ready();
  const login = await b.call('/api/auth/username/login', { method: 'POST', body: { username: 'admin', password: 'admin-password-for-tests' } });
  assert.equal(login.data.user.role, 'admin');
  assert.equal((await b.call('/api/admin/overview')).status, 200);
  env.ADMIN_PASSWORD = 'a-new-admin-password';
  assert.equal((await ensureAdminAccount(env, { log() {} })).status, 'updated');
  assert.equal((await b.call('/api/admin/overview')).status, 401, 'a changed password ends old sessions');
  assert.equal((await ensureAdminAccount({ ...env, ADMIN_PASSWORD: 'short' }, { log() {} })).status, 'invalid');
});

test('sign-up never asks for subjects: both by default, and a valid guest choice carries over', async () => {
  const { readFileSync } = await import('node:fs');
  const guest = JSON.parse(readFileSync(new URL('../tests-visual/fixtures/guest-state.json', import.meta.url), 'utf8'));
  for (const [importGuest, expected] of [[undefined, 'both'], [guest, 'both'],
    [{ ...guest, learner: { ...guest.learner, profile: { ...guest.learner.profile, focus: 'geometry' }, setup: { ...guest.learner.setup, focus: 'geometry' } } }, 'geometry'],
    [{ ...guest, learner: { ...guest.learner, profile: { ...guest.learner.profile, focus: 'nonsense' }, setup: { ...guest.learner.setup, focus: 'nonsense' } } }, 'both']]) {
    const env = await environment();
    const b = await browser(env).ready();
    const username = `Ученик${expected}${importGuest ? 1 : 0}${Math.floor(Math.random() * 1e6)}`.slice(0, 24);
    const created = await b.call('/api/auth/username/register', { method: 'POST', body: { username, password: 'password12345', ...profile, ...(importGuest ? { importGuest } : {}) } });
    assert.equal(created.status, 201, JSON.stringify(created.data));
    const learner = created.data.progress.state.learner;
    assert.equal(learner.profile.focus, expected);
    assert.equal(learner.setup.focus, expected);
    assert.equal(learner.profile.grade, 9, 'the form answer, not the guest one, sets the grade');
  }
});
