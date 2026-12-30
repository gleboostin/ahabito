// Downloads a content pack from a GitHub repository, for hosts (Railway) that
// have no local copy of the private pack.
//
//   CONTENT_PACK_REPO=owner/ahabito-content   repository to download
//   CONTENT_PACK_TOKEN=github_pat_…           read-only token (Contents: read)
//   CONTENT_PACK_REF=main                     optional branch, tag or commit
//
// The pack lands in .content-pack/ (ignored by Git). A download is skipped
// when the ref still resolves to the commit already there. If GitHub is
// unreachable but a previous download exists, that copy is used.
// The token is sent only in the Authorization header and never logged.
import { execFile } from 'node:child_process';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
export const FETCH_DIRECTORY = '.content-pack';
const API = 'https://api.github.com';

export class ContentPackFetchError extends Error {
  constructor(message) { super(message); this.name = 'ContentPackFetchError'; }
}

const repoPattern = /^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/;
const refPattern = /^[A-Za-z0-9._\/-]+$/;

async function exists(path) {
  try { await stat(path); return true; } catch (error) { if (error.code === 'ENOENT') return false; throw error; }
}

function headers(token, accept) {
  return {
    Accept: accept,
    'User-Agent': 'ahabito-content-pack',
    'X-GitHub-Api-Version': '2022-11-28',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

function statusError(response, repo, what) {
  if (response.status === 404) {
    return new ContentPackFetchError(`${repo}: ${what} not found. Check CONTENT_PACK_REPO, CONTENT_PACK_REF, `
      + 'and that CONTENT_PACK_TOKEN can read this repository (private repositories answer 404 without access).');
  }
  if (response.status === 401) return new ContentPackFetchError(`${repo}: CONTENT_PACK_TOKEN was rejected (401).`);
  if (response.status === 403) return new ContentPackFetchError(`${repo}: access denied or rate limited (403).`);
  return new ContentPackFetchError(`${repo}: GitHub answered ${response.status} for the ${what}.`);
}

/**
 * Makes sure .content-pack/ holds the requested commit of the repository and
 * returns its folder, relative to root, for installContentPack().
 */
export async function fetchContentPack({
  repo = process.env.CONTENT_PACK_REPO,
  token = process.env.CONTENT_PACK_TOKEN,
  ref = process.env.CONTENT_PACK_REF || 'main',
  root = process.cwd(),
  fetch = globalThis.fetch,
  log = console.log,
} = {}) {
  repo = repo?.trim();
  token = token?.trim() || undefined;
  if (!repo || !repoPattern.test(repo)) throw new ContentPackFetchError('CONTENT_PACK_REPO must look like owner/repository');
  if (!refPattern.test(ref) || ref.includes('..')) throw new ContentPackFetchError('CONTENT_PACK_REF is not a valid branch, tag or commit');

  const target = join(resolve(root), FETCH_DIRECTORY);
  const stampPath = join(target, '.fetched.json');
  let cached = null;
  try { cached = JSON.parse(await readFile(stampPath, 'utf8')); } catch { /* nothing downloaded yet */ }
  const usable = cached?.repo === repo && cached?.ref === ref && await exists(join(target, 'manifest.json'));

  let commit;
  try {
    const response = await fetch(`${API}/repos/${repo}/commits/${encodeURIComponent(ref)}`,
      { headers: headers(token, 'application/vnd.github.sha') });
    if (!response.ok) throw statusError(response, repo, `ref ${ref}`);
    commit = (await response.text()).trim();
    if (!/^[0-9a-f]{40}$/.test(commit)) throw new ContentPackFetchError(`${repo}: unexpected answer when resolving ${ref}`);
  } catch (error) {
    if (!usable) throw error instanceof ContentPackFetchError ? error : new ContentPackFetchError(`${repo}: GitHub is unreachable (${error.message})`);
    log(`content pack: cannot reach GitHub (${error.message}); using downloaded ${repo}@${cached.commit.slice(0, 7)}`);
    return FETCH_DIRECTORY;
  }

  if (usable && cached.commit === commit) {
    log(`content pack: ${repo}@${commit.slice(0, 7)} already downloaded`);
    return FETCH_DIRECTORY;
  }

  const response = await fetch(`${API}/repos/${repo}/tarball/${commit}`, { headers: headers(token, 'application/vnd.github+json') });
  if (!response.ok) throw statusError(response, repo, `archive of ${commit.slice(0, 7)}`);
  const archive = Buffer.from(await response.arrayBuffer());

  // Unpack next to the target, then swap, so a failed download keeps the old copy.
  const staging = `${target}.staging`;
  await rm(staging, { recursive: true, force: true });
  await mkdir(staging, { recursive: true });
  const file = `${staging}.tar.gz`;
  try {
    await writeFile(file, archive);
    // GitHub archives hold one top folder (owner-repo-sha); strip it.
    await run('tar', ['-xzf', file, '-C', staging, '--strip-components=1']);
    if (!(await exists(join(staging, 'manifest.json')))) throw new ContentPackFetchError(`${repo}@${commit.slice(0, 7)} has no manifest.json at its root`);
  } catch (error) {
    await rm(staging, { recursive: true, force: true });
    throw error instanceof ContentPackFetchError ? error : new ContentPackFetchError(`${repo}: cannot unpack the archive (${error.message})`);
  } finally {
    await rm(file, { force: true });
  }
  await writeFile(join(staging, '.fetched.json'), `${JSON.stringify({ repo, ref, commit }, null, 2)}\n`);
  await rm(target, { recursive: true, force: true });
  await rename(staging, target);
  log(`content pack: downloaded ${repo}@${commit.slice(0, 7)} (${ref})`);
  return FETCH_DIRECTORY;
}
