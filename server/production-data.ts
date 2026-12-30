import { mkdir, readdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { backupDatabase, checkDatabasePath } from './sqlite-deploy.js';
import { migrateRailwayDatabase, openRailwayDatabase } from './railway-runtime.js';
import { seedAdaptive } from './adaptive/seed.ts';
import { seedLearningTaxonomy } from './learning-taxonomy.js';
import { seedLearningStarters } from './learning-starters.js';
import { seedLegacyCatalog } from './legacy-catalog.js';
import { seedCurriculumCandidates } from './curriculum-candidates.js';
import { seedLearningSynergies } from './learning-synergy-seed.js';
import { seedKgMathStandard } from './kg-math-standard-seed.js';
import { transaction } from './adaptive/store.ts';
import { importCourse, readCoursePackage } from '../scripts/import-course.ts';
import type { CoursePackage } from '../scripts/course-package.ts';

const defaultCourses = fileURLToPath(new URL('../content/courses/', import.meta.url));

async function readCatalogue(directory: string) {
  const entries = (await readdir(directory, { withFileTypes: true }))
    .filter(entry => entry.isFile() && entry.name.endsWith('.json') && entry.name !== 'course.schema.json')
    .map(entry => entry.name).sort();
  const courses = new Map<string, CoursePackage>();
  for (const entry of entries) {
    try {
      const course = await readCoursePackage(join(directory, entry));
      if (courses.has(course.course.code)) throw new Error(`duplicate course code: ${course.course.code}`);
      courses.set(course.course.code, course);
    } catch (cause) {
      throw new Error(`course_import: ${entry}: ${(cause as Error).message}`, { cause });
    }
  }
  return courses.values();
}

export async function prepareProductionData(env: NodeJS.ProcessEnv = process.env, {
  coursesDirectory = defaultCourses, publicDirectory, log = console.log,
}: { coursesDirectory?: string; publicDirectory?: string; log?: (message: string) => void } = {}) {
  const { path, existing } = await checkDatabasePath(env, { publicDirectory });
  const packages = await readCatalogue(coursesDirectory);
  const snapshot = existing ? await backupDatabase(path) : null;
  log(snapshot ? 'sqlite_backup: snapshot ready' : 'sqlite_backup: new database');

  await mkdir(dirname(path), { recursive: true });
  const db = openRailwayDatabase(path);
  try {
    await migrateRailwayDatabase(db);
    log('sqlite_migrations: applied');
    const { seed, courses, taxonomy, starters, legacy, candidates, synergies, standard } = transaction(db.raw, true, () => ({
      seed: seedAdaptive(db.raw), courses: Array.from(packages, course => importCourse(db.raw, course)),
      taxonomy: seedLearningTaxonomy(db.raw),
      starters: seedLearningStarters(db.raw),
      legacy: seedLegacyCatalog(db.raw),
      candidates: seedCurriculumCandidates(db.raw),
      synergies: seedLearningSynergies(db.raw),
      standard: seedKgMathStandard(db.raw),
    }));
    log(`course_seed: ${seed.courseId} inserted=${seed.inserted}`);
    log(`learning_taxonomy: modules=${taxonomy.learning_modules} topics=${taxonomy.learning_topics} skills=${taxonomy.learning_micro_skills}`);
    log(`learning_starters: skills=${starters.skills} materials=${starters.materials}`);
    log(`learning_existing_lessons: modules=${legacy.modules} lessons=${legacy.lessons}`);
    log(`curriculum_candidates: draft=${candidates.candidates} verified=${candidates.verified} outlines=${candidates.outlines}`);
    log(`learning_synergies: mappings=${synergies.mappings}`);
    log(`kg_math_standard: modules=${standard.modules} topics=${standard.topics} skills=${standard.skills}`);
    for (const course of courses) {
      log(`course_import: ${course.courseId} inserted=${course.inserted} revised=${course.revised} unchanged=${course.unchanged} retired=${course.retired}`);
    }
    return { snapshot, seed, courses, taxonomy, starters, legacy, candidates, synergies, standard };
  } finally { db.close(); }
}

async function main(args: string[]) {
  if (!process.env.DATABASE_PATH && !process.env.DATA_DIR && !process.env.RAILWAY_VOLUME_MOUNT_PATH) {
    throw new Error('Set DATABASE_PATH or DATA_DIR to select the database explicitly');
  }
  if (args.length === 1 && args[0] === '--backup-only') {
    const { path } = await checkDatabasePath();
    console.log(await backupDatabase(path));
  } else if (args.length === 0) await prepareProductionData();
  else throw new Error('Use npm run db:prepare or npm run db:backup with DATABASE_PATH set');
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try { await main(process.argv.slice(2)); }
  catch (error) {
    console.error((error as Error).message);
    process.exitCode = 1;
  }
}
