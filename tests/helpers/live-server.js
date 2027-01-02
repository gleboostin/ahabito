// A real Ahabito HTTP server on a random local port with a temporary SQLite
// database, for integration tests that go through the whole request path.
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { createStaticServer } from '../../server.mjs';
import { createRailwayEnvironment, migrateRailwayDatabase } from '../../server/railway-runtime.js';
import { handleApi } from '../../server/api.js';
import { ensureAdminAccount } from '../../server/admin-bootstrap.js';

export const TEST_PASSWORD = 'integration-pass-2026';
export const ADMIN = { username: 'test_admin', password: 'integration-admin-2026' };

export async function startLiveServer() {
  const directory = await mkdtemp(join(tmpdir(), 'ahabito-live-'));
  const site = join(directory, 'site'), data = join(directory, 'data');
  await mkdir(site, { recursive: true });
  const env = await createRailwayEnvironment({ DATABASE_PATH: join(data, 'ahabito.sqlite'), TRUSTED_PROXY_IPS: '127.0.0.1,::ffff:127.0.0.1',
    ADMIN_USERNAME: ADMIN.username, ADMIN_PASSWORD: ADMIN.password }, { publicDirectory: site });
  await migrateRailwayDatabase(env.ACCOUNTS_DB);
  await ensureAdminAccount(env, { log: () => {} });
  const server = createStaticServer({ directory: site, production: false, env, api: handleApi });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  env.APP_ORIGIN = origin;

  /** One browser: its own cookie jar, CSRF token and client address. */
  function browser({ ip = '198.51.100.10' } = {}) {
    const jar = new Map();
    let csrf = '';
    const accept = response => {
      for (const header of response.headers.getSetCookie()) {
        const [pair] = header.split(';'), at = pair.indexOf('=');
        const name = pair.slice(0, at), value = pair.slice(at + 1);
        if (/Max-Age=0/.test(header)) jar.delete(name); else jar.set(name, value);
      }
    };
    async function call(path, { method = 'GET', body, headers = {} } = {}) {
      const mutation = !['GET', 'HEAD'].includes(method);
      const response = await fetch(`${origin}${path}`, { method, redirect: 'manual', headers: {
        'x-real-ip': ip, cookie: [...jar].map(([key, value]) => `${key}=${value}`).join('; '),
        ...(mutation ? { 'content-type': 'application/json', origin, 'x-csrf-token': csrf } : {}), ...headers,
      }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
      accept(response);
      const data = response.headers.get('content-type')?.includes('application/json') ? await response.json() : null;
      if (typeof data?.csrfToken === 'string') csrf = data.csrfToken;
      return { status: response.status, data, headers: response.headers };
    }
    const session = () => call('/api/auth/session');
    const post = (path, body = {}, headers = {}) => call(path, { method: 'POST', body, headers });
    return { jar, call, session, post, get csrf() { return csrf; }, set csrf(value) { csrf = value; } };
  }

  async function close() {
    server.closeAllConnections?.();
    await new Promise(resolve => server.close(resolve));
    env.ACCOUNTS_DB.close();
    await rm(directory, { recursive: true, force: true });
  }
  return { origin, env, browser, close };
}

/** A complete student registration body. */
export const studentBody = (username, extra = {}) => ({ username, password: TEST_PASSWORD, accountType: 'student',
  grade: 8, birthDate: '2012-05-14', goal: 'understand', source: 'friends', ...extra });
