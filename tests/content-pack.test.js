import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ContentPackError, installContentPack, manifestSchema } from '../scripts/content-pack.mjs';

const manifest = { name: 'test-pack', version: '1.0.0', schemaVersion: 1 };
const empty = `export const lessons = [];
export const reviews = {};
export const guides = {};
export const copy = [];
export const introductions = {};
export const recapSelections = [];
export const notebookExamples = new Map();
export const textbooks = [];
`;
const lesson = { id: 'demo-lesson', grade: 7, subject: 'algebra', title: 'Demo', theory: { heading: 'Rule', body: 'Text.' },
  questions: [{ prompt: '1 + 1?', options: ['1', '2'], answer: 1 }] };

// A throwaway app root: the reference check reads the merged lessons from dist/content.js.
async function app(t, { files = {}, manifestValue = manifest } = {}) {
  const root = await mkdtemp(join(tmpdir(), 'ahabito-pack-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, 'dist'), { recursive: true });
  await writeFile(join(root, 'dist/content.js'), "export { lessons } from './pack/index.js';\n");
  const pack = join(root, 'pack');
  await mkdir(join(pack, 'modules'), { recursive: true });
  if (manifestValue !== null) await writeFile(join(pack, 'manifest.json'), typeof manifestValue === 'string' ? manifestValue : JSON.stringify(manifestValue));
  for (const [file, value] of Object.entries({ 'modules/index.js': empty, ...files })) {
    if (value === null) continue;
    await mkdir(join(pack, file, '..'), { recursive: true });
    await writeFile(join(pack, file), value);
  }
  return { root, install: options => installContentPack({ pack: 'pack', root, log() {}, ...options }) };
}

const rejects = (promise, pattern) => assert.rejects(promise, error => error instanceof ContentPackError && pattern.test(error.message));

test('installs modules into dist/pack and tests plus docs into tests/pack, then skips an unchanged pack', async t => {
  const { root, install } = await app(t, { files: {
    'modules/index.js': empty.replace('export const lessons = [];', `export const lessons = [${JSON.stringify(lesson)}];`)
      .replace('export const reviews = {};', `export const reviews = { 'demo-lesson': ${JSON.stringify(lesson.questions)} };`),
    'tests/demo.test.js': '// pack test\n', 'docs/program.md': '# Program\n',
  } });
  const logs = [];
  const stamp = await install({ log: line => logs.push(line) });
  assert.equal(stamp.name, 'test-pack');
  assert.match(logs[0], /installed, 1 lessons/);
  assert.match(await readFile(join(root, 'dist/pack/index.js'), 'utf8'), /demo-lesson/);
  assert.equal(await readFile(join(root, 'tests/pack/demo.test.js'), 'utf8'), '// pack test\n');
  assert.equal(await readFile(join(root, 'tests/pack/docs/program.md'), 'utf8'), '# Program\n');
  assert.equal(JSON.parse(await readFile(join(root, 'dist/pack/.pack.json'), 'utf8')).hash, stamp.hash);
  await install({ log: line => logs.push(line) });
  assert.match(logs[1], /already installed/);
});

test('a missing folder, manifest or entry point fails with a clear message', async t => {
  const { install } = await app(t, { manifestValue: null });
  await rejects(install({ pack: 'nowhere' }), /CONTENT_PACK folder not found: nowhere/);
  await rejects(install(), /manifest\.json is missing/);
  const broken = await app(t, { manifestValue: '{ not json' });
  await rejects(broken.install(), /manifest\.json is not valid JSON/);
  const noEntry = await app(t, { files: { 'modules/index.js': null } });
  await rejects(noEntry.install(), /modules\/index\.js is missing/);
});

test('the manifest needs a kebab-case name, a semantic version and the supported schema', async t => {
  assert.equal(manifestSchema.safeParse(manifest).success, true);
  const { install } = await app(t, { manifestValue: { name: 'Bad Name', version: 'one', schemaVersion: 2 } });
  await rejects(install(), /manifest\.json is invalid:\n  name: expected a kebab-case id\n  version: expected a semantic version[^\n]*\n  schemaVersion: this app reads schemaVersion 1/);
});

test('malformed exports never replace a working pack', async t => {
  const { root, install } = await app(t);
  await install();
  const bad = { ...lesson, questions: [{ prompt: 'Q', options: ['a', 'b'], answer: 5 }] };
  await writeFile(join(root, 'pack/modules/index.js'), empty.replace('export const lessons = [];', `export const lessons = [${JSON.stringify(bad)}, ${JSON.stringify(bad)}];`)
    .replace('export const notebookExamples = new Map();', 'export const notebookExamples = {};'));
  await rejects(install(), /exports do not match the content pack format:[\s\S]*lessons\.0\.questions\.0: answer points past the options[\s\S]*notebookExamples: expected a Map/);
  assert.equal(await readFile(join(root, 'dist/pack/index.js'), 'utf8'), empty, 'the previous pack stays installed');
  await assert.rejects(stat(join(root, 'dist/.pack-staging')), { code: 'ENOENT' });
  await writeFile(join(root, 'pack/modules/index.js'), 'export const lessons = [; ');
  await rejects(install(), /modules\/index\.js failed to load/);
});

test('reviews, guides, introductions, notebook examples and recap rows must point at existing lessons', async t => {
  const { root, install } = await app(t, { files: {
    'modules/index.js': empty.replace('export const reviews = {};', `export const reviews = { 'ghost-lesson': ${JSON.stringify(lesson.questions)} };`)
      .replace('export const recapSelections = [];', "export const recapSelections = ['other-ghost|phrase|alt'];"),
  } });
  await rejects(install(), /refers to lessons it does not define:\n  reviews\.ghost-lesson\n  recapSelections\.other-ghost/);
  await assert.rejects(stat(join(root, 'dist/pack')), { code: 'ENOENT' }, 'an inconsistent pack is not left installed');
});

test('invalid references do not remove the previously installed pack', async t => {
  const { root, install } = await app(t);
  await install();
  await writeFile(join(root, 'pack/modules/index.js'),
    empty.replace('export const reviews = {};', `export const reviews = { 'ghost-lesson': ${JSON.stringify(lesson.questions)} };`));
  await rejects(install(), /reviews\.ghost-lesson/);
  assert.equal(await readFile(join(root, 'dist/pack/index.js'), 'utf8'), empty);
});
