import test from 'node:test';
import assert from 'node:assert/strict';
import { readJson } from '../server/http.js';
import { createApiHandler } from '../server/api.js';
import { requestPolicy, authorizeRequest } from '../server/request-policy.js';
import { assetSecurityHeaders, DOCUMENT_CSP } from '../server/security-headers.js';

const url = 'https://learn.example.test';
const streamingRequest = (body, extra = {}) => new Request(url + '/api/account/progress', {
  method: 'PUT', headers: { 'content-type': 'application/json' }, body, duplex: 'half', ...extra,
});

test('request admission checks paths, methods, access and bounded body policy independently', async () => {
  assert.equal(requestPolicy('/api/account/progress').maxBodyBytes, 1024 * 1024);
  assert.equal(requestPolicy('/api/chat/contacts').id,'chat-contacts');
  assert.equal(requestPolicy('/api/chat/messages').id,'chat-messages');
  assert.equal(requestPolicy('/api/chat/attachments').id,'chat-attachment-upload');
  assert.equal(requestPolicy('/api/chat/attachments/a_abcdefghijklmnop').id,'chat-attachment');
  assert.equal(requestPolicy('/api/chat/attachments').maxBodyBytes,8*1024*1024+65536);
  assert.equal(requestPolicy('/api/chat/blocks/student_12345678').id,'chat-block');
  assert.equal(requestPolicy('/api/rating').id,'rating');
  assert.throws(()=>authorizeRequest(requestPolicy('/api/chat/contacts'),null),{status:401});
  assert.equal(requestPolicy('/api/admin/lessons/square-roots/').maxBodyBytes, 220000);
  assert.throws(() => authorizeRequest(requestPolicy('/api/account/progress'), null), { status: 401 });
  assert.throws(() => authorizeRequest(requestPolicy('/api/admin/users'), {role:'student',status:'active'}), { status: 403 });
  assert.throws(() => requestPolicy('/api/account/progress/user-id'), { status: 404 });
  assert.throws(() => requestPolicy('/api/auth/google/start'), { status: 410 });
  const api = createApiHandler();
  const response = await api(new Request(url + '/api/account/progress', {method:'DELETE'}));
  assert.equal(response.status, 405);
  assert.equal(response.headers.get('allow'), 'GET, PUT');
  assert.match(response.headers.get('x-request-id'), /^[a-f\d-]{36}$/);
  assert.equal(response.headers.get('cache-control'), 'no-store');
});

test('unexpected errors get request IDs and fixed diagnostics without SQL, identity or secrets', async () => {
  const records = [];
  const api = createApiHandler({logger:record=>records.push(record)});
  const response = await api(new Request(url + '/api/content/guides?password=private'), {
    ACCOUNTS_DB: {prepare(){throw new Error('SQL password_hash private@example.test secret');}},
  });
  assert.equal(response.status, 500);
  assert.equal(records.length, 1);
  assert.deepEqual(records[0], {event:'api_error',requestId:response.headers.get('x-request-id'),route:'guides',code:'server_error'});
  assert.doesNotMatch(JSON.stringify(records) + await response.text(), /password_hash|private@example|secret|SQL/);
});

test('body deadline cancels a slow stream without waiting for a stalled cancellation hook', async () => {
  let canceled = false;
  const body = new ReadableStream({cancel(){canceled=true; return new Promise(()=>{});}});
  await assert.rejects(readJson(streamingRequest(body), 100, {timeoutMs:15}), {status:408,code:'request_timeout'});
  assert.equal(canceled, true);
});

test('body cancellation and streamed size limits preserve valid JSON behavior', async () => {
  const controller = new AbortController();
  const pending = readJson(streamingRequest(new ReadableStream(), {signal:controller.signal}), 100);
  controller.abort();
  await assert.rejects(pending, {status:408});
  const oversized = new ReadableStream({start(c){c.enqueue(new Uint8Array(101));},cancel(){return new Promise(()=>{});}});
  await assert.rejects(readJson(streamingRequest(oversized),100), {status:413});
  assert.deepEqual(await readJson(streamingRequest('{"grade":8}'),100), {grade:8});
  await assert.rejects(readJson(streamingRequest('[1,2]'),100), {status:400});
});

test('document policy allows Telegram SDK and styles while blocking inline executable scripts and foreign framing', () => {
  const headers = assetSecurityHeaders();
  assert.match(DOCUMENT_CSP, /script-src 'self' https:\/\/telegram\.org\/js\/telegram-web-app\.js;/);
  assert.doesNotMatch(DOCUMENT_CSP.split(';').find(value=>value.includes('script-src')), /unsafe-inline|unsafe-eval/);
  assert.match(DOCUMENT_CSP, /frame-ancestors 'self' https:\/\/web\.telegram\.org/);
  assert.match(headers, /X-Content-Type-Options: nosniff/);
  assert.doesNotMatch(headers, /X-Frame-Options/);
});
