import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createD1 } from './helpers/d1.js';
import { createApiHandler } from '../server/api.js';
import { randomToken, sha256 } from '../server/crypto.js';
import { handleSocial } from '../server/social.js';

const now=1_800_000_000_000;
const urlFor=path=>new URL(`https://learn.example.test${path}`);
const request=(path,method='GET')=>new Request(urlFor(path),{method});
function addUser(db,{id,username,discoverable=false,role='student',createdAt=now}){
  const token=`session_${id}_token`;
  db.sqlite.prepare(`INSERT INTO users(id,username,display_name,role,status,created_at,last_seen_at,chat_discoverable)
    VALUES(?,?,?,?,'active',?,?,?)`).run(id,username,username,role,createdAt,now,discoverable?1:0);
  db.sqlite.prepare('INSERT INTO sessions(token_hash,user_id,csrf_hash,created_at,expires_at) VALUES(?,?,?,?,?)')
    .run(token,id,'csrf',now-1000,now+86_400_000);
  return {id,token_hash:token};
}
async function call(db,path,{method='GET',user,body={},search='',time=now}={}){
  const url=urlFor(path+search), req=new Request(url,{method});
  let response;
  try{response=await handleSocial(req,{ACCOUNTS_DB:db},{user,body,now:time,url});}
  catch(error){if(!Number.isInteger(error?.status))throw error;response=Response.json({error:error.code,message:error.message},{status:error.status});}
  return {response,data:await response.json()};
}

test('only students who enable chat discovery appear in the real account directory',async()=>{
  const db=createD1();
  try{
    const me=addUser(db,{id:'student_00000001',username:'learner_one'});
    const hidden=addUser(db,{id:'student_00000002',username:'learner_two'});
    addUser(db,{id:'student_00000003',username:'admin_one',discoverable:true,role:'admin'});
    const first=await call(db,'/api/chat/contacts',{user:me});
    assert.equal(first.response.status,200);
    assert.deepEqual(first.data.contacts,[]);
    assert.equal(first.data.discoverable,false);
    const enabled=await call(db,'/api/chat/settings',{method:'PATCH',user:hidden,body:{discoverable:true}});
    assert.deepEqual(enabled.data,{discoverable:true,privacy:'everyone'});
    const list=await call(db,'/api/chat/contacts',{user:me});
    assert.deepEqual(list.data.contacts.map(item=>item.username),['learner_two']);
    assert.equal(list.data.contacts[0].canMessage,true);
    assert.doesNotMatch(JSON.stringify(list.data),/email|csrf|session_student/);
    assert.equal(list.data.contacts.some(item=>item.username==='admin_one'),false);
  }finally{db.close();}
});

test('a sent student message is stored and can be read after opening the thread again',async()=>{
  const db=createD1();
  try{
    const sender=addUser(db,{id:'student_00000011',username:'sender_one'});
    const recipient=addUser(db,{id:'student_00000012',username:'recipient_one',discoverable:true});
    const sent=await call(db,'/api/chat/messages',{method:'POST',user:sender,body:{recipientId:recipient.id,text:'Привет! Давай разберём задачу.'}});
    assert.equal(sent.response.status,201);
    assert.equal(sent.data.message.text,'Привет! Давай разберём задачу.');
    assert.equal(sent.data.message.mine,true);
    const senderHistory=await call(db,'/api/chat/messages',{user:sender,search:`?with=${recipient.id}`});
    assert.equal(senderHistory.data.messages.length,1);
    assert.equal(senderHistory.data.messages[0].mine,true);
    const recipientHistory=await call(db,'/api/chat/messages',{user:recipient,search:`?with=${sender.id}`});
    assert.equal(recipientHistory.data.messages[0].mine,false);
    const contacts=await call(db,'/api/chat/contacts',{user:recipient});
    assert.equal(contacts.data.contacts[0].lastMessage,'Привет! Давай разберём задачу.');
    assert.equal(contacts.data.contacts[0].lastMessageMine,false);
  }finally{db.close();}
});

test('message validation, opt-out, and blocking prevent new delivery',async()=>{
  const db=createD1();
  try{
    const sender=addUser(db,{id:'student_00000021',username:'sender_two'});
    const recipient=addUser(db,{id:'student_00000022',username:'recipient_two',discoverable:true});
    for(const text of ['', 'x'.repeat(2001), 'hello\u0000world']){
      const invalid=await call(db,'/api/chat/messages',{method:'POST',user:sender,body:{recipientId:recipient.id,text}});
      assert.equal(invalid.response.status,400);
    }
    const valid=await call(db,'/api/chat/messages',{method:'POST',user:sender,body:{recipientId:recipient.id,text:'Первое сообщение'}});
    assert.equal(valid.response.status,201);
    await call(db,'/api/chat/settings',{method:'PATCH',user:recipient,body:{discoverable:false}});
    const closed=await call(db,'/api/chat/messages',{method:'POST',user:sender,body:{recipientId:recipient.id,text:'Ещё сообщение'}});
    assert.equal(closed.response.status,404);
    await call(db,'/api/chat/settings',{method:'PATCH',user:recipient,body:{discoverable:true}});
    const blocked=await call(db,`/api/chat/blocks/${recipient.id}`,{method:'POST',user:sender});
    assert.equal(blocked.response.status,200);
    const hidden=await call(db,'/api/chat/contacts',{user:sender});
    assert.equal(hidden.data.contacts.length,0);
    const denied=await call(db,'/api/chat/messages',{method:'POST',user:sender,body:{recipientId:recipient.id,text:'Проверка'}});
    assert.equal(denied.response.status,404);
    await call(db,`/api/chat/blocks/${recipient.id}`,{method:'DELETE',user:sender});
    const restored=await call(db,'/api/chat/messages',{user:sender,search:`?with=${recipient.id}`});
    assert.equal(restored.data.messages.length,1);
  }finally{db.close();}
});

test('student chat stores read receipts and replies, supports search, reactions, edits and deletion',async()=>{
  const db=createD1();
  try{
    const first=addUser(db,{id:'student_00000041',username:'first_learner',discoverable:true});
    const second=addUser(db,{id:'student_00000042',username:'second_learner',discoverable:true});
    const sent=await call(db,'/api/chat/messages',{method:'POST',user:first,body:{recipientId:second.id,text:'Разберём квадратные корни.'}});
    const originalId=sent.data.message.id;
    const reply=await call(db,'/api/chat/messages',{method:'POST',user:second,body:{recipientId:first.id,text:'Да, давай.',replyToId:originalId}});
    assert.equal(reply.data.message.replyToId,originalId);
    const asSender=await call(db,'/api/chat/messages',{user:first,search:`?with=${second.id}`});
    assert.equal(asSender.data.messages[0].status,'sent');
    const reaction=await call(db,`/api/chat/reactions/${originalId}`,{method:'PUT',user:second,body:{emoji:'👍'}});
    assert.equal(reaction.data.ok,true);
    const search=await call(db,'/api/chat/search',{user:first,search:`?with=${second.id}&q=квадратные`});
    assert.equal(search.data.messages.length,1);
    const edited=await call(db,`/api/chat/messages/${originalId}`,{method:'PATCH',user:first,body:{text:'Разберём корни.'}});
    assert.equal(edited.data.message.text,'Разберём корни.');
    await call(db,'/api/chat/messages',{user:second,search:`?with=${first.id}`});
    const read=await call(db,'/api/chat/messages',{user:first,search:`?with=${second.id}`});
    assert.equal(read.data.messages.find(item=>item.id===originalId).status,'read');
    assert.equal(read.data.messages.find(item=>item.id===reply.data.message.id).replyToText,'Разберём корни.');
    const deleted=await call(db,`/api/chat/messages/${originalId}`,{method:'DELETE',user:first});
    assert.equal(deleted.data.message.deleted,true);
    assert.equal(deleted.data.message.text,'Сообщение удалено');
    const reactions=await db.prepare('SELECT COUNT(*) AS total FROM chat_reactions WHERE message_id=?').bind(originalId).first();
    assert.equal(Number(reactions.total),0);
  }finally{db.close();}
});

test('chat preferences archive and pin conversations, unread messages clear when read, and typing expires',async()=>{
  const db=createD1();
  try{
    const sender=addUser(db,{id:'student_00000051',username:'sender_three',discoverable:true});
    const recipient=addUser(db,{id:'student_00000052',username:'recipient_three',discoverable:true});
    await call(db,'/api/chat/messages',{method:'POST',user:sender,body:{recipientId:recipient.id,text:'Непрочитанное сообщение'}});
    const unread=await call(db,'/api/chat/contacts',{user:recipient});
    assert.equal(unread.data.contacts[0].unread,1);
    await call(db,'/api/chat/typing',{method:'POST',user:sender,body:{recipientId:recipient.id,isTyping:true}});
    const typing=await call(db,'/api/chat/messages',{user:recipient,search:`?with=${sender.id}`});
    assert.equal(typing.data.peer.typing,true);
    assert.equal(typing.data.messages[0].status,null);
    const afterRead=await call(db,'/api/chat/contacts',{user:recipient});
    assert.equal(afterRead.data.contacts[0].unread,0);
    const prefs=await call(db,`/api/chat/preferences/${sender.id}`,{method:'PUT',user:recipient,body:{pinned:true,archived:true,muted:true}});
    assert.deepEqual(prefs.data,{pinned:true,archived:true,muted:true});
    assert.equal((await call(db,'/api/chat/contacts',{user:recipient})).data.contacts.length,0);
    const archived=await call(db,'/api/chat/contacts',{user:recipient,search:'?archived=true'});
    assert.equal(archived.data.contacts[0].pinned,true);
    assert.equal(archived.data.contacts[0].muted,true);
  }finally{db.close();}
});

test('rating uses server-validated progress summaries rather than browser XP',async()=>{
  const db=createD1();
  try{
    const current=addUser(db,{id:'student_00000031',username:'ranked_one'});
    addUser(db,{id:'student_00000032',username:'ranked_two',createdAt:now+1});
    addUser(db,{id:'student_00000033',username:'spoofed_xp'});
    db.sqlite.prepare('INSERT INTO progress(user_id,state_json,revision,updated_at) VALUES(?,?,1,?)')
      .run('student_00000031',JSON.stringify({version:1,xp:999999}),now);
    db.sqlite.prepare('INSERT INTO progress_summaries(user_id,progress_revision,validator_version,completed_count,summary_json,updated_at) VALUES(?,?,1,3,?,?)')
      .run('student_00000031',1,JSON.stringify({completedCount:3,entries:{}}),now);
    db.sqlite.prepare('INSERT INTO progress(user_id,state_json,revision,updated_at) VALUES(?,?,1,?)')
      .run('student_00000033',JSON.stringify({version:1,xp:5000000}),now);
    const result=await call(db,'/api/rating',{user:current});
    assert.equal(result.response.status,200);
    assert.equal(result.data.rankings[0].username,'ranked_one');
    assert.equal(result.data.rankings[0].completedTopics,3);
    assert.equal(result.data.rankings[0].points,60);
    assert.equal(result.data.rankings.some(row=>row.username==='spoofed_xp'),false);
    assert.equal(result.data.currentRank,1);
  }finally{db.close();}
});

test('the real API protects student chat with login, origin and CSRF and persists messages for both learners',async t=>{
  const db=createD1();t.after(()=>db.close());
  const origin='https://learn.example.test',api=createApiHandler({now:()=>now});
  const env={ACCOUNTS_DB:db,APP_ORIGIN:origin};
  async function account(id,username,discoverable){
    const token=randomToken(),csrf=randomToken();
    await db.prepare(`INSERT INTO users(id,username,display_name,role,status,created_at,last_seen_at,chat_discoverable)
      VALUES(?,?,?,'student','active',?,?,?)`).bind(id,username,username,now,now,discoverable?1:0).run();
    await db.prepare('INSERT INTO sessions(token_hash,user_id,csrf_hash,created_at,expires_at) VALUES(?,?,?,?,?)')
      .bind(await sha256(token),id,await sha256(csrf),now,now+86_400_000).run();
    return {id,token,csrf,cookie:`__Host-ahabito_session=${token}; __Host-ahabito_csrf=${csrf}`};
  }
  const sender=await account('student_00000041','real_sender',true),recipient=await account('student_00000042','real_recipient',false);
  async function call(path,{method='GET',as=sender,body,headers={}}={}){
    const requestHeaders={cookie:as?.cookie||'',...(method==='GET'?{}:{origin,'content-type':'application/json','x-csrf-token':as?.csrf||''}),...headers};
    const response=await api(new Request(`${origin}${path}`,{method,headers:requestHeaders,...(body===undefined?{}:{body:JSON.stringify(body)})}),env);
    const data=await response.json();return {response,data};
  }
  assert.equal((await call('/api/chat/contacts',{as:null})).response.status,401);
  assert.equal((await call('/api/chat/settings',{method:'PATCH',body:{discoverable:true},headers:{origin:'https://attacker.test'}})).response.status,403);
  assert.equal((await call('/api/chat/settings',{method:'PATCH',body:{discoverable:true},headers:{'x-csrf-token':randomToken()}})).response.status,403);
  const optedIn=await call('/api/chat/settings',{method:'PATCH',as:recipient,body:{discoverable:true}});
  assert.equal(optedIn.response.status,200);
  const sent=await call('/api/chat/messages',{method:'POST',body:{recipientId:recipient.id,text:'Сообщение хранится в аккаунте.'}});
  assert.equal(sent.response.status,201);
  const received=await call(`/api/chat/messages?with=${sender.id}`,{as:recipient});
  assert.equal(received.response.status,200);
  assert.deepEqual(received.data.messages.map(item=>[item.text,item.mine]),[['Сообщение хранится в аккаунте.',false]]);
});

test('a repeated send with the same client id stores one message and the counter follows reading',async()=>{
  const db=createD1();
  try{
    const sender=addUser(db,{id:'student_00000091',username:'quick_sender'});
    const recipient=addUser(db,{id:'student_00000092',username:'quick_reader',discoverable:true});
    const body={recipientId:recipient.id,text:'Ответ: 12',clientId:'c1a2b3c4d5e6f7a8'};
    const first=await call(db,'/api/chat/messages',{method:'POST',user:sender,body});
    assert.equal(first.response.status,201);
    // A double tap, a retried request or a second tab with the same id.
    const [again,parallel]=await Promise.all([1,2].map(()=>call(db,'/api/chat/messages',{method:'POST',user:sender,body})));
    for(const repeat of [again,parallel]){assert.equal(repeat.response.status,200);assert.equal(repeat.data.message.id,first.data.message.id);}
    assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS n FROM chat_messages').get().n,1);
    // A different id is a new message, even with the same text.
    const second=await call(db,'/api/chat/messages',{method:'POST',user:sender,body:{...body,clientId:'other-id-0001'}});
    assert.equal(second.response.status,201);
    // The id belongs to its own thread: reusing it for someone else is refused.
    const elsewhere=addUser(db,{id:'student_00000093',username:'someone_else',discoverable:true});
    const conflict=await call(db,'/api/chat/messages',{method:'POST',user:sender,body:{...body,recipientId:elsewhere.id}});
    assert.equal(conflict.response.status,409);
    for(const clientId of ['short','with space ok?','x'.repeat(65),42]){
      const invalid=await call(db,'/api/chat/messages',{method:'POST',user:sender,body:{...body,clientId}});
      assert.equal(invalid.response.status,400,String(clientId));
    }
    const unread=await call(db,'/api/chat/contacts',{user:recipient});
    assert.equal(unread.data.contacts.find(item=>item.id===sender.id).unread,2);
    await call(db,'/api/chat/messages',{user:recipient,search:`?with=${sender.id}`});
    const read=await call(db,'/api/chat/contacts',{user:recipient});
    assert.equal(read.data.contacts.find(item=>item.id===sender.id).unread,0);
  }finally{db.close();}
});

test('teacher accounts never appear in the student rating',async()=>{
  const db=createD1();
  try{
    const learner=addUser(db,{id:'student_00000101',username:'rated_learner'});
    addUser(db,{id:'student_00000102',username:'rated_teacher'});
    db.sqlite.prepare("UPDATE users SET registration_type='teacher' WHERE id=?").run('student_00000102');
    const result=await call(db,'/api/rating',{user:learner});
    assert.equal(result.response.status,200);
    assert.deepEqual(result.data.rankings.map(row=>row.username),['rated_learner']);
    assert.equal(result.data.total,1);
  }finally{db.close();}
});
