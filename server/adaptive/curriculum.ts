import type { DatabaseSync } from 'node:sqlite';
import { HttpError } from '../http.js';
import { all, get } from './store.ts';
import type { Catalog } from './store.ts';
import type { Progress } from './engine.ts';
import { buildCourseGraph } from './engine.ts';

type Scope = { curriculum_id:string; grade:number };
type Mapping = {skill_id:string; grade:number};
export function savedScope(db:DatabaseSync,userId:string,courseId:string) {
  return get<Scope>(db,'SELECT curriculum_id,grade FROM adaptive_curriculum_scopes WHERE user_id=? AND course_id=?',userId,courseId);
}

export function gradeScopedCatalog(db:DatabaseSync,catalog:Catalog,progress:Progress,scope:Scope):Catalog {
  const rows = all<Mapping>(db, `SELECT skill_id,grade FROM curriculum_skill_mappings
    WHERE curriculum_id=? AND course_id=? AND status='verified' AND grade<=? ORDER BY grade`,
    scope.curriculum_id,catalog.course.id,scope.grade);
  const grade = new Map(rows.map(row => [row.skill_id,row.grade]));
  // A target is unavailable when any prerequisite is not verified within the grade range.
  const orderedIds = catalog.orderedIds.filter(id => grade.get(id) === scope.grade
    && (catalog.graph.ancestors.get(id) ?? []).every(ancestor => grade.has(ancestor)));
  const skills = [...catalog.graph.skills.values()].map(skill => ({...skill,
    prerequisiteIds:skill.prerequisiteIds.filter(id => {
      const mapped = grade.get(id);
      // A prior-grade prerequisite becomes mandatory when there is a measured gap.
      // An unknown earlier skill remains unknown instead of being presumed failed.
      return mapped === scope.grade || (mapped !== undefined && progress.skills[id] !== undefined);
    }),
  }));
  return {...catalog,orderedIds,graph:buildCourseGraph(catalog.course.id,skills)};
}

export function gradePrerequisiteProbes(db:DatabaseSync,catalog:Catalog,targetIds:readonly string[],scope:Scope):string[] {
  const eligible = new Set(all<Mapping>(db, `SELECT skill_id,grade FROM curriculum_skill_mappings
    WHERE curriculum_id=? AND course_id=? AND status='verified' AND grade<?`,
  scope.curriculum_id,catalog.course.id,scope.grade).map(row=>row.skill_id));
  const ancestors = new Set(targetIds.flatMap(id=>[...(catalog.graph.ancestors.get(id) ?? [])]));
  return catalog.orderedIds.filter(id=>eligible.has(id) && ancestors.has(id) && !targetIds.includes(id));
}

export function scopeSelection(db:DatabaseSync, {userId,courseId,body,method,now,catalog,progress}:
  {userId:string; courseId:string; body:Record<string,unknown>|null; method:string|undefined; now:number; catalog:Catalog; progress:Progress}) {
  if (method !== 'PUT') return {courseId,scope:savedScope(db,userId,courseId) ?? null};
  if (get(db, `SELECT 1 FROM adaptive_assignments WHERE user_id=? AND course_id=? AND status='issued'`,userId,courseId)
    || get(db, `SELECT 1 FROM adaptive_placements WHERE user_id=? AND course_id=? AND status='active'`,userId,courseId))
    throw new HttpError(409,'assignment_in_progress','Сначала заверши открытое задание или диагностику.');
  if (body?.clear === true) {
    db.prepare('DELETE FROM adaptive_curriculum_scopes WHERE user_id=? AND course_id=?').run(userId,courseId);
    return {courseId,scope:null};
  }
  const curriculum = body?.curriculumId;
  const grade = body?.grade;
  if (typeof curriculum !== 'string' || !/^[a-z0-9_-]{1,128}$/i.test(curriculum)
    || typeof grade !== 'number' || !Number.isInteger(grade) || grade < 1 || grade > 12)
    throw new HttpError(400,'invalid_learning_filter','Укажи программу и класс от 1 до 12.');
  if (!get(db,'SELECT 1 FROM curriculum_versions WHERE id=? AND status<>\'archived\'',curriculum))
    throw new HttpError(404,'curriculum_not_found','Программа не найдена.');
  const scoped = gradeScopedCatalog(db,catalog,progress,{curriculum_id:curriculum,grade});
  if (!scoped.orderedIds.length) throw new HttpError(409,'curriculum_unmapped','Для класса ещё нет проверенного маршрута с проверенными основами.');
  const count = get<{n:number}>(db,`SELECT count(*) AS n FROM adaptive_questions q
      WHERE q.course_id=? AND q.is_active=1 AND q.answer_type IN ('choice','equivalence')
        AND EXISTS (SELECT 1 FROM json_each(q.modes_json) WHERE value IN ('placement','practice'))
        AND q.skill_id IN (SELECT value FROM json_each(?))`,courseId,JSON.stringify(scoped.orderedIds));
  if ((count?.n ?? 0) < 12) throw new HttpError(409,'insufficient_bank','Для диагностики выбранного класса пока недостаточно заданий.');
  db.prepare(`INSERT INTO adaptive_curriculum_scopes(user_id,course_id,curriculum_id,grade,updated_at) VALUES (?,?,?,?,?)
    ON CONFLICT(user_id,course_id) DO UPDATE SET curriculum_id=excluded.curriculum_id,grade=excluded.grade,updated_at=excluded.updated_at`)
    .run(userId,courseId,curriculum,grade,now);
  return {courseId,scope:{curriculum_id:curriculum,grade},skills:scoped.orderedIds.length};
}
