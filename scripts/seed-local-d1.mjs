#!/usr/bin/env node
// Seeds the LOCAL D1 database (.wrangler/state) with demo accounts and chat
// history so signed-in screens can be reviewed with `npm run dev:pages`.
// It never targets preview or production: `--local` is hard-coded, and the
// session it prints only works against a local origin.
//
//   npm run db:migrate:local && npm run db:seed:local
//
// Then open http://localhost:4180 and run the printed line in DevTools.
import { createHash, randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const now = Date.now();
const day = 24 * 60 * 60 * 1000;
const token = () => randomBytes(32).toString('base64url');
const sha256 = value => createHash('sha256').update(value).digest('hex');
const q = value => `'${String(value).replace(/'/g, "''")}'`;

const users = [
  { id: 'demo-alia', name: 'Алия', username: 'alia', role: 'student', seen: now },
  { id: 'demo-timur', name: 'Тимур', username: 'timur', role: 'student', seen: now - 3 * 60 * 1000 },
  { id: 'demo-sofia', name: 'София', username: 'sofia', role: 'student', seen: now - 2 * 60 * 60 * 1000 },
  { id: 'demo-daniyar', name: 'Данияр', username: 'daniyar', role: 'student', seen: now - 3 * day },
  // Chat and rating are student features; the administrator panel needs its own account.
  { id: 'demo-admin', name: 'Учитель', username: 'teacher', role: 'admin', seen: now },
];
const messages = [
  ['demo-timur', 'demo-alia', 'Привет! Ты уже прошла рациональные дроби?', 50],
  ['demo-alia', 'demo-timur', 'Да, сегодня утром. Где-то застрял?', 46],
  ['demo-timur', 'demo-alia', 'В задаче, где знаменатель обращается в ноль. Не понимаю, при каких x дробь не имеет смысла.', 44],
  ['demo-alia', 'demo-timur', 'Приравняй знаменатель к нулю и реши уравнение — эти x и нужно исключить.', 40],
  ['demo-sofia', 'demo-alia', 'Скинешь потом конспект по многоугольникам?', 180],
  ['demo-alia', 'demo-sofia', 'Конечно, после урока.', 170],
];

const sessions = { alia: [token(), token()], teacher: [token(), token()] };
const sql = [
  'PRAGMA foreign_keys = ON;',
  `DELETE FROM users WHERE id LIKE 'demo-%';`,
  ...users.map(user => `INSERT INTO users (id, display_name, role, status, created_at, last_seen_at, username, chat_discoverable) VALUES (${q(user.id)}, ${q(user.name)}, ${q(user.role)}, 'active', ${now - 30 * day}, ${user.seen}, ${q(user.username)}, 1);`),
  ...messages.map(([from, to, body, minutesAgo]) => {
    const at = now - minutesAgo * 60 * 1000;
    return `INSERT INTO chat_messages (sender_id, recipient_id, body, created_at, delivered_at, read_at) VALUES (${q(from)}, ${q(to)}, ${q(body)}, ${at}, ${at + 1000}, ${to === 'demo-alia' && minutesAgo < 45 ? 'NULL' : at + 60_000});`;
  }),
  ...Object.entries(sessions).map(([name, [session, csrf]]) => `INSERT INTO sessions (token_hash, user_id, csrf_hash, created_at, expires_at) VALUES (${q(sha256(session))}, ${q(name === 'alia' ? 'demo-alia' : 'demo-admin')}, ${q(sha256(csrf))}, ${now}, ${now + 7 * day});`),
];

const directory = mkdtempSync(join(tmpdir(), 'ahabito-seed-'));
const file = join(directory, 'seed.sql');
try {
  writeFileSync(file, sql.join('\n') + '\n');
  execFileSync('npx', ['--yes', 'wrangler@4.153.0', 'd1', 'execute', 'ACCOUNTS_DB', '--local', `--file=${file}`], { stdio: 'inherit' });
} finally {
  rmSync(directory, { recursive: true, force: true });
}

console.log(`\nSeeded ${users.length} local demo accounts.`);
console.log('Open http://localhost:4180 and run one line in DevTools (local only, expires in 7 days):\n');
for (const [name, [session]] of Object.entries(sessions)) {
  console.log(`${name === 'alia' ? 'Student alia  ' : 'Admin teacher '}: document.cookie = "__Host-ahabito_session=${session}; Path=/; Secure; SameSite=Lax"; location.reload();`);
}
console.log('');
