import type { DatabaseSync } from 'node:sqlite';
import { all, get } from './store.ts';

type Target = { course_id:string; skill_id:string };
type Score = { mastery_score:number; review_stage:number; review_due_day:number|null };

// Transfer only along editorially verified equivalent skills. Transferred
// evidence cannot, by itself, make an unmastered skill mastered.
export function transferEvidence(db:DatabaseSync, { userId, assignmentId, courseId, skillId, delta, now }:
  { userId:string; assignmentId:string; courseId:string; skillId:string; delta:number; now:number }) {
  const targets = all<Target>(db, `SELECT DISTINCT target.course_id,target.skill_id FROM learning_adaptive_skill_links source
    JOIN learning_skill_mappings mapping ON mapping.source_skill_id=source.learning_skill_id
      AND mapping.relation='equivalent' AND mapping.status='verified'
    JOIN learning_adaptive_skill_links target ON target.learning_skill_id=mapping.target_skill_id AND target.status='verified'
    JOIN adaptive_courses course ON course.id=target.course_id AND course.status='active'
    JOIN adaptive_enrollments enrollment ON enrollment.course_id=target.course_id AND enrollment.user_id=?
    WHERE source.course_id=? AND source.skill_id=? AND source.status='verified'
      AND NOT (target.course_id=source.course_id AND target.skill_id=source.skill_id)`, userId,courseId,skillId);
  for (const target of targets) {
    const old = get<Score>(db, `SELECT mastery_score,review_stage,review_due_day FROM adaptive_skill_progress
      WHERE user_id=? AND course_id=? AND skill_id=?`, userId,target.course_id,target.skill_id);
    const before = old?.mastery_score ?? 50;
    const upper = before >= 85 ? 100 : Math.max(before,84.9);
    const score = Math.round(Math.max(0,Math.min(upper,before+delta))*100)/100;
    const inserted = db.prepare(`INSERT OR IGNORE INTO adaptive_transfer_events
      (source_assignment_id,user_id,source_course_id,source_skill_id,target_course_id,target_skill_id,mastery_delta,created_at)
      VALUES (?,?,?,?,?,?,?,?)`).run(assignmentId,userId,courseId,skillId,target.course_id,target.skill_id,score-before,now);
    if (!Number(inserted.changes)) continue;
    const reviewStage = score >= 85 ? old?.review_stage ?? 0 : 0;
    const reviewDue = score >= 85 ? old?.review_due_day : null;
    db.prepare(`INSERT INTO adaptive_skill_progress(user_id,course_id,skill_id,mastery_score,review_stage,review_due_day,updated_at)
      VALUES (?,?,?,?,?,?,?) ON CONFLICT(user_id,course_id,skill_id) DO UPDATE SET mastery_score=excluded.mastery_score,
      review_stage=excluded.review_stage,review_due_day=excluded.review_due_day,updated_at=excluded.updated_at`)
      .run(userId,target.course_id,target.skill_id,score,reviewStage,reviewDue ?? null,now);
    db.prepare('UPDATE adaptive_enrollments SET revision=revision+1 WHERE user_id=? AND course_id=?').run(userId,target.course_id);
  }
}

// Bridge existing adaptive assignments to the separate learning-item progress.
// A verified link covers the exact skill only and cannot certify mastery alone.
export function transferAdaptiveToLearning(db:DatabaseSync, { userId, assignmentId, courseId, skillId, delta, now }:
  { userId:string; assignmentId:string; courseId:string; skillId:string; delta:number; now:number }) {
  if (!delta) return;
  const targets = all<{target_skill_id:string}>(db,`SELECT DISTINCT m.target_skill_id FROM learning_adaptive_skill_links source
    JOIN learning_skill_mappings m ON m.source_skill_id=source.learning_skill_id
      AND m.relation='equivalent' AND m.status='verified'
    JOIN learning_micro_skills target ON target.id=m.target_skill_id AND target.status<>'archived'
    WHERE source.course_id=? AND source.skill_id=? AND source.status='verified'`,courseId,skillId);
  for (const {target_skill_id:target} of targets) {
    const previous = get<{mastery_score:number}>(db,`SELECT mastery_score FROM learning_user_skill_progress
      WHERE user_id=? AND skill_id=?`,userId,target);
    const before = previous?.mastery_score ?? 50;
    const ceiling = before >= 80 ? 100 : Math.max(before,79.9);
    const score = Math.round(Math.max(0,Math.min(ceiling,before+delta))*100)/100;
    const inserted = db.prepare(`INSERT OR IGNORE INTO adaptive_to_learning_transfer_events
      (source_assignment_id,user_id,source_course_id,source_skill_id,target_skill_id,mastery_delta,created_at)
      VALUES (?,?,?,?,?,?,?)`).run(assignmentId,userId,courseId,skillId,target,score-before,now);
    if (!Number(inserted.changes)) continue;
    db.prepare(`INSERT INTO learning_user_skill_progress(user_id,skill_id,mastery_score,error_count,next_review_day,review_stage,ease_factor,updated_at)
      VALUES (?,?,?,0,NULL,0,2.5,?) ON CONFLICT(user_id,skill_id) DO UPDATE SET mastery_score=excluded.mastery_score,updated_at=excluded.updated_at`)
      .run(userId,target,score,now);
  }
}
