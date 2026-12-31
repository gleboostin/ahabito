import { lessons } from '../dist/content.js';
import { orderedCourseLessons } from '../dist/curriculum.js';

// Existing Ahabito lessons and their textbook grade are copied as identifiers
// and titles, not represented as verified Kyrgyz curriculum mappings.
export function seedLegacyCatalog(db) {
  const source = 'https://ahabito-production.up.railway.app/#plan';
  const gradeInsert = db.prepare(`INSERT OR IGNORE INTO learning_grade_levels(id,curriculum_id,subject_id,grade)
    VALUES (?,'ahabito-textbooks',?,?)`);
  const moduleInsert = db.prepare(`INSERT OR IGNORE INTO learning_modules(id,subject_id,grade_level_id,title,position,source_url)
    VALUES (?,?,?,?,?,?)`);
  const topicInsert = db.prepare(`INSERT OR IGNORE INTO learning_topics(id,module_id,title,position,source_url) VALUES (?,?,?,?,?)`);
  const skillInsert = db.prepare(`INSERT OR IGNORE INTO learning_micro_skills(id,topic_id,title,position,source_url) VALUES (?,?,?,0,?)`);
  const link = db.prepare('INSERT OR IGNORE INTO learning_legacy_lesson_links(topic_id,legacy_lesson_id) VALUES (?,?)');
  const existingTopic = db.prepare('SELECT 1 FROM learning_topics WHERE id=?');
  const lastPosition = db.prepare('SELECT COALESCE(max(position),-1) AS n FROM learning_topics WHERE module_id=?');
  const topicPositions = new Map();
  for (const lesson of orderedCourseLessons(lessons)) {
    const subject = lesson.subject === 'algebra' ? 'math' : 'geometry';
    const gradeId = `ahabito:${subject}:${lesson.grade}`;
    const moduleId = `legacy:${subject}:${lesson.grade}:${lesson.chapter.id}`;
    const topicId = `legacy:${lesson.id}`;
    gradeInsert.run(gradeId,subject,lesson.grade);
    moduleInsert.run(moduleId,subject,gradeId,lesson.chapter.title,lesson.chapter.order,source);
    if (!topicPositions.has(moduleId)) topicPositions.set(moduleId,Number(lastPosition.get(moduleId).n)+1);
    if (!existingTopic.get(topicId)) {
      const position = topicPositions.get(moduleId);
      topicInsert.run(topicId,moduleId,lesson.title,position,source);
      topicPositions.set(moduleId,position+1);
    }
    skillInsert.run(`legacy-skill:${lesson.id}`,topicId,lesson.title,source);
    link.run(topicId,lesson.id);
  }
  return {lessons:Number(db.prepare('SELECT count(*) AS n FROM learning_legacy_lesson_links').get().n),
    modules:topicPositions.size};
}
