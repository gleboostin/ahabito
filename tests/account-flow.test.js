import test from 'node:test';
import assert from 'node:assert/strict';
import { createAccountFlow, accountError } from '../dist/account-flow.js';

const password = 'a safe password 123';
const profile = { grade: '9', birthDate: '2010-05-14', goal: 'exams', source: 'friends' };
const sentProfile = { grade: 9, birthDate: '2010-05-14', goal: 'exams', source: 'friends' };
function fixture(api, { user = null, dirty = false, flush = true } = {}) {
  const calls = [], views = [], events = [];
  let adopted = 0, entered = 0, saved = 0;
  const client = {
    api: async (path, options) => { calls.push([path, options]); events.push('request'); return api(path, options); },
    adoptSession: async value => { adopted++; user = value.user; events.push('adopt'); return value; },
    snapshot: () => ({ user, dirty }),
    retrySync: async () => { events.push('sync'); if (flush) dirty = false; },
    useGuest() { user = null; },
  };
  const flow = createAccountFlow({ client, onChange: value => views.push(value), onAuthenticated: () => entered++, onCredentialsSaved: () => saved++ });
  return { flow, calls, views, events, get adopted() { return adopted; }, get entered() { return entered; }, get saved() { return saved; } };
}

test('nickname registration and login send only normalized credentials and adopt the returned session directly', async () => {
  for (const mode of ['register', 'login']) {
    const f = fixture(() => ({ user: { id: 'student', username: 'aliya_8', hasPassword: true }, csrfToken: 'session-csrf' }));
    await f.flow.submit(mode, { username: '  Aliya_8  ', password, ...profile, role: 'admin', email: 'ignored@example.test', code: '123456', name: 'Ignored' });
    assert.equal(f.calls[0][0], `/api/auth/username/${mode}`);
    assert.deepEqual(f.calls[0][1].body, mode === 'register' ? { username: 'Aliya_8', password, ...sentProfile, accountType:'student' } : { username: 'aliya_8', password });
    assert.equal(f.calls[0][1].method, 'POST');
    assert.equal(f.adopted, 1); assert.equal(f.entered, 1);
    assert.equal(f.flow.snapshot().mode, mode);
    assert.doesNotMatch(JSON.stringify(f.views), /a safe password|ignored@example|verification|pendingEmail/);
  }
});

test('teacher registration sends the account choice without a learner profile', async () => {
  const f=fixture(()=>({user:{id:'teacher',accountType:'teacher'},csrfToken:'session'}));
  await f.flow.submit('register',{username:'Teacher',password,accountType:'teacher'});
  assert.deepEqual(f.calls[0][1].body,{username:'Teacher',password,accountType:'teacher'});
  assert.equal(f.adopted,1);
});

test('invalid nicknames and passwords never leave the browser', async () => {
  for (const username of ['', 'a', 'x'.repeat(33), 'x@example.test', '<script>', 'a\u200bb']) {
    const f = fixture(() => assert.fail('Invalid nickname sent'));
    await f.flow.submit('register', { username, password });
    assert.equal(f.calls.length, 0); assert.match(f.flow.snapshot().error, /2.*32/);
  }
  for (const invalid of ['', 'x'.repeat(11), 'x'.repeat(129), null]) {
    const f = fixture(() => assert.fail('Invalid password sent'));
    await f.flow.submit('register', { username: 'student', password: invalid });
    assert.equal(f.calls.length, 0); assert.match(f.flow.snapshot().error, /12.*128/);
  }
});

test('login verifies existing passwords from 1 to 128 characters without applying new-password minimums', async () => {
  for (const existing of ['x', '7'.repeat(8), 'x'.repeat(128)]) {
    const f = fixture(() => ({user:{id:'student',username:'student',hasPassword:true}}));
    await f.flow.submit('login', {username:'student',password:existing});
    assert.equal(f.calls.length, 1);
    assert.equal(f.calls[0][1].body.password, existing);
    assert.equal(f.entered, 1);
    assert.ok(f.views.every(view=>!Object.hasOwn(view,'password')));
  }
  for (const invalid of ['', 'x'.repeat(129), null, 12345678]) {
    const f = fixture(() => assert.fail('Unbounded or empty existing password sent'));
    await f.flow.submit('login', {username:'student',password:invalid});
    assert.equal(f.calls.length, 0);
    assert.ok(f.flow.snapshot().error);
  }
});

test('eight-character existing passwords work for credential verification but cannot become new passwords', async () => {
  const existing = '7'.repeat(8);
  const user = {id:'legacy',username:null,hasPassword:true};
  const f = fixture(() => ({user:{...user,username:'legacy_8'}}), {user});
  await f.flow.submit('credentials', {username:'legacy_8',password,currentPassword:existing});
  assert.equal(f.calls[0][1].body.currentPassword, existing);
  assert.equal(f.saved, 1);
  for (const mode of ['register', 'credentials']) {
    const shortNew = fixture(() => assert.fail('Short new password sent'), {user});
    await shortNew.flow.submit(mode, {username:'legacy_8',password:existing,currentPassword:existing});
    assert.equal(shortNew.calls.length, 0);
    assert.match(shortNew.flow.snapshot().error, /12.*128/);
  }
  for (const invalid of ['', 'x'.repeat(129), null]) {
    const bounded = fixture(() => assert.fail('Invalid current password sent'), {user});
    await bounded.flow.submit('credentials', {username:'legacy_8',password,currentPassword:invalid});
    assert.equal(bounded.calls.length, 0);
    assert.match(bounded.flow.snapshot().error, /текущий пароль/);
  }
});

test('old provider and email modes cannot initiate requests or navigation', async () => {
  const f = fixture(() => assert.fail('Old authentication path was called'));
  for (const mode of ['verify-email', 'forgot-password', 'reset-password', 'google-password', 'telegram']) {
    await f.flow.submit(mode, { username: 'student', password });
    f.flow.show(mode);
    assert.equal(f.flow.snapshot().mode, 'login');
  }
  assert.equal(f.calls.length, 0);
  for (const method of ['google', 'telegram', 'resend']) assert.equal(f.flow[method], undefined);
});

test('duplicate requests are ignored and cancelled requests never adopt a late session', async () => {
  let resolve;
  const f = fixture(() => new Promise(done => { resolve = done; }));
  const pending = f.flow.submit('login', { username: 'student', password });
  await f.flow.submit('login', { username: 'student', password });
  assert.equal(f.calls.length, 1);
  f.flow.leave();
  assert.equal(f.calls[0][1].signal.aborted, true);
  resolve({ user: { id: 'student' } }); await pending;
  assert.equal(f.adopted, 0); assert.equal(f.entered, 0);
});

test('taken nicknames retain the entered nickname without retaining password or raw server errors', async () => {
  const f = fixture(() => { throw Object.assign(new Error('private provider details'), { code: 'username_taken' }); });
  await f.flow.submit('register', { username: 'Aliya_8', password, ...profile });
  assert.equal(f.flow.snapshot().username, 'Aliya_8');
  assert.match(f.flow.snapshot().error, /уже занят/);
  assert.doesNotMatch(JSON.stringify(f.views), /a safe password|private provider/);
  assert.doesNotMatch(accountError({ code: 'passwords_unavailable' }), /Telegram|Google|почт/);
});

test('a legacy authenticated account sets its first nickname and password without a current password', async () => {
  const f = fixture(() => ({ user: { id: 'legacy', username: 'legacy_8', hasPassword: true } }),
    { user: { id: 'legacy', username: null, hasPassword: false } });
  await f.flow.submit('credentials', { username: 'Legacy_8', password, currentPassword: 'ignored-unused-password' });
  assert.equal(f.calls[0][0], '/api/account/credentials');
  assert.equal(f.calls[0][1].headers['X-Account-Id'], 'legacy');
  assert.deepEqual(f.calls[0][1].body, { username: 'legacy_8', password });
  assert.equal(f.adopted, 1); assert.equal(f.saved, 1); assert.equal(f.entered, 0, 'Do not restart onboarding after updating credentials');
});

test('an existing password is required before credential setup and pending progress is flushed first', async () => {
  const f = fixture(() => ({ user: { id: 'legacy', username: 'legacy_8', hasPassword: true } }),
    { user: { id: 'legacy', username: null, hasPassword: true }, dirty: true });
  await f.flow.submit('credentials', { username: 'legacy_8', password });
  assert.equal(f.calls.length, 0); assert.match(f.flow.snapshot().error, /текущий пароль/);
  await f.flow.submit('credentials', { username: 'legacy_8', password, currentPassword: 'old safe password' });
  assert.deepEqual(f.events, ['sync', 'request', 'adopt']);
  assert.equal(f.calls[0][1].body.currentPassword, 'old safe password');
  assert.equal(f.saved, 1); assert.equal(f.entered, 0);
});

test('credential setup cannot discard unsynced progress or adopt a different account', async () => {
  const unsynced = fixture(() => assert.fail('Credentials changed before progress was safe'),
    { user: { id: 'legacy', hasPassword: false }, dirty: true, flush: false });
  await unsynced.flow.submit('credentials', { username: 'legacy_8', password });
  assert.equal(unsynced.calls.length, 0); assert.match(unsynced.flow.snapshot().error, /прогресс/);
  const switched = fixture(() => ({ user: { id: 'another-user', username: 'legacy_8', hasPassword: true } }),
    { user: { id: 'legacy', hasPassword: false } });
  await switched.flow.submit('credentials', { username: 'legacy_8', password });
  assert.equal(switched.adopted, 0); assert.equal(switched.saved, 0);
  assert.match(switched.flow.snapshot().error, /Войди/);
});

test('Russian names and spaces submit without repeated nickname errors and preserve display casing', async()=>{
  for(const username of ['Алия','Алия Петрова','Ай','alina.math','Алия-8']){
    let callback;
    const client={api:async(_path,{body})=>{assert.equal(body.username,username);return {user:{id:'new',username:username.toLowerCase(),displayName:username}};},adoptSession:async result=>result};
    const flow=createAccountFlow({client,onAuthenticated:result=>{callback=result;}});
    await flow.submit('register',{username,password,...profile});
    assert.equal(flow.snapshot().error,'');assert.equal(callback.mode,'register');assert.equal(callback.user.displayName,username);
    assert.equal(Object.hasOwn(callback,'password'),false);
  }
});

test('registration needs the learner profile before anything is sent', async () => {
  for (const [field, patch, message] of [['grade', { grade: '' }, /класс/], ['birthDate', { birthDate: '' }, /дату рождения/], ['goal', { goal: 'fame' }, /цель/], ['source', { source: '' }, /узнал/]]) {
    const f = fixture(() => assert.fail('Incomplete profile sent'));
    await f.flow.submit('register', { username: 'Aliya_8', password, ...profile, ...patch });
    assert.equal(f.calls.length, 0);
    assert.equal(f.flow.snapshot().errorField, field);
    assert.match(f.flow.snapshot().error, message);
    assert.equal(f.flow.snapshot().profile.goal, patch.goal ?? 'exams', 'entered answers stay in the form');
  }
});
