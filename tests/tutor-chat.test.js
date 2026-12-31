import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createTutorConversation,createTutorSession,tutorChatView,tutorProgressView,tutorError,mountTutorChat,tutorRichText,typesetTutorMath,TUTOR_UNAVAILABLE} from '../dist/tutor-chat.js';
import {loadChats,saveChat,deleteChat,chatTitle} from '../dist/tutor-history.js';

const lessons = [
  {id:'roots',title:'Квадратные корни',grade:8,subject:'algebra',questions:[]},
  {id:'triangle',title:'Треугольники',grade:8,subject:'geometry',questions:[]},
];
const user = {id:'student-1'};
const reply = (message='Начнём с определения.',ids=['roots']) => ({message,lessons:ids.map(id=>({id,title:'Untrusted title',grade:99,subject:'unknown'}))});
const deferred = () => {let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return {promise,resolve,reject};};
const tick = () => new Promise(resolve=>setImmediate(resolve));

test('guest questions are kept as a draft and never sent before authentication',async()=>{
  let calls=0;
  const session=createTutorSession({api:async()=>{calls++;return reply();},lessons});
  assert.equal(await session.submit('Как складывать корни?'),false);
  assert.equal(calls,0);
  const snapshot=session.snapshot();
  assert.equal(snapshot.messages.length,0);
  assert.equal(snapshot.draft,'Как складывать корни?');
  assert.equal(snapshot.error.kind,'auth');
  assert.match(tutorChatView(snapshot),/data-tutor-action="login"/);
  assert.doesNotMatch(tutorChatView(snapshot),/Начнём с определения/);
});

test('successful exchanges send the real question, bounded history and only a known prior lesson',async()=>{
  const calls=[];
  const session=createTutorSession({user,lessons,api:async(path,options)=>{calls.push({path,...options});return reply();}});
  assert.equal(await session.submit('  Объясни корни  '),true);
  assert.equal(calls[0].path,'/api/tutor/message');
  assert.deepEqual(calls[0].body,{message:'Объясни корни',history:[]});
  assert.equal(calls[0].method,'POST');
  assert.deepEqual(calls[0].headers,{'X-Account-Id':user.id});
  assert.ok(calls[0].signal instanceof AbortSignal);
  assert.equal(await session.submit('Покажи пример'),true);
  assert.deepEqual(calls[1].body,{message:'Покажи пример',history:[{role:'user',content:'Объясни корни'},{role:'assistant',content:'Начнём с определения.'}],lessonId:'roots'});
  assert.equal(session.snapshot().messages.length,4);
  const detached=session.snapshot();detached.messages[1].lessonIds.push('injected');
  assert.deepEqual(session.snapshot().messages[1].lessonIds,['roots']);
});

test('the selected algebra or geometry course is passed with each tutor request',async()=>{
  for(const subject of ['algebra','geometry']){
    let sent;
    const session=createTutorSession({user,lessons,subject,api:async(_path,options)=>{sent=options.body;return reply();}});
    await session.submit('Объясни тему');
    assert.equal(sent.subject,subject);
  }
});

test('the chat opens straight away with the subject switch in its header',()=>{
  const html=tutorChatView(createTutorConversation(user.id),{lessons});
  assert.match(html,/data-action="choose-subject" data-subject="algebra"/);
  assert.match(html,/data-action="choose-subject" data-subject="geometry"/);
  assert.match(html,/data-tutor-form/);
  assert.match(html,/data-tutor-action="new-chat"/);
  assert.match(html,/<h2 class="tutor-main__title">Новый чат<\/h2>/);
});

test('double submit cannot create parallel requests or duplicate student messages',async()=>{
  const pending=deferred();let calls=0;
  const session=createTutorSession({user,lessons,api:()=>{calls++;return pending.promise;}});
  const first=session.submit('Корни');
  assert.equal(await session.submit('Корни'),false);
  assert.equal(calls,1);
  assert.equal(session.snapshot().messages.length,1);
  assert.equal(session.snapshot().pending,true);
  pending.resolve(reply());await first;
  assert.equal(session.snapshot().pending,false);
  assert.equal(session.snapshot().messages.length,2);
});

test('a failed question retries in place with the same text and no failed turn in its history',async()=>{
  const calls=[];
  const session=createTutorSession({user,lessons,api:async(path,options)=>{calls.push(options.body);if(calls.length===1)throw {code:'tutor_timeout',message:'private SQL token'};return reply();}});
  await session.submit('Чему равен √49?');
  const failed=session.snapshot();
  assert.equal(failed.messages[0].status,'failed');
  assert.equal(failed.error.kind,'retry');
  assert.doesNotMatch(failed.error.text,/SQL|token/);
  assert.equal(await session.retry(),true);
  assert.equal(session.snapshot().messages.length,2);
  assert.deepEqual(calls[1],calls[0]);
  assert.equal(session.snapshot().error,null);
});

test('destroy aborts requests and ignores late replies, while same-owner remount can retry',async()=>{
  const pending=deferred(),store=createTutorConversation(user.id);let signal;
  const session=createTutorSession({user,lessons,conversation:store,api:(_path,options)=>{signal=options.signal;return pending.promise;}});
  const work=session.submit('Корни');
  session.destroy();
  assert.equal(signal.aborted,true);
  pending.resolve(reply('This reply must never appear'));await work;
  assert.equal(store.messages.length,1);
  assert.equal(store.messages[0].status,'failed');
  const resumed=createTutorSession({user,lessons,conversation:store,api:async()=>reply('Полученный ответ')});
  assert.equal(await resumed.retry(),true);
  assert.deepEqual(resumed.snapshot().messages.map(message=>message.content),['Корни','Полученный ответ']);
});

test('a conversation owned by a different account is not rendered, mutated or transmitted',async()=>{
  const foreign=createTutorConversation('another-student');
  foreign.messages.push({id:1,role:'user',content:'Private old question',status:'sent'});
  foreign.draft='Private draft';foreign.collapsed=true;
  const before=structuredClone(foreign),calls=[];
  const session=createTutorSession({user,lessons,conversation:foreign,api:async(_path,options)=>{calls.push(options.body);return reply();}});
  assert.equal(session.snapshot().messages.length,0);
  assert.equal(session.snapshot().draft,'');
  assert.equal(session.snapshot().collapsed,false);
  await session.submit('Новый вопрос');
  assert.deepEqual(calls[0].history,[]);
  assert.deepEqual(foreign,before);
});

test('history and retained messages stay bounded without fabricating a reply to rejected input',async()=>{
  const store=createTutorConversation(user.id),calls=[];
  for(let index=0;index<20;index++)store.messages.push({id:index,role:index%2?'assistant':'user',content:'x'.repeat(4000),status:'sent',lessonIds:['unknown']});
  store.sequence=20;
  const session=createTutorSession({user,lessons,conversation:store,api:async(_path,options)=>{calls.push(options.body);return reply();}});
  assert.equal(await session.submit('x'.repeat(2001)),false);
  assert.equal(calls.length,0);
  await session.submit('Продолжим');
  const history=calls[0].history;
  assert.ok(history.length<=8);
  assert.ok(history.reduce((total,message)=>total+message.content.length,0)<=12000);
  assert.equal(history[0].role,'user');
  assert.equal('lessonId' in calls[0],false);
  for(let index=0;index<25;index++)await session.submit(`Вопрос ${index}`);
  assert.ok(session.snapshot().messages.length<=40);
});

test('model text remains inert and lesson cards use trusted curriculum metadata only',async()=>{
  const session=createTutorSession({user,lessons,api:async()=>reply('<img src=x onerror=alert(1)>\n<script>secret()</script>',['javascript:alert(1)','roots','triangle'])});
  await session.submit('<svg onload=alert(1)>');
  const html=tutorChatView(session.snapshot(),{lessons});
  assert.doesNotMatch(html,/<img src=x|<script>|<svg onload|Untrusted title|javascript:/);
  assert.match(html,/&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.match(html,/Квадратные корни/);
  assert.equal((html.match(/data-tutor-lesson=/g)||[]).length,1);
  assert.match(html,/data-tutor-lesson="roots"/);
  assert.doesNotMatch(html,/data-tutor-lesson="triangle"/);
});

test('long tutor explanations are split into readable paragraphs while math and user messages stay intact',()=>{
  const long='Корень из числа — это число, которое при возведении в степень даёт исходное число. Например, √49 — это 7, потому что 7² = 49. Корень из числа всегда неотрицательный. Например, √36 = 6, а не -6. Если нужно найти оба решения, то решаем уравнение x² = 36. Тогда x = ±6.';
  const chat=createTutorConversation(user.id);
  chat.messages=[
    {id:1,role:'user',content:'Что такое корень?',status:'sent'},
    {id:2,role:'assistant',content:long,status:'sent',lessonIds:[]},
  ];
  const html=tutorChatView(chat,{lessons});
  const assistant=html.split('class="tutor-message tutor-message--assistant"')[1];
  assert.equal((assistant.match(/<p>/gu)||[]).length,3);
  assert.match(assistant,/<p>Корень из числа[\s\S]*?√49 — это 7, потому что 7² = 49\.<\/p>/u);
  assert.match(assistant,/<p>Корень из числа всегда неотрицательный\.[\s\S]*?√36 = 6, а не -6\.<\/p>/u);
  assert.match(assistant,/<p>Если нужно найти оба решения[\s\S]*?Тогда x = ±6\.<\/p>/u);
  assert.match(html,/<div class="tutor-message__text">Что такое корень\?<\/div>/u,'the learner’s own message remains unchanged');
  const malicious=tutorChatView({...chat,messages:[{id:3,role:'assistant',content:'Первое предложение. Второе предложение. Третье предложение. <script>alert(1)</script>',status:'sent'}]});
  assert.doesNotMatch(malicious,/<script>alert/u);
  assert.match(malicious,/&lt;script&gt;alert\(1\)&lt;\/script&gt;/u);
});

test('malformed or unavailable model responses show a recoverable error without invented teaching',async()=>{
  for(const response of [null,{}, {message:''}, {message:'x'.repeat(16001)}]){
    const session=createTutorSession({user,lessons,api:async()=>response});
    assert.equal(await session.submit('Вопрос'),false);
    assert.equal(session.snapshot().messages.length,1);
    assert.ok(session.snapshot().error);
  }
  assert.equal(tutorError({code:'tutor_unavailable'}).kind,'unavailable');
  assert.equal(tutorError({code:'tutor_busy'}).kind,'retry');
  assert.equal(tutorError({status:401,message:'SECRET'}).kind,'auth');
  assert.equal(tutorError({status:409,code:'account_changed',message:'SECRET'}).kind,'auth');
  assert.doesNotMatch(tutorError({status:409,code:'account_changed',message:'SECRET'}).text,/SECRET/);
  assert.doesNotMatch(tutorError({message:'SECRET'}).text,/SECRET/);
});

test('collapse preserves the conversation and exposes actual progress without a curriculum catalogue',async()=>{
  const session=createTutorSession({user,lessons,api:async()=>reply()});
  await session.submit('Корни');
  const before=structuredClone(session.snapshot().messages);
  session.updateDraft('Следующий вопрос');
  const chats=[{id:'savedchat1',title:'<b>Старый</b> чат',updatedAt:1,messages:[{role:'user',content:'q'},{role:'assistant',content:'a'}]}];
  const html=tutorChatView(session.snapshot(),{lessons,chats});
  assert.match(html,/data-tutor-chat="savedchat1"/);
  assert.match(html,/&lt;b&gt;Старый&lt;\/b&gt; чат/);
  assert.doesNotMatch(html,/<b>Старый/);
  assert.match(html,/tutor-composer/);
  assert.doesNotMatch(html,/class="tutor-progress"|curriculum-chapter|data-topic-id/);
  session.newChat();
  assert.deepEqual(session.snapshot().messages,[]);
  assert.notEqual(session.snapshot().chatId,undefined);
  assert.ok(before.length>0);
});

function fakeRoot() {
  const listeners=new Map();
  return {innerHTML:'',listeners,contains:()=>true,querySelector:()=>null,addEventListener:(name,fn)=>listeners.set(name,fn),removeEventListener:name=>listeners.delete(name)};
}
test('mount auto-sends the homepage query once and cleans up listeners and pending work on route exit',async()=>{
  const root=fakeRoot(),pending=deferred(),calls=[];
  const mount=mountTutorChat(root,{user,lessons,initialQuery:'Сложение корней',api:(_path,options)=>{calls.push(options);return pending.promise;}});
  assert.equal(calls.length,1);
  assert.equal(calls[0].body.message,'Сложение корней');
  assert.match(root.innerHTML,/Сложение корней/);
  const old=root.innerHTML;
  mount.destroy();
  assert.equal(root.listeners.size,0);
  assert.equal(calls[0].signal.aborted,true);
  pending.resolve(reply());await tick();
  assert.equal(root.innerHTML,old,'late response must not repaint a replaced route');
});

test('account changes clear rendered messages and reject late responses from the old owner',async()=>{
  const root=fakeRoot(),pending=deferred();
  const mount=mountTutorChat(root,{user,lessons,initialQuery:'Private account question',api:()=>pending.promise});
  mount.refresh({user:{id:'new-owner'},state:{grade:7}});
  assert.doesNotMatch(root.innerHTML,/Private account question/);
  pending.resolve(reply('Private account response'));await tick();
  assert.doesNotMatch(root.innerHTML,/Private account response|Private account question/);
  mount.destroy();
});

test('lesson actions accept only bundled IDs and composer IME does not send before composition ends',()=>{
  const root=fakeRoot(),started=[],navigations=[];let requests=0;
  const mount=mountTutorChat(root,{user,lessons,api:async()=>{requests++;return reply();},onStartLesson:id=>started.push(id),onNavigate:route=>navigations.push(route)});
  const click=(action,id)=>root.listeners.get('click')({target:{closest:selector=>selector==='[data-tutor-action]'?{dataset:{tutorAction:action,tutorLesson:id}}:null}});
  click('lesson','untrusted');click('lesson','roots');click('login');
  assert.deepEqual(started,['roots']);assert.deepEqual(navigations,['auth']);
  root.listeners.get('keydown')({target:{id:'tutor-message-input',value:'Текст'},key:'Enter',isComposing:true,preventDefault(){throw new Error('Composition must remain native');}});
  assert.equal(requests,0);
  mount.destroy();
});

test('mobile keyboard adaptation releases global listeners and navigation visibility on route exit',()=>{
  const root=fakeRoot(),viewportListeners=new Map(),windowListeners=new Map(),classes=new Set(),properties=new Map();
  const viewport={height:720,addEventListener:(name,fn)=>viewportListeners.set(name,fn),removeEventListener:name=>viewportListeners.delete(name)};
  const win={innerWidth:390,innerHeight:844,visualViewport:viewport,addEventListener:(name,fn)=>windowListeners.set(name,fn),removeEventListener:name=>windowListeners.delete(name)};
  root.ownerDocument={defaultView:win,body:{classList:{toggle(name,on){if(on)classes.add(name);else classes.delete(name);},remove:name=>classes.delete(name)}}};
  root.style={setProperty:(name,value)=>properties.set(name,value),removeProperty:name=>properties.delete(name)};
  const mount=mountTutorChat(root,{user,lessons,api:async()=>reply()});
  assert.ok(classes.has('tutor-keyboard-open'));
  viewport.height=844;viewportListeners.get('resize')();
  assert.equal(classes.has('tutor-keyboard-open'),false);
  viewport.height=400;viewportListeners.get('resize')();
  assert.ok(classes.has('tutor-keyboard-open'));
  win.innerWidth=1280;windowListeners.get('resize')();
  assert.equal(classes.has('tutor-keyboard-open'),false,'desktop browser resizing must not hide navigation');
  mount.destroy();
  assert.equal(viewportListeners.size,0);assert.equal(windowListeners.size,0);assert.equal(properties.size,0);assert.equal(classes.size,0);
});

test('an unfinished next question survives the current answer and a manual retry',async()=>{
  const pending=deferred();let calls=0;
  const session=createTutorSession({user,lessons,api:()=>{calls++;if(calls===1)return pending.promise;return Promise.resolve(reply());}});
  const first=session.submit('Объясни корни');
  session.updateDraft('А почему нельзя складывать числа под корнем?');
  pending.reject({code:'tutor_timeout'});await first;
  assert.equal(session.snapshot().draft,'А почему нельзя складывать числа под корнем?');
  await session.retry();
  assert.equal(session.snapshot().draft,'А почему нельзя складывать числа под корнем?');
  assert.equal(session.snapshot().messages.filter(message=>message.role==='user').length,1);
});

test('the trusted current lesson outlives trimmed history and replies without repeated cards',async()=>{
  const requests=[];
  const store=createTutorConversation(user.id);
  const session=createTutorSession({user,lessons,conversation:store,api:async(_path,options)=>{
    requests.push(options.body);
    return reply('Объяснение',requests.length===1?['roots']:[]);
  }});
  await session.submit('Корни');
  for(let index=0;index<25;index++)await session.submit(`Следующий вопрос ${index}`);
  assert.equal(requests.at(-1).lessonId,'roots');
  assert.equal(session.snapshot().messages.some(message=>message.lessonIds?.length),false,'the original card has left the 40-message history');
  session.clear();
  await session.submit('Новая тема');
  assert.equal('lessonId' in requests.at(-1),false,'new chat must clear its earlier lesson context');
});

function interactiveRoot() {
  const root=fakeRoot(),doc={activeElement:null};
  root.ownerDocument=doc;
  let html='';
  Object.defineProperty(root,'innerHTML',{
    get:()=>html,
    set(value){
      html=value;
      const draft=value.match(/<textarea[^>]*>([\s\S]*?)<\/textarea>/)?.[1];
      root.field=draft===undefined?null:{id:'tutor-message-input',value:draft,style:{},scrollHeight:40,scrollTop:0,selectionStart:draft.length,selectionEnd:draft.length,selectionDirection:'none',focus(){doc.activeElement=this;},setSelectionRange(start,end,direction){this.selectionStart=start;this.selectionEnd=end;this.selectionDirection=direction;}};
      root.log=value.includes('id="tutor-conversation"')?{scrollTop:0,scrollHeight:1600,clientHeight:400}:null;
    },
  });
  root.querySelector=selector=>selector==='#tutor-message-input'?root.field:selector==='.tutor-chat__body'?root.log:null;
  root.enterDraft=value=>{root.field.value=value;root.listeners.get('input')({target:root.field});};
  root.clickAction=action=>root.listeners.get('click')({target:{closest:selector=>selector==='[data-tutor-action]'?{dataset:{tutorAction:action}}:null}});
  return root;
}

test('an arriving answer preserves the next draft, caret and earlier transcript reading position',async()=>{
  const root=interactiveRoot(),pending=deferred();
  const mount=mountTutorChat(root,{user,lessons,initialQuery:'Объясни корни',api:()=>pending.promise});
  root.enterDraft('Почему это так?');
  root.field.focus();root.field.setSelectionRange(2,6,'backward');root.field.scrollTop=17;
  root.log.scrollTop=180;
  pending.resolve(reply());await tick();
  assert.equal(root.field.value,'Почему это так?');
  assert.equal(root.ownerDocument.activeElement,root.field);
  assert.deepEqual([root.field.selectionStart,root.field.selectionEnd,root.field.selectionDirection],[2,6,'backward']);
  assert.equal(root.field.scrollTop,17);
  assert.equal(root.log.scrollTop,180,'reply should not force the reader to the bottom');
  mount.destroy();
});

test('chat reopening preserves reading position while an intentionally sent question follows the conversation',async()=>{
  const root=interactiveRoot(),pending=deferred();let calls=0;
  const mount=mountTutorChat(root,{user,lessons,initialQuery:'Объясни корни',api:()=>++calls===1?Promise.resolve(reply()):pending.promise});
  await tick();root.log.scrollTop=220;
  root.clickAction('history');assert.equal(root.log.scrollTop,220,'opening the chat list keeps the reading position');
  root.clickAction('history-close');assert.equal(root.log.scrollTop,220);
  root.enterDraft('Приведи пример');root.field.focus();
  root.listeners.get('keydown')({target:root.field,key:'Enter',isComposing:false,shiftKey:false,preventDefault(){}});
  assert.equal(root.field.value,'');
  assert.equal(root.log.scrollTop,root.log.scrollHeight,'sending explicitly returns to the latest turn');
  root.log.scrollTop=1200;
  pending.resolve(reply('Следующий ответ'));await tick();
  assert.equal(root.log.scrollTop,root.log.scrollHeight,'a reader already at the bottom follows the answer');
  mount.destroy();
});

function memoryHost(){const data=new Map();return {localStorage:{getItem:k=>data.has(k)?data.get(k):null,setItem:(k,v)=>data.set(k,String(v)),removeItem:k=>data.delete(k)},data};}
test('finished chats are saved per account, newest first, and can be deleted',()=>{
  const host=memoryHost();
  const conv=(id,q)=>({chatId:id,messages:[{role:'user',content:q,status:'sent'},{role:'assistant',content:'Ответ',status:'sent'},{role:'user',content:'Без ответа',status:'failed'}]});
  assert.equal(saveChat('guest',conv('aaaaaa1','Гость'),host),null,'guests have no saved chats');
  saveChat('u1',conv('aaaaaa1','Первый вопрос'),host,100);
  saveChat('u1',conv('bbbbbb2','Второй вопрос'),host,200);
  saveChat('u2',conv('cccccc3','Чужой вопрос'),host,300);
  const chats=loadChats('u1',host);
  assert.deepEqual(chats.map(chat=>chat.title),['Второй вопрос','Первый вопрос']);
  assert.equal(chats[0].messages.length,2,'only completed messages are stored');
  assert.doesNotMatch(JSON.stringify(chats),/Чужой/);
  assert.deepEqual(deleteChat('u1','bbbbbb2',host).map(chat=>chat.id),['aaaaaa1']);
  assert.equal(saveChat('u1',{chatId:'dddddd4',messages:[{role:'user',content:'Нет ответа',status:'sent'}]},host),null,'a chat without an answer is not saved');
  host.localStorage.setItem('ahabito.tutor.chats.v1.u1','not json');
  assert.deepEqual(loadChats('u1',host),[]);
  assert.equal(chatTitle([{role:'user',content:'x'.repeat(100)}]).length,58);
});

test('an opened saved chat continues with its history and a new chat starts empty',async()=>{
  let sent;
  const session=createTutorSession({user,lessons,api:async(_path,options)=>{sent=options.body;return reply();}});
  assert.equal(session.openChat({id:'savedchat2',title:'Корни',messages:[{role:'user',content:'Что такое корень?'},{role:'assistant',content:'Число, квадрат которого равен данному.'}]}),true);
  assert.equal(session.snapshot().chatId,'savedchat2');
  await session.submit('А кубический?');
  assert.deepEqual(sent.history.map(item=>item.content),['Что такое корень?','Число, квадрат которого равен данному.']);
  session.newChat();
  assert.equal(session.snapshot().messages.length,0);
  assert.notEqual(session.snapshot().chatId,'savedchat2');
});

test('without a configured tutor the question stays in the field, nothing is sent and there is no retry',async()=>{
  let calls=0;
  const session=createTutorSession({user,lessons,available:()=>false,api:async()=>{calls++;return reply();}});
  assert.equal(await session.submit('Что такое $x^2$?'),false);
  assert.equal(calls,0);
  const snapshot=session.snapshot();
  assert.equal(snapshot.messages.length,0);
  assert.equal(snapshot.draft,'Что такое $x^2$?');
  assert.equal(snapshot.error.kind,'unavailable');
  const html=tutorChatView(snapshot,{tutorAvailable:false});
  assert.match(html,/не подключён/);
  assert.doesNotMatch(html,/data-tutor-action="retry"/);
  assert.equal(html.split(TUTOR_UNAVAILABLE).length-1,1,'the notice is shown once');
  assert.match(tutorChatView(createTutorSession({user,lessons}).snapshot(),{tutorAvailable:false}),/role="status"/,'the notice is visible before any question');
});

test('a server without a tutor takes the question back instead of leaving a failed bubble',async()=>{
  const session=createTutorSession({user,lessons,api:async()=>{throw Object.assign(new Error('x'),{status:503,code:'tutor_unavailable'});}});
  assert.equal(await session.submit('Как решать уравнения?'),false);
  const snapshot=session.snapshot();
  assert.equal(snapshot.messages.length,0);
  assert.equal(snapshot.draft,'Как решать уравнения?');
  assert.equal(snapshot.error.kind,'unavailable');
  assert.doesNotMatch(tutorChatView(snapshot),/Ответ не получен|data-tutor-action="retry"/);
});

test('formulas in replies become KaTeX placeholders and are drawn with KaTeX',async()=>{
  const html=tutorRichText('Корень: $\\sqrt{16} = 4$, цена 5$ и 10$, <b>не тег</b>');
  assert.match(html,/<span class="tutor-math" data-tex="\\sqrt\{16\} = 4">/);
  assert.match(html,/цена 5\$ и 10\$/,'money is not a formula');
  assert.doesNotMatch(html,/<b>/);
  assert.match(tutorRichText('$$\\frac{a}{b}$$'),/tutor-math--display" data-tex="\\frac\{a\}\{b\}" data-display="true"/);
  assert.match(tutorRichText('$<img src=x onerror=alert(1)>$'),/data-tex="&lt;img/);
  const view=tutorChatView({messages:[{id:'a',role:'assistant',content:'Итак:\n\n$$x^2 + y^2$$\n\nГотово.',status:'done',lessons:[]}],draft:''});
  assert.match(view,/<div class="tutor-math-block"><span class="tutor-math tutor-math--display"/);
  const node={dataset:{tex:'\\sqrt{16}'},innerHTML:'',isConnected:true};
  const broken={dataset:{tex:'\\frac{'},innerHTML:'\\frac{',isConnected:true};
  assert.equal(await typesetTutorMath({querySelectorAll:()=>[node,broken]}),2);
  assert.match(node.innerHTML,/class="katex"/);
  assert.equal(node.dataset.rendered,'true');
  assert.match(broken.innerHTML,/katex/,'KaTeX shows a bad formula as an error, not an exception');
});
