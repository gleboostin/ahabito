import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAccountClient } from '../dist/account-client.js';

const key = 'test.progress';
const fresh = () => ({ progress: {}, drafts: {}, learner: { onboarded: false }, xp: 0 });
const progress = id => ({ ...fresh(), progress: { [id]: { completedAt: 1 } } });
const response = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const session = id => ({ user: id ? { id, displayName: id, role: 'user' } : null, csrfToken: `csrf-${id || 'guest'}`, providers: { email: true, google: false, telegram: true } });
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
const settle = () => new Promise(resolve => setImmediate(resolve));
function memoryStorage(initial = {}) {
  const values = new Map(Object.entries(initial).map(([name, value]) => [name, JSON.stringify(value)]));
  return { values, getItem: name => values.get(name) ?? null, setItem: (name, value) => values.set(name, value), read: name => JSON.parse(values.get(name) || 'null') };
}
function setup(t, handler, options = {}) {
  const storage = options.storage || memoryStorage();
  const calls = [], states = [], changes = [];
  const client = createAccountClient({ storageKey: key, freshState: fresh, normalizeState: value => value, storage, debounceMs: 60000,
    fetchImpl: async (path, init) => {
      const request = { path, ...init, payload: init.body ? JSON.parse(init.body) : null }; calls.push(request);
      const result = await handler(request);
      // Ordinary progress fixtures represent the identity named in the request.
      if (result.ok && path === '/api/account/progress') {
        const data = await result.clone().json();
        if (!Object.hasOwn(data, 'userId')) return response({ ...data, userId: init.headers.get('X-Account-Id') }, result.status);
      }
      return result;
    },
    onState: state => states.push(state), onChange: value => changes.push(value), ...options });
  t.after(() => client.destroy());
  return { client, storage, calls, states, changes };
}

test('guest initialization exposes provider and Google pending state without creating a fresh storage entry', async t => {
  const pending = { email: 'a@example.test', displayName: 'A', requiresPasswordSetup: true };
  const { client, storage } = setup(t, () => response({ ...session(null), googlePending: pending }));
  const result = await client.init();
  assert.equal(result.status, 'guest');
  assert.deepEqual(result.googlePending, pending);
  assert.equal(result.providers.email, true);
  assert.equal(storage.values.size, 0);
  assert.equal(result.canImportGuest, false);
});

test('JSON API supplies cookies and CSRF, retains structured errors, and rejects external destinations', async t => {
  const { client, calls, storage } = setup(t, request => request.path.endsWith('/session') ? response(session(null)) : response({ error: 'verification_required', message: 'Подтверди email.', email: 'a@example.test' }, 403));
  await assert.rejects(client.api('/api/auth/login', { method: 'POST', body: { email: 'a@example.test', password: 'not-saved-anywhere' } }), error => {
    assert.equal(error.status, 403); assert.equal(error.code, 'verification_required');
    assert.equal(error.body.email, 'a@example.test'); return true;
  });
  assert.equal(calls.length, 2);
  assert.equal(calls[1].credentials, 'same-origin');
  assert.equal(calls[1].headers.get('X-CSRF-Token'), 'csrf-guest');
  assert.equal(calls[1].headers.get('Content-Type'), 'application/json');
  assert.equal(calls[1].redirect, 'error');
  assert.equal(storage.values.size, 0);
  await assert.rejects(client.api('https://outside.test/api/secret'), /Недопустимый/);
  await assert.rejects(client.api('/api/action', { method: 'POST', body: 'wrong' }), /объектом/);
});

test('file uploads reuse the authenticated CSRF session without forcing a JSON body', async t => {
  const calls=[];
  const client=createAccountClient({storageKey:key,freshState:fresh,normalizeState:value=>value,storage:memoryStorage(),
    fetchImpl:async(path,init)=>{calls.push({path,...init});return path==='/api/auth/session'?response({csrfToken:'csrf-student'}):response({ok:true});}});
  t.after(()=>client.destroy());
  const form=new FormData();form.set('file',new Blob(['safe file']), 'document.pdf');
  assert.deepEqual(await client.uploadAttachment('/api/chat/attachments',form),{ok:true});
  assert.equal(calls.length,2);
  assert.equal(calls[1].method,'POST');
  assert.equal(calls[1].credentials,'same-origin');
  assert.equal(calls[1].cache,'no-store');
  assert.equal(calls[1].redirect,'error');
  assert.equal(calls[1].headers.get('Accept'),'application/json');
  assert.equal(calls[1].headers.get('X-CSRF-Token'),'csrf-student');
  assert.equal(calls[1].headers.has('Content-Type'),false);
  assert.equal(calls[1].body,form);
});

test('a static server returning HTML falls back to the existing guest state', async t => {
  const storage = memoryStorage({ [key]: progress('guest') });
  const { client } = setup(t, () => new Response('<html>Not found</html>', { status: 404 }), { storage });
  const result = await client.init();
  assert.equal(result.status, 'guest'); assert.equal(result.sync, 'offline');
  assert.deepEqual(result.state, progress('guest'));
  assert.match(result.error, /временно недоступны/);
});

test('guest data is never silently uploaded and account caches remain isolated', async t => {
  const storage = memoryStorage({ [key]: progress('guest') });
  let remote = { state: progress('server-A'), revision: 3 };
  const { client, calls } = setup(t, request => request.path.endsWith('/session') ? response(session('A')) : response(remote), { storage });
  await client.init();
  assert.deepEqual(client.snapshot().state, progress('server-A'));
  assert.equal(calls.some(call => call.method === 'PUT'), false);
  client.saveState(progress('local-A'));
  assert.equal(storage.read(`${key}:account:A`).dirty, true);
  assert.deepEqual(storage.read(key), progress('guest'));
  remote = { state: null, revision: 0 };
  await client.adoptSession(session('B'));
  assert.deepEqual(client.snapshot().state, fresh());
  assert.equal(client.snapshot().canImportGuest, true);
  client.useGuest();
  assert.deepEqual(client.snapshot().state, progress('guest'));
  assert.equal(storage.read(`${key}:account:B`).dirty, false);
});

test('guest import is explicit, uses CAS, and refuses an account populated by another device', async t => {
  const storage = memoryStorage({ [key]: { ...fresh(), learner: { onboarded: true } } });
  let remote = { state: null, revision: 0 };
  const { client, calls } = setup(t, request => {
    if (request.path.endsWith('/session')) return response(session('A'));
    if (request.method === 'PUT') { remote = { state: request.payload.state, revision: 1 }; return response(remote); }
    return response(remote);
  }, { storage });
  await client.init();
  assert.equal(client.snapshot().canImportGuest, true);
  await client.importGuest();
  assert.equal(calls.find(call => call.method === 'PUT').payload.expectedRevision, 0);
  assert.equal(client.snapshot().state.learner.onboarded, true);
  assert.equal(client.snapshot().dirty, false);
  await assert.rejects(client.importGuest(), error => error.code === 'import_unavailable');
});

test('cached unsynced progress resumes only against its original server revision', async t => {
  const storage = memoryStorage({ [`${key}:account:A`]: { version: 1, userId: 'A', state: progress('pending'), revision: 4, dirty: true } });
  const { client, calls } = setup(t, request => request.path.endsWith('/session') ? response(session('A')) : request.method === 'PUT' ? response({ state: request.payload.state, revision: 5 }) : response({ state: progress('old'), revision: 4 }), { storage });
  await client.init();
  assert.equal(client.snapshot().sync, 'pending');
  assert.deepEqual(client.snapshot().state, progress('pending'));
  await client.retrySync();
  assert.equal(calls.find(call => call.method === 'PUT').payload.expectedRevision, 4);
  assert.equal(client.snapshot().revision, 5);
  assert.equal(storage.read(`${key}:account:A`).dirty, false);
});

test('edits made during a write are sent afterwards using the acknowledged revision', async t => {
  const first = deferred(); let writes = 0;
  const { client, calls, storage } = setup(t, request => {
    if (request.path.endsWith('/session')) return response(session('A'));
    if (request.method !== 'PUT') return response({ state: fresh(), revision: 1 });
    return ++writes === 1 ? first.promise : response({ state: request.payload.state, revision: 3 });
  });
  await client.init(); client.saveState(progress('first'));
  const saving = client.retrySync();
  client.saveState(progress('second'));
  first.resolve(response({ state: progress('first'), revision: 2 }));
  await saving;
  const puts = calls.filter(call => call.method === 'PUT');
  assert.equal(puts.length, 2);
  assert.deepEqual(puts.map(call => call.payload.expectedRevision), [1, 2]);
  assert.deepEqual(puts[1].payload.state, progress('second'));
  assert.deepEqual(client.snapshot().state, progress('second'));
  assert.equal(storage.read(`${key}:account:A`).revision, 3);
  assert.equal(client.snapshot().dirty, false);
});

test('CAS conflict keeps local edits until explicit replacement and backs up remote data', async t => {
  let remote = { state: progress('remote'), revision: 7 };
  const storage = memoryStorage({ [`${key}:account:A`]: { version: 1, userId: 'A', state: progress('local'), revision: 6, dirty: true } });
  const { client, calls } = setup(t, request => {
    if (request.path.endsWith('/session')) return response(session('A'));
    if (request.method === 'PUT') { assert.equal(request.payload.expectedRevision, remote.revision); remote = { state: request.payload.state, revision: 8 }; }
    return response(remote);
  }, { storage });
  await client.init();
  assert.equal(client.snapshot().sync, 'conflict');
  assert.deepEqual(client.snapshot().state, progress('local'));
  await client.retrySync();
  assert.equal(calls.filter(call => call.method === 'PUT').length, 0);
  await client.replaceRemote();
  assert.equal(client.snapshot().sync, 'synced');
  assert.deepEqual(storage.read(`${key}:account:A:remote-backup`).state, progress('remote'));
  assert.deepEqual(remote.state, progress('local'));
});

test('loading the server version retains a backup of local conflict data', async t => {
  const storage = memoryStorage({ [`${key}:account:A`]: { version: 1, userId: 'A', state: progress('local'), revision: 1, dirty: true } });
  const { client } = setup(t, request => request.path.endsWith('/session') ? response(session('A')) : response({ state: progress('remote'), revision: 2 }), { storage });
  await client.init(); await client.reloadRemote();
  assert.deepEqual(client.snapshot().state, progress('remote'));
  assert.deepEqual(storage.read(`${key}:account:A:backup`).state, progress('local'));
  assert.equal(client.snapshot().dirty, false);
});

test('a failed upload stays dirty and logout refuses to discard it', async t => {
  let offline = true;
  const { client, calls, storage } = setup(t, request => {
    if (request.path.endsWith('/session')) return response(session('A'));
    if (request.path.endsWith('/logout')) return response({ ok: true });
    if (request.method === 'PUT') { if (offline) throw new TypeError('Network unavailable'); return response({ state: request.payload.state, revision: 2 }); }
    return response({ state: fresh(), revision: 1 });
  });
  await client.init(); client.saveState(progress('pending'));
  await assert.rejects(client.logout(), error => error.code === 'unsynced_progress');
  assert.equal(client.snapshot().user.id, 'A'); assert.equal(client.snapshot().dirty, true);
  assert.equal(calls.some(call => call.path.endsWith('/logout')), false);
  assert.equal(storage.read(`${key}:account:A`).dirty, true);
  offline = false; await client.logout();
  assert.equal(client.snapshot().status, 'guest');
  assert.equal(storage.read(`${key}:account:A`).dirty, false);
  assert.equal(storage.read(key), null);
});

test('a lost write acknowledgement is recovered without overwriting a newer revision', async t => {
  let remote = { state: fresh(), revision: 1 }, first = true;
  const { client } = setup(t, request => {
    if (request.path.endsWith('/session')) return response(session('A'));
    if (request.method !== 'PUT') return response(remote);
    if (request.payload.expectedRevision !== remote.revision) return response({ error: 'revision_conflict' }, 409);
    remote = { state: request.payload.state, revision: remote.revision + 1 };
    if (first) { first = false; throw new TypeError('Connection lost'); }
    return response(remote);
  });
  await client.init(); client.saveState(progress('saved'));
  await client.retrySync(); assert.equal(client.snapshot().dirty, true);
  await client.retrySync();
  assert.equal(client.snapshot().dirty, false); assert.equal(client.snapshot().revision, 2);
  assert.equal(client.snapshot().sync, 'synced');
});

test('late account reads cannot replace another account or guest state', async t => {
  const old = deferred(); let reads = 0;
  const { client, states } = setup(t, request => request.path.endsWith('/session') ? response(session('A')) : ++reads === 1 ? old.promise : response({ state: progress('B'), revision: 2 }));
  const first = client.init(); await settle();
  await client.adoptSession(session('B'));
  old.resolve(response({ state: progress('A-private'), revision: 5 }));
  await first;
  assert.equal(client.snapshot().user.id, 'B');
  assert.deepEqual(client.snapshot().state, progress('B'));
  assert.equal(states.some(state => state.progress['A-private']), false);
  client.useGuest(); assert.deepEqual(client.snapshot().state, fresh());
});

test('switching account cancels old writes and ignores their late response', async t => {
  const old = deferred();
  const { client, calls, storage } = setup(t, request => request.path.endsWith('/session') ? response(session('A')) : request.method === 'PUT' ? old.promise : response({ state: fresh(), revision: 1 }));
  await client.init(); client.saveState(progress('A-private')); const saving = client.retrySync();
  await client.adoptSession(session('B'));
  assert.equal(calls.find(call => call.method === 'PUT').signal.aborted, true);
  old.resolve(response({ state: progress('A-private'), revision: 2 })); await saving;
  assert.equal(client.snapshot().user.id, 'B'); assert.deepEqual(client.snapshot().state, fresh());
  assert.equal(storage.read(`${key}:account:A`).dirty, true);
  assert.equal(storage.read(`${key}:account:B`).dirty, false);
});

test('API timeout and external cancellation both abort the underlying request', async t => {
  const { client, calls } = setup(t, request => new Promise((_resolve, reject) => request.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true })), { timeoutMs: 5 });
  await assert.rejects(client.api('/api/slow'), error => error.code === 'request_timeout');
  assert.equal(calls[0].signal.aborted, true);
  const controller = new AbortController();
  const result = client.api('/api/cancel', { signal: controller.signal }); controller.abort();
  await assert.rejects(result, error => error.name === 'AbortError');
  assert.equal(calls[1].signal.aborted, true);
});

test('registration, credential setup and admin password reset can finish after 18 seconds while progress and session retain 10-second deadlines', async t => {
  let holdSession = false;
  const { client, calls } = setup(t, request => {
    if (request.path.endsWith('/session') && !holdSession) return response(session(null));
    return new Promise((resolve, reject) => {
      request.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
      if (['/api/auth/username/register', '/api/account/credentials', '/api/admin/users/student/reset-password'].includes(request.path)) setTimeout(() => resolve(response(session('A'))), 18000);
    });
  });
  await client.init();
  holdSession = true;
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const registration = client.api('/api/auth/username/register', { method: 'POST', body: { username: 'student', password: 'not-persisted' } });
  const credentials = client.api('/api/account/credentials', { method: 'POST', body: { username: 'student', password: 'not-persisted' } });
  const reset = client.api('/api/admin/users/student/reset-password', { method: 'POST', body: { password: 'not-persisted' } });
  const progressTimeout = assert.rejects(client.api('/api/account/progress', { method: 'PUT', body: { state: fresh(), expectedRevision: 0 } }), error => error.code === 'request_timeout');
  const sessionTimeout = assert.rejects(client.api('/api/auth/session'), error => error.code === 'request_timeout');
  t.mock.timers.tick(10000);
  await Promise.all([progressTimeout, sessionTimeout]);
  assert.equal(calls.find(call => call.path === '/api/account/progress').signal.aborted, true);
  assert.equal(calls.at(-1).signal.aborted, true);
  const registrationCall = calls.find(call => call.path === '/api/auth/username/register');
  const credentialCall = calls.find(call => call.path === '/api/account/credentials');
  const resetCall = calls.find(call => call.path === '/api/admin/users/student/reset-password');
  assert.equal(registrationCall.signal.aborted, false);
  assert.equal(credentialCall.signal.aborted, false);
  assert.equal(resetCall.signal.aborted, false);
  t.mock.timers.tick(8000);
  assert.deepEqual(await registration, session('A'));
  assert.deepEqual(await credentials, session('A'));
  assert.deepEqual(await reset, session('A'));
  assert.equal(registrationCall.signal.aborted, false);
  assert.equal(credentialCall.signal.aborted, false);
  assert.equal(resetCall.signal.aborted, false);
});

test('the auth deadline is independently configurable and its error makes no saved-progress claim', async t => {
  const { client, calls } = setup(t, request => request.path.endsWith('/session') ? response(session(null))
    : new Promise((_resolve, reject) => request.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true })),
  { timeoutMs: 1000, authTimeoutMs: 3000 });
  await client.init();
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const timedOut = assert.rejects(client.api('/api/account/credentials', { method: 'POST', body: { password: 'not-persisted' } }), error => {
    assert.equal(error.code, 'request_timeout');
    assert.match(error.message, /Сервис аккаунтов не ответил вовремя/);
    assert.doesNotMatch(error.message, /[Ии]зменения|прогресс|сохран|устройств/);
    return true;
  });
  t.mock.timers.tick(2999);
  assert.equal(calls.at(-1).signal.aborted, false);
  t.mock.timers.tick(1);
  await timedOut;
  assert.equal(calls.at(-1).signal.aborted, true);
});

test('explicit cancellation still interrupts an auth mutation during its longer deadline', async t => {
  const { client, calls } = setup(t, request => request.path.endsWith('/session') ? response(session(null))
    : new Promise((_resolve, reject) => request.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true })));
  await client.init();
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const controller = new AbortController();
  const cancelled = assert.rejects(client.api('/api/auth/username/login', { method: 'POST', body: {}, signal: controller.signal }), error => {
    assert.equal(error.name, 'AbortError');
    assert.notEqual(error.code, 'request_timeout');
    return true;
  });
  t.mock.timers.tick(11000);
  assert.equal(calls.at(-1).signal.aborted, false);
  controller.abort();
  await cancelled;
  assert.equal(calls.at(-1).signal.aborted, true);
});

test('only tutor message POSTs can await inference beyond the general 10-second deadline', async t => {
  const {client,calls}=setup(t,request=>{
    if(request.path === '/api/auth/session')return response(session(null));
    return new Promise((resolve,reject)=>{
      request.signal.addEventListener('abort',()=>reject(new DOMException('Aborted','AbortError')),{once:true});
      if(request.path === '/api/tutor/message' && request.method === 'POST')setTimeout(()=>resolve(response({message:'Объяснение',lessons:[]})),28000);
    });
  });
  await client.init();
  t.mock.timers.enable({apis:['setTimeout']});
  const tutor=client.api('/api/tutor/message',{method:'POST',body:{message:'Объясни корни'}});
  const shortRead=assert.rejects(client.api('/api/tutor/message'),error=>error.code === 'request_timeout');
  const shortOther=assert.rejects(client.api('/api/tutor/message/other',{method:'POST',body:{}}),error=>error.code === 'request_timeout');
  t.mock.timers.tick(10000);await Promise.all([shortRead,shortOther]);
  const tutorCall=calls.find(call=>call.path === '/api/tutor/message' && call.method === 'POST');
  assert.equal(tutorCall.signal.aborted,false);
  assert.equal(tutorCall.headers.get('X-CSRF-Token'),'csrf-guest');
  t.mock.timers.tick(18000);
  assert.deepEqual(await tutor,{message:'Объяснение',lessons:[]});
  assert.equal(tutorCall.signal.aborted,false);
});

test('tutor deadline defaults to 35 seconds and timeout makes no saved-progress claim', async t => {
  const {client,calls}=setup(t,request=>request.path === '/api/auth/session' ? response(session(null))
    : new Promise((_resolve,reject)=>request.signal.addEventListener('abort',()=>reject(new DOMException('Aborted','AbortError')),{once:true})));
  await client.init();
  t.mock.timers.enable({apis:['setTimeout']});
  const timedOut=assert.rejects(client.api('/api/tutor/message',{method:'POST',body:{message:'Вопрос'}}),error=>{
    assert.equal(error.code,'request_timeout');
    assert.match(error.message,/Ответ не успел загрузиться/);
    assert.doesNotMatch(error.message,/[Ии]зменения|прогресс|сохран|устройств|аккаунтов/);
    return true;
  });
  t.mock.timers.tick(34999);assert.equal(calls.at(-1).signal.aborted,false);
  t.mock.timers.tick(1);await timedOut;
  assert.equal(calls.at(-1).signal.aborted,true);
});

test('tutor timeout is independently configurable and external cancellation still aborts immediately', async t => {
  const {client,calls}=setup(t,request=>request.path === '/api/auth/session' ? response(session(null))
    : new Promise((_resolve,reject)=>request.signal.addEventListener('abort',()=>reject(new DOMException('Aborted','AbortError')),{once:true})),
  {timeoutMs:1000,authTimeoutMs:2000,tutorTimeoutMs:3000});
  await client.init();
  t.mock.timers.enable({apis:['setTimeout']});
  const controller=new AbortController();
  const cancelled=assert.rejects(client.api('/api/tutor/message',{method:'POST',body:{message:'Вопрос'},signal:controller.signal}),error=>error.name === 'AbortError' && error.code !== 'request_timeout');
  t.mock.timers.tick(2000);assert.equal(calls.at(-1).signal.aborted,false);
  controller.abort();await cancelled;
  assert.equal(calls.at(-1).signal.aborted,true);
  const timedOut=assert.rejects(client.api('/api/tutor/message',{method:'POST',body:{message:'Ещё вопрос'}}),error=>error.code === 'request_timeout');
  t.mock.timers.tick(2999);assert.equal(calls.at(-1).signal.aborted,false);
  t.mock.timers.tick(1);await timedOut;
  assert.equal(calls.at(-1).signal.aborted,true);
});

test('edits made while the initial server state is loading become a conflict rather than being lost', async t => {
  const remote = deferred();
  const { client } = setup(t, request => request.path.endsWith('/session') ? response(session('A')) : remote.promise);
  const ready = client.init(); await settle();
  client.saveState(progress('local-during-load'));
  remote.resolve(response({ state: progress('remote'), revision: 3 })); await ready;
  assert.equal(client.snapshot().sync, 'conflict');
  assert.deepEqual(client.snapshot().state, progress('local-during-load'));
});

test('refreshing unchanged progress does not replace the active application state', async t => {
  const { client, states } = setup(t, request => request.path.endsWith('/session') ? response(session('A')) : response({ state: progress('remote'), revision: 1 }));
  await client.init(); const count = states.length;
  await client.retrySync();
  assert.equal(states.length, count);
});

test('conflict resolution refuses to discard data when its backup cannot be persisted', async t => {
  const storage = memoryStorage({ [`${key}:account:A`]: { version: 1, userId: 'A', state: progress('local'), revision: 1, dirty: true } });
  storage.setItem = () => { throw new Error('Quota exceeded'); };
  const { client, calls } = setup(t, request => request.path.endsWith('/session') ? response(session('A')) : response({ state: progress('remote'), revision: 2 }), { storage });
  await client.init();
  await assert.rejects(client.reloadRemote(), error => error.code === 'backup_failed');
  assert.deepEqual(client.snapshot().state, progress('local'));
  await assert.rejects(client.replaceRemote(), error => error.code === 'backup_failed');
  assert.equal(calls.some(call => call.method === 'PUT'), false);
  assert.equal(client.snapshot().sync, 'conflict');
});

test('an import requested for one account cannot continue after switching to another', async t => {
  const delayed = deferred(); let reads = 0;
  const { client, calls } = setup(t, request => {
    if (request.path.endsWith('/session')) return response(session('A'));
    if (++reads === 2) return delayed.promise;
    return response({ state: null, revision: 0 });
  }, { storage: memoryStorage({ [key]: progress('guest') }) });
  await client.init(); const importing = client.importGuest();
  await client.adoptSession(session('B'));
  delayed.resolve(response({ state: null, revision: 0 })); await importing;
  assert.equal(client.snapshot().user.id, 'B');
  assert.deepEqual(client.snapshot().state, fresh());
  assert.equal(calls.some(call => call.method === 'PUT'), false);
});

test('progress responses from another account are rejected before rendering or caching', async t => {
  const storage = memoryStorage({ [key]: progress('guest') });
  const { client, states, calls } = setup(t, request => request.path.endsWith('/session') ? response(session('A')) : response({ userId: 'B', state: progress('B-private'), revision: 9 }), { storage });
  await client.init();
  assert.equal(calls.find(call => call.path === '/api/account/progress').headers.get('X-Account-Id'), 'A');
  assert.equal(client.snapshot().status, 'guest');
  assert.match(client.snapshot().error, /Войди/);
  assert.equal(states.some(state => state.progress['B-private']), false);
  assert.equal(storage.read(`${key}:account:A`), null);
  assert.deepEqual(client.snapshot().state, progress('guest'));
});

test('account_changed is a sign-in requirement, never a replaceable CAS conflict', async t => {
  const { client, calls, storage } = setup(t, request => request.path.endsWith('/session') ? response(session('A')) : request.method === 'PUT'
    ? response({ error: 'account_changed' }, 409) : response({ state: fresh(), revision: 1 }));
  await client.init(); client.saveState(progress('A-pending')); await client.retrySync();
  const write = calls.find(call => call.method === 'PUT');
  assert.equal(write.headers.get('X-Account-Id'), 'A');
  assert.equal(client.snapshot().status, 'guest');
  assert.equal(client.snapshot().sync, 'error');
  assert.equal(storage.read(`${key}:account:A`).dirty, true);
  assert.equal(storage.read(key), null);
  await client.replaceRemote();
  assert.equal(calls.filter(call => call.method === 'PUT').length, 1);
});

test('destroy aborts bootstrap and cannot emit a late state change', async t => {
  const { client, calls, states } = setup(t, request => new Promise((_resolve, reject) => request.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true })));
  const ready = client.init(); client.destroy(); await ready;
  assert.equal(calls[0].signal.aborted, true);
  assert.equal(states.length, 0);
});

test('signing out removes progress copies, backups and chat history but keeps the theme', async t => {
  const storage = memoryStorage({ [key]: progress('guest-lesson'), [`${key}:account:alice`]: progress('lesson'), [`${key}:account:alice:backup`]: progress('old'),
    'test.tutor.history': { chats: ['личный вопрос'] }, 'test.theme': 'dark', 'other.app': 'kept' });
  storage.removeItem = name => storage.values.delete(name);
  storage.keys = () => [...storage.values.keys()];
  const { client } = setup(t, request => {
    if (request.path === '/api/auth/session') return response(session('alice'));
    if (request.path === '/api/account/progress') return response({ state: progress('lesson'), revision: 1 });
    if (request.path.endsWith('/logout')) return response({ ok: true, clearLocalData: true });
    return response({});
  }, { storage, keepOnLogout: ['test.theme'] });
  await client.init(); await settle();
  await client.logout();
  assert.deepEqual([...storage.values.keys()].sort(), ['other.app', 'test.theme']);
  assert.equal(client.snapshot().user, null);
});
