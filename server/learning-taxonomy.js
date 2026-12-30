import { createHash } from 'node:crypto';
import { modules, schoolSubjects } from '../content/learning-taxonomy.mjs';

const stableId = (prefix, text) => `${prefix}:${createHash('sha256').update(text).digest('hex').slice(0, 16)}`;

// Called inside the caller's transaction. INSERT OR IGNORE preserves editorial
// verification and any local content on subsequent starts.
export function seedLearningTaxonomy(db) {
  db.prepare(`INSERT OR IGNORE INTO material_sources(id,title,publisher,rights_status)
    VALUES ('ahabito-ai','Материалы, созданные моделью','Ahabito','unknown')`).run();
  const grade = db.prepare(`INSERT OR IGNORE INTO learning_grade_levels
    (id,curriculum_id,subject_id,grade) VALUES (?,?,?,?)`);
  const moduleInsert = db.prepare(`INSERT OR IGNORE INTO learning_modules
    (id,subject_id,title,position,source_url) VALUES (?,?,?,?,?)`);
  const topicInsert = db.prepare(`INSERT OR IGNORE INTO learning_topics
    (id,module_id,title,position,source_url) VALUES (?,?,?,?,?)`);
  const skillInsert = db.prepare(`INSERT OR IGNORE INTO learning_micro_skills
    (id,topic_id,title,position,source_url) VALUES (?,?,?,?,?)`);
  for (const years of [11, 12]) for (const subject of schoolSubjects) for (let n = 1; n <= years; n++) {
    grade.run(`kg-${years}:${subject}:${n}`, `kg-2026-${years}-ru`, subject, n);
  }
  const positions = new Map();
  for (const [subject, code, title, source, topics] of modules) {
    const moduleId = `${subject}:${code}`;
    const position = positions.get(subject) ?? 0;
    positions.set(subject, position + 1);
    moduleInsert.run(moduleId, subject, title, position, source);
    topics.forEach(([topicCode, topicTitle, skills], topicPosition) => {
      const topicId = `${moduleId}:${topicCode}`;
      topicInsert.run(topicId, moduleId, topicTitle, topicPosition, source);
      skills.forEach((skillTitle, skillPosition) => {
        skillInsert.run(stableId(topicId, skillTitle), topicId, skillTitle, skillPosition, source);
      });
    });
  }
  return Object.fromEntries(['learning_grade_levels','learning_modules','learning_topics','learning_micro_skills']
    .map(table => [table, Number(db.prepare(`SELECT count(*) AS n FROM ${table}`).get().n)]));
}
