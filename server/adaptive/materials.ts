import { createHash } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { HttpError } from '../http.js';
import { all, get, localDay } from './store.ts';
import { scheduleWeaknessReview } from './engine.ts';

type Item = {id:string; kind:string; title:string; difficulty:number|null; content_json:string; solution_json:string|null};
type State = {skill_id:string; mastery_score:number; error_count:number; next_review_day:number|null; review_stage:number; ease_factor:number};
type Saved = {material_id:string; payload_hash:string; feedback_json:string};
const bad = (message:string):never => { throw new HttpError(400,'invalid_learning_request',message); };
function publicItem(row:Item) {
  const content = JSON.parse(row.content_json) as Record<string,unknown>;
  return { id:row.id,kind:row.kind,title:row.title,difficulty:row.difficulty,
    content:{text:content.text,prompt:content.prompt,options:content.options,responseType:content.responseType,
      rubric:content.rubric,audio:content.audio} };
}

function blockedBy(db:DatabaseSync,userId:string,skillId:string) {
  return all<{id:string; title:string; mastery_score:number|null}>(db,`WITH RECURSIVE ancestors(id) AS (
    SELECT prerequisite_id FROM learning_skill_prerequisites WHERE skill_id=? AND status='verified'
    UNION SELECT p.prerequisite_id FROM learning_skill_prerequisites p JOIN ancestors a ON p.skill_id=a.id WHERE p.status='verified'
  ) SELECT s.id,s.title,p.mastery_score FROM ancestors a JOIN learning_micro_skills s ON s.id=a.id
    LEFT JOIN learning_user_skill_progress p ON p.skill_id=s.id AND p.user_id=?
    WHERE COALESCE(p.mastery_score,0)<80 ORDER BY s.title,s.id`,skillId,userId);
}

export function materialRead(db:DatabaseSync,route:string,url:URL,userId:string,now:number) {
  if (route === 'adaptive-learning-progress') return {skills:all<State>(db,`SELECT p.skill_id,p.mastery_score,p.error_count,
    p.next_review_day,p.review_stage,p.ease_factor,EXISTS (SELECT 1 FROM learning_item_attempts a
      JOIN learning_material_micro_skills s ON s.material_id=a.material_id WHERE a.user_id=p.user_id AND s.skill_id=p.skill_id
      AND a.grading_status='graded') AS directly_assessed FROM learning_user_skill_progress p
    WHERE p.user_id=? ORDER BY p.updated_at DESC LIMIT 200`,userId)};
  if (route === 'adaptive-learning-daily') {
    const day = localDay(now,'Asia/Bishkek');
    const reviews = all<{skill_id:string; mastery_score:number; next_review_day:number}>(db,`SELECT skill_id,mastery_score,next_review_day
      FROM learning_user_skill_progress WHERE user_id=? AND next_review_day<=? ORDER BY next_review_day,skill_id LIMIT 10`,userId,day);
    return {date:new Date(day*86_400_000).toISOString().slice(0,10),reviews:reviews.map(review => {
      const blockers = blockedBy(db,userId,review.skill_id);
      if (blockers.length) return {skillId:review.skill_id,masteryScore:review.mastery_score,dueDay:review.next_review_day,
        task:null,blockedBy:blockers};
      const step = get<Item>(db,`SELECT m.id,m.kind,m.title,m.difficulty,m.content_json,m.solution_json FROM learning_materials m
        JOIN learning_material_micro_skills s ON s.material_id=m.id WHERE s.skill_id=? AND m.kind='practice' AND m.status='published'
        AND m.content_json IS NOT NULL AND COALESCE(m.difficulty,1)<=?
        ORDER BY (SELECT max(a.submitted_at) FROM learning_item_attempts a WHERE a.user_id=? AND a.material_id=m.id) IS NOT NULL,
        (SELECT max(a.submitted_at) FROM learning_item_attempts a WHERE a.user_id=? AND a.material_id=m.id),m.id LIMIT 1`,
      review.skill_id,review.mastery_score>=80 ? 5 : 1,userId,userId);
      return {skillId:review.skill_id,masteryScore:review.mastery_score,dueDay:review.next_review_day,task:step ? publicItem(step) : null};
    })};
  }
  const skillId = url.searchParams.get('skill');
  if (!skillId || skillId.length > 160 || !/^[a-z0-9:_-]+$/i.test(skillId)) return bad('Укажи навык.');
  if (!get(db,"SELECT 1 FROM learning_micro_skills WHERE id=? AND status<>'archived'",skillId))
    throw new HttpError(404,'skill_not_found','Навык не найден.');
  const offsetText = url.searchParams.get('offset') ?? '0';
  if (!/^\d{1,5}$/.test(offsetText)) return bad('Неверная страница.');
  const offset = Number(offsetText);
  const state = get<State>(db,'SELECT * FROM learning_user_skill_progress WHERE user_id=? AND skill_id=?',userId,skillId);
  const blockers = blockedBy(db,userId,skillId);
  if (blockers.length) return {skillId,status:'locked',blockedBy:blockers,masteryScore:state?.mastery_score ?? null,
    threshold:80,items:[],nextOffset:null};
  const maxDifficulty = (state?.mastery_score ?? 0) >= 80 ? 5 : 1;
  const items = all<Item>(db,`SELECT m.id,m.kind,m.title,m.difficulty,m.content_json,m.solution_json FROM learning_materials m
    JOIN learning_material_micro_skills ms ON ms.material_id=m.id WHERE ms.skill_id=? AND m.status='published'
    AND m.content_json IS NOT NULL AND (m.difficulty IS NULL OR m.difficulty<=?)
    ORDER BY CASE m.kind WHEN 'lesson' THEN 0 WHEN 'example' THEN 1 ELSE 2 END,m.id LIMIT 11 OFFSET ?`,skillId,maxDifficulty,offset);
  return {skillId,status:'ready',blockedBy:[],masteryScore:state?.mastery_score ?? null,threshold:80,items:items.slice(0,10).map(publicItem),
    nextOffset:items.length>10 ? offset+10 : null};
}

export function submitMaterial(db:DatabaseSync,userId:string,body:Record<string,unknown>|null,now:number) {
  const materialId = body?.materialId, submissionId = body?.submissionId, answer = body?.answer;
  if (typeof materialId !== 'string' || materialId.length>200 || typeof submissionId !== 'string'
    || !/^[a-z0-9_-]{8,128}$/i.test(submissionId)
    || !(typeof answer === 'string' && answer.trim().length>0 && answer.length<=4000 || typeof answer === 'number' && Number.isInteger(answer)))
    return bad('Укажи задание и ответ.');
  const hash = createHash('sha256').update(JSON.stringify([materialId,answer])).digest('hex');
  const prior = get<Saved>(db,'SELECT material_id,payload_hash,feedback_json FROM learning_item_attempts WHERE user_id=? AND submission_id=?',userId,submissionId);
  if (prior) {
    if (prior.material_id === materialId && prior.payload_hash === hash) return JSON.parse(prior.feedback_json);
    throw new HttpError(409,'submission_conflict','Этот идентификатор ответа уже использован.');
  }
  const item = get<Item>(db,`SELECT id,kind,title,difficulty,content_json,solution_json FROM learning_materials
    WHERE id=? AND status='published' AND kind='practice' AND content_json IS NOT NULL`,materialId);
  if (!item) throw new HttpError(404,'material_not_found','Задание недоступно.');
  const content = JSON.parse(item.content_json) as {responseType?:string; options?:string[]; answer?:number};
  const constructed = content.responseType === 'constructed';
  if (constructed && typeof answer !== 'string') return bad('Введите развёрнутый ответ.');
  if (!constructed && (!Array.isArray(content.options) || typeof content.answer !== 'number'
    || typeof answer !== 'number' || answer < 0 || answer >= content.options.length)) return bad('Выбери вариант ответа.');
  const skills = all<{skill_id:string}>(db,'SELECT skill_id FROM learning_material_micro_skills WHERE material_id=?',materialId);
  if ((item.difficulty ?? 1) > 1 && !skills.length) throw new HttpError(409,'skill_unmapped','Задание ещё не привязано к навыку.');
  for (const skill of skills) {
    if (blockedBy(db,userId,skill.skill_id).length) throw new HttpError(409,'skill_locked','Сначала закрепи необходимые основы.');
    const progress = get<State>(db,'SELECT * FROM learning_user_skill_progress WHERE user_id=? AND skill_id=?',userId,skill.skill_id);
    if ((item.difficulty ?? 1) > 1 && (progress?.mastery_score ?? 0) < 80)
      throw new HttpError(409,'skill_locked','Сначала закрепи основы этого навыка.');
  }
  const correct = constructed ? null : answer === content.answer;
  const previousCorrect = correct ? get<{submitted_at:number}>(db,`SELECT max(submitted_at) AS submitted_at FROM learning_item_attempts
    WHERE user_id=? AND material_id=? AND grading_status='graded' AND correct=1`,userId,materialId) : undefined;
  const today = localDay(now,'Asia/Bishkek');
  const earnsCredit = !previousCorrect?.submitted_at || localDay(previousCorrect.submitted_at,'Asia/Bishkek') < today;
  const feedback:Record<string,unknown> = constructed ? {gradingStatus:'pending',materialId,message:'Ответ сохранён для проверки; официальный балл не выставляется.'}
    : {gradingStatus:'graded',materialId,correct,expectedAnswer:content.options?.[content.answer as number],
      solution:item.solution_json ? JSON.parse(item.solution_json) : []};
  if (correct === false && skills.length) {
    const skill = skills[0].skill_id;
    const theory = get<Item>(db,`SELECT m.id,m.kind,m.title,m.difficulty,m.content_json,m.solution_json FROM learning_materials m
      JOIN learning_material_micro_skills s ON s.material_id=m.id WHERE s.skill_id=? AND m.kind='lesson'
      AND m.status='published' AND m.content_json IS NOT NULL ORDER BY m.id LIMIT 1`,skill);
    const practice = all<Item>(db,`SELECT m.id,m.kind,m.title,m.difficulty,m.content_json,m.solution_json FROM learning_materials m
      JOIN learning_material_micro_skills s ON s.material_id=m.id WHERE s.skill_id=? AND m.kind='practice'
      AND m.status='published' AND m.content_json IS NOT NULL AND COALESCE(m.difficulty,1)=1 AND m.id<>?
      AND NOT EXISTS (SELECT 1 FROM learning_item_attempts a WHERE a.user_id=? AND a.material_id=m.id)
      ORDER BY m.id LIMIT 3`,skill,materialId,userId);
    feedback.recovery = {theory:theory ? publicItem(theory) : null,practice:practice.map(publicItem)};
  }
  db.prepare(`INSERT INTO learning_item_attempts(user_id,submission_id,material_id,payload_hash,response_json,grading_status,correct,feedback_json,submitted_at)
    VALUES (?,?,?,?,?,?,?,?,?)`).run(userId,submissionId,materialId,hash,JSON.stringify(answer),constructed ? 'pending' : 'graded',
    correct === null ? null : Number(correct),JSON.stringify(feedback),now);
  const transferredTargets = new Set<string>();
  if (correct !== null) for (const skill of skills) {
    const old = get<State>(db,'SELECT * FROM learning_user_skill_progress WHERE user_id=? AND skill_id=?',userId,skill.skill_id);
    const score = Math.max(0,Math.min(100,(old?.mastery_score ?? 50)+(correct ? (earnsCredit ? 10 : 0) : -15)));
    const previous = old && old.next_review_day !== null && old.error_count > 0
      ? {nextReviewDay:old.next_review_day,intervalStage:old.review_stage,easeFactor:old.ease_factor,errorCount:old.error_count} : null;
    const review = scheduleWeaknessReview(previous,correct,today);
    db.prepare(`INSERT INTO learning_user_skill_progress(user_id,skill_id,mastery_score,error_count,next_review_day,review_stage,ease_factor,updated_at)
      VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(user_id,skill_id) DO UPDATE SET mastery_score=excluded.mastery_score,
      error_count=excluded.error_count,next_review_day=excluded.next_review_day,review_stage=excluded.review_stage,
      ease_factor=excluded.ease_factor,updated_at=excluded.updated_at`)
      .run(userId,skill.skill_id,score,review?.errorCount ?? old?.error_count ?? 0,review?.nextReviewDay ?? null,
        review?.intervalStage ?? 0,review?.easeFactor ?? 2.5,now);
    const delta = score-(old?.mastery_score ?? 50);
    if (!delta) continue;
    const targets = all<{target_skill_id:string}>(db,`SELECT target_skill_id FROM learning_skill_mappings
      WHERE source_skill_id=? AND relation='equivalent' AND status='verified'`,skill.skill_id);
    for (const target of targets) {
      if (transferredTargets.has(target.target_skill_id) || skills.some(source => source.skill_id === target.target_skill_id)) continue;
      transferredTargets.add(target.target_skill_id);
      const prior = get<State>(db,'SELECT * FROM learning_user_skill_progress WHERE user_id=? AND skill_id=?',userId,target.target_skill_id);
      const before = prior?.mastery_score ?? 50;
      const ceiling = before >= 80 ? 100 : Math.max(before,79.9);
      const inferred = Math.round(Math.max(0,Math.min(ceiling,before+delta))*100)/100;
      db.prepare(`INSERT INTO learning_skill_transfer_events(user_id,submission_id,source_skill_id,target_skill_id,mastery_delta,created_at)
        VALUES (?,?,?,?,?,?)`).run(userId,submissionId,skill.skill_id,target.target_skill_id,inferred-before,now);
      db.prepare(`INSERT INTO learning_user_skill_progress(user_id,skill_id,mastery_score,error_count,next_review_day,review_stage,ease_factor,updated_at)
        VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(user_id,skill_id) DO UPDATE SET mastery_score=excluded.mastery_score,updated_at=excluded.updated_at`)
        .run(userId,target.target_skill_id,inferred,prior?.error_count ?? 0,prior?.next_review_day ?? null,
          prior?.review_stage ?? 0,prior?.ease_factor ?? 2.5,now);
    }
  }
  return feedback;
}
