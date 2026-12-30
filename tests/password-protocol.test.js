import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  ProtocolError, validSecret, sealRequest, openRequest, sealResponse, openResponse,
} from '../supabase/functions/_shared/password-protocol.js';
import { createKdfHandler } from '../supabase/functions/_shared/kdf-handler.js';

const SECRET = Buffer.alloc(32, 7).toString('base64url');
const OTHER_SECRET = Buffer.alloc(32, 8).toString('base64url');
const NOW = 1_800_000_000_000;
const PAYLOAD = Object.freeze({ prehash: '01'.repeat(32), salt: 'YWg1cGFzc3dvcmQtcHJvYmUx' });
const KEY = 'f70ef4422f678c45ec5eafd2b1b556b4be7d7bfc42de616fcc41f4acf3b9f93b';
const ENV = Object.freeze({ KDF_SERVICE_KEY: SECRET });
const URL = 'https://project.supabase.co/functions/v1/ahabito-kdf';

function request(envelope, options = {}) {
  return new Request(options.url || URL, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(envelope), ...options,
  });
}

function flipped(value) {
  const bytes = Buffer.from(value, 'base64url');
  bytes[0] ^= 1;
  return bytes.toString('base64url');
}

function nonCanonical(value) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  return value.slice(0, -1) + alphabet[alphabet.indexOf(value.at(-1)) + 1];
}

function code(expected) {
  return error => error instanceof ProtocolError && error.code === expected;
}

test('protocol accepts only canonical 32-byte server secrets', async () => {
  assert.equal(validSecret(SECRET), true);
  for (const invalid of [undefined, null, 123, '', SECRET + '=', SECRET.slice(1), nonCanonical(SECRET), 'f'.repeat(64)]) {
    assert.equal(validSecret(invalid), false);
    await assert.rejects(sealRequest(invalid, PAYLOAD, { now: NOW }), code('invalid_secret'));
  }
});

test('encrypted requests and responses round-trip with fresh randomness and canonical request binding', async () => {
  const first = await sealRequest(SECRET, PAYLOAD, { now: NOW });
  const second = await sealRequest(SECRET, PAYLOAD, { now: NOW });
  assert.notEqual(first.envelope.id, second.envelope.id);
  assert.notEqual(first.envelope.iv, second.envelope.iv);
  assert.notEqual(first.envelope.ct, second.envelope.ct);
  assert.deepEqual(Object.keys(first.envelope), ['v', 'id', 'ts', 'iv', 'ct']);
  assert.equal(Object.isFrozen(first.context), true);
  assert.match(first.context.requestHash, /^[A-Za-z0-9_-]{43}$/);
  const envelope = Object.fromEntries(Object.entries(first.envelope).reverse());
  const opened = await openRequest(SECRET, envelope, { now: NOW });
  assert.deepEqual(opened.payload, PAYLOAD);
  assert.deepEqual(opened.context, first.context);
  const response = await sealResponse(SECRET, { key: KEY }, opened.context);
  assert.equal(response.id, first.envelope.id);
  assert.equal(response.ts, first.envelope.ts);
  assert.notEqual(response.iv, first.envelope.iv);
  assert.deepEqual(await openResponse(SECRET, response, first.context, { now: NOW }), { key: KEY });
  assert.equal(JSON.stringify(first.envelope).includes(PAYLOAD.prehash), false);
  assert.equal(JSON.stringify(first.envelope).includes(PAYLOAD.salt), false);
  assert.equal(JSON.stringify(response).includes(KEY), false);
});

test('authentication covers ciphertext, IV, request ID and timestamp and rejects other service secrets', async () => {
  const { envelope } = await sealRequest(SECRET, PAYLOAD, { now: NOW });
  for (const mutation of [
    { ct: flipped(envelope.ct) }, { iv: flipped(envelope.iv) },
    { id: flipped(envelope.id) }, { ts: NOW + 1 },
  ]) {
    await assert.rejects(openRequest(SECRET, { ...envelope, ...mutation }, { now: NOW }), code('authentication_failed'));
  }
  await assert.rejects(openRequest(OTHER_SECRET, envelope, { now: NOW }), code('authentication_failed'));
});

test('envelopes reject expiry, excessive future skew, wrong versions and noncanonical encodings', async () => {
  const { envelope } = await sealRequest(SECRET, PAYLOAD, { now: NOW });
  assert.deepEqual((await openRequest(SECRET, envelope, { now: NOW + 30_000 })).payload, PAYLOAD);
  assert.deepEqual((await openRequest(SECRET, envelope, { now: NOW - 5_000 })).payload, PAYLOAD);
  await assert.rejects(openRequest(SECRET, envelope, { now: NOW + 30_001 }), code('expired_envelope'));
  await assert.rejects(openRequest(SECRET, envelope, { now: NOW - 5_001 }), code('future_envelope'));
  for (const invalid of [
    null, [], { ...envelope, v: 2 }, { ...envelope, extra: true },
    { ...envelope, ts: NOW + 0.5 }, { ...envelope, ts: -1 },
    { ...envelope, id: nonCanonical(envelope.id) }, { ...envelope, iv: envelope.iv + '=' },
    { ...envelope, ct: '*' }, { ...envelope, ct: 'A'.repeat(2000) },
  ]) {
    await assert.rejects(openRequest(SECRET, invalid, { now: NOW }), code('invalid_envelope'));
  }
});

test('response keys and AAD prevent reflection, different-request replay and changed request hash', async () => {
  const first = await sealRequest(SECRET, PAYLOAD, { now: NOW });
  const second = await sealRequest(SECRET, PAYLOAD, { now: NOW });
  const response = await sealResponse(SECRET, { key: KEY }, first.context);
  await assert.rejects(openRequest(SECRET, response, { now: NOW }), code('authentication_failed'));
  await assert.rejects(openResponse(SECRET, first.envelope, first.context, { now: NOW }), code('authentication_failed'));
  await assert.rejects(openResponse(SECRET, response, second.context, { now: NOW }), code('response_mismatch'));
  await assert.rejects(openResponse(SECRET, response, {
    ...first.context, requestHash: second.context.requestHash,
  }, { now: NOW }), code('authentication_failed'));
  await assert.rejects(openResponse(SECRET, response, first.context, { now: NOW + 30_001 }), code('expired_envelope'));
  await assert.rejects(sealResponse(SECRET, { key: KEY }, { ...first.context, extra: true }), code('invalid_context'));
});

test('protocol bounds plaintext byte size and rejects non-object or unserializable payloads', async () => {
  const circular = {}; circular.self = circular;
  for (const invalid of [null, [], 'password', { text: 'a'.repeat(1024) }, { text: 'я'.repeat(512) }, { value: 1n }, circular]) {
    await assert.rejects(sealRequest(SECRET, invalid, { now: NOW }), code('invalid_payload'));
  }
  await assert.rejects(sealRequest(SECRET, PAYLOAD, { now: NaN }), code('invalid_time'));
});

test('native service scrypt matches a fixed known answer and returns only an encrypted result', async () => {
  const handler = createKdfHandler({ now: () => NOW });
  const { envelope, context } = await sealRequest(SECRET, PAYLOAD, { now: NOW });
  const response = await handler(request(envelope), ENV);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(response.headers.has('access-control-allow-origin'), false);
  const serialized = await response.text();
  assert.equal(serialized.includes(KEY), false);
  assert.equal(serialized.includes(PAYLOAD.prehash), false);
  assert.deepEqual(await openResponse(SECRET, JSON.parse(serialized), context, { now: NOW }), { key: KEY });
});

test('service accepts only the two explicit runtime paths, POST and JSON before derivation', async () => {
  let calls = 0;
  const handler = createKdfHandler({ now: () => NOW, deriveImpl: async () => { calls++; return KEY; } });
  const { envelope } = await sealRequest(SECRET, PAYLOAD, { now: NOW });
  const cases = [
    [new Request(URL), 405],
    [new Request(URL, { method: 'OPTIONS' }), 405],
    [request(envelope, { url: URL + '/extra' }), 404],
    [request(envelope, { url: URL + '?other=true' }), 404],
    [request(envelope, { headers: { 'Content-Type': 'text/plain' } }), 415],
    [request(envelope, { headers: { 'Content-Type': 'application/jsonp' } }), 415],
  ];
  for (const [input, status] of cases) assert.equal((await handler(input, ENV)).status, status);
  assert.equal(calls, 0);
  const response = await handler(request(envelope, { url: 'https://project.supabase.co/ahabito-kdf' }), ENV);
  assert.equal(response.status, 200);
  assert.equal(calls, 1);
});

test('service rejects absent configuration, missing authentication, tampering and stale calls before scrypt', async () => {
  let calls = 0;
  const handler = createKdfHandler({ now: () => NOW, deriveImpl: async () => { calls++; return KEY; } });
  const { envelope } = await sealRequest(SECRET, PAYLOAD, { now: NOW });
  assert.equal((await handler(request(envelope))).status, 503);
  assert.equal((await handler(request(PAYLOAD), ENV)).status, 400);
  assert.equal((await handler(request({ ...envelope, ct: flipped(envelope.ct) }), ENV)).status, 401);
  const wrong = await sealRequest(OTHER_SECRET, PAYLOAD, { now: NOW });
  assert.equal((await handler(request(wrong.envelope), ENV)).status, 401);
  const expired = await sealRequest(SECRET, PAYLOAD, { now: NOW - 30_001 });
  assert.equal((await handler(request(expired.envelope), ENV)).status, 401);
  const future = await sealRequest(SECRET, PAYLOAD, { now: NOW + 5_001 });
  assert.equal((await handler(request(future.envelope), ENV)).status, 401);
  assert.equal(calls, 0);
});

test('service allows only exact prehash and salt fields with fixed formats', async () => {
  let calls = 0;
  const handler = createKdfHandler({ now: () => NOW, deriveImpl: async () => { calls++; return KEY; } });
  for (const payload of [
    {}, { ...PAYLOAD, N: 1024 }, { ...PAYLOAD, keylen: 16 },
    { ...PAYLOAD, prehash: 'password' }, { ...PAYLOAD, prehash: 'AF'.repeat(32) },
    { ...PAYLOAD, prehash: 123 }, { ...PAYLOAD, salt: 'short' },
    { ...PAYLOAD, salt: 'x'.repeat(23) + '=' }, { password: 'a real password', salt: PAYLOAD.salt },
  ]) {
    const { envelope } = await sealRequest(SECRET, payload, { now: NOW });
    assert.equal((await handler(request(envelope), ENV)).status, 400);
  }
  assert.equal(calls, 0);
});

test('service enforces declared and streamed 4096-byte body limits and rejects invalid JSON or UTF-8', async () => {
  let calls = 0;
  const handler = createKdfHandler({ now: () => NOW, deriveImpl: async () => { calls++; return KEY; } });
  const { envelope } = await sealRequest(SECRET, PAYLOAD, { now: NOW });
  const declared = request(envelope, { headers: { 'Content-Type': 'application/json', 'Content-Length': '4097' } });
  assert.equal((await handler(declared, ENV)).status, 413);
  let cancelled = false;
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(2048));
      controller.enqueue(new Uint8Array(2049));
    },
    cancel() { cancelled = true; },
  });
  const streamed = new Request(URL, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': '1' },
    body: stream, duplex: 'half',
  });
  assert.equal((await handler(streamed, ENV)).status, 413);
  assert.equal(cancelled, true);
  assert.equal((await handler(request(envelope, { body: '{invalid' }), ENV)).status, 400);
  assert.equal((await handler(request(envelope, { body: Uint8Array.from([0xff]) }), ENV)).status, 400);
  assert.equal(calls, 0);
});

test('isolate accepts one in-flight derivation and releases its limit after success or failure', async () => {
  let release;
  let started;
  const begin = new Promise(resolve => { started = resolve; });
  const pending = new Promise(resolve => { release = resolve; });
  const handler = createKdfHandler({ now: () => NOW, deriveImpl: async () => { started(); return pending; } });
  const { envelope } = await sealRequest(SECRET, PAYLOAD, { now: NOW });
  const first = handler(request(envelope), ENV);
  await begin;
  const otherHandler = createKdfHandler({ now: () => NOW, deriveImpl: async () => KEY });
  const busy = await otherHandler(request(envelope), ENV);
  assert.equal(busy.status, 429);
  assert.equal(busy.headers.get('retry-after'), '1');
  release(KEY);
  assert.equal((await first).status, 200);
  const failed = createKdfHandler({ now: () => NOW, deriveImpl: async () => { throw new Error('sensitive native failure'); } });
  const failure = await failed(request(envelope), ENV);
  assert.equal(failure.status, 503);
  assert.equal(await failure.text(), '{"error":"service_unavailable"}');
  assert.equal((await otherHandler(request(envelope), ENV)).status, 200);
});

test('service rejects invalid native results and documents bounded replay without claiming nonce persistence', async () => {
  const { envelope } = await sealRequest(SECRET, PAYLOAD, { now: NOW });
  const badResult = createKdfHandler({ now: () => NOW, deriveImpl: async () => 'bad native result' });
  assert.equal((await badResult(request(envelope), ENV)).status, 503);
  const good = createKdfHandler({ now: () => NOW, deriveImpl: async () => KEY });
  // Derivation is idempotent; replay during the 30-second window is accepted.
  // No persistent nonce storage is implied by the random envelope request ID.
  assert.equal((await good(request(envelope), ENV)).status, 200);
  assert.equal((await good(request(envelope), ENV)).status, 200);
  const config = await readFile(new globalThis.URL('../supabase/config.toml', import.meta.url), 'utf8');
  assert.match(config, /\[functions\.ahabito-kdf\]\s*verify_jwt\s*=\s*false/);
});
