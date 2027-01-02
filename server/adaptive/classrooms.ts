import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { HttpError } from '../http.js';
import { all, get } from './store.ts';
import { materialRead, submitMaterial } from './materials.ts';

type User = { id:string; role:string };
type Body = Record<string,unknown> | null;
type Assignment = {id:string;classroom_id:string;teacher_id:string;title:string;skill_id:string;kind:string;created_at:number};
type Item = {id:string;kind:string;title:string;content_json:string;solution_json:string|null};
const fail = (status:number, code:string, message:string):never => { throw new HttpError(status,code,message); };
const str = (value:unknown, max:number, label:string):string => {
  if (typeof value !== 'string' || !value.trim() || value.length > max) return fail(400,'invalid_classroom_input',`Укажи ${label}.`);
  return value.trim();
};
const hash = (value:string) => createHash('sha256').update(value).digest('hex');
const fingerprint = (item:Item) => hash(JSON.stringify([item.content_json,item.solution_json]));
const teacher = (db:DatabaseSync,user:User) => !!get(db,'SELECT 1 FROM classroom_teachers WHERE user_id=?',user.id);
function owned(db:DatabaseSync,user:User,id:string) {
  if (!teacher(db,user)) return fail(403,'teacher_required','Нужны подтверждённые права учителя.');
  const row=get<{id:string}>(db,'SELECT id FROM classrooms WHERE id=? AND teacher_id=?',id,user.id);
  if (!row) return fail(404,'classroom_not_found','Класс не найден.');
  return row;
}
function activeMember(db:DatabaseSync,user:User,id:string) {
  if (!get(db,"SELECT 1 FROM classroom_members WHERE classroom_id=? AND user_id=? AND status='active'",id,user.id))
    return fail(404,'classroom_not_found','Класс не найден.');
}
function assignment(db:DatabaseSync,id:string) {
  const row=get<Assignment>(db,'SELECT * FROM classroom_assignments WHERE id=?',id);
  if (!row) return fail(404,'assignment_not_found','Задание не найдено.');
  return row;
}
function publicItem(item:Item) {
  const content=JSON.parse(item.content_json) as {text?:string;prompt?:string;options?:string[];responseType?:string;audio?:unknown;rubric?:string[]};
  return {id:item.id,kind:item.kind,title:item.title,content:{text:content.text,prompt:content.prompt,options:content.options,
    responseType:content.responseType,audio:content.audio,rubric:content.rubric}};
}
function newCode() { return randomBytes(18).toString('base64url'); }
function publishedForSkill(db:DatabaseSync,skill:string) {
  return all<Item>(db,`SELECT m.id,m.kind,m.title,m.content_json,m.solution_json FROM learning_materials m
    JOIN learning_material_micro_skills s ON s.material_id=m.id
    WHERE s.skill_id=? AND m.status='published' AND m.kind='practice' AND m.content_json IS NOT NULL
      AND COALESCE(m.difficulty,1)=1 AND json_extract(m.content_json,'$.responseType')='choice'
    ORDER BY m.id LIMIT 100`,skill);
}
function items(db:DatabaseSync,ids:unknown,skill:string):Item[] {
  if (!Array.isArray(ids) || ids.length<1 || ids.length>30 || ids.some(id=>typeof id!=='string') || new Set(ids).size!==ids.length)
    return fail(400,'invalid_assignment_items','Выбери от 1 до 30 разных заданий.');
  const valid=new Map(publishedForSkill(db,skill).map(item=>[item.id,item]));
  return ids.map(id=>valid.get(id) ?? fail(400,'invalid_assignment_items','Задание недоступно для выбранной темы.'));
}
function replaceItems(db:DatabaseSync,id:string,selected:Item[]) {
  db.prepare('DELETE FROM classroom_assignment_items WHERE assignment_id=?').run(id);
  const insert=db.prepare('INSERT INTO classroom_assignment_items(assignment_id,material_id,position,content_hash) VALUES (?,?,?,?)');
  selected.forEach((item,index)=>insert.run(id,item.id,index,fingerprint(item)));
}
export function classroomApi(db:DatabaseSync, route:string, method:string, url:URL, user:User, body:Body, now:number):unknown {
  if (route==='adaptive-classroom-teacher') {
    if (user.role!=='admin') return fail(403,'admin_required','Требуются права администратора.');
    const username=str(body?.username,64,'никнейм учителя');
    const target=get<{id:string}>(db,"SELECT id FROM users WHERE username=? COLLATE NOCASE AND status='active'",username);
    if (!target) return fail(404,'user_not_found','Аккаунт не найден.');
    const revoke=body?.action==='revoke';
    if (body?.action!==undefined && body.action!=='grant' && !revoke) return fail(400,'invalid_action','Выбери действие.');
    const change=revoke ? db.prepare('DELETE FROM classroom_teachers WHERE user_id=?').run(target.id)
      : db.prepare('INSERT OR IGNORE INTO classroom_teachers(user_id,granted_by,granted_at) VALUES (?,?,?)').run(target.id,user.id,now);
    db.prepare('UPDATE teacher_access_requests SET status=?,reviewed_at=?,reviewed_by=? WHERE user_id=?')
      .run(revoke?'revoked':'approved',now,user.id,target.id);
    if (change.changes) db.prepare("INSERT INTO audit_log(actor_id,action,target_id,created_at,metadata_json) VALUES (?,?,?,?, '{}')")
      .run(user.id,revoke?'teacher.revoked':'teacher.granted',target.id,now);
    return {ok:true};
  }
  if (route==='adaptive-classroom-list') {
    if (method==='POST') {
      if (!teacher(db,user)) return fail(403,'teacher_required','Нужны подтверждённые права учителя.');
      const title=str(body?.title,100,'название класса'), grade=body?.grade;
      if (!Number.isInteger(grade) || Number(grade)<7 || Number(grade)>11) return fail(400,'invalid_grade','Выбери класс с 7 по 11.');
      const id=randomUUID(), code=newCode(), expiresAt=now+7*86400000;
      db.prepare('INSERT INTO classrooms(id,teacher_id,title,grade,code_hash,code_expires_at,created_at) VALUES (?,?,?,?,?,?,?)')
        .run(id,user.id,title,Number(grade),hash(code),expiresAt,now);
      return {id,title,grade,code,expiresAt};
    }
    return {isTeacher:teacher(db,user),isAdmin:user.role==='admin',
      teacherRequest:get<{status:string}>(db,'SELECT status FROM teacher_access_requests WHERE user_id=?',user.id)?.status ?? null,
      pendingTeachers:user.role==='admin' ? all(db,`SELECT u.username,u.display_name,r.school,r.requested_at FROM teacher_access_requests r
        JOIN users u ON u.id=r.user_id WHERE r.status='pending' AND u.status='active' ORDER BY r.requested_at LIMIT 100`) : [],
      owned:teacher(db,user) ? all(db,'SELECT id,title,grade,created_at FROM classrooms WHERE teacher_id=? ORDER BY created_at DESC',user.id) : [],
      joined:all(db,`SELECT c.id,c.title,c.grade,m.status FROM classroom_members m JOIN classrooms c ON c.id=m.classroom_id
        WHERE m.user_id=? AND m.status IN ('pending','active') ORDER BY m.requested_at DESC`,user.id)};
  }
  if (route==='adaptive-classroom-join') {
    const code=str(body?.code,100,'код приглашения');
    const classroom=get<{id:string;teacher_id:string}>(db,'SELECT id,teacher_id FROM classrooms WHERE code_hash=? AND code_expires_at>?',hash(code),now);
    if (!classroom) return fail(404,'invite_invalid','Код недействителен или срок его действия истёк.');
    if (classroom.teacher_id===user.id) return fail(400,'own_class','Это ваш класс.');
    const existing=get<{status:string}>(db,'SELECT status FROM classroom_members WHERE classroom_id=? AND user_id=?',classroom.id,user.id);
    if (existing?.status==='rejected') return fail(403,'request_declined','Заявка отклонена учителем.');
    db.prepare("INSERT OR IGNORE INTO classroom_members(classroom_id,user_id,status,requested_at) VALUES (?,?,'pending',?)").run(classroom.id,user.id,now);
    return {status:existing?.status ?? 'pending'};
  }
  if (route==='adaptive-classroom-invite') {
    const id=str(body?.classId,100,'класс'); owned(db,user,id);
    const code=newCode(),expiresAt=now+7*86400000;
    db.prepare('UPDATE classrooms SET code_hash=?,code_expires_at=? WHERE id=? AND teacher_id=?').run(hash(code),expiresAt,id,user.id);
    return {code,expiresAt};
  }
  if (route==='adaptive-classroom-members') {
    const id=str(method==='GET' ? url.searchParams.get('classId') : body?.classId,100,'класс'); owned(db,user,id);
    if (method==='POST') {
      const member=str(body?.userId,150,'ученика');
      if (!['approve','reject','remove'].includes(String(body?.decision))) return fail(400,'invalid_decision','Выбери действие.');
      // Removing an active member keeps them out: the old code no longer lets them back in.
      const result=body?.decision==='remove'
        ? db.prepare("UPDATE classroom_members SET status='rejected',approved_at=? WHERE classroom_id=? AND user_id=? AND status='active'").run(now,id,member)
        : db.prepare("UPDATE classroom_members SET status=?,approved_at=? WHERE classroom_id=? AND user_id=? AND status='pending'")
          .run(body?.decision==='approve'?'active':'rejected',now,id,member);
      if (result.changes && body?.decision==='remove') db.prepare("INSERT INTO audit_log(actor_id,action,target_id,created_at,metadata_json) VALUES (?,?,?,?,?)")
        .run(user.id,'classroom.member_removed',member,now,JSON.stringify({classroomId:id}));
      if (!result.changes) return fail(409,'membership_changed','Заявка уже обработана.');
      return {ok:true};
    }
    return {members:all(db,`SELECT u.id,u.display_name,u.username,m.status,m.requested_at FROM classroom_members m JOIN users u ON u.id=m.user_id
      WHERE m.classroom_id=? AND m.status IN ('pending','active') AND u.status='active' ORDER BY m.requested_at`,id)};
  }
  if (route==='adaptive-classroom-materials') {
    const id=str(url.searchParams.get('classId'),100,'класс'); owned(db,user,id);
    const skill=str(url.searchParams.get('skillId'),160,'тему');
    return {items:publishedForSkill(db,skill).map(publicItem)};
  }
  if (route==='adaptive-classroom-assignments') {
    if (method==='POST' || method==='PUT') {
      const id=str(body?.classId,100,'класс'); owned(db,user,id);
      if (method==='PUT') {
        const assignmentId=str(body?.assignmentId,100,'работу'), current=assignment(db,assignmentId);
        if (current.classroom_id!==id || current.teacher_id!==user.id) return fail(404,'assignment_not_found','Задание не найдено.');
        if (get(db,'SELECT 1 FROM classroom_attempts WHERE assignment_id=? LIMIT 1',assignmentId)) return fail(409,'assignment_started','Изменить состав нельзя: ученики уже начали работу.');
        replaceItems(db,assignmentId,items(db,body?.materialIds,current.skill_id));
        return {ok:true};
      }
      const title=str(body?.title,150,'название работы'), skill=str(body?.skillId,160,'тему'), kind=body?.kind;
      if (kind!=='lesson' && kind!=='homework') return fail(400,'invalid_kind','Выбери урок или домашнюю работу.');
      const selected=items(db,body?.materialIds,skill), assignmentId=randomUUID();
      db.prepare('INSERT INTO classroom_assignments(id,classroom_id,teacher_id,title,skill_id,kind,created_at) VALUES (?,?,?,?,?,?,?)')
        .run(assignmentId,id,user.id,title,skill,kind,now);
      replaceItems(db,assignmentId,selected);
      return {id:assignmentId};
    }
    const id=str(url.searchParams.get('classId'),100,'класс');
    const isOwner=!!get(db,'SELECT 1 FROM classrooms WHERE id=? AND teacher_id=?',id,user.id) && teacher(db,user);
    if (!isOwner) activeMember(db,user,id);
    return {assignments:all(db,`SELECT a.id,a.title,a.skill_id,a.kind,a.created_at,s.title AS skill_title,
      (SELECT count(*) FROM classroom_assignment_items i WHERE i.assignment_id=a.id) AS item_count
      FROM classroom_assignments a JOIN learning_micro_skills s ON s.id=a.skill_id WHERE a.classroom_id=? ORDER BY a.created_at DESC`,id)};
  }
  if (route==='adaptive-classroom-assignment') {
    const id=str(url.searchParams.get('assignmentId'),100,'работу'), current=assignment(db,id);
    const isOwner=!!get(db,'SELECT 1 FROM classrooms WHERE id=? AND teacher_id=?',current.classroom_id,user.id) && teacher(db,user);
    if (!isOwner) activeMember(db,user,current.classroom_id);
    const rows=all<Item & {content_hash:string;status:string}>(db,`SELECT m.id,m.kind,m.title,m.content_json,m.solution_json,m.status,i.content_hash FROM classroom_assignment_items i
      JOIN learning_materials m ON m.id=i.material_id WHERE i.assignment_id=? ORDER BY i.position`,id);
    const learning = !isOwner ? materialRead(db,'adaptive-learning-next',new URL(`https://local.invalid/?skill=${encodeURIComponent(current.skill_id)}`),user.id,now) : null;
    return {assignment:current,isTeacher:isOwner,learning,items:rows.map(item=>item.status==='published' && fingerprint(item)===item.content_hash
      ? {...publicItem(item),available:true} : {id:item.id,available:false}),
      completed:!isOwner ? all(db,`SELECT DISTINCT ca.material_id FROM classroom_attempts ca JOIN learning_item_attempts a
        ON a.user_id=ca.user_id AND a.submission_id=ca.submission_id WHERE ca.assignment_id=? AND ca.user_id=? AND a.grading_status='graded'`,id,user.id) : []};
  }
  if (route==='adaptive-classroom-attempt') {
    const id=str(body?.assignmentId,100,'работу'),materialId=str(body?.materialId,200,'задание');
    const current=assignment(db,id); activeMember(db,user,current.classroom_id);
    const item=get<Item & {content_hash:string}>(db,`SELECT m.id,m.kind,m.title,m.content_json,m.solution_json,i.content_hash
      FROM classroom_assignment_items i JOIN learning_materials m ON m.id=i.material_id
      WHERE i.assignment_id=? AND i.material_id=? AND m.status='published'`,id,materialId);
    if (!item || fingerprint(item)!==item.content_hash) return fail(409,'material_changed','Материал изменился или недоступен; обратись к учителю.');
    const submissionId=str(body?.submissionId,128,'ответ');
    // Only a retry already bound to this assignment can reuse a submission.
    const existing=get<{assignment_id:string}>(db,'SELECT assignment_id FROM classroom_attempts WHERE user_id=? AND submission_id=?',user.id,submissionId);
    const earlier=get(db,'SELECT 1 FROM learning_item_attempts WHERE user_id=? AND submission_id=?',user.id,submissionId);
    if (earlier && (!existing || existing.assignment_id!==id)) return fail(409,'submission_conflict','Ответ уже использован в другой работе.');
    const feedback=submitMaterial(db,user.id,body,now);
    db.prepare('INSERT OR IGNORE INTO classroom_attempts(assignment_id,material_id,user_id,submission_id) VALUES (?,?,?,?)').run(id,materialId,user.id,submissionId);
    return feedback;
  }
  if (route==='adaptive-classroom-report') {
    const id=str(url.searchParams.get('assignmentId'),100,'работу'), current=assignment(db,id); owned(db,user,current.classroom_id);
    const members=all(db,`SELECT u.id,u.display_name,u.username,
      (SELECT count(DISTINCT ca.material_id) FROM classroom_attempts ca JOIN learning_item_attempts a
        ON a.user_id=ca.user_id AND a.submission_id=ca.submission_id WHERE ca.assignment_id=? AND ca.user_id=u.id AND a.grading_status='graded') AS completed,
      (SELECT count(*) FROM classroom_assignment_items i WHERE i.assignment_id=?) AS total
      FROM classroom_members m JOIN users u ON u.id=m.user_id WHERE m.classroom_id=? AND m.status='active' AND u.status='active' ORDER BY u.display_name`,id,id,current.classroom_id);
    const mistakes=all(db,`SELECT m.id,m.title,json_extract(m.content_json,'$.prompt') AS prompt,count(*) AS mistakes FROM classroom_attempts ca
      JOIN learning_item_attempts a ON a.user_id=ca.user_id AND a.submission_id=ca.submission_id JOIN learning_materials m ON m.id=ca.material_id
      JOIN classroom_members cm ON cm.classroom_id=? AND cm.user_id=ca.user_id AND cm.status='active'
      WHERE ca.assignment_id=? AND a.grading_status='graded' AND a.correct=0 GROUP BY m.id ORDER BY mistakes DESC,m.id`,current.classroom_id,id);
    return {assignment:current,members,mistakes};
  }
  return fail(404,'not_found','Раздел не найден.');
}
