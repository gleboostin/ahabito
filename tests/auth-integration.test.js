// End-to-end API scenarios for sign-up and sign-in on a real HTTP server with
// a temporary SQLite database. Each test starts from an empty database.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startLiveServer, studentBody, TEST_PASSWORD, ADMIN } from './helpers/live-server.js';
import { freshState } from '../dist/model.js';

async function live(t) {
  const server = await startLiveServer();
  t.after(() => server.close());
  return server;
}
async function signedIn(server, body, options) {
  const browser = server.browser(options);
  await browser.session();
  const result = await browser.post('/api/auth/username/register', body);
  assert.equal(result.status, 201, JSON.stringify(result.data));
  return browser;
}
const login = async (browser, username, password = TEST_PASSWORD) => { await browser.session(); return browser.post('/api/auth/username/login', { username, password }); };

test('a student registers with a profile, signs out and signs back in to the same progress', async t => {
  const server = await live(t), browser = server.browser();
  await browser.session();
  const created = await browser.post('/api/auth/username/register', studentBody('Test_Student'));
  assert.equal(created.status, 201);
  assert.equal(created.data.user.username, 'test_student');
  assert.equal(created.data.user.accountType, 'student');
  assert.equal(created.data.user.teacherStatus, null);
  assert.equal(created.data.progress.revision, 1);
  assert.equal(created.data.progress.state.learner.profile.grade, 8);
  assert.equal((await browser.session()).data.user.username, 'test_student');

  const out = await browser.post('/api/auth/logout');
  assert.equal(out.status, 200);
  assert.equal((await browser.session()).data.user, null);

  const back = await login(browser, 'TEST_STUDENT');
  assert.equal(back.status, 200);
  assert.equal(back.data.user.username, 'test_student');
  assert.equal(back.data.progress.revision, 1);
  assert.equal(back.data.progress.state.grade, 8);
});

test('sign-in errors name the field: empty nickname, empty password, wrong password', async t => {
  const server = await live(t);
  await signedIn(server, studentBody('known_user'));
  const browser = server.browser();
  const noName = await login(browser, '', 'anything');
  assert.equal(noName.status, 400);
  assert.equal(noName.data.error, 'invalid_username');
  assert.equal(noName.data.fields.username, 'Введи никнейм.');
  const noPassword = await login(browser, 'known_user', '');
  assert.equal(noPassword.status, 400);
  assert.equal(noPassword.data.error, 'invalid_password');
  assert.equal(noPassword.data.fields.password, 'Введи пароль.');
  const wrong = await login(browser, 'known_user', 'not-the-password');
  assert.equal(wrong.status, 401);
  assert.equal(wrong.data.error, 'invalid_credentials');
  const shortNew = await browser.post('/api/auth/username/register', studentBody('other_user', { password: 'short' }));
  assert.equal(shortNew.status, 400);
  assert.equal(shortNew.data.fields.password, 'Пароль — минимум 12 символов.');
  const young = await browser.post('/api/auth/username/register', studentBody('young_user', { birthDate: `${new Date().getFullYear() - 5}-01-01` }));
  assert.equal(young.status, 400);
  assert.equal(young.data.fields.birthDate, 'Регистрироваться можно с 8 лет.');
});

test('a taken nickname is reported by the live check and by registration, ignoring letter case', async t => {
  const server = await live(t), checker = server.browser();
  const free = await checker.call('/api/auth/username/available?username=Taken_Name');
  assert.deepEqual(free.data, { available: true });
  await signedIn(server, studentBody('Taken_Name'));
  const taken = await checker.call('/api/auth/username/available?username=TAKEN_name');
  assert.equal(taken.data.available, false);
  assert.equal(taken.data.error, 'username_taken');
  const invalid = await checker.call('/api/auth/username/available?username=a');
  assert.equal(invalid.data.error, 'invalid_username');
  const second = server.browser();
  await second.session();
  const duplicate = await second.post('/api/auth/username/register', studentBody('taken_NAME'));
  assert.equal(duplicate.status, 409);
  assert.equal(duplicate.data.error, 'username_taken');
});

test('a teacher waits for approval, the admin approves, the teacher creates a class and a student joins', async t => {
  const server = await live(t);
  const teacher = await signedIn(server, { username: 'test_teacher', password: TEST_PASSWORD, accountType: 'teacher', displayName: 'Анна Петровна', school: 'Школа 7' });
  const pending = await teacher.session();
  assert.equal(pending.data.user.accountType, 'teacher');
  assert.equal(pending.data.user.teacherStatus, 'pending');
  assert.equal(pending.data.user.role, 'student');
  assert.equal(pending.data.user.displayName, 'Анна Петровна');
  const early = await teacher.post('/api/adaptive/classroom/classes', { title: '9А', grade: 9 });
  assert.equal(early.status, 403);

  const admin = server.browser({ ip: '198.51.100.20' });
  assert.equal((await login(admin, ADMIN.username, ADMIN.password)).status, 200);
  const list = await admin.call('/api/adaptive/classroom/classes');
  assert.deepEqual(list.data.pendingTeachers.map(row => [row.username, row.school]), [['test_teacher', 'Школа 7']]);
  assert.equal((await admin.post('/api/adaptive/classroom/teacher', { username: 'test_teacher' })).status, 200);
  assert.equal((await admin.call('/api/adaptive/classroom/classes')).data.pendingTeachers.length, 0);

  assert.equal((await teacher.session()).data.user.teacherStatus, 'approved');
  const created = await teacher.post('/api/adaptive/classroom/classes', { title: '9А', grade: 9 });
  assert.equal(created.status, 200);
  assert.match(created.data.code, /^\S{8,}$/);

  const student = await signedIn(server, studentBody('test_pupil'), { ip: '198.51.100.30' });
  assert.equal((await student.post('/api/adaptive/classroom/join', { code: created.data.code })).data.status, 'pending');
  const members = await teacher.call(`/api/adaptive/classroom/members?classId=${created.data.id}`);
  assert.equal(members.data.members[0].username, 'test_pupil');
  const approved = await teacher.post('/api/adaptive/classroom/members', { classId: created.data.id, userId: members.data.members[0].id, decision: 'approve' });
  assert.equal(approved.status, 200);
  const joined = await student.call('/api/adaptive/classroom/classes');
  assert.deepEqual(joined.data.joined.map(row => [row.title, row.status]), [['9А', 'active']]);
});

test('guest lessons move into the new account in the registration request itself', async t => {
  const server = await live(t), browser = server.browser();
  const guest = freshState();
  guest.xp = 20;
  guest.grade = 7;
  guest.learner = { ...guest.learner, onboarded: true, profile: { ...guest.learner.profile, name: 'Гость', grade: 7 } };
  guest.progress['algebra-7-linear-equations'] = { completedAt: Date.now() - 3600e3, dueAt: Date.now() + 864e5, stage: 0, reviewCount: 0, lastAwardDate: '' };
  await browser.session();
  const created = await browser.post('/api/auth/username/register', studentBody('test_guest', { grade: 7, importGuest: guest }));
  assert.equal(created.status, 201, JSON.stringify(created.data));
  const progress = (await browser.call('/api/account/progress')).data;
  assert.equal(progress.revision, 1);
  assert.deepEqual(Object.keys(progress.state.progress), ['algebra-7-linear-equations']);
  assert.equal(progress.state.xp, 20);
  assert.equal(progress.state.learner.profile.grade, 7);
  assert.equal(progress.state.learner.profile.goal, 'understand');

  const broken = server.browser();
  await broken.session();
  const rejected = await broken.post('/api/auth/username/register', studentBody('test_broken', { importGuest: { version: 99 } }));
  assert.equal(rejected.status, 400);
  assert.equal(rejected.data.error, 'invalid_progress');
  assert.equal((await broken.call('/api/auth/username/available?username=test_broken')).data.available, true);
});

test('registering again while signed in is refused with 409 and keeps the current session', async t => {
  const server = await live(t);
  const browser = await signedIn(server, studentBody('first_account'));
  const again = await browser.post('/api/auth/username/register', studentBody('second_account'));
  assert.equal(again.status, 409);
  assert.equal(again.data.error, 'already_signed_in');
  assert.equal((await browser.session()).data.user.username, 'first_account');
  assert.equal((await browser.call('/api/auth/username/available?username=second_account')).data.available, true);
});

test('wrong guesses delay only the same account from the same address; the owner elsewhere signs in', async t => {
  const server = await live(t);
  await signedIn(server, studentBody('target_user'));
  const attacker = server.browser({ ip: '203.0.113.66' });
  for (let attempt = 0; attempt < 5; attempt++) assert.equal((await login(attacker, 'target_user', 'guessing-wrong-1')).status, 401);
  const blocked = await login(attacker, 'target_user');
  assert.equal(blocked.status, 429);
  assert.equal(blocked.data.error, 'rate_limited');
  assert.ok(Number(blocked.headers.get('retry-after')) >= 1);
  const owner = server.browser({ ip: '198.51.100.77' });
  assert.equal((await login(owner, 'target_user')).status, 200);
  const otherAccount = await login(attacker, 'unknown_user', 'guessing-wrong-1');
  assert.equal(otherAccount.status, 401);
});

test('logout ends the server session, clears the cookies and asks the browser to drop local data', async t => {
  const server = await live(t);
  const browser = await signedIn(server, studentBody('leaving_user'));
  const stolen = new Map(browser.jar), stolenCsrf = browser.csrf;
  const out = await browser.post('/api/auth/logout');
  assert.equal(out.status, 200);
  assert.equal(out.data.clearLocalData, true);
  assert.equal(browser.jar.has('__Host-ahabito_session'), false);
  const replay = server.browser();
  for (const [key, value] of stolen) replay.jar.set(key, value);
  replay.csrf = stolenCsrf;
  assert.equal((await replay.session()).data.user, null);
  assert.equal((await replay.call('/api/account/progress')).status, 401);
});

test('mutations without the CSRF token or from a foreign origin are rejected', async t => {
  const server = await live(t), browser = server.browser();
  await browser.session();
  const noToken = await browser.post('/api/auth/username/register', studentBody('csrf_user'), { 'x-csrf-token': '' });
  assert.equal(noToken.status, 403);
  assert.equal(noToken.data.error, 'csrf_rejected');
  const foreign = await browser.post('/api/auth/username/login', { username: 'csrf_user', password: TEST_PASSWORD }, { origin: 'https://evil.example' });
  assert.equal(foreign.status, 403);
  assert.equal(foreign.data.error, 'origin_rejected');
  const crossSite = await browser.post('/api/auth/logout', {}, { 'sec-fetch-site': 'cross-site' });
  assert.equal(crossSite.status, 403);
  assert.equal((await browser.call('/api/auth/username/available?username=csrf_user')).data.available, true);
});
