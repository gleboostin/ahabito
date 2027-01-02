import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createD1 } from './helpers/d1.js';
import { createApiHandler } from '../server/api.js';
import { randomToken, sha256 } from '../server/crypto.js';

const now=1_800_000_000_000,origin='https://learn.example.test';
const urlFor=path=>new URL(`${origin}${path}`);
const tinyPng=new Uint8Array([137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82,0,0,0,1,0,0,0,1,8,6,0,0,0,31,21,196,137,0,0,0,0,73,68,65,84,8,215,99,96,0,2,0,0,5,0,1,167,86,129,222,0,0,0,0,73,69,78,68,174,66,96,130]);

function bucket(){
  const objects=new Map();
  return {objects,async put(key,value,options){objects.set(key,{bytes:new Uint8Array(value),options});},async get(key){const item=objects.get(key);return item?{body:new ReadableStream({start(controller){controller.enqueue(item.bytes);controller.close();}})}:null;},async delete(key){objects.delete(key);}};
}

test('chat attachments are private, verified, and deleted with their message',async t=>{
  const db=createD1();t.after(()=>db.close());
  const files=bucket(),api=createApiHandler({now:()=>now}),env={ACCOUNTS_DB:db,CHAT_FILES:files,APP_ORIGIN:origin};
  async function account(id,username,discoverable){
    const token=randomToken(),csrf=randomToken();
    await db.prepare(`INSERT INTO users(id,username,display_name,role,status,created_at,last_seen_at,chat_discoverable)
      VALUES(?,?,?,'student','active',?,?,?)`).bind(id,username,username,now,now,discoverable?1:0).run();
    await db.prepare('INSERT INTO sessions(token_hash,user_id,csrf_hash,created_at,expires_at) VALUES(?,?,?,?,?)')
      .bind(await sha256(token),id,await sha256(csrf),now,now+86_400_000).run();
    return {id,csrf,cookie:`__Host-ahabito_session=${token}; __Host-ahabito_csrf=${csrf}`};
  }
  const sender=await account('student_file_sender','file_sender',true),recipient=await account('student_file_receiver','file_receiver',true),stranger=await account('student_file_stranger','file_stranger',true);
  async function call(path,{as=sender,method='GET',body,headers={}}={}){
    const isForm=typeof FormData!=='undefined'&&body instanceof FormData;
    const requestHeaders={cookie:as?.cookie||'',...(method==='GET'?{}:{origin,'x-csrf-token':as?.csrf||''}),...(!isForm&&body!==undefined?{'content-type':'application/json'}:{}),...headers};
    const payload=body===undefined?undefined:isForm?body:JSON.stringify(body);
    const response=await api(new Request(urlFor(path),{method,headers:requestHeaders,...(payload===undefined?{}:{body:payload})}),env);
    const data=response.headers.get('content-type')?.includes('application/json')?await response.json():null;
    return {response,data};
  }
  const form=new FormData();form.set('recipientId',recipient.id);form.set('text','Посмотри на рисунок.');form.set('replyToId','');form.set('file',new Blob([tinyPng],{type:'image/png'}),'треугольник.png');
  const sent=await call('/api/chat/attachments',{method:'POST',body:form});
  assert.equal(sent.response.status,201);
  assert.equal(sent.data.message.text,'Посмотри на рисунок.');
  assert.equal(sent.data.message.attachment.name,'треугольник.png');
  assert.equal(sent.data.message.attachment.mediaType,'image/png');
  assert.equal(files.objects.size,1);
  const id=sent.data.message.attachment.id;
  const thread=await call(`/api/chat/messages?with=${sender.id}`,{as:recipient});
  assert.equal(thread.data.messages[0].attachment.id,id);
  const download=await call(sent.data.message.attachment.url);
  assert.equal(download.response.status,200);
  assert.equal(download.response.headers.get('content-type'),'image/png');
  assert.match(download.response.headers.get('content-disposition'),/^inline; filename=/);
  assert.equal(download.response.headers.get('cache-control'),'private, no-store');
  assert.deepEqual(new Uint8Array(await download.response.arrayBuffer()),tinyPng);
  assert.equal((await call(sent.data.message.attachment.url,{as:stranger})).response.status,404);
  const deleted=await call(`/api/chat/messages/${sent.data.message.id}`,{method:'DELETE',body:{}});
  assert.equal(deleted.response.status,200);
  assert.equal(files.objects.size,0);
  assert.equal((await call(sent.data.message.attachment.url,{as:recipient})).response.status,404);
  const pdf=new FormData();pdf.set('recipientId',recipient.id);pdf.set('text','');pdf.set('replyToId','');
  pdf.set('file',new Blob(['%PDF-1.4\n%%EOF'],{type:'application/pdf'}),'notes.pdf');
  const pdfSent=await call('/api/chat/attachments',{method:'POST',body:pdf});
  assert.equal(pdfSent.response.status,201);
  const pdfDownload=await call(pdfSent.data.message.attachment.url,{as:recipient});
  assert.equal(pdfDownload.response.status,200);
  assert.match(pdfDownload.response.headers.get('content-disposition'),/^attachment;/);
  assert.equal(pdfDownload.response.headers.get('x-content-type-options'),'nosniff');
});

test('chat file type is verified from bytes and cannot be disguised with a safe filename',async t=>{
  const db=createD1();t.after(()=>db.close());
  const files=bucket(),api=createApiHandler({now:()=>now}),env={ACCOUNTS_DB:db,CHAT_FILES:files,APP_ORIGIN:origin};
  const token=randomToken(),csrf=randomToken();
  await db.prepare(`INSERT INTO users(id,username,display_name,role,status,created_at,last_seen_at,chat_discoverable)
    VALUES('student_file_upload','file_uploader','file_uploader','student','active',?,?,1)`).bind(now,now).run();
  await db.prepare('INSERT INTO users(id,username,display_name,role,status,created_at,last_seen_at,chat_discoverable) VALUES(\'student_file_peer\',\'file_peer\',\'file_peer\',\'student\',\'active\',?,?,1)').bind(now,now).run();
  await db.prepare('INSERT INTO sessions(token_hash,user_id,csrf_hash,created_at,expires_at) VALUES(?,?,?,?,?)').bind(await sha256(token),'student_file_upload',await sha256(csrf),now,now+86_400_000).run();
  const form=new FormData();form.set('recipientId','student_file_peer');form.set('text','');form.set('replyToId','');form.set('file',new Blob(['<script>alert(1)</script>'],{type:'image/png'}),'photo.png');
  const response=await api(new Request(`${origin}/api/chat/attachments`,{method:'POST',headers:{cookie:`__Host-ahabito_session=${token}; __Host-ahabito_csrf=${csrf}`,origin,'x-csrf-token':csrf},body:form}),env);
  assert.equal(response.status,415);
  assert.equal(files.objects.size,0);
});
