import type { DatabaseSync } from 'node:sqlite';
import { HttpError } from '../http.js';
import { all, get, loadCourse, loadProgress } from './store.ts';
import { isMastered, MASTERY_THRESHOLD } from './engine.ts';
import { gradeScopedCatalog } from './curriculum.ts';

const invalid = (message: string): never => { throw new HttpError(400, 'invalid_learning_filter', message); };
function filter(url: URL, name: string): string {
  const value = url.searchParams.get(name);
  if (!value || value.length > 128 || !/^[a-z0-9:_-]+$/i.test(value)) return invalid(`Укажите ${name}.`);
  return value;
}

type Mapping = { skill_id: string; grade: number };
type Material = { id: string; title: string; kind: string; difficulty: number | null; content_json: string | null; source_url: string | null };

export function learningRead(db: DatabaseSync, route: string, url: URL, userId: string) {
  if (route === 'adaptive-learning-catalog') return {
    categories: all(db,'SELECT id,title,position FROM learning_categories ORDER BY position'),
    categorySections: all(db,'SELECT category_id,section_id FROM learning_category_sections'),
    sections: all(db, 'SELECT id,title,position FROM learning_sections ORDER BY position'),
    subjects: all(db, 'SELECT id,section_id,title,status FROM learning_subjects ORDER BY section_id,position'),
    curricula: all(db, 'SELECT id,title,school_system_years,school_year,language,status,source_url FROM curriculum_versions ORDER BY id'),
    gradeLevels: all(db,"SELECT id,curriculum_id,subject_id,grade,status FROM learning_grade_levels WHERE status<>'archived' ORDER BY curriculum_id,subject_id,grade"),
    modules: all(db, "SELECT id,subject_id,grade_level_id,title,position,source_url,status FROM learning_modules WHERE status<>'archived' ORDER BY subject_id,position"),
    topics: all(db, "SELECT id,module_id,title,position,source_url,status FROM learning_topics WHERE status<>'archived' ORDER BY module_id,position"),
    skills: all(db, "SELECT id,topic_id,title,position,source_url,status FROM learning_micro_skills WHERE status<>'archived' ORDER BY topic_id,position"),
    legacyLessons: all(db,'SELECT topic_id,legacy_lesson_id FROM learning_legacy_lesson_links'),
  };
  if (route === 'adaptive-learning-materials') {
    const subject = filter(url, 'subject');
    const after = url.searchParams.get('after') || '';
    if (after.length > 256) return invalid('Неверный указатель страницы.');
    const rows = all<Material>(db, `SELECT id,title,kind,difficulty,content_json,source_url FROM learning_materials
      WHERE subject_id=? AND status='published' AND id>? ORDER BY id LIMIT 11`, subject, after);
    return { items: rows.slice(0,10).map(row => {
      const content = row.content_json ? JSON.parse(row.content_json) as Record<string, unknown> : null;
      return { id: row.id, title: row.title, kind: row.kind, difficulty: row.difficulty, sourceUrl: row.source_url,
        content: content ? { prompt: content.prompt, options: content.options, text: content.text,
          responseType:content.responseType, rubric:content.rubric, audio:content.audio } : null };
    }), next: rows.length > 10 ? rows[9].id : null };
  }
  if (route === 'adaptive-learning-synergy') return { events: all(db, `SELECT source_course_id,source_skill_id,
    target_course_id,target_skill_id,mastery_delta,created_at FROM adaptive_transfer_events
    WHERE user_id=? ORDER BY created_at DESC LIMIT 100`, userId), materialEvents:all(db,`SELECT source_skill_id,target_skill_id,mastery_delta,created_at
      FROM learning_skill_transfer_events WHERE user_id=? ORDER BY created_at DESC LIMIT 100`,userId),
    adaptiveMaterialEvents:all(db,`SELECT source_course_id,source_skill_id,target_skill_id,mastery_delta,created_at
      FROM adaptive_to_learning_transfer_events WHERE user_id=? ORDER BY created_at DESC LIMIT 100`,userId),
    mappings:all(db,`SELECT m.source_skill_id,m.target_skill_id,m.relation,s.title AS source_title,t.title AS target_title
      FROM learning_skill_mappings m JOIN learning_micro_skills s ON s.id=m.source_skill_id
      JOIN learning_micro_skills t ON t.id=m.target_skill_id
      WHERE m.status='verified' ORDER BY m.source_skill_id,m.target_skill_id`),
    evidence:all(db,`SELECT e.source_skill_id,e.target_skill_id,e.relation,e.role,e.source_url,e.description
      FROM learning_mapping_evidence e JOIN learning_skill_mappings m
        ON m.source_skill_id=e.source_skill_id AND m.target_skill_id=e.target_skill_id AND m.relation=e.relation
      WHERE m.status='verified' ORDER BY e.source_skill_id,e.target_skill_id,e.role`) };
  const courseId = filter(url, 'courseId');
  const catalog = loadCourse(db, courseId);
  if (!catalog) throw new HttpError(404, 'course_not_found', 'Этот курс пока недоступен.');
  const progress = loadProgress(db, userId, courseId);
  if (route === 'adaptive-learning-weaknesses') {
    const failures = all<{skill_id:string; mistakes:number; last_at:number; next_review_day:number|null; ease_factor:number|null}>(db, `SELECT a.skill_id,count(*) AS mistakes,max(r.submitted_at) AS last_at,
      w.next_review_day,w.ease_factor
      FROM adaptive_attempts r JOIN adaptive_assignments a ON a.id=r.assignment_id
      LEFT JOIN adaptive_weakness_reviews w ON w.user_id=r.user_id AND w.course_id=r.course_id AND w.skill_id=a.skill_id
      WHERE r.user_id=? AND r.course_id=? AND r.grading_status='graded' AND r.correct=0
      GROUP BY a.skill_id ORDER BY last_at DESC LIMIT 100`, userId, courseId);
    return { courseId, skills: failures.map(row => ({ id: row.skill_id, title: catalog.skills.get(row.skill_id)?.title,
      mistakes: row.mistakes, lastAt: row.last_at, masteryScore: progress.skills[row.skill_id]?.score ?? null,
      reviewDueDay: row.next_review_day ?? progress.skills[row.skill_id]?.reviewDueDay ?? null, easeFactor:row.ease_factor })) };
  }
  if (route !== 'adaptive-learning-track') return invalid('Неизвестный запрос.');
  const curriculum = filter(url, 'curriculum');
  const gradeText = url.searchParams.get('grade') ?? '';
  if (!/^(?:[1-9]|1[0-2])$/.test(gradeText)) return invalid('Укажите класс от 1 до 12.');
  const grade = Number(gradeText);
  const version = get<{status:string}>(db, 'SELECT status FROM curriculum_versions WHERE id=?', curriculum);
  if (!version) throw new HttpError(404, 'curriculum_not_found', 'Программа не найдена.');
  const mappings = all<Mapping>(db, `SELECT skill_id,grade FROM curriculum_skill_mappings
    WHERE curriculum_id=? AND course_id=? AND status='verified' AND grade<=?`, curriculum, courseId, grade);
  const gradeBySkill = new Map(mappings.map(row => [row.skill_id, row.grade]));
  const targets = gradeScopedCatalog(db,catalog,progress,{curriculum_id:curriculum,grade}).orderedIds;
  const prerequisites = new Set<string>();
  for (const target of targets) for (const id of catalog.graph.ancestors.get(target) ?? []) {
    const ancestorGrade = gradeBySkill.get(id);
    // Older material is proposed only for a measured gap; unknown is not failure.
    if (ancestorGrade !== undefined && ancestorGrade < grade && progress.skills[id] && !isMastered(progress,id)) prerequisites.add(id);
  }
  const describe = (id:string) => ({ id, title: catalog.skills.get(id)?.title, grade: gradeBySkill.get(id),
    masteryScore: progress.skills[id]?.score ?? null, mastered: isMastered(progress,id) });
  return { curriculum, curriculumStatus: version.status, courseId, grade, threshold: MASTERY_THRESHOLD,
    prerequisites: catalog.orderedIds.filter(id => prerequisites.has(id)).map(describe), targets: targets.map(describe),
    status: targets.length ? 'ready' : 'unmapped' };
}
