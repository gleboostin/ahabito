import { backup, DatabaseSync } from 'node:sqlite';
import { chmod, lstat, mkdir, mkdtemp, open, readdir, realpath, rename, rm } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

const BACKUP_LIMIT = 5;
const snapshotName = /^\d{8}T\d{9}Z-[0-9a-f-]{36}\.sqlite$/;

export function configuredDatabasePath(env = process.env) {
  return resolve(env.DATABASE_PATH || join(env.RAILWAY_VOLUME_MOUNT_PATH || env.DATA_DIR || '/data', 'ahabito.sqlite'));
}

const inside = (parent, path) => {
  const suffix = relative(parent, path);
  return suffix !== '' && suffix !== '..' && !suffix.startsWith('..' + sep) && !isAbsolute(suffix);
};

async function fileInfo(path) {
  try { return await lstat(path); } catch (error) { if (error.code !== 'ENOENT') throw error; return null; }
}

export async function checkDatabasePath(env = process.env, { publicDirectory } = {}) {
  const path = configuredDatabasePath(env);
  const railway = env.RAILWAY_ENVIRONMENT_ID || env.RAILWAY_PROJECT_ID || env.RAILWAY_DEPLOYMENT_ID;
  if (railway) {
    const mount = env.RAILWAY_VOLUME_MOUNT_PATH;
    if (!mount || !isAbsolute(mount) || !inside(resolve(mount), path) || env.DATABASE_PATH && !isAbsolute(env.DATABASE_PATH)) {
      throw new Error('sqlite_startup: DATABASE_PATH must be an absolute file inside the Railway volume');
    }
    const [volume, parent] = await Promise.all([realpath(mount), realpath(dirname(path))]);
    if (parent !== volume && !inside(volume, parent)) throw new Error('sqlite_startup: database directory escapes the Railway volume');
    if (env.ALLOW_SQLITE_BOOTSTRAP !== 'true' && !(await fileInfo(path))?.size) {
      throw new Error('sqlite_startup: existing SQLite database required; ALLOW_SQLITE_BOOTSTRAP=true is only for new volumes');
    }
  }
  const file = await fileInfo(path);
  if (file && !file.isFile()) throw new Error('sqlite_startup: database must be a regular file');
  if (publicDirectory) {
    const output = await realpath(publicDirectory);
    const parent = await realpath(dirname(path)).catch(error => { if (error.code !== 'ENOENT') throw error; return null; });
    const backups = parent && join(parent, 'backups');
    if (inside(resolve(publicDirectory), path) || (parent && (parent === output || inside(output, parent))) ||
      (backups && (backups === output || inside(output, backups)))) {
      throw new Error('sqlite_startup: database cannot be stored in the public site directory');
    }
  }
  return { path, existing: !!file?.size };
}

/** SQLite's online backup includes committed WAL pages and never copies a live file directly. */
export async function backupDatabase(path) {
  const sourceInfo = await fileInfo(path);
  if (!sourceInfo?.isFile() || !sourceInfo.size) throw new Error('sqlite_backup: existing database required');
  const directory = join(dirname(path), 'backups');
  await mkdir(directory, { mode: 0o700, recursive: true });
  if (!(await lstat(directory)).isDirectory()) throw new Error('sqlite_backup: backups must be a regular directory');
  await chmod(directory, 0o700);
  const tmp = await mkdtemp(join(directory, '.snapshot-'));
  const staging = join(tmp, 'snapshot.sqlite');
  const prefix = `${basename(path)}-`;
  const stamp = new Date().toISOString().replace(/[-:.]/g, '');
  const target = join(directory, `${prefix}${stamp}-${randomUUID()}.sqlite`);
  try {
    const source = new DatabaseSync(path, { readOnly: true });
    try {
      source.exec('PRAGMA busy_timeout = 5000');
      await backup(source, staging);
    } finally { source.close(); }
    await chmod(staging, 0o600);
    const check = new DatabaseSync(staging);
    try {
      // A snapshot should be restorable as one file without WAL/SHM sidecars.
      if (check.prepare('PRAGMA journal_mode=DELETE').get().journal_mode !== 'delete') {
        throw new Error('sqlite_backup: could not finalize standalone snapshot');
      }
      const rows = check.prepare('PRAGMA quick_check').all();
      if (rows.length !== 1 || rows[0].quick_check !== 'ok') throw new Error('sqlite_backup: snapshot failed quick_check');
    } finally { check.close(); }
    const descriptor = await open(staging, 'r');
    try { await descriptor.sync(); } finally { await descriptor.close(); }
    await rename(staging, target);
    const old = (await readdir(directory, { withFileTypes: true }))
      .filter(entry => entry.isFile() && entry.name.startsWith(prefix) && snapshotName.test(entry.name.slice(prefix.length)))
      .map(entry => entry.name).sort().reverse().slice(BACKUP_LIMIT);
    for (const name of old) await rm(join(directory, name), { force: true });
    return target;
  } finally { await rm(tmp, { recursive: true, force: true }); }
}
