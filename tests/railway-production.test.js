import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readdir, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { backupDatabase, checkDatabasePath } from '../server/sqlite-deploy.js';
import { prepareProductionData } from '../server/production-data.ts';
import { createStaticServer } from '../server.mjs';

async function scratch(t) {
  const directory = await mkdtemp(join(tmpdir(), 'ahabito-production-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

test('Railway refuses an ephemeral, missing or publicly served SQLite path', async t => {
  const dir = await scratch(t);
  const mount = join(dir, 'volume');
  const publicDirectory = join(dir, 'build');
  await mkdir(mount);
  await mkdir(publicDirectory);
  const base = { RAILWAY_ENVIRONMENT_ID: 'test' };
  await assert.rejects(checkDatabasePath({ ...base, DATABASE_PATH: join(dir, 'db.sqlite') }), /Railway volume/);
  const env = { ...base, RAILWAY_VOLUME_MOUNT_PATH: mount };
  await assert.rejects(checkDatabasePath({ ...env, DATABASE_PATH: join(dir, 'db.sqlite') }), /Railway volume/);
  await assert.rejects(checkDatabasePath(env), /existing SQLite database required/);
  const fresh = await checkDatabasePath({ ...env, ALLOW_SQLITE_BOOTSTRAP: 'true' }, { publicDirectory });
  assert.equal(fresh.path, join(mount, 'ahabito.sqlite'));
  assert.equal(fresh.existing, false);
  await symlink(dir, join(mount, 'escape'));
  await assert.rejects(checkDatabasePath({ ...env, DATABASE_PATH: join(mount, 'escape', 'db.sqlite') }), /escapes the Railway volume/);
  await assert.rejects(checkDatabasePath({ DATABASE_PATH: join(publicDirectory, 'db.sqlite') }, { publicDirectory }), /public site directory/);
});

test('online backup captures live WAL rows and keeps the newest five isolated snapshots', async t => {
  const dir = await scratch(t);
  const path = join(dir, 'live.sqlite');
  const live = new DatabaseSync(path);
  try {
    live.exec('PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0; CREATE TABLE learner(id INTEGER PRIMARY KEY, score INTEGER);');
    await mkdir(join(dir, 'backups'));
    await writeFile(join(dir, 'backups', 'operator-note.txt'), 'preserve');
    for (let score = 1; score <= 7; score++) {
      live.prepare('INSERT INTO learner(score) VALUES (?)').run(score);
      const copyPath = await backupDatabase(path);
      const copy = new DatabaseSync(copyPath, { readOnly: true });
      try {
        assert.equal(copy.prepare('SELECT max(score) AS score FROM learner').get().score, score);
        assert.equal(copy.prepare('PRAGMA quick_check').get().quick_check, 'ok');
      } finally { copy.close(); }
      assert.equal((await stat(copyPath)).mode & 0o777, 0o600);
    }
    const files = await readdir(join(dir, 'backups'));
    assert.equal(files.filter(name => name.startsWith(basename(path) + '-')).length, 5);
    assert.ok(files.includes('operator-note.txt'));
    assert.ok(files.every(name => !name.startsWith('.snapshot-')));
  } finally { live.close(); }
});

test('startup backs up before migration and loads the course directory atomically', async t => {
  const dir = await scratch(t);
  const path = join(dir, 'existing.sqlite');
  const legacy = new DatabaseSync(path);
  const migration = '0001_accounts.sql';
  try {
    legacy.exec(await readFile(new URL('../migrations/' + migration, import.meta.url), 'utf8'));
    legacy.exec('CREATE TABLE railway_schema_migrations (name TEXT PRIMARY KEY, applied_at INTEGER NOT NULL)');
    legacy.prepare('INSERT INTO railway_schema_migrations VALUES (?,1)').run(migration);
    legacy.exec("INSERT INTO users(id,display_name,status,created_at,last_seen_at) VALUES ('existing','Existing learner','active',1,1)");
    legacy.exec("INSERT INTO progress(user_id,state_json,revision,updated_at) VALUES ('existing','{}',5,1)");
  } finally { legacy.close(); }
  const env = { DATABASE_PATH: path };
  const first = await prepareProductionData(env, { log() {} });
  assert.deepEqual(first.courses.map(row => [row.courseId, row.inserted]), [['ort', 60], ['sat-math', 76]]);
  assert.equal(first.seed.inserted, 114);
  const snapshot = new DatabaseSync(first.snapshot, { readOnly: true });
  try {
    assert.equal(snapshot.prepare('SELECT count(*) AS n FROM railway_schema_migrations').get().n, 1);
    assert.equal(snapshot.prepare('SELECT revision FROM progress').get().revision, 5);
  } finally { snapshot.close(); }

  const next = await prepareProductionData(env, { log() {} });
  assert.deepEqual(next.courses.map(row => row.unchanged), [60, 76]);
  assert.equal(next.seed.inserted, 0);

  const badDirectory = join(dir, 'courses');
  await mkdir(badDirectory);
  const ort = JSON.parse(await readFile(new URL('../content/courses/ort.json', import.meta.url), 'utf8'));
  const sat = JSON.parse(await readFile(new URL('../content/courses/sat-math.json', import.meta.url), 'utf8'));
  ort.exercises[0].explanation[0] += ' Extra.';
  sat.skills[1].prerequisite_skill_codes = [];
  await writeFile(join(badDirectory, 'ort.json'), JSON.stringify(ort));
  await writeFile(join(badDirectory, 'sat-math.json'), JSON.stringify(sat));
  await assert.rejects(prepareProductionData(env, { coursesDirectory: badDirectory, log() {} }), /неизменяемы/);
  const updated = new DatabaseSync(path, { readOnly: true });
  try {
    assert.deepEqual(updated.prepare('SELECT course_id, sum(is_active) AS n FROM adaptive_questions GROUP BY course_id ORDER BY course_id')
      .all().map(row => [row.course_id, row.n]), [['algebra-basics', 114], ['ort', 60], ['sat-math', 76]]);
    assert.equal(updated.prepare("SELECT max(version) AS version FROM adaptive_questions WHERE id='ort:ratios-01'").get().version, 1);
    assert.equal(updated.prepare("SELECT revision FROM progress WHERE user_id='existing'").get().revision, 5);
    assert.deepEqual(updated.prepare('PRAGMA foreign_key_check').all(), []);
  } finally { updated.close(); }
});

test('local course audio supports browser byte ranges and the Railway readiness route', async t => {
  const dir = await scratch(t);
  await mkdir(join(dir, 'media'));
  await writeFile(join(dir, 'media', 'sample.mp3'), '0123456789');
  const server = createStaticServer({ directory: dir, env: { ACCOUNTS_DB: {} } });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const url = 'http://127.0.0.1:' + server.address().port;
  assert.equal(await (await fetch(url + '/healthz')).text(), 'ok\n');
  const response = await fetch(url + '/media/sample.mp3', { headers: { Range: 'bytes=2-5' } });
  assert.equal(response.status, 206);
  assert.equal(response.headers.get('Content-Type'), 'audio/mpeg');
  assert.equal(response.headers.get('Content-Range'), 'bytes 2-5/10');
  assert.equal(await response.text(), '2345');
  const invalid = await fetch(url + '/media/sample.mp3', { headers: { Range: 'bytes=20-' } });
  assert.equal(invalid.status, 416);
});
