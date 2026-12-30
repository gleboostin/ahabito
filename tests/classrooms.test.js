import test from 'node:test';
import assert from 'node:assert/strict';
import { createD1 } from './helpers/d1.js';
import { createApiHandler } from '../server/api.js';
import { executeAdaptive } from '../server/adaptive/api.ts';
import { seedLearningTaxonomy } from '../server/learning-taxonomy.js';
import { seedLearningStarters } from '../server/learning-starters.js';
import { randomToken, sha256 } from '../server/crypto.js';

const origin='https://school.test', now=Date.UTC(2026,11,8);
async function fixture(t) {
  const db=createD1(); t.after(()=>db.close()); db.sqlite.exec('PRAGMA foreign_keys=ON');
  seedLearningTaxonomy(db.sqlite); seedLearningStarters(db.sqlite);
  const env={ACCOUNTS_DB:db,APP_ORIGIN:origin,ADAPTIVE_API:ctx=>executeAdaptive(db.sqlite,ctx)};
  const handle=createApiHandler({now:()=>now,logger:record=>assert.fail(JSON.stringify(record))});
  async function user(id,role='student') {
    const token=randomToken(),csrf=randomToken();
    db.sqlite.prepare("INSERT INTO users(id,username,display_name,role,status,created_at,last_seen_at) VALUES (?,?,?,?,'active',?,?)").run(id,id,id,role,now,now);
    db.sqlite.prepare('INSERT INTO sessions(token_hash,user_id,csrf_hash,created_at,expires_at) VALUES (?,?,?,?,?)').run(await sha256(token),id,await sha256(csrf),now,now+86400000);
    return {id,token,csrf};
  }
  async function call(path,who,body,method=body?'POST':'GET') {
    const headers={'Cookie':`__Host-ahabito_session=${who.token}; __Host-ahabito_csrf=${who.csrf}`,'X-Account-Id':who.id};
    if(body) Object.assign(headers,{'Origin':origin,'Content-Type':'application/json','X-CSRF-Token':who.csrf});
    const res=await handle(new Request(origin+'/api/adaptive/classroom/'+path,{method,headers,...(body?{body:JSON.stringify(body)}:{})}),env);
    return {status:res.status,data:await res.json()};
  }
  return {db,user,call};
}

test('classroom roles, invitation approval, selected work and private reporting',async t=>{
  const f=await fixture(t), admin=await f.user('admin-1','admin'), instructor=await f.user('teacher-1'), student=await f.user('student-1'), outsider=await f.user('other-1');
  assert.equal((await f.call('classes',student,{title:'9А',grade:9})).status,403);
  assert.equal((await f.call('teacher',student,{username:student.id})).status,403);
  assert.equal((await f.call('teacher',admin,{username:instructor.id})).status,200);
  const created=await f.call('classes',instructor,{title:'9А',grade:9}); assert.equal(created.status,200);
  const {id,code}=created.data;
  assert.ok(code.length>=24); assert.notEqual(f.db.sqlite.prepare('SELECT code_hash FROM classrooms WHERE id=?').get(id).code_hash,code);
  assert.equal((await f.call('join',student,{code})).data.status,'pending');
  assert.equal((await f.call(`members?classId=${id}`,outsider)).status,403);
  assert.equal((await f.call(`assignments?classId=${id}`,student)).status,404);
  assert.equal((await f.call('members',instructor,{classId:id,userId:student.id,decision:'approve'})).status,200);
  const preview=await f.call(`materials?classId=${id}&skillId=starter%3Amath`,instructor);
  assert.ok(preview.data.items.length>=3);
  assert.equal(preview.data.items[0].content.answer,undefined);
  const selected=preview.data.items.slice(0,2).map(item=>item.id);
  assert.equal((await f.call('assignments',outsider,{classId:id,title:'Работа',skillId:'starter:math',kind:'homework',materialIds:selected})).status,403);
  const made=await f.call('assignments',instructor,{classId:id,title:'Уравнения',skillId:'starter:math',kind:'homework',materialIds:selected});
  assert.equal(made.status,200); const task=made.data.id;
  assert.equal((await f.call(`assignment?assignmentId=${task}`,outsider)).status,404);
  assert.equal((await f.call(`report?assignmentId=${task}`,student)).status,403);
  const assigned=await f.call(`assignment?assignmentId=${task}`,student); assert.equal(assigned.data.items.length,2);
  assert.equal(assigned.data.items[0].content.answer,undefined);
  assert.ok(assigned.data.learning.items.some(item=>item.kind==='lesson'));
  const response=await f.call('attempt',student,{assignmentId:task,materialId:selected[0],submissionId:'test-answer-1',answer:1});
  assert.equal(response.status,200); assert.equal(response.data.correct,false); assert.ok(response.data.recovery.theory);
  const retry=await f.call('attempt',student,{assignmentId:task,materialId:selected[0],submissionId:'test-answer-1',answer:1}); assert.equal(retry.status,200);
  assert.equal(f.db.sqlite.prepare('SELECT count(*) n FROM classroom_attempts').get().n,1);
  const report=await f.call(`report?assignmentId=${task}`,instructor);
  assert.equal(report.data.members[0].completed,1); assert.equal(report.data.members[0].total,2); assert.equal(report.data.mistakes[0].mistakes,1);
  assert.equal((await f.call('assignments',instructor,{classId:id,assignmentId:task,materialIds:[selected[0]]},'PUT')).status,409);
  assert.equal((await f.call('teacher',admin,{username:instructor.id,action:'revoke'})).status,200);
  assert.equal((await f.call(`report?assignmentId=${task}`,instructor)).status,403);
  assert.equal(f.db.sqlite.prepare("SELECT count(*) n FROM audit_log WHERE action IN ('teacher.granted','teacher.revoked')").get().n,2);
  f.db.sqlite.prepare('DELETE FROM users WHERE id=?').run(student.id);
  assert.equal(f.db.sqlite.prepare('SELECT count(*) n FROM classroom_attempts').get().n,0);
});

test('rotating invitations invalidates the old code and unpublished tasks stay hidden',async t=>{
  const f=await fixture(t), admin=await f.user('admin-2','admin'), instructor=await f.user('teacher-2'), student=await f.user('student-2');
  await f.call('teacher',admin,{username:instructor.id});
  const created=(await f.call('classes',instructor,{title:'10Б',grade:10})).data;
  const next=(await f.call('invite',instructor,{classId:created.id})).data;
  assert.equal((await f.call('join',student,{code:created.code})).status,404);
  assert.equal((await f.call('join',student,{code:next.code})).status,200);
  await f.call('members',instructor,{classId:created.id,userId:student.id,decision:'approve'});
  const selected=(await f.call(`materials?classId=${created.id}&skillId=starter%3Amath`,instructor)).data.items.slice(0,1).map(item=>item.id);
  const task=(await f.call('assignments',instructor,{classId:created.id,title:'Урок',skillId:'starter:math',kind:'lesson',materialIds:selected})).data.id;
  f.db.sqlite.prepare("UPDATE learning_materials SET status='archived' WHERE id=?").run(selected[0]);
  const result=await f.call(`assignment?assignmentId=${task}`,student);
  assert.equal(result.data.items[0].available,false);
  assert.equal(result.data.items[0].content,undefined);
  assert.equal((await f.call('attempt',student,{assignmentId:task,materialId:selected[0],submissionId:'answer-123',answer:0})).status,409);
});
