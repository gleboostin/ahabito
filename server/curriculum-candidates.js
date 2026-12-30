import { kgCurriculumCandidates } from '../content/kg-curriculum-candidates.mjs';

// Candidate alignment only: the linked source describes 2023–2024, so it is
// not promoted to a verified 2026–2027 mapping without a current review.
export function seedCurriculumCandidates(db) {
  const source = 'https://kao.kg/wp-content/uploads/2023/08/18-Программа-Математика-5-11-кл.-русс..pdf';
  const insert = db.prepare(`INSERT OR IGNORE INTO curriculum_skill_mappings
    (curriculum_id,course_id,skill_id,grade,reference,status) VALUES ('kg-2026-11-ru','algebra-basics',?,?,?,'draft')`);
  for (const [skill,grade,page] of [['linear-equations',7,20],['factor-quadratics',8,22],['quadratic-equations',8,22]]) {
    insert.run(skill,grade,`${source}#page=${page}`);
  }
  // The 2025 standard explicitly places linear equations in grade 7 and
  // quadratic/polynomial expressions and equations in grade 8. The 2026–27
  // ministry notice confirms grades 7 and 8 use the updated system. These are
  // three scoped skill mappings, not a claim of complete curriculum coverage.
  const standard = 'https://kao.kg/wp-content/uploads/2025/08/7.-ПС-Математика-7-12-русс.pdf#page=10';
  const verified = db.prepare(`INSERT OR IGNORE INTO curriculum_skill_mappings
    (curriculum_id,course_id,skill_id,grade,reference,status) VALUES ('kg-2026-12-ru','algebra-basics',?,?,?,'verified')`);
  for (const [skill,grade] of [['linear-equations',7],['factor-quadratics',8],['quadratic-equations',8]])
    verified.run(skill,grade,standard);
  const module = db.prepare(`INSERT OR IGNORE INTO learning_modules(id,subject_id,grade_level_id,title,position,source_url)
    VALUES (?,?,?,?,10000,?)`);
  const topic = db.prepare('INSERT OR IGNORE INTO learning_topics(id,module_id,title,position,source_url) VALUES (?,?,?,?,?)');
  for (const outline of kgCurriculumCandidates) {
    module.run(outline.id,outline.subject,outline.gradeLevel,outline.title,outline.source);
    outline.topics.forEach((title,index)=>topic.run(`${outline.id}:${index+1}`,outline.id,title,index,outline.source));
  }
  return {candidates:3, verified:3, outlines:kgCurriculumCandidates.length};
}
