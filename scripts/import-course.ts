import { mkdir, readFile, stat } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import { migrateRailwayDatabase, openRailwayDatabase } from '../server/railway-runtime.js';
import { all, get, loadCourse, transaction } from '../server/adaptive/store.ts';
import type { Mode } from '../server/adaptive/engine.ts';
import { coursePackageSchema } from './course-package.ts';
import type { CoursePackage } from './course-package.ts';

type ExistingQuestion = {
  id: string; version: number; skill_id: string; difficulty: number; time_limit: number;
  answer_type: string; prompt_json: string; grading_json: string; modes_json: string; source_ref: string | null; is_active: number;
};

export function importCourse(db: DatabaseSync, input: unknown) {
  const bundle = coursePackageSchema.parse(input);
  const { code: courseId, title } = bundle.course;
  const id = (code: string) => `${courseId}:${code}`;
  return transaction(db, true, () => {
    const previousCourse = get<{ title: string; status: string; catalog_version: number }>(db,
      'SELECT title,status,catalog_version FROM adaptive_courses WHERE id=?', courseId);
    const oldModules = all<{ id: string }>(db, 'SELECT id FROM adaptive_modules WHERE course_id=?', courseId);
    const oldTopics = all<{ id: string; module_id: string }>(db, 'SELECT id,module_id FROM adaptive_topics WHERE course_id=?', courseId);
    const oldSkills = all<{ id: string; topic_id: string; validation_difficulty: number }>(db,
      'SELECT id,topic_id,validation_difficulty FROM adaptive_skills WHERE course_id=?', courseId);
    const prerequisites = all<{ skill_id: string; prerequisite_id: string }>(db,
      'SELECT skill_id,prerequisite_id FROM adaptive_prerequisites WHERE course_id=?', courseId);
    const expectedModules = new Set(bundle.modules.map(module => id(module.code)));
    const expectedTopics = new Map(bundle.modules.flatMap(module => module.topics.map(topic => [id(topic.code), id(module.code)] as const)));
    const expectedSkills = new Map(bundle.skills.map(skill => [id(skill.code), skill]));
    if (oldModules.some(row => !row.id.startsWith(courseId + ':'))) {
      throw new Error(`Курс «${courseId}» создан другим источником. Выбери новый код для JSON-пакета.`);
    }
    for (const module of oldModules) {
      if (!expectedModules.has(module.id)) throw new Error(`Нельзя убрать опубликованный модуль ${module.id}.`);
    }
    for (const topic of oldTopics) {
      if (expectedTopics.get(topic.id) !== topic.module_id) throw new Error(`Нельзя убрать или переместить опубликованную тему ${topic.id}.`);
    }
    const oldEdges = new Map<string, string[]>();
    for (const edge of prerequisites) {
      const list = oldEdges.get(edge.skill_id) ?? [];
      list.push(edge.prerequisite_id);
      oldEdges.set(edge.skill_id, list);
    }
    for (const row of oldSkills) {
      const node = expectedSkills.get(row.id);
      if (!node || id(node.topic_code) !== row.topic_id) throw new Error(`Нельзя убрать или переместить навык ${row.id}.`);
      const old = [...(oldEdges.get(row.id) ?? [])].sort();
      const incoming = node.prerequisite_skill_codes.map(id).sort();
      if (JSON.stringify(old) !== JSON.stringify(incoming) || node.validation_difficulty !== row.validation_difficulty) {
        throw new Error(`Зависимости и порог сложности опубликованного навыка ${row.id} неизменяемы.`);
      }
    }
    if (previousCourse?.status === 'archived') throw new Error(`Курс «${courseId}» архивирован.`);
    db.prepare("INSERT OR IGNORE INTO adaptive_courses(id,title,status) VALUES (?,?,'active')").run(courseId, title);
    const upsertModule = db.prepare(`INSERT INTO adaptive_modules(id,course_id,title,position)
      VALUES (?,?,?,(SELECT coalesce(max(position),-1)+1 FROM adaptive_modules WHERE course_id=?))
      ON CONFLICT(id) DO UPDATE SET title=excluded.title WHERE title IS NOT excluded.title`);
    const upsertTopic = db.prepare(`INSERT INTO adaptive_topics(id,course_id,module_id,title,position)
      VALUES (?,?,?,?,(SELECT coalesce(max(position),-1)+1 FROM adaptive_topics WHERE module_id=?))
      ON CONFLICT(id) DO UPDATE SET title=excluded.title WHERE title IS NOT excluded.title`);
    const upsertSkill = db.prepare(`INSERT INTO adaptive_skills(id,course_id,topic_id,title,position,validation_difficulty,theory_ref,theory_text)
      VALUES (?,?,?,?,(SELECT coalesce(max(position),-1)+1 FROM adaptive_skills WHERE topic_id=?),?,?,?)
      ON CONFLICT(id) DO UPDATE SET title=excluded.title,theory_text=excluded.theory_text
      WHERE title IS NOT excluded.title OR theory_text IS NOT excluded.theory_text`);
    const insertEdge = db.prepare('INSERT OR IGNORE INTO adaptive_prerequisites(course_id,skill_id,prerequisite_id) VALUES (?,?,?)');
    let catalogChanges = 0;
    for (const module of bundle.modules) {
      const moduleId = id(module.code);
      catalogChanges += Number(upsertModule.run(moduleId, courseId, module.title, courseId).changes);
      for (const topic of module.topics) {
        catalogChanges += Number(upsertTopic.run(id(topic.code), courseId, moduleId, topic.title, moduleId).changes);
      }
    }
    for (const skill of bundle.skills) {
      const topicId = id(skill.topic_code);
      catalogChanges += Number(upsertSkill.run(id(skill.code), courseId, topicId, skill.title, topicId,
        skill.validation_difficulty, `${courseId}/${skill.code}`, skill.theory).changes);
    }
    for (const skill of bundle.skills) {
      for (const requirement of skill.prerequisite_skill_codes) insertEdge.run(courseId, id(skill.code), id(requirement));
    }

    const latest = new Map(all<ExistingQuestion>(db, `SELECT q.* FROM adaptive_questions q JOIN (
      SELECT id,max(version) AS version FROM adaptive_questions WHERE course_id=? GROUP BY id
    ) recent ON recent.id=q.id AND recent.version=q.version WHERE q.course_id=?`, courseId, courseId).map(row => [row.id, row]));
    const disable = db.prepare('UPDATE adaptive_questions SET is_active=0 WHERE course_id=? AND id=? AND is_active=1');
    const insertQuestion = db.prepare(`INSERT INTO adaptive_questions
      (id,version,course_id,skill_id,difficulty,time_limit,answer_type,prompt_json,grading_json,modes_json,source_ref,is_active)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,1)`);
    const report = { courseId, catalogVersion: previousCourse?.catalog_version ?? 1, skills: bundle.skills.length,
      exercises: bundle.exercises.length, diagnostic: bundle.diagnostic.length, inserted: 0, revised: 0, unchanged: 0, retired: 0, catalogChanges: 0 };
    const loaded = new Set<string>();
    for (const [items, placement] of [[bundle.exercises, false], [bundle.diagnostic, true]] as const) {
      for (const item of items) {
        const questionId = id(item.code);
        loaded.add(questionId);
        const skillId = id(item.skill_code);
        const old = latest.get(questionId);
        if (old && old.skill_id !== skillId) throw new Error(`Нельзя перенести вопрос ${questionId} на другой навык.`);
        const modes: Mode[] = placement ? ['placement'] : ['practice'];
        if (!placement && item.difficulty <= 3) modes.push('recovery');
        if (!placement && item.difficulty >= expectedSkills.get(skillId)!.validation_difficulty) modes.push('review');
        const prompt = JSON.stringify({ text: item.prompt, ...(item.answer_type === 'choice' ? { options: item.options } : {}),
          ...(item.context ? { context: item.context } : {}) });
        const grading = JSON.stringify({ answer: item.answer, explanation: item.explanation });
        const modeJson = JSON.stringify(modes);
        const source = item.source ?? null;
        if (old?.is_active && old.difficulty === item.difficulty && old.time_limit === item.time_limit_seconds
          && old.answer_type === item.answer_type && old.prompt_json === prompt && old.grading_json === grading
          && old.modes_json === modeJson && old.source_ref === source) {
          report.unchanged++;
          continue;
        }
        if (old) disable.run(courseId, questionId);
        insertQuestion.run(questionId, (old?.version ?? 0) + 1, courseId, skillId, item.difficulty, item.time_limit_seconds,
          item.answer_type, prompt, grading, modeJson, source);
        if (old) report.revised++;
        else report.inserted++;
      }
    }
    for (const row of latest.values()) {
      if (row.id.startsWith(courseId + ':') && row.is_active && !loaded.has(row.id)) {
        report.retired += Number(disable.run(courseId, row.id).changes);
      }
    }
    const courseChanged = !!previousCourse && (previousCourse.status !== 'active' || previousCourse.title !== title);
    const anyChange = courseChanged || catalogChanges || report.inserted || report.revised || report.retired;
    report.catalogChanges = catalogChanges + Number(courseChanged);
    if (previousCourse && anyChange) {
      report.catalogVersion++;
      db.prepare("UPDATE adaptive_courses SET title=?,status='active',catalog_version=? WHERE id=?")
        .run(title, report.catalogVersion, courseId);
    }
    loadCourse(db, courseId);
    return report;
  });
}

async function main(args: string[]) {
  if (args.length === 1 && args[0] === '--schema') {
    console.log(JSON.stringify(z.toJSONSchema(coursePackageSchema, { io: 'input' }), null, 2));
    return;
  }
  const [dbFlag, dbFile, inputFile, extra] = args;
  if (dbFlag !== '--db' || !dbFile || !inputFile || extra !== undefined) {
    throw new Error('Использование: npm run db:import:course -- --db ./tmp/adaptive.sqlite content/courses/ort.json');
  }
  // Reject malformed content before touching the SQLite path.
  const input = await readCoursePackage(inputFile);
  const path = resolve(dbFile);
  await mkdir(dirname(path), { recursive: true });
  const db = openRailwayDatabase(path);
  try {
    await migrateRailwayDatabase(db);
    const r = importCourse(db.raw, input);
    console.log(`Курс ${r.courseId} · версия каталога ${r.catalogVersion}`);
    console.log(`Навыков: ${r.skills}. Практика: ${r.exercises}. Диагностика: ${r.diagnostic}.`);
    console.log(`Новые задания: ${r.inserted}. Новые версии: ${r.revised}. Без изменений: ${r.unchanged}. Снято с выдачи: ${r.retired}. Изменения каталога: ${r.catalogChanges}.`);
  } finally {
    db.close();
  }
}

export async function readCoursePackage(inputFile: string): Promise<CoursePackage> {
  if ((await stat(inputFile)).size > 32 * 1024 * 1024) throw new Error('JSON-пакет превышает 32 МБ.');
  return coursePackageSchema.parse(JSON.parse(await readFile(inputFile, 'utf8')));
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try { await main(process.argv.slice(2)); }
  catch (error) {
    if (error instanceof z.ZodError) {
      console.error('Пакет не прошёл проверку:');
      for (const issue of error.issues.slice(0, 30)) console.error(`- ${issue.path.join('.') || 'пакет'}: ${issue.message}`);
      if (error.issues.length > 30) console.error(`Ещё ошибок: ${error.issues.length - 30}`);
    } else console.error(`Импорт остановлен: ${(error as Error).message}`);
    process.exitCode = 1;
  }
}
