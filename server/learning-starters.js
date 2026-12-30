import { starterLessons } from '../content/starter-lessons.mjs';
import { starterExtras } from '../content/starter-extras.mjs';

export function seedLearningStarters(db) {
  const skill = db.prepare(`INSERT OR IGNORE INTO learning_micro_skills(id,topic_id,title,position,source_url)
    VALUES (?,?,?,?,?)`);
  const item = db.prepare(`INSERT OR IGNORE INTO learning_materials
    (id,subject_id,source_id,kind,title,language,status,content_json,created_at,difficulty,solution_json)
    VALUES (?,?,'ahabito-original',?,?,?,'published',?,0,1,?)`);
  const topicLink = db.prepare('INSERT OR IGNORE INTO learning_material_topics(material_id,topic_id) VALUES (?,?)');
  const skillLink = db.prepare('INSERT OR IGNORE INTO learning_material_micro_skills(material_id,skill_id) VALUES (?,?)');
  for (const lesson of starterLessons) {
    const subject = lesson.subject, lessonCode = lesson.code ?? subject, skillId = `starter:${lessonCode}`;
    const topic = db.prepare('SELECT source_url FROM learning_topics WHERE id=?').get(lesson.topic);
    if (!topic) throw new Error(`Starter topic missing: ${lesson.topic}`);
    skill.run(skillId,lesson.topic,lesson.skill,lesson.position ?? 1000,topic.source_url);
    if (!db.prepare('SELECT 1 FROM learning_micro_skills WHERE id=? AND topic_id=?').get(skillId,lesson.topic))
      throw new Error(`Starter skill conflict: ${skillId}`);
    const language = /^(sat-|ielts-|general-english)/.test(subject) ? 'en' : 'ru';
    const constructed = Array.isArray(lesson.rubric);
    const practice = constructed ? {responseType:'constructed',prompt:lesson.prompt,rubric:lesson.rubric}
      : {responseType:'choice',prompt:lesson.prompt,options:lesson.options,answer:lesson.answer,
        ...(lesson.audio ? {audio:lesson.audio} : {})};
    const extras = (starterExtras[lessonCode] ?? []).map(([prompt,options,answer,solution,audio],index) => [
      `practice-${index+2}`,'practice',constructed ? {responseType:'constructed',prompt,rubric:lesson.rubric}
        : {responseType:'choice',prompt,options,answer,...(audio ? {audio} : {})},solution,
    ]);
    for (const [code,kind,content,solution] of [
      ['theory','lesson',{text:lesson.theory},null],
      ['example','example',{text:lesson.example},null],
      ['practice','practice',practice,lesson.solution],
      ...extras,
    ]) {
      const id = `starter:${lessonCode}:${code}`;
      item.run(id,subject,kind,lesson.skill,language,JSON.stringify(content),solution ? JSON.stringify(solution) : null);
      topicLink.run(id,lesson.topic);
      skillLink.run(id,skillId);
    }
  }
  return {skills:starterLessons.length,materials:starterLessons.reduce((sum,lesson) => sum+3+(starterExtras[lesson.code ?? lesson.subject]?.length ?? 0),0)};
}
