import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createStaticServer } from '../server.mjs';

test('forwarded client addresses are ignored unless the socket peer is trusted', async t => {
  const env = {};
  const server = createStaticServer({ env, api: request => Response.json({ ip: request.headers.get('cf-connecting-ip') }) });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); server.close(); });
  const url = `http://127.0.0.1:${server.address().port}/api/example`;
  const headers = { 'x-real-ip': '198.51.100.9', 'x-forwarded-for': '198.51.100.10', 'cf-connecting-ip': '198.51.100.11' };
  const untrusted = await (await fetch(url, { headers })).json();
  assert.ok(['127.0.0.1','::ffff:127.0.0.1'].includes(untrusted.ip));
  env.TRUSTED_PROXY_IPS = untrusted.ip;
  assert.equal((await (await fetch(url, { headers })).json()).ip, '198.51.100.9');
  const malformed = await (await fetch(url, { headers: { 'x-real-ip': '198.51.100.1, 198.51.100.2' } })).json();
  assert.equal(malformed.ip, untrusted.ip);
});
