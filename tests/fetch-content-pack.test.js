import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { ContentPackFetchError, fetchContentPack } from '../scripts/fetch-content-pack.mjs';
import { ContentPackError, DEFAULT_PACK, resolveContentPack } from '../scripts/content-pack.mjs';

const run = promisify(execFile);
const TOKEN = 'github_pat_test_value_that_must_never_be_printed';
const sha = digit => digit.repeat(40);

async function temp(t) {
  const dir = await mkdtemp(join(tmpdir(), 'ahabito-fetch-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

// A GitHub-style archive: one top folder holding the pack.
async function archive(dir, version) {
  const top = join(dir, `src-${version}`, 'owner-ahabito-content-abc');
  await mkdir(join(top, 'modules'), { recursive: true });
  await writeFile(join(top, 'manifest.json'), JSON.stringify({ name: 'ahabito-content', version, schemaVersion: 1 }));
  await writeFile(join(top, 'modules/index.js'), `export const version = '${version}';\n`);
  const file = join(dir, `pack-${version}.tar.gz`);
  await run('tar', ['-czf', file, '-C', join(dir, `src-${version}`), 'owner-ahabito-content-abc']);
  return readFile(file);
}

// Fake GitHub API: ref → commit, commit → archive; records every request.
function github({ commits, archives, fail = null }) {
  const calls = [];
  const fetch = async (url, options) => {
    calls.push({ url, auth: options.headers.Authorization });
    if (fail) throw new Error(fail);
    const ref = url.match(/\/commits\/(.+)$/)?.[1];
    if (ref) return commits[decodeURIComponent(ref)] ? new Response(commits[decodeURIComponent(ref)]) : new Response('', { status: 404 });
    const commit = url.match(/\/tarball\/(.+)$/)?.[1];
    return archives[commit] ? new Response(archives[commit]) : new Response('', { status: 404 });
  };
  return { fetch, calls };
}

test('downloads the requested ref with the token in the header only, then skips an unchanged commit', async t => {
  const root = await temp(t);
  const api = github({ commits: { main: sha('a') }, archives: { [sha('a')]: await archive(root, '1.0.0') } });
  const lines = [];
  const options = { repo: 'owner/ahabito-content', token: TOKEN, root, fetch: api.fetch, log: line => lines.push(line) };

  assert.equal(await fetchContentPack(options), '.content-pack');
  const manifest = JSON.parse(await readFile(join(root, '.content-pack/manifest.json'), 'utf8'));
  assert.equal(manifest.version, '1.0.0');
  assert.match(await readFile(join(root, '.content-pack/modules/index.js'), 'utf8'), /1\.0\.0/);
  assert.deepEqual(api.calls.map(call => call.url), [
    'https://api.github.com/repos/owner/ahabito-content/commits/main',
    `https://api.github.com/repos/owner/ahabito-content/tarball/${sha('a')}`,
  ]);
  assert.ok(api.calls.every(call => call.auth === `Bearer ${TOKEN}`));
  assert.ok(api.calls.every(call => !call.url.includes(TOKEN)));

  await fetchContentPack(options);
  assert.equal(api.calls.length, 3, 'only the ref is resolved again');
  assert.ok(lines.at(-1).includes('already downloaded'));
  assert.ok(lines.every(line => !line.includes(TOKEN)));
  await assert.rejects(stat(join(root, '.content-pack.staging')));
});

test('a new commit replaces the download; GitHub being down falls back to the previous copy', async t => {
  const root = await temp(t);
  const archives = { [sha('a')]: await archive(root, '1.0.0'), [sha('b')]: await archive(root, '1.1.0') };
  const base = { repo: 'owner/ahabito-content', token: TOKEN, root, log() {} };
  await fetchContentPack({ ...base, fetch: github({ commits: { main: sha('a') }, archives }).fetch });
  await fetchContentPack({ ...base, fetch: github({ commits: { main: sha('b') }, archives }).fetch });
  const read = async () => JSON.parse(await readFile(join(root, '.content-pack/manifest.json'), 'utf8')).version;
  assert.equal(await read(), '1.1.0');

  const lines = [];
  await fetchContentPack({ ...base, log: line => lines.push(line), fetch: github({ commits: {}, archives, fail: 'getaddrinfo ENOTFOUND' }).fetch });
  assert.equal(await read(), '1.1.0');
  assert.match(lines[0], /using downloaded/);
});

test('missing access, bad settings and broken archives fail clearly without leaking the token', async t => {
  const root = await temp(t);
  const check = (promise, pattern) => assert.rejects(promise, error => error instanceof ContentPackFetchError
    && pattern.test(error.message) && !error.message.includes(TOKEN));
  const base = { token: TOKEN, root, log() {} };

  await check(fetchContentPack({ ...base, repo: 'owner/private', fetch: github({ commits: {}, archives: {} }).fetch }), /not found.*CONTENT_PACK_TOKEN/s);
  await check(fetchContentPack({ ...base, repo: 'not a repo', fetch: github({ commits: {}, archives: {} }).fetch }), /owner\/repository/);
  await check(fetchContentPack({ ...base, repo: 'owner/x', ref: '../../etc', fetch: github({ commits: {}, archives: {} }).fetch }), /not a valid/);
  await check(fetchContentPack({ ...base, repo: 'owner/x', fetch: github({ commits: {}, archives: {}, fail: 'offline' }).fetch }), /unreachable/);
  const garbage = github({ commits: { main: sha('c') }, archives: { [sha('c')]: Buffer.from('not a tarball') } });
  await check(fetchContentPack({ ...base, repo: 'owner/x', fetch: garbage.fetch }), /cannot unpack/);
  await assert.rejects(stat(join(root, '.content-pack')), 'nothing is installed after a failure');
});

test('a local CONTENT_PACK wins, the demo is the default, and Railway refuses to fall back to the demo', async t => {
  const root = await temp(t);
  const never = async () => assert.fail('no download expected');
  const resolveWith = env => resolveContentPack({ env, root, fetch: never, log() {} });
  assert.equal(await resolveWith({}), DEFAULT_PACK);
  assert.equal(await resolveWith({ CONTENT_PACK: '../ahabito-content', CONTENT_PACK_REPO: 'owner/x' }), '../ahabito-content');
  assert.equal(await resolveWith({ RAILWAY_ENVIRONMENT: 'production', CONTENT_PACK: 'content/demo' }), 'content/demo');
  await assert.rejects(resolveWith({ RAILWAY_ENVIRONMENT_NAME: 'production' }), error => error instanceof ContentPackError && /CONTENT_PACK_REPO/.test(error.message));

  const api = github({ commits: { v2: sha('d') }, archives: { [sha('d')]: await archive(root, '2.0.0') } });
  const pack = await resolveContentPack({ env: { CONTENT_PACK_REPO: 'owner/ahabito-content', CONTENT_PACK_TOKEN: TOKEN, CONTENT_PACK_REF: 'v2' }, root, fetch: api.fetch, log() {} });
  assert.equal(pack, '.content-pack');
  assert.ok(api.calls[0].url.endsWith('/commits/v2'));
});
