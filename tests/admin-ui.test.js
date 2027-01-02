import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { adminView, guideFromFields, userDetailView } from '../dist/admin-ui.js';
import { createAdminRequests, mountAdmin } from '../dist/admin-client.js';

const state = overrides => ({ access: 'granted', enableLessonEditor: true, tab: 'users', overview: { totalUsers: 2, activeUsers: 1, completedLessons: 6, blockedUsers: 1 }, users: [], usersQuery: '', pageIndex: 0, ...overrides });
const guide = { heading: 'Уравнения', paragraphs: ['Первый абзац.', 'Второй абзац.'], sections: [{ heading: 'Перенос', body: 'Вычти одинаковое число.' }], example: { questionIndex: 0, steps: [{ write: 'x = 2', note: 'Решение' }], check: '2 + 1 = 3' } };
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
function fakeRoot() {
  const listeners = new Map();
  return { innerHTML: '', listeners, addEventListener(name, fn) { listeners.set(name, fn); }, removeEventListener(name) { listeners.delete(name); }, contains() { return true; }, querySelector() { return null; } };
}
const settle = () => new Promise(resolve => setImmediate(resolve));
const click = (root, action, data = {}) => root.listeners.get('click')({ target: { closest: () => ({ dataset: { adminAction: action, ...data } }) } });

test('unverified and denied views never render preloaded private account data', () => {
  for (const access of ['checking', 'denied', 'error']) {
    const html = adminView(state({ access, users: [{ id: 'u1', name: 'Private Name', email: 'private@example.test' }] }));
    assert.doesNotMatch(html, /Private Name|private@example|admin-table|Учебный прогресс/);
    assert.match(html, /data-admin-action="back"/);
  }
});

test('account names, email, identifiers, search and feedback are escaped', () => {
  const attack = '"><img src=x onerror="alert(1)">';
  const html = adminView(state({ usersQuery: attack, error: attack, users: [{ id: attack, name: attack, email: '<script>bad()</script>', grade: 8, completedCount: 4, role: 'student', status: 'active' }] }));
  assert.doesNotMatch(html, /<img|<script|data-admin-user=""><|value=""><|role="alert"><img/);
  assert.match(html, /&lt;img/);
  assert.match(html, /&lt;script&gt;/);
  assert.match(html, /4<\/td>/);
});

test('user detail exposes saved totals and clamps progress; admin cannot be blocked', () => {
  const detail = { user: { id: '1', name: 'Анна', email: 'anna@example.test', role: 'admin', status: 'active' }, progress: { grade: 9, completedCount: 20, subjects: [{ subject: 'algebra', completedCount: 20, totalLessons: 10 }] } };
  const html = userDetailView(state({ selectedUserId: '1', userDetail: detail }));
  assert.match(html, /9 класс/);
  assert.match(html, />20 <span>уроков пройдено/);
  assert.match(html, /max="10" value="10"/);
  assert.doesNotMatch(html, /data-admin-action="status"/);
  assert.match(userDetailView(state({ userDetail: { ...detail, user: { ...detail.user, role: 'student' } } })), /data-admin-action="status"/);
});

test('pending progress shows unavailable counts and a partial overview instead of zero completions', () => {
  const user = {id:'pending-progress',name:'Алия',role:'student',status:'active',completedCount:null,summaryPending:true};
  const html = adminView(state({overview:{completedLessons:6,progressSummariesPending:12},users:[user]}));
  assert.match(html, /Подтверждено завершённых уроков · данные неполные/);
  assert.match(html, /Статистика ожидает обновления: 12 аккаунтов/);
  assert.match(html, /data-admin-action="rebuild-summaries"/);
  assert.match(html, /<td>Ожидает обновления<\/td>/);
  const detail = userDetailView(state({userDetail:{user,progress:{completedCount:null,summaryPending:true,subjects:[{subject:'algebra',completedCount:null,totalLessons:100}],lessons:[]}}}));
  assert.match(detail, /Статистика по предметам ожидает обновления/);
  assert.match(detail, /Список пройденных уроков будет доступен после обновления/);
  assert.doesNotMatch(detail, /0 <span>уроков пройдено|<progress |Завершённых уроков и начатых занятий пока нет/);
  assert.doesNotMatch(adminView(state()), /data-admin-action="rebuild-summaries"/);
});

test('explicit null summary counts remain unavailable even without a pending flag', () => {
  const user = {id:'unknown',role:'student',completedCount:null};
  const html = adminView(state({overview:{completedLessons:null,progressSummariesPending:1},users:[user]}));
  assert.match(html, /<strong>—<\/strong><span>Подтверждено/);
  assert.match(html, /<td>Ожидает обновления<\/td>/);
  const detail = userDetailView(state({userDetail:{user,progress:{completedCount:null,subjects:[{subject:'geometry',completedCount:null,totalLessons:100}]}}}));
  assert.match(detail, /Ожидает обновления/);
  assert.doesNotMatch(detail, /<progress /);
});

test('pagination is disabled without a next cursor, and editor can be hidden', () => {
  const html = adminView(state({ enableLessonEditor: false, usersTotal: 0 }));
  assert.match(html, /data-admin-action="users-prev" disabled/);
  assert.match(html, /data-admin-action="users-next" disabled/);
  assert.doesNotMatch(html, /tab-lessons|Объяснения к урокам/);
  assert.doesNotMatch(adminView(state({ nextCursor: 'opaque' })), /data-admin-action="users-next" disabled/);
});

test('wide users table has a keyboard-accessible scroll region that contains positioned labels', async () => {
  const html = adminView(state({ users: [{ id: 'u1', name: 'Анна', email: 'anna@example.test' }] }));
  const scrollRegion = html.match(/<div class="admin-table-scroll"([^>]*)>([\s\S]*?)<\/table><\/div>/);
  assert.ok(scrollRegion, 'the whole table must remain inside its horizontal scroll region');
  assert.match(scrollRegion[1], /role="region"/);
  assert.match(scrollRegion[1], /aria-label="Список аккаунтов"/);
  assert.match(scrollRegion[1], /tabindex="0"/);
  assert.match(scrollRegion[2], /<span class="sr-only">Действие<\/span>/);
  const css = await readFile(new URL('../dist/admin.css', import.meta.url), 'utf8');
  const scrollStyles = css.match(/\.admin-table-scroll\s*\{([^}]+)\}/)?.[1] || '';
  assert.match(scrollStyles, /position:\s*relative\s*;/, 'absolute screen-reader labels need a containing block inside the scrollport');
  assert.match(scrollStyles, /overflow-x:\s*auto\s*;/, 'wide columns must remain reachable instead of being clipped');
});

test('guide editing retains examples and section metadata while validating text limits', () => {
  const original = { ...guide, sections: [{ ...guide.sections[0], formula: 'x + 1 = 3' }] };
  const fields = { heading: ' Новый заголовок ', paragraphs: 'Абзац один.\n\nАбзац два.', 'section-0-heading': 'Раздел', 'section-0-body': 'Сравни x < 2 и x > 4.' };
  const edited = guideFromFields(original, fields);
  assert.equal(edited.heading, 'Новый заголовок');
  assert.deepEqual(edited.paragraphs, ['Абзац один.', 'Абзац два.']);
  assert.deepEqual(edited.example, original.example);
  assert.equal(edited.sections[0].formula, 'x + 1 = 3');
  assert.equal(original.heading, 'Уравнения');
  assert.throws(() => guideFromFields(original, { ...fields, paragraphs: '' }), /абзац/);
  assert.throws(() => guideFromFields(original, { ...fields, 'section-0-body': '' }), /раздела/);
  assert.throws(() => guideFromFields(original, { ...fields, heading: 'x'.repeat(241) }), /240/);
});

test('lesson editor treats all saved copy as plain text, including textarea end tags', () => {
  const html = adminView(state({ tab: 'lessons', editor: { lesson: { id: 'a', title: 'Уравнения', subject: 'algebra', grade: 7 }, guide: { ...guide, paragraphs: ['</textarea><script>alert(1)</script>'] } } }));
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /&lt;\/textarea&gt;&lt;script&gt;/);
  assert.match(html, /data-admin-form="editor"/);
  assert.doesNotMatch(html, /contenteditable/);
});

test('a superseded detail reply cannot replace the newest user even if abort is ignored', async () => {
  const calls = [];
  const requests = createAdminRequests((path, options) => { const response = deferred(); calls.push({ path, options, response }); return response.promise; });
  const first = requests.run('user', '/users/first');
  const second = requests.run('user', '/users/second');
  assert.equal(calls[0].options.signal.aborted, true);
  calls[1].response.resolve({ user: { id: 'second' } });
  assert.deepEqual(await second, { stale: false, data: { user: { id: 'second' } } });
  calls[0].response.resolve({ user: { id: 'first' } });
  assert.deepEqual(await first, { stale: true });
  requests.destroy();
});

test('destroy aborts all outstanding requests and suppresses late errors', async () => {
  const response = deferred(); let signal;
  const requests = createAdminRequests((_path, options) => { signal = options.signal; return response.promise; });
  const pending = requests.run('users', '/users');
  requests.destroy();
  assert.equal(signal.aborted, true);
  response.reject(new Error('Late failure'));
  assert.deepEqual(await pending, { stale: true });
  assert.deepEqual(await requests.run('users', '/users'), { stale: true });
});

test('initial access rejection never fetches the account list and destroys listeners', async () => {
  const root = fakeRoot(); const paths = [];
  const controller = mountAdmin(root, { api: async path => { paths.push(path); throw Object.assign(new Error('Forbidden'), { status: 403 }); } });
  await controller.ready;
  assert.deepEqual(paths, ['/api/admin/overview']);
  assert.match(root.innerHTML, /Доступ только для администратора/);
  assert.doesNotMatch(root.innerHTML, /admin-table|Аккаунтов/);
  controller.destroy();
  assert.equal(root.listeners.size, 0);
});

test('a denied list request removes overview data and a destroyed mount ignores late initialization', async () => {
  const root = fakeRoot();
  const controller = mountAdmin(root, { api: async path => {
    if (path.endsWith('overview')) return { totalUsers: 847 };
    throw Object.assign(new Error('Expired'), { status: 401 });
  } });
  await controller.ready;
  assert.match(root.innerHTML, /Сессия завершилась/);
  assert.doesNotMatch(root.innerHTML, /847|admin-metric/);
  controller.destroy();
  const nextRoot = fakeRoot(); const pending = deferred();
  const next = mountAdmin(nextRoot, { api: () => pending.promise });
  next.destroy(); const snapshot = nextRoot.innerHTML;
  pending.resolve({ totalUsers: 123 }); await next.ready;
  assert.equal(nextRoot.innerHTML, snapshot);
});

test('pagination sends the opaque cursor and account blocking requires a separate confirmation', async () => {
  const root = fakeRoot(); const calls = [];
  const user = { id: 'student-1', name: 'Анна', email: 'anna@example.test', role: 'user', status: 'active', completedCount: 4 };
  const controller = mountAdmin(root, { api: async (path, options) => {
    calls.push({ path, options });
    if (path.endsWith('/overview')) return { totalUsers: 2 };
    if (path.startsWith('/api/admin/users?')) return { users: [user], total: 2, nextCursor: 'next&cursor' };
    if (options.method === 'PATCH') return { user: { ...user, status: options.body.status } };
    return { user, progress: { completedCount: 4, subjects: [] } };
  } });
  await controller.ready;
  click(root, 'users-next'); await settle();
  assert.match(calls.at(-1).path, /cursor=next%26cursor/);
  assert.match(root.innerHTML, /Страница 2/);
  click(root, 'users-prev'); await settle();
  assert.doesNotMatch(calls.at(-1).path, /cursor=/);
  click(root, 'user', { adminUser: user.id }); await settle();
  click(root, 'status');
  assert.match(root.innerHTML, /Заблокировать этот аккаунт\?/);
  assert.equal(calls.filter(call => call.options.method === 'PATCH').length, 0);
  click(root, 'confirm-status'); await settle();
  const writes = calls.filter(call => call.options.method === 'PATCH');
  assert.equal(writes.length, 1);
  assert.equal(writes[0].path, '/api/admin/users/student-1');
  assert.deepEqual(writes[0].options.body, { status: 'blocked' });
  assert.match(root.innerHTML, /Аккаунт заблокирован\./);
  assert.match(root.innerHTML, /Разблокировать/);
  controller.destroy();
});

test('statistics rebuild is explicit, caps each click at ten accounts and refreshes the remaining count', async t => {
  const root = fakeRoot(), calls = [];
  let processed = 0;
  const controller = mountAdmin(root,{api:async (path,options) => {
    calls.push({path,options});
    if (path.endsWith('/overview')) return {completedLessons:processed,progressSummariesPending:12-processed};
    if (path.startsWith('/api/admin/users?')) return {users:[],total:12};
    assert.equal(path,'/api/admin/progress-summaries/rebuild');
    assert.equal(options.method,'POST');
    assert.deepEqual(options.body,processed === 0 || processed === 10 ? {} : {afterId:`user-${processed}`});
    if (processed === 12) return {processed:0,nextCursor:null};
    processed++;
    return {processed:1,nextCursor:`user-${processed}`,userId:`user-${processed}`};
  }});
  t.after(()=>controller.destroy());
  await controller.ready;
  assert.equal(processed,0,'Opening the panel must not trigger a rebuild');
  click(root,'rebuild-summaries');
  assert.match(root.innerHTML,/data-admin-action="rebuild-summaries" disabled/);
  click(root,'rebuild-summaries');
  await settle();
  assert.equal(processed,10,'A double click cannot create a second batch');
  assert.match(root.innerHTML,/Статистика ожидает обновления: 2 аккаунтов/);
  assert.match(root.innerHTML,/Обновлена статистика аккаунтов: 10/);
  assert.equal(calls.filter(call=>call.path.endsWith('/overview')).length,2);
  assert.equal(calls.filter(call=>call.path.startsWith('/api/admin/users?')).length,2);
  click(root,'rebuild-summaries');await settle();
  assert.equal(processed,12);
  assert.doesNotMatch(root.innerHTML,/data-admin-action="rebuild-summaries"/);
});

test('statistics rebuild stops on an unchanged cursor and on oversized or rate limited histories', async t => {
  for (const failure of [null,'progress_too_complex','rate_limited']) {
    const root=fakeRoot(); let writes=0;
    const controller=mountAdmin(root,{api:async(path)=>{
      if(path.startsWith('/api/adaptive/classroom'))return {pendingTeachers:[]};
      if(path.startsWith('/api/admin/reports'))return {reports:[]};
      if(path.endsWith('/overview'))return {progressSummariesPending:3};
      if(path.startsWith('/api/admin/users?'))return {users:[]};
      writes++;
      if(failure)throw Object.assign(new Error('Provider message'),{status:failure==='rate_limited'?429:413,code:failure});
      return {processed:0,nextCursor:'',userId:'changed'};
    }});
    t.after(()=>controller.destroy());await controller.ready;
    click(root,'rebuild-summaries');await settle();
    assert.equal(writes,1);
    assert.match(root.innerHTML,/Статистика ожидает обновления: 3 аккаунтов/);
    assert.doesNotMatch(root.innerHTML,/data-admin-action="rebuild-summaries" disabled/);
    assert.match(root.innerHTML,failure==='progress_too_complex'?/Обратись к разработчику/:failure==='rate_limited'?/Подожди немного/:/Данные аккаунта изменились/);
  }
});

test('cancelling or destroying a rebuild aborts its request and cannot start another row after a late response', async () => {
  for(const destroy of [false,true]) {
    const root=fakeRoot(), pending=deferred();let writes=0,signal;
    const controller=mountAdmin(root,{api:async(path,options)=>{
      if(path.startsWith('/api/adaptive/classroom'))return {pendingTeachers:[]};
      if(path.startsWith('/api/admin/reports'))return {reports:[]};
      if(path.endsWith('/overview'))return {progressSummariesPending:5};
      if(path.startsWith('/api/admin/users?'))return {users:[]};
      writes++;signal=options.signal;return pending.promise;
    }});
    await controller.ready;click(root,'rebuild-summaries');
    if(destroy)controller.destroy();else click(root,'cancel-summary-rebuild');
    assert.equal(signal.aborted,true);
    const snapshot=root.innerHTML;
    pending.resolve({processed:1,nextCursor:'user-1',userId:'user-1'});await settle();
    assert.equal(writes,1);
    if(destroy)assert.equal(root.innerHTML,snapshot);
    else {assert.match(root.innerHTML,/Обновление статистики остановлено/);controller.destroy();}
  }
});

test('expired authorization during a rebuild removes private data and does not request more summaries', async t => {
  const root=fakeRoot(),calls=[];
  const controller=mountAdmin(root,{api:async(path)=>{
    if(path.startsWith('/api/adaptive/classroom'))return {pendingTeachers:[]};
    if(path.startsWith('/api/admin/reports'))return {reports:[]};
    calls.push(path);
    if(path.endsWith('/overview'))return {totalUsers:847,progressSummariesPending:3};
    if(path.startsWith('/api/admin/users?'))return {users:[]};
    throw Object.assign(new Error('Expired'),{status:401});
  }});
  t.after(()=>controller.destroy());await controller.ready;
  click(root,'rebuild-summaries');await settle();
  assert.equal(calls.length,3);
  assert.match(root.innerHTML,/Сессия завершилась/);
  assert.doesNotMatch(root.innerHTML,/847|admin-metric|rebuild-summaries/);
});

test('authorization failure while refreshing after a rebuild error takes precedence over that error', async t => {
  const root=fakeRoot();let rebuildStarted=false;
  const controller=mountAdmin(root,{api:async(path)=>{
    if(path.endsWith('/overview')) {
      if(rebuildStarted)throw Object.assign(new Error('Expired'),{status:401});
      return {totalUsers:847,progressSummariesPending:3};
    }
    if(path.startsWith('/api/admin/users?'))return {users:[]};
    rebuildStarted=true;
    throw Object.assign(new Error('Too large'),{status:413,code:'progress_too_complex'});
  }});
  t.after(()=>controller.destroy());await controller.ready;
  click(root,'rebuild-summaries');await settle();
  assert.match(root.innerHTML,/Сессия завершилась/);
  assert.doesNotMatch(root.innerHTML,/847|admin-metric|Обратись к разработчику/);
});

test('teacher requests can be approved or rejected from the panel', async t => {
  const root=fakeRoot(),posts=[];
  let pending=[{username:'anna_t',display_name:'Анна Петровна',school:'Школа 7',requested_at:'2026-12-30T10:00:00Z'},{username:'boris_t',display_name:'',school:null,requested_at:'2026-12-30T11:00:00Z'}];
  const controller=mountAdmin(root,{api:async(path,options={})=>{
    if(path.endsWith('/overview'))return {totalUsers:3};
    if(path.startsWith('/api/admin/users?'))return {users:[]};
    if(path==='/api/adaptive/classroom/classes')return {classes:[],pendingTeachers:pending};
    if(path==='/api/adaptive/classroom/teacher'){posts.push(options.body);pending=pending.filter(item=>item.username!==options.body.username);return {ok:true};}
    throw new Error(`unexpected ${path}`);
  }});
  t.after(()=>controller.destroy());await controller.ready;await settle();
  assert.match(root.innerHTML,/Заявки учителей/);
  assert.match(root.innerHTML,/Анна Петровна[\s\S]*@anna_t · Школа 7/);
  click(root,'teacher-approve',{adminTeacher:'anna_t'});await settle();
  assert.deepEqual(posts[0],{username:'anna_t',action:'grant'});
  assert.match(root.innerHTML,/@anna_t подтверждён/);
  assert.doesNotMatch(root.innerHTML,/data-admin-teacher="anna_t"/);
  click(root,'teacher-reject',{adminTeacher:'boris_t'});await settle();
  assert.deepEqual(posts[1],{username:'boris_t',action:'revoke'});
  assert.match(root.innerHTML,/Новых заявок нет/);
});

test('the teacher block stays hidden when the classroom service is unavailable', async t => {
  const root=fakeRoot();
  const controller=mountAdmin(root,{api:async path=>{
    if(path.endsWith('/overview'))return {totalUsers:3};
    if(path.startsWith('/api/admin/users?'))return {users:[]};
    throw Object.assign(new Error('Unavailable'),{status:503,code:'classroom_unavailable'});
  }});
  t.after(()=>controller.destroy());await controller.ready;await settle();
  assert.doesNotMatch(root.innerHTML,/Заявки учителей/);
  assert.doesNotMatch(root.innerHTML,/admin-message--error/);
});
