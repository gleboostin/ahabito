import test from 'node:test';
import assert from 'node:assert/strict';
import { createAccountFlow, accountError } from '../dist/account-flow.js';

const password = 'a safe password 123';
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

test('eight-character existing passwords work for credential verification but cannot become new passwords', async () => {
  const existing = '7'.repeat(8);
  const user = {id:'legacy',username:null,hasPassword:true};
  const f = fixture(() => ({user:{...user,username:'legacy_8'}}), {user});
  await f.flow.submit('credentials', {username:'legacy_8',password,currentPassword:existing});
  assert.equal(f.calls[0][1].body.currentPassword, existing);
  assert.equal(f.saved, 1);
  for (const mode of ['credentials']) {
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


const legacy = {id:'legacy',username:null,hasPassword:false};

test('sign-in, registration and old provider modes are not handled here and send nothing', async () => {
  const f = fixture(() => assert.fail('Only credential setup may send requests'), {user:legacy});
  for (const mode of ['login', 'register', 'verify-email', 'forgot-password', 'reset-password', 'google-password', 'telegram']) {
    await f.flow.submit(mode, { username: 'student', password });
  }
  assert.equal(f.calls.length, 0);
  for (const method of ['show', 'guest', 'google', 'telegram', 'resend']) assert.equal(f.flow[method], undefined);
});

test('duplicate credential requests are ignored and a cancelled request never adopts a late session', async () => {
  let resolve;
  const f = fixture(() => new Promise(done => { resolve = done; }), {user:legacy});
  const pending = f.flow.submit('credentials', { username: 'student', password });
  await f.flow.submit('credentials', { username: 'student', password });
  assert.equal(f.calls.length, 1);
  f.flow.leave();
  assert.equal(f.calls[0][1].signal.aborted, true);
  resolve({ user: { id: 'legacy', username: 'student' } }); await pending;
  assert.equal(f.adopted, 0); assert.equal(f.saved, 0);
});

test('a taken nickname keeps the entered name without keeping the password or raw server errors', async () => {
  const f = fixture(() => { throw Object.assign(new Error('private provider details'), { code: 'username_taken' }); }, {user:legacy});
  await f.flow.submit('credentials', { username: 'Aliya_8', password });
  assert.equal(f.flow.snapshot().username, 'Aliya_8');
  assert.equal(f.flow.snapshot().errorField, 'username');
  assert.match(f.flow.snapshot().error, /уже занят/);
  assert.doesNotMatch(JSON.stringify(f.views), /a safe password|private provider/);
  assert.doesNotMatch(accountError({ code: 'passwords_unavailable' }), /Telegram|Google|почт/);
});

test('server answers of the new sign-up are explained in plain words', () => {
  assert.match(accountError({ code: 'already_signed_in' }), /Выйди/);
  assert.match(accountError({ code: 'invalid_progress' }), /перенести/);
  assert.match(accountError({ code: 'invalid_credentials' }), /не подошли/);
});
