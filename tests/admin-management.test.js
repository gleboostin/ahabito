import test from 'node:test';
import assert from 'node:assert/strict';
import { adminView, userDetailView } from '../dist/admin-ui.js';
import { mountAdmin, profileFromFields } from '../dist/admin-client.js';

const settle = () => new Promise(resolve=>setImmediate(resolve));
const deferred = () => {let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return {promise,resolve,reject};};
const decode = value => value.replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&');
const attr = (tag,key) => tag.match(new RegExp(`\\b${key}="([^"]*)"`))?.[1] ?? '';
function host(t) {
  const originalFormData = globalThis.FormData;
  globalThis.FormData = class {constructor(form){this.values={...form.values};}get(key){return this.values[key] ?? null;}delete(key){delete this.values[key];}};
  t.after(()=>{globalThis.FormData=originalFormData;});
  const listeners=new Map(); let markup=''; const forms=new Map(), renders=[];
  return {
    forms,listeners,renders,contains:()=>true,
    get innerHTML(){return markup;},
    set innerHTML(value){
      markup=value; renders.push(value); forms.clear();
      for (const match of value.matchAll(/<form\b[^>]*data-admin-form="([^"]+)"[^>]*>([\s\S]*?)<\/form>/g)) {
        const values={};
        for(const input of match[2].matchAll(/<input\b[^>]*>/g)) values[attr(input[0],'name')]=attr(input[0],'type')==='checkbox' && !/\schecked[\s>]/.test(input[0]) ? '' : decode(attr(input[0],'value'));
        for(const area of match[2].matchAll(/<textarea\b([^>]*)>([\s\S]*?)<\/textarea>/g)) values[attr(area[1],'name')]=decode(area[2]);
        for(const select of match[2].matchAll(/<select\b([^>]*)>([\s\S]*?)<\/select>/g)) {
          const options=[...select[2].matchAll(/<option\b[^>]*>/g)].map(item=>item[0]);
          values[attr(select[1],'name')]=decode(attr(options.find(option=>/\sselected[\s>]/.test(option)) || options[0] || '', 'value'));
        }
        forms.set(match[1],{dataset:{adminForm:match[1]},values,querySelector(selector){
          const key=selector.match(/input\[name="([^"]+)"\]/)?.[1];
          return key && Object.hasOwn(values,key) ? {get value(){return values[key];},set value(value){values[key]=value;}} : null;
        }});
      }
    },
    addEventListener:(key,callback)=>listeners.set(key,callback),removeEventListener:key=>listeners.delete(key),
    querySelector:selector=>forms.get(selector.match(/data-admin-form="([^"]+)"/)?.[1]) || null,
    click(action,data={}){listeners.get('click')({target:{closest:()=>({dataset:{adminAction:action,...data}})}});},
    edit(kind,values){const form=forms.get(kind);assert.ok(form,`Expected ${kind} form`);Object.assign(form.values,values);listeners.get('input')({target:{closest:()=>form}});},
    submit(kind){listeners.get('submit')({target:forms.get(kind),preventDefault(){}});},
  };
}
const detail = (id='s1', extra={}) => ({
  user:{id,username:`student_${id}`,name:'Алия',displayName:'Алия',role:'student',status:'active',profileVersion:2,createdAt:1735689600000,lastSeenAt:1735776000000},
  progress:{grade:8,revision:4,updatedAt:1735776000000,completedCount:1,totalLessons:376,subjects:[],lessons:[]},
  sessions:{activeCount:3},capabilities:{canEdit:true,canChangeStatus:true,canRevokeSessions:true,canResetPassword:true,canDelete:true},...extra,
});
async function mounted(t, override) {
  const root=host(t),calls=[];
  const api=async(path,options)=>{
    calls.push({path,options});
    const result=override?.(path,options,calls);
    if(result!==undefined)return result;
    if(path.endsWith('/overview'))return {totalUsers:2};
    if(path.startsWith('/api/admin/users?'))return {users:[detail().user],nextCursor:'next&opaque',total:2};
    if(path.startsWith('/api/admin/audit'))return {entries:[],nextCursor:null};
    if(path.startsWith('/api/admin/lessons?'))return {lessons:[]};
    return detail(path.split('/').at(-1));
  };
  const controller=mountAdmin(root,{api});t.after(()=>controller.destroy());await controller.ready;
  return {root,calls,controller};
}
const viewState = extra=>({access:'granted',tab:'users',enableLessonEditor:true,users:[],overview:{},...extra});

test('filters and dates are explicit; absent grades and pending accounts are not mislabeled',()=>{
  const html=adminView(viewState({users:[{...detail().user,grade:null,status:'pending'}],usersFilters:{status:'pending',role:'student',grade:'none'}}));
  assert.match(html,/Регистрация/);assert.match(html,/Последняя активность/);assert.match(html,/2025/);
  assert.match(html,/value="pending" selected/);assert.match(html,/value="student" selected/);assert.match(html,/value="none" selected/);
  assert.match(html,/Ожидает подтверждения/);assert.match(html,/Не указан/);assert.doesNotMatch(html,/>7 класс<\/td>/);
  assert.match(html,/maxlength="150"/);
});

test('detail shows selected lesson history and safe legacy data without solution notes or password fields',()=>{
  const value=detail();value.user.telegramUsername='old_student';
  value.progress.lessons=[{id:'done',title:'Дроби',status:'completed',subject:'algebra',grade:8,completedAt:1735776000000,reviewCount:2},
    {id:'draft',title:'Треугольники',status:'in_progress',subject:'geometry',grade:8},
    {id:'never',title:'Ещё не начатый урок',status:'not_started'}];
  value.progress.privateNotes='private solution';value.user.passwordHash='private hash';
  const html=userDetailView(viewState({userDetail:value}));
  assert.match(html,/Дроби/);assert.match(html,/Треугольники/);assert.match(html,/Завершён/);assert.match(html,/В работе/);
  assert.match(html,/@old_student/);assert.match(html,/Дата и время:/);
  assert.doesNotMatch(html,/private solution|private hash|Ещё не начатый урок|name="password"|name="role"/);
  assert.match(html,/name="displayName" maxlength="40"/);
});

test('protected server capabilities remove profile, status and session controls even for a student role',()=>{
  const value=detail('self',{capabilities:{canEdit:false,canChangeStatus:false,canRevokeSessions:false}});
  const html=userDetailView(viewState({userDetail:value}));
  assert.doesNotMatch(html,/data-admin-form="user-profile"|data-admin-action="status"|data-admin-action="sessions"/);
});

test('profile validation preserves legacy missing nickname and class, strips extra keys, and enforces server bounds',()=>{
  assert.deepEqual(profileFromFields({username:'',displayName:' Алия ',grade:'',role:'admin'}),{username:null,displayName:'Алия',grade:null});
  assert.deepEqual(profileFromFields({username:' New_Nick ',displayName:'Алия',grade:'9'}),{username:'new_nick',displayName:'Алия',grade:9});
  for(const patch of [{username:'bad@name'},{displayName:'x'.repeat(41)},{displayName:''},{grade:'12'},{grade:'8.5'}]) {
    assert.throws(()=>profileFromFields({username:'student',displayName:'Алия',grade:'8',...patch}));
  }
});

test('statistics refresh preserves the selected account and unsaved profile edits',async t=>{
  let rebuilt=false;
  const pendingDetail=()=>{
    const value=detail();
    value.progress={...value.progress,completedCount:rebuilt?3:null,summaryPending:!rebuilt};
    return value;
  };
  const {root,controller}=await mounted(t,(path)=>{
    if(path.endsWith('/overview'))return {completedLessons:rebuilt?3:0,progressSummariesPending:rebuilt?0:1};
    if(path.startsWith('/api/admin/users?'))return {users:[{...detail().user,completedCount:rebuilt?3:null,summaryPending:!rebuilt}],total:1};
    if(path==='/api/admin/users/s1')return pendingDetail();
    if(path==='/api/admin/progress-summaries/rebuild'){
      if(rebuilt)return {processed:0,nextCursor:null};
      rebuilt=true;return {processed:1,nextCursor:'s1',userId:'s1'};
    }
  });
  root.click('user',{adminUser:'s1'});await settle();
  root.edit('user-profile',{displayName:'Несохранённое имя'});
  root.click('rebuild-summaries');await settle();
  assert.equal(root.forms.get('user-profile').values.displayName,'Несохранённое имя');
  assert.equal(controller.isDirty(),true);
  assert.match(root.innerHTML,/>3 <span>уроков пройдено/);
  assert.doesNotMatch(root.innerHTML,/Статистика по предметам ожидает обновления|<td>Ожидает обновления/);
});

test('filter submissions preserve filter values in pagination and reset the cursor when changed',async t=>{
  const {root,calls}=await mounted(t);
  root.edit('users',{q:' Алия & друзья ',status:'blocked',role:'student',grade:'8'});root.submit('users');await settle();
  let query=new URL('https://local.test'+calls.at(-1).path).searchParams;
  assert.equal(query.get('q'),'Алия & друзья');assert.equal(query.get('status'),'blocked');assert.equal(query.get('role'),'student');assert.equal(query.get('grade'),'8');
  root.click('users-next');await settle();query=new URL('https://local.test'+calls.at(-1).path).searchParams;
  assert.equal(query.get('cursor'),'next&opaque');assert.equal(query.get('status'),'blocked');
  root.edit('users',{q:'',status:'',role:'admin',grade:''});root.submit('users');await settle();
  query=new URL('https://local.test'+calls.at(-1).path).searchParams;
  assert.equal(query.get('cursor'),null);assert.equal(query.get('status'),null);assert.equal(query.get('role'),'admin');assert.match(root.innerHTML,/Страница 1/);
});

test('profile saves use both original CAS versions and preserve raw typed drafts after conflict',async t=>{
  const write=deferred();
  const {root,calls,controller}=await mounted(t,(path,options)=>options.method==='PATCH'?write.promise:undefined);
  root.click('user',{adminUser:'s1'});await settle();
  root.edit('user-profile',{username:' New_Nick ',displayName:'  Новое имя  ',grade:'9'});
  assert.equal(controller.isDirty(),true);root.submit('user-profile');root.submit('user-profile');
  const writes=calls.filter(call=>call.options.method==='PATCH');assert.equal(writes.length,1);
  assert.equal(writes[0].path,'/api/admin/users/s1/profile');
  assert.deepEqual(writes[0].options.body,{username:'new_nick',displayName:'Новое имя',grade:9,expectedProfileVersion:2,expectedProgressRevision:4});
  write.reject(Object.assign(new Error('Conflict'),{status:409,code:'revision_conflict'}));await settle();
  assert.equal(root.forms.get('user-profile').values.displayName,'  Новое имя  ');
  assert.equal(root.forms.get('user-profile').values.username,' New_Nick ');
  assert.match(root.innerHTML,/изменились в другой сессии/);assert.equal(controller.isDirty(),true);
  const count=calls.length;root.click('reload-user');assert.equal(calls.length,count);assert.match(root.innerHTML,/data-admin-action="discard-changes"/);
  root.click('keep-changes');assert.equal(root.forms.get('user-profile').values.grade,'9');
  root.click('reload-user');root.click('discard-changes');await settle();
  assert.equal(controller.isDirty(),false);assert.equal(root.forms.get('user-profile').values.displayName,'Алия');
});

test('successful legacy profile save supports absent nickname and grade without restarting any learning state',async t=>{
  const legacy=detail('legacy');legacy.user.username=null;legacy.progress.grade=null;
  const {root,calls,controller}=await mounted(t,(path,options)=>{
    if(path==='/api/admin/users/legacy')return structuredClone(legacy);
    if(options.method==='PATCH')return {...legacy,user:{...legacy.user,displayName:options.body.displayName,name:options.body.displayName,profileVersion:3}};
  });
  root.click('user',{adminUser:'legacy'});await settle();root.edit('user-profile',{displayName:'Новое имя'});root.submit('user-profile');await settle();
  const write=calls.find(call=>call.options.method==='PATCH');assert.equal(write.options.body.username,null);assert.equal(write.options.body.grade,null);
  assert.equal(controller.isDirty(),false);assert.match(root.innerHTML,/Данные аккаунта сохранены/);assert.equal(root.forms.get('user-profile').values.displayName,'Новое имя');
  assert.equal(calls.filter(call=>call.options.method==='PUT').length,0);
});

test('dirty user edits block account switching and tab changes until explicit discard',async t=>{
  const {root,calls,controller}=await mounted(t);root.click('user',{adminUser:'s1'});await settle();root.edit('user-profile',{displayName:'Несохранённое имя'});
  const count=calls.length;root.click('user',{adminUser:'s2'});assert.equal(calls.length,count);
  root.click('keep-changes');root.click('tab-audit');assert.equal(calls.length,count);assert.match(root.innerHTML,/Несохранённое имя/);
  root.click('discard-changes');await settle();assert.equal(calls.at(-1).path,'/api/admin/audit');assert.equal(controller.isDirty(),false);assert.match(root.innerHTML,/История действий/);
});

test('session revocation requires confirmation and cannot silently update the version protecting a dirty profile',async t=>{
  const {root,calls}=await mounted(t,(path,options)=>{
    if(path.endsWith('/revoke-sessions'))return detail('s1',{user:{...detail().user,profileVersion:9},progress:{...detail().progress,revision:20},sessions:{activeCount:0},revokedSessions:3});
    if(options.method==='PATCH')throw Object.assign(new Error('Profile changed'),{status:409,code:'user_changed'});
  });
  root.click('user',{adminUser:'s1'});await settle();root.edit('user-profile',{displayName:'Мой черновик'});root.click('sessions');
  assert.equal(calls.filter(call=>call.options.method==='POST').length,0);assert.match(root.innerHTML,/Завершить все сессии\?/);
  root.click('confirm-sessions');await settle();assert.equal(calls.filter(call=>call.options.method==='POST').length,1);
  assert.equal(root.forms.get('user-profile').values.displayName,'Мой черновик');assert.match(root.innerHTML,/Все сессии ученика завершены/);
  root.submit('user-profile');await settle();
  const write=calls.find(call=>call.options.method==='PATCH');assert.equal(write.options.body.expectedProfileVersion,2);assert.equal(write.options.body.expectedProgressRevision,4);
});

test('an own session action can advance the profile token only when editable fields and learning revision are unchanged',async t=>{
  const {root,calls}=await mounted(t,(path,options)=>{
    if(path.endsWith('/revoke-sessions'))return detail('s1',{user:{...detail().user,profileVersion:3},sessions:{activeCount:0}});
    if(options.method==='PATCH')return detail('s1',{user:{...detail().user,name:options.body.displayName,displayName:options.body.displayName,profileVersion:4}});
  });
  root.click('user',{adminUser:'s1'});await settle();root.edit('user-profile',{displayName:'Сохрани черновик'});
  root.click('sessions');root.click('confirm-sessions');await settle();root.submit('user-profile');await settle();
  const write=calls.find(call=>call.options.method==='PATCH');assert.equal(write.options.body.expectedProfileVersion,3);assert.equal(write.options.body.expectedProgressRevision,4);
  assert.equal(write.options.body.displayName,'Сохрани черновик');assert.match(root.innerHTML,/Данные аккаунта сохранены/);
});

test('audit escapes all fields, whitelists changes, and paginates without exposing private metadata',async t=>{
  const attack='<img src=x onerror=alert(1)>';
  const entry={id:1,actor:{username:attack},target:{name:attack},action:'user.profile_updated',createdAt:1735689600000,changes:{displayName:{before:'Старое',after:attack},passwordHash:{after:'SECRET'}},metadata:{token:'SECRET'}};
  const {root,calls}=await mounted(t,path=>path.startsWith('/api/admin/audit')?{entries:[entry],nextCursor:'audit&next'}:undefined);
  root.click('tab-audit');await settle();assert.match(root.innerHTML,/&lt;img/);assert.doesNotMatch(root.innerHTML,/<img|SECRET|passwordHash/);
  assert.match(root.innerHTML,/Данные аккаунта изменены/);assert.match(root.innerHTML,/Старое →/);root.click('audit-next');await settle();assert.match(calls.at(-1).path,/cursor=audit%26next/);
  root.click('audit-prev');await settle();assert.equal(calls.at(-1).path,'/api/admin/audit');
});

test('late user and audit replies cannot change another selected view',async t=>{
  const slowUser=deferred(),slowAudit=deferred();
  const {root,calls}=await mounted(t,path=>path==='/api/admin/users/slow'?slowUser.promise:path.startsWith('/api/admin/audit')?slowAudit.promise:undefined);
  root.click('user',{adminUser:'slow'});root.click('user',{adminUser:'s2'});await settle();
  slowUser.resolve(detail('slow'));await settle();assert.match(root.innerHTML,/student_s2/);assert.doesNotMatch(root.innerHTML,/student_slow/);
  root.click('tab-audit');root.click('tab-users');await settle();slowAudit.resolve({entries:[{action:'SECRET_STALE_EVENT'}]});await settle();
  assert.doesNotMatch(root.innerHTML,/SECRET_STALE_EVENT/);assert.equal(calls.find(call=>call.path==='/api/admin/audit').options.signal.aborted,true);
});

test('dirty lesson text survives tab confirmation and failed publication',async t=>{
  const guide={heading:'Введение',paragraphs:['Начало'],sections:[{heading:'Раздел',body:'Объяснение'}]};
  const {root,controller}=await mounted(t,(path,options)=>{
    if(options.method==='PUT')throw Object.assign(new Error('Network unavailable'),{status:503});
    if(path==='/api/admin/lessons/a')return {lesson:{id:'a',title:'Тема',subject:'algebra',grade:7},guide,version:1};
  });
  root.click('tab-lessons');await settle();root.click('lesson',{adminLesson:'a'});await settle();
  root.edit('editor',{paragraphs:'Текст\n\nкоторый нельзя потерять'});root.click('tab-users');assert.equal(controller.isDirty(),true);
  root.click('keep-changes');assert.match(root.forms.get('editor').values.paragraphs,/нельзя потерять/);
  root.submit('editor');await settle();assert.match(root.forms.get('editor').values.paragraphs,/нельзя потерять/);assert.equal(controller.isDirty(),true);
});

test('admin nickname edits share Unicode normalization and the 2–32 character policy',()=>{
  assert.deepEqual(profileFromFields({username:'  Маша   Math-8._ ',displayName:'Маша',grade:'8'}),{username:'маша math-8._',displayName:'Маша',grade:8});
  assert.equal(profileFromFields({username:'ＡＢ',displayName:'Маша',grade:'8'}).username,'ab');
  for(const username of ['а','я'.repeat(33),'学员','bad@name']) assert.throws(()=>profileFromFields({username,displayName:'Маша',grade:'8'}));
  const html=userDetailView(viewState({userDetail:detail()}));
  assert.match(html,/minlength="2" maxlength="32"/);assert.match(html,/кириллица/);assert.doesNotMatch(html,/\[A-Za-z0-9_\]/);
});

test('reset and delete require explicit server capabilities, and administrator accounts stay protected even with forged capabilities',async t=>{
  for(const value of [detail('protected',{capabilities:{canResetPassword:false,canDelete:false}}),detail('admin',{user:{...detail().user,role:'admin'}})]) {
    const html=userDetailView(viewState({userDetail:value,sensitiveAction:{kind:'password'}}));
    assert.doesNotMatch(html,/data-admin-action="reset-password"|data-admin-action="delete-user"|name="password"/);
  }
  const {root,calls}=await mounted(t,path=>path==='/api/admin/users/self'?detail('self',{capabilities:{canEdit:false,canResetPassword:false,canDelete:false}}):undefined);
  root.click('user',{adminUser:'self'});await settle();root.click('reset-password');root.click('delete-user');
  assert.equal(calls.filter(call=>call.options.method==='POST').length,0);assert.equal(root.forms.has('reset-password'),false);assert.equal(root.forms.has('delete-user'),false);
});

test('legacy accounts need a saved nickname before password reset can enable their next login',async t=>{
  const value=detail('legacy');value.user.username=null;value.capabilities.canResetPassword=false;
  const {root,calls}=await mounted(t,path=>path==='/api/admin/users/legacy'?value:undefined);
  root.click('user',{adminUser:'legacy'});await settle();
  assert.match(root.innerHTML,/Сначала добавь никнейм/);assert.match(root.innerHTML,/data-admin-action="reset-password" disabled/);
  root.edit('user-profile',{username:'ещё не сохранён'});root.click('reset-password');assert.equal(root.forms.has('reset-password'),false);
  assert.equal(calls.filter(call=>call.options.method==='POST').length,0);assert.match(root.innerHTML,/data-admin-action="delete-user"/);
});

test('reset opens an empty new-password form and sends nothing until a bounded password and checkbox are confirmed',async t=>{
  const {root,calls}=await mounted(t);
  root.click('user',{adminUser:'s1'});await settle();root.click('reset-password');
  assert.equal(calls.filter(call=>call.options.method==='POST').length,0);
  assert.equal(root.forms.get('reset-password').values.password,'');
  assert.equal(root.forms.get('reset-password').values.confirmReset,'');
  assert.match(root.innerHTML,/name="password" type="password" autocomplete="new-password" minlength="12" maxlength="128" required/);
  for(const values of [{password:'x'.repeat(8),confirmReset:'yes'},{password:'x'.repeat(129),confirmReset:'yes'},{password:'disposable value 123',confirmReset:''}]) {
    root.edit('reset-password',values);const form=root.forms.get('reset-password');root.submit('reset-password');await settle();
    assert.equal(form.values.password,'','The detached control must be cleared too');
    assert.equal(root.forms.get('reset-password').values.password,'');
    assert.equal(calls.filter(call=>call.options.method==='POST').length,0);
  }
});

test('successful reset uses the captured version, prevents duplicates, clears the secret, and preserves unrelated profile edits',async t=>{
  const response=deferred(),secret='disposable reset sample';
  const {root,calls,controller}=await mounted(t,path=>path.endsWith('/reset-password')?response.promise:undefined);
  root.click('user',{adminUser:'s1'});await settle();root.edit('user-profile',{displayName:'Несохранённое имя'});root.click('reset-password');
  root.edit('reset-password',{password:secret,confirmReset:'yes'});const form=root.forms.get('reset-password');root.submit('reset-password');root.submit('reset-password');
  const posts=calls.filter(call=>call.options.method==='POST');assert.equal(posts.length,1);
  assert.equal(posts[0].path,'/api/admin/users/s1/reset-password');assert.deepEqual(posts[0].options.body,{password:secret,expectedProfileVersion:2});
  assert.equal(form.values.password,'');assert.match(root.innerHTML,/data-admin-form="reset-password"[^]*?<fieldset disabled>/);
  root.click('user',{adminUser:'s2'});assert.equal(calls.some(call=>call.path==='/api/admin/users/s2'),false);
  response.resolve({...detail(),user:{...detail().user,profileVersion:3},sessions:{activeCount:0},revokedSessions:3});await settle();
  assert.equal(root.forms.has('reset-password'),false);assert.equal(root.forms.get('user-profile').values.displayName,'Несохранённое имя');assert.equal(controller.isDirty(),true);
  assert.match(root.innerHTML,/Пароль изменён\. Завершено сессий: 3/);assert.ok(root.renders.every(html=>!html.includes(secret)));
});

test('password reset errors cannot reflect secrets and leave nonsecret edits intact',async t=>{
  const secret='sensitive test password';
  const {root,controller}=await mounted(t,path=>{if(path.endsWith('/reset-password'))throw Object.assign(new Error(secret),{status:409,code:'user_changed'});});
  root.click('user',{adminUser:'s1'});await settle();root.edit('user-profile',{displayName:'Сохранить эту правку'});root.click('reset-password');
  root.edit('reset-password',{password:secret,confirmReset:'yes'});root.submit('reset-password');await settle();
  assert.match(root.innerHTML,/Аккаунт изменился/);assert.ok(root.renders.every(html=>!html.includes(secret)));
  assert.equal(root.forms.get('reset-password').values.password,'');assert.equal(root.forms.get('reset-password').values.confirmReset,'');
  assert.equal(root.forms.get('user-profile').values.displayName,'Сохранить эту правку');assert.equal(controller.isDirty(),true);
});

test('a late overview refresh does not replace a new password being entered',async t=>{
  const overview=deferred();let loads=0;
  const {root}=await mounted(t,(path,options)=>{
    if(path.endsWith('/overview'))return ++loads===1?{totalUsers:2}:overview.promise;
    if(options.method==='PATCH')return detail('s1',{user:{...detail().user,status:'blocked',profileVersion:3}});
  });
  root.click('user',{adminUser:'s1'});await settle();root.click('status');root.click('confirm-status');await settle();
  root.click('reset-password');root.edit('reset-password',{password:'in progress disposable secret'});const form=root.forms.get('reset-password');
  overview.resolve({totalUsers:2,blockedUsers:1});await settle();assert.equal(root.forms.get('reset-password'),form);assert.equal(form.values.password,'in progress disposable secret');
});

test('cancel and dispose erase password controls and late reset responses cannot revive the mount',async t=>{
  const pending=deferred();
  const {root,calls,controller}=await mounted(t,path=>path.endsWith('/reset-password')?pending.promise:undefined);
  root.click('user',{adminUser:'s1'});await settle();root.click('reset-password');root.edit('reset-password',{password:'cancelled password value'});
  const cancelled=root.forms.get('reset-password');root.click('cancel-sensitive');assert.equal(cancelled.values.password,'');assert.equal(root.forms.has('reset-password'),false);
  root.click('reset-password');root.edit('reset-password',{password:'pending password value',confirmReset:'yes'});root.submit('reset-password');
  const signal=calls.find(call=>call.path.endsWith('/reset-password')).options.signal;
  const current=root.forms.get('reset-password');current.values.password='newly autofilled secret';controller.destroy();
  assert.equal(current.values.password,'');assert.equal(signal.aborted,true);const before=root.innerHTML;
  pending.resolve({...detail(),revokedSessions:3});await settle();assert.equal(root.innerHTML,before);assert.equal(root.listeners.size,0);
});

test('delete needs both an exact saved username and irreversible confirmation; first click never sends a mutation',async t=>{
  const {root,calls}=await mounted(t);root.click('user',{adminUser:'s1'});await settle();
  root.click('delete-user');assert.equal(calls.filter(call=>call.options.method==='POST').length,0);
  assert.match(root.innerHTML,/аккаунт, учебный профиль, прогресс и сессии/);assert.match(root.innerHTML,/Восстановить их через Ahabito нельзя/);
  assert.equal(root.forms.get('delete-user').values.confirmation,'');assert.equal(root.forms.get('delete-user').values.confirmDelete,'');
  for(const values of [{confirmation:'STUDENT_S1',confirmDelete:'yes'},{confirmation:'student_s1 ',confirmDelete:'yes'},{confirmation:'student_s1',confirmDelete:''}]) {
    root.edit('delete-user',values);root.submit('delete-user');await settle();assert.equal(calls.filter(call=>call.options.method==='POST').length,0);
  }
});

test('deletion confirms the original legacy ID, drops the deleted detail, refreshes list and overview, and retains audit access',async t=>{
  let deleted=false;
  const value=detail('legacy');value.user.username=null;
  const {root,calls,controller}=await mounted(t,(path,options)=>{
    if(path==='/api/admin/users/legacy')return value;
    if(path.endsWith('/delete')){deleted=true;return {deleted:true,userId:'legacy'};}
    if(path.startsWith('/api/admin/users?'))return {users:deleted?[]:[value.user],total:deleted?0:1,nextCursor:null};
    if(path.endsWith('/overview'))return {totalUsers:deleted?0:1};
  });
  root.click('user',{adminUser:'legacy'});await settle();root.edit('user-profile',{displayName:'Черновик для удаления'});root.click('delete-user');
  assert.match(root.innerHTML,/admin-confirm-target">legacy<\/strong>/);
  root.edit('delete-user',{confirmation:'legacy',confirmDelete:'yes'});root.submit('delete-user');await settle();
  const deletion=calls.find(call=>call.path.endsWith('/delete'));assert.deepEqual(deletion.options.body,{confirmation:'legacy',expectedProfileVersion:2});
  assert.equal(root.forms.has('user-profile'),false);assert.equal(root.forms.has('delete-user'),false);assert.equal(controller.isDirty(),false);
  assert.match(root.innerHTML,/Аккаунт и учебный прогресс удалены/);assert.match(root.innerHTML,/data-admin-action="tab-audit"/);
  assert.equal(calls.filter(call=>call.path.endsWith('/overview')).length,2);assert.equal(calls.filter(call=>call.path.startsWith('/api/admin/users?')).length,2);
});

test('delete conflicts and invalid acknowledgements retain the selected account and drafts instead of claiming success',async t=>{
  let response='conflict';
  const {root,calls,controller}=await mounted(t,path=>{
    if(path.endsWith('/delete')){
      if(response==='conflict')throw Object.assign(new Error('Changed'),{status:409,code:'user_changed'});
      return {deleted:true,userId:'another-account'};
    }
  });
  root.click('user',{adminUser:'s1'});await settle();root.edit('user-profile',{displayName:'Важная правка'});root.click('delete-user');
  for(const mode of ['conflict','wrong-id']) {
    response=mode;root.edit('delete-user',{confirmation:'student_s1',confirmDelete:'yes'});root.submit('delete-user');await settle();
    assert.equal(root.forms.get('user-profile').values.displayName,'Важная правка');assert.equal(controller.isDirty(),true);assert.doesNotMatch(root.innerHTML,/Аккаунт и учебный прогресс удалены/);
  }
  assert.equal(calls.filter(call=>call.path.startsWith('/api/admin/users?')).length,1);
});

test('pending deletion blocks repeated submits and navigation, and dispose ignores its late acknowledgement',async t=>{
  const pending=deferred();const {root,calls,controller}=await mounted(t,path=>path.endsWith('/delete')?pending.promise:undefined);
  root.click('user',{adminUser:'s1'});await settle();root.click('delete-user');root.edit('delete-user',{confirmation:'student_s1',confirmDelete:'yes'});root.submit('delete-user');root.submit('delete-user');root.click('tab-audit');
  assert.equal(calls.filter(call=>call.path.endsWith('/delete')).length,1);assert.equal(calls.some(call=>call.path.startsWith('/api/admin/audit')),false);
  const request=calls.find(call=>call.path.endsWith('/delete'));controller.destroy();assert.equal(request.options.signal.aborted,true);const before=root.innerHTML;
  pending.resolve({deleted:true,userId:'s1'});await settle();assert.equal(root.innerHTML,before);
});

test('audit identifies reset and deletion without leaking supplied secret metadata',()=>{
  const html=adminView(viewState({tab:'audit',audit:[
    {action:'user.password_reset',target:{username:'student',deleted:true},metadata:{revokedSessions:2,password:'never-render'}},
    {action:'user.deleted',target:{username:'student',deleted:true},changes:{password:{before:'never-render',after:'never-render'}}},
  ]}));
  assert.match(html,/Пароль ученика изменён/);assert.match(html,/Аккаунт удалён/);assert.match(html,/student · удалён/);assert.match(html,/Завершено сессий: 2/);assert.doesNotMatch(html,/never-render/);
});
