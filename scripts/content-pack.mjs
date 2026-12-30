#!/usr/bin/env node
// Installs the active content pack into the app.
//
//   CONTENT_PACK=../ahabito-content npm test     # full private pack
//   npm test                                     # public demo pack (content/demo)
//
// Where the pack comes from, first match wins:
//   1. CONTENT_PACK         a local folder;
//   2. CONTENT_PACK_REPO    a GitHub repository, downloaded into .content-pack/
//                           with CONTENT_PACK_TOKEN (scripts/fetch-content-pack.mjs);
//   3. otherwise the public demo, content/demo. On Railway this is an error,
//      so production never silently serves the demo; set CONTENT_PACK=content/demo
//      to run the demo there on purpose.
//
// A pack is a folder with:
//   manifest.json      name, version, schemaVersion (validated below)
//   modules/index.js   lessons, reviews, guides, copy, introductions,
//                      recapSelections, notebookExamples, textbooks
//   modules/*.js       anything index.js imports (copied as is)
//   tests/             optional *.test.js run by `npm run test:pack`
//   docs/              optional documents the pack tests read
//
// modules/ is copied to dist/pack/, tests/ to tests/pack/ and docs/ to
// tests/pack/docs/. Both targets are generated and ignored by Git.
import { createHash } from 'node:crypto';
import { cp, mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { z } from 'zod';
import { ContentPackFetchError, fetchContentPack } from './fetch-content-pack.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const DEFAULT_PACK = 'content/demo';
export const SCHEMA_VERSION = 1;

export class ContentPackError extends Error {
  constructor(message) { super(message); this.name = 'ContentPackError'; }
}

const text = z.string().trim().min(1);
const id = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'expected a kebab-case id');

export const manifestSchema = z.object({
  name: id,
  version: z.string().regex(/^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/, 'expected a semantic version like 1.0.0'),
  schemaVersion: z.literal(SCHEMA_VERSION, { message: `this app reads schemaVersion ${SCHEMA_VERSION}` }),
  description: z.string().optional(),
  license: z.string().optional(),
}).passthrough();

const question = z.object({
  prompt: text,
  options: z.array(z.union([z.string(), z.number()])).min(2),
  answer: z.number().int().nonnegative(),
  explanation: z.string().optional(),
  hint: z.string().optional(),
}).passthrough().refine(item => item.answer < item.options.length, { message: 'answer points past the options' });

const lesson = z.object({
  id,
  grade: z.number().int().min(1).max(12),
  subject: z.enum(['algebra', 'geometry']),
  title: text,
  theory: z.object({ heading: text, body: z.string() }).passthrough(),
  questions: z.array(question).min(1),
}).passthrough();

const guide = z.object({
  heading: text,
  paragraphs: z.array(text).min(1),
  sections: z.array(z.object({ heading: text, body: text }).passthrough()),
}).passthrough();

export const exportsSchema = z.object({
  lessons: z.array(lesson),
  reviews: z.record(id, z.array(question)),
  guides: z.record(id, guide),
  copy: z.array(z.tuple([text, text])),
  introductions: z.record(id, z.object({ paragraphs: z.array(text).min(1) }).passthrough()),
  recapSelections: z.array(z.string()),
  notebookExamples: z.instanceof(Map, { message: 'expected a Map of lesson id -> example' }),
  textbooks: z.array(z.object({ id, title: text }).passthrough()),
}).superRefine((value, ctx) => {
  const seen = new Set();
  value.lessons.forEach((item, index) => {
    if (seen.has(item.id)) ctx.addIssue({ code: 'custom', path: ['lessons', index, 'id'], message: `duplicate lesson id ${item.id}` });
    seen.add(item.id);
  });
});

function formatIssues(error, prefix) {
  return error.issues.slice(0, 12).map(issue => `  ${prefix}${issue.path.length ? issue.path.join('.') : '(root)'}: ${issue.message}`)
    .concat(error.issues.length > 12 ? [`  … and ${error.issues.length - 12} more`] : []).join('\n');
}

async function exists(path) {
  try { await stat(path); return true; } catch (error) { if (error.code === 'ENOENT') return false; throw error; }
}

async function filesIn(directory, base = directory) {
  if (!(await exists(directory))) return [];
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(entries.map(entry => entry.isDirectory()
    ? filesIn(join(directory, entry.name), base) : [relative(base, join(directory, entry.name))]));
  return nested.flat().sort();
}

async function packHash(source) {
  const hash = createHash('sha256');
  for (const part of ['manifest.json', 'modules', 'tests', 'docs']) {
    const path = join(source, part);
    const files = part === 'manifest.json' ? (await exists(path) ? [''] : []) : await filesIn(path);
    for (const file of files) {
      hash.update(`${part}/${file}\0`);
      hash.update(await readFile(file ? join(path, file) : path));
    }
  }
  return hash.digest('hex');
}

/** Checks lessons that only exist after the pack is merged with the app's starter lessons. */
async function checkReferences(root, exportsValue) {
  const { lessons } = await import(`${pathToFileURL(join(root, 'dist/content.js'))}?pack=${Date.now()}`);
  const known = new Set(lessons.map(item => item.id));
  const missing = [];
  const check = (where, keys) => { for (const key of keys) if (!known.has(key)) missing.push(`${where}.${key}`); };
  check('reviews', Object.keys(exportsValue.reviews));
  check('guides', Object.keys(exportsValue.guides));
  check('introductions', Object.keys(exportsValue.introductions));
  check('notebookExamples', exportsValue.notebookExamples.keys());
  check('recapSelections', exportsValue.recapSelections.flatMap(group => group.split('\n'))
    .map(row => row.split('|')[0].trim()).filter(Boolean));
  if (missing.length) {
    throw new ContentPackError(`Content pack refers to lessons it does not define:\n${missing.slice(0, 12).map(item => `  ${item}`).join('\n')}`
      + (missing.length > 12 ? `\n  … and ${missing.length - 12} more` : ''));
  }
}

export async function installContentPack({ pack = process.env.CONTENT_PACK || DEFAULT_PACK, root = ROOT, force = false, log = console.log } = {}) {
  const source = resolve(root, pack);
  const target = join(root, 'dist/pack');
  const testsTarget = join(root, 'tests/pack');
  const where = relative(root, source) || '.';
  if (!(await exists(source))) throw new ContentPackError(`CONTENT_PACK folder not found: ${where}`);

  let manifestRaw;
  try { manifestRaw = JSON.parse(await readFile(join(source, 'manifest.json'), 'utf8')); }
  catch (error) {
    throw new ContentPackError(error.code === 'ENOENT' ? `${where}/manifest.json is missing`
      : `${where}/manifest.json is not valid JSON: ${error.message}`);
  }
  const manifest = manifestSchema.safeParse(manifestRaw);
  if (!manifest.success) throw new ContentPackError(`${where}/manifest.json is invalid:\n${formatIssues(manifest.error, '')}`);
  if (!(await exists(join(source, 'modules/index.js')))) throw new ContentPackError(`${where}/modules/index.js is missing`);

  const hash = await packHash(source);
  const stamp = { name: manifest.data.name, version: manifest.data.version, source: where, hash };
  if (!force) {
    try {
      const current = JSON.parse(await readFile(join(target, '.pack.json'), 'utf8'));
      if (current.hash === hash && current.source === where && await exists(testsTarget)) {
        log(`content pack: ${stamp.name}@${stamp.version} (${where}) already installed`);
        return stamp;
      }
    } catch { /* not installed yet */ }
  }

  // Validate in a staging copy so a broken pack never replaces a working one.
  const staging = join(root, 'dist/.pack-staging');
  await rm(staging, { recursive: true, force: true });
  await cp(join(source, 'modules'), staging, { recursive: true });
  let exportsValue;
  try {
    const loaded = await import(`${pathToFileURL(join(staging, 'index.js'))}?pack=${hash}`);
    const parsed = exportsSchema.safeParse({ ...loaded });
    if (!parsed.success) throw new ContentPackError(`${where}/modules/index.js exports do not match the content pack format:\n${formatIssues(parsed.error, '')}`);
    exportsValue = parsed.data;
  } catch (error) {
    await rm(staging, { recursive: true, force: true });
    if (error instanceof ContentPackError) throw error;
    throw new ContentPackError(`${where}/modules/index.js failed to load: ${error.message}`);
  }

  await rm(target, { recursive: true, force: true });
  await rename(staging, target);
  try { await checkReferences(root, exportsValue); }
  catch (error) { await rm(target, { recursive: true, force: true }); throw error; }

  await rm(testsTarget, { recursive: true, force: true });
  if (await exists(join(source, 'tests'))) await cp(join(source, 'tests'), testsTarget, { recursive: true });
  if (await exists(join(source, 'docs'))) await cp(join(source, 'docs'), join(testsTarget, 'docs'), { recursive: true });
  await mkdir(testsTarget, { recursive: true });
  await writeFile(join(target, '.pack.json'), `${JSON.stringify(stamp, null, 2)}\n`);
  log(`content pack: ${stamp.name}@${stamp.version} (${where}) installed, ${exportsValue.lessons.length} lessons`);
  return stamp;
}

/** Picks the pack folder from the environment, downloading it when it lives on GitHub. */
export async function resolveContentPack({ env = process.env, root = ROOT, fetch = globalThis.fetch, log = console.log } = {}) {
  if (env.CONTENT_PACK?.trim()) return env.CONTENT_PACK.trim();
  if (env.CONTENT_PACK_REPO?.trim()) {
    return fetchContentPack({ repo: env.CONTENT_PACK_REPO, token: env.CONTENT_PACK_TOKEN, ref: env.CONTENT_PACK_REF || 'main', root, fetch, log });
  }
  if (env.RAILWAY_ENVIRONMENT || env.RAILWAY_ENVIRONMENT_NAME) {
    throw new ContentPackError('no content pack configured on Railway: set CONTENT_PACK_REPO and CONTENT_PACK_TOKEN '
      + '(or CONTENT_PACK=content/demo to deploy the demo on purpose)');
  }
  return DEFAULT_PACK;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  resolveContentPack()
    .then(pack => installContentPack({ pack, force: process.argv.includes('--force') }))
    .catch(error => {
      const known = error instanceof ContentPackError || error instanceof ContentPackFetchError;
      console.error(known ? `Content pack error: ${error.message}` : error);
      process.exitCode = 1;
    });
}
