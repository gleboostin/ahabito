import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { passwordHash, verifyPassword } from '../server/password-service.js';
import { checkMutation } from '../server/auth.js';
import { deriveLocalPasswordKey, loadPasswordPepper } from '../server/railway-runtime.js';

test('Railway derives passwords in-process with the standard hash format', async () => {
  const env = { PASSWORD_PEPPER: 'A'.repeat(43), PASSWORD_KDF: deriveLocalPasswordKey };
  const noFetch = () => { throw new Error('remote KDF must not be called'); };
  const hash = await passwordHash('password12345', env, noFetch);
  assert.match(hash, /^scrypt-hmac-sha256-v1\$32768\$8\$3\$[A-Za-z0-9_-]{24}\$[a-f0-9]{64}$/);
  assert.equal(await verifyPassword('password12345', hash, env, noFetch), true);
  assert.equal(await verifyPassword('wrong-password', hash, env, noFetch), false);
});

test('Railway keeps one generated pepper on the data volume', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'ahabito-pepper-'));
  const first = await loadPasswordPepper({}, directory);
  assert.match(first, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(await loadPasswordPepper({}, directory), first);
  assert.equal((await readFile(join(directory, 'password-pepper'), 'utf8')).trim(), first);
  assert.equal(await loadPasswordPepper({ PASSWORD_PEPPER: 'B'.repeat(43) }, directory), 'B'.repeat(43));
});

test('trusted request origin admits a custom domain but still rejects foreign origins', async () => {
  const token = 'c'.repeat(43);
  const request = origin => new Request('https://custom.example/api/auth/logout', { method: 'POST', headers: {
    origin, 'x-csrf-token': token, cookie: `__Host-ahabito_csrf=${token}`,
  } });
  const env = { APP_ORIGIN: 'https://app.up.railway.app', TRUST_REQUEST_ORIGIN: 'true' };
  await checkMutation(request('https://custom.example'), env, null);
  await checkMutation(request('https://app.up.railway.app'), env, null);
  await assert.rejects(checkMutation(request('https://evil.example'), env, null), { message: 'origin_rejected' });
  await assert.rejects(checkMutation(request('https://custom.example'), { APP_ORIGIN: env.APP_ORIGIN }, null), { message: 'origin_rejected' });
});
