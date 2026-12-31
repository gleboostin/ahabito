import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createD1 } from './helpers/d1.js';
import { createApiHandler } from '../server/api.js';
import { randomToken, sha256 } from '../server/crypto.js';
import { createLocalChatFiles, localChatFilesFor } from '../server/local-chat-files.js';

const now = 1_800_000_000_000, origin = 'https://learn.example.test';
const tinyPng = new Uint8Array([137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82,0,0,0,1,0,0,0,1,8,6,0,0,0,31,21,196,137,0,0,0,0,73,68,65,84,8,215,99,96,0,2,0,0,5,0,1,167,86,129,222,0,0,0,0,73,69,78,68,174,66,96,130]);
const temporary = async t => { const dir = await mkdtemp(join(tmpdir(), 'ahabito-chat-files-')); t.after(() => rm(dir, { recursive: true, force: true })); return join(dir, 'chat-files'); };

test('local chat files keep bytes privately under server keys only', async t => {
  const directory = await temporary(t), files = createLocalChatFiles(directory);
  const key = `chat/${randomToken(24)}`;
  await files.put(key, tinyPng);
  assert.equal((await stat(directory)).mode & 0o777, 0o700);
  const [name] = await readdir(directory);
  assert.equal((await stat(join(directory, name))).mode & 0o777, 0o600);
  assert.deepEqual(new Uint8Array(await new Response((await files.get(key)).body).arrayBuffer()), tinyPng);
  await assert.rejects(files.put(key, tinyPng), /EEXIST/, 'a key is written once');
  for (const bad of ['../secret', 'chat/../../etc/passwd', 'chat/short', `other/${randomToken(24)}`, `chat/${randomToken(24)}/x`, '']) {
    await assert.rejects(files.put(bad, tinyPng), /invalid_object_key/);
    await assert.rejects(files.get(bad), /invalid_object_key/);
  }
  await assert.rejects(files.put(`chat/${randomToken(24)}`, new Uint8Array(0)), /invalid_file_size/);
  await files.delete(key);
  assert.equal(await files.get(key), null);
  await files.delete(key);
});

test('local storage is for the dev server only and never replaces a bucket or runs in production', () => {
  assert.ok(localChatFilesFor({}, '/tmp/x'));
  assert.equal(localChatFilesFor({ CHAT_FILES: {} }, '/tmp/x'), null);
  assert.equal(localChatFilesFor({ NODE_ENV: 'production' }, '/tmp/x'), null);
  assert.equal(localChatFilesFor({ CHAT_FILES_LOCAL: 'false' }, '/tmp/x'), null);
  assert.equal(localChatFilesFor({ CHAT_FILES_DIR: '/tmp/custom' }, '/tmp/x').directory, '/tmp/custom');
});

test('the production server does not load local chat storage', async () => {
  for (const file of ['../server.mjs', '../server/railway-runtime.js']) {
    assert.doesNotMatch(await readFile(new URL(file, import.meta.url), 'utf8'), /local-chat-files/);
  }
  assert.match(await readFile(new URL('../scripts/start-local.mjs', import.meta.url), 'utf8'), /localChatFilesFor/);
});

test('with local storage an attachment is sent, read by the recipient and hidden from others', async t => {
  const db = createD1(); t.after(() => db.close());
  const directory = await temporary(t);
  const api = createApiHandler({ now: () => now }), env = { ACCOUNTS_DB: db, CHAT_FILES: createLocalChatFiles(directory), APP_ORIGIN: origin };
  async function account(id) {
    const token = randomToken(), csrf = randomToken();
    await db.prepare(`INSERT INTO users(id,username,display_name,role,status,created_at,last_seen_at,chat_discoverable) VALUES(?,?,?,'student','active',?,?,1)`).bind(id, id, id, now, now).run();
    await db.prepare('INSERT INTO sessions(token_hash,user_id,csrf_hash,created_at,expires_at) VALUES(?,?,?,?,?)').bind(await sha256(token), id, await sha256(csrf), now, now + 86_400_000).run();
    return { id, csrf, cookie: `__Host-ahabito_session=${token}; __Host-ahabito_csrf=${csrf}` };
  }
  const sender = await account('local_sender'), recipient = await account('local_receiver'), stranger = await account('local_stranger');
  const call = (path, as, init = {}) => api(new Request(`${origin}${path}`, { ...init, headers: { cookie: as.cookie, ...(init.method ? { origin, 'x-csrf-token': as.csrf } : {}), ...(typeof init.body === 'string' ? { 'content-type': 'application/json' } : {}) } }), env);
  const send = async (name, bytes, type) => {
    const form = new FormData(); form.set('recipientId', recipient.id); form.set('text', ''); form.set('replyToId', ''); form.set('file', new Blob([bytes], { type }), name);
    return call('/api/chat/attachments', sender, { method: 'POST', body: form });
  };
  const sent = await send('рисунок.png', tinyPng, 'image/png');
  assert.equal(sent.status, 201);
  const { message } = await sent.json();
  assert.equal((await readdir(directory)).length, 1);
  const download = await call(message.attachment.url, recipient);
  assert.equal(download.status, 200);
  assert.equal(download.headers.get('content-type'), 'image/png');
  assert.deepEqual(new Uint8Array(await download.arrayBuffer()), tinyPng);
  assert.equal((await call(message.attachment.url, stranger)).status, 404);
  // The type comes from the bytes: a script named .png is refused and never stored.
  assert.equal((await send('virus.png', new TextEncoder().encode('<script>alert(1)</script>'), 'image/png')).status, 415);
  assert.equal((await readdir(directory)).length, 1);
  assert.equal((await call(`/api/chat/messages/${message.id}`, sender, { method: 'DELETE', body: '{}' })).status, 200);
  assert.deepEqual(await readdir(directory), []);
});
