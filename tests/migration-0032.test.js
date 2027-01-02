import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';
import { createD1 } from './helpers/d1.js';

test('migration 0032 preserves accounts and visibility on a copy of an old database', async t => {
  const db = createD1({ throughMigration: 31 });
  t.after(() => db.close());
  db.sqlite.exec('PRAGMA foreign_keys=ON');
  const insert = db.sqlite.prepare(`INSERT INTO users(id,username,display_name,role,status,created_at,last_seen_at,chat_discoverable,registration_type)
    VALUES(?,?,?,'student','active',1,2,?,?)`);
  insert.run('student_open','student_open','Open',1,'student');
  insert.run('student_hidden','student_hidden','Hidden',0,'student');
  insert.run('teacher_old','teacher_old','Teacher',0,'teacher');
  db.sqlite.prepare('INSERT INTO classroom_teachers(user_id,granted_at) VALUES(?,?)').run('teacher_old',3);
  db.sqlite.prepare('INSERT INTO progress(user_id,state_json,revision,updated_at) VALUES(?,?,?,?)').run('student_open','{}',7,5);
  const directory = await mkdtemp(join(tmpdir(), 'ahabito-migration-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const copyPath = join(directory, 'copy.sqlite');
  await backup(db.sqlite, copyPath);
  const copy = new DatabaseSync(copyPath);
  t.after(() => copy.close());
  copy.exec('PRAGMA foreign_keys=ON');
  copy.exec(readFileSync(new URL('../migrations/0032_trust_safety.sql', import.meta.url), 'utf8'));
  const rows = copy.prepare('SELECT id,chat_privacy,chat_discoverable,registration_type FROM users ORDER BY id').all();
  assert.deepEqual(rows.map(row => [row.id,row.chat_privacy,row.chat_discoverable,row.registration_type]), [
    ['student_hidden','classmates',0,'student'], ['student_open','everyone',1,'student'], ['teacher_old','classmates',0,'teacher']
  ]);
  assert.equal(copy.prepare('SELECT revision FROM progress WHERE user_id=?').get('student_open').revision,7);
  assert.equal(copy.prepare('SELECT count(*) AS n FROM classroom_teachers').get().n,1);
  assert.deepEqual(copy.prepare('PRAGMA foreign_key_check').all(),[]);
  assert.equal(db.sqlite.prepare("SELECT count(*) AS n FROM pragma_table_info('users') WHERE name='chat_privacy'").get().n,0);
});
