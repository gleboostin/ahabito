// Creates or repairs the operator account from ADMIN_USERNAME / ADMIN_PASSWORD.
// The password never lives in the repository: it is read from the host's
// environment at start-up and stored only as a salted hash.
import { normalizeUsername, formatUsername } from '../dist/username.js';
import { randomToken, passwordHash, verifyPassword } from './crypto.js';

export async function ensureAdminAccount(env, { now = Date.now(), log = message => console.log(message) } = {}) {
  const rawName = env.ADMIN_USERNAME, password = env.ADMIN_PASSWORD;
  if (!rawName || !password) return { status: 'skipped' };
  const username = normalizeUsername(rawName);
  if (!username) { log('admin_bootstrap: invalid ADMIN_USERNAME'); return { status: 'invalid' }; }
  if (typeof password !== 'string' || password.length < 12 || password.length > 128) {
    log('admin_bootstrap: ADMIN_PASSWORD must be 12–128 characters'); return { status: 'invalid' };
  }
  const db = env.ACCOUNTS_DB;
  const existing = await db.prepare('SELECT id,role,status,password_hash FROM users WHERE username=?').bind(username).first();
  if (existing) {
    const passwordMatches = existing.password_hash ? await verifyPassword(password, existing.password_hash, env) : false;
    if (passwordMatches && existing.role === 'admin' && existing.status === 'active') return { status: 'unchanged', id: existing.id };
    const hash = passwordMatches ? existing.password_hash : await passwordHash(password, env);
    await db.batch([
      db.prepare("UPDATE users SET role='admin',status='active',password_hash=? WHERE id=?").bind(hash, existing.id),
      // A changed password ends the old sessions of this account.
      ...(passwordMatches ? [] : [db.prepare('DELETE FROM sessions WHERE user_id=?').bind(existing.id)]),
    ]);
    log(`admin_bootstrap: account "${username}" updated`);
    return { status: 'updated', id: existing.id };
  }
  const id = randomToken(18), hash = await passwordHash(password, env);
  await db.prepare("INSERT INTO users(id,display_name,username,password_hash,status,role,created_at,last_seen_at) VALUES(?,?,?,?,'active','admin',?,?)")
    .bind(id, formatUsername(rawName) || username, username, hash, now, now).run();
  log(`admin_bootstrap: account "${username}" created`);
  return { status: 'created', id };
}
