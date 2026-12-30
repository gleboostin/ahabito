// Shared by Cloudflare and Supabase. Password-derived inputs and outputs stay
// encrypted even when a platform records HTTP request or response bodies.
const DOMAIN = 'ahabito-password-kdf-v1';
const PATH = '/functions/v1/ahabito-kdf';
const MAX_PLAINTEXT_BYTES = 1024;
const MAX_ENVELOPE_BYTES = 4096;
const LIFETIME_MS = 30_000;
const FUTURE_SKEW_MS = 5_000;
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });
let cachedSecret;
let cachedKeys;

export class ProtocolError extends Error {
  constructor(code, status = 400) {
    super(code);
    this.name = 'ProtocolError';
    this.code = code;
    this.status = status;
  }
}

function base64url(bytes) {
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

function decodeBase64url(value, minBytes, maxBytes = minBytes) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]+$/.test(value)
    || value.length > Math.ceil(maxBytes * 4 / 3) || value.length % 4 === 1) return null;
  try {
    const raw = atob(value.replaceAll('-', '+').replaceAll('_', '/') + '='.repeat((4 - value.length % 4) % 4));
    const bytes = Uint8Array.from(raw, character => character.charCodeAt(0));
    if (bytes.length < minBytes || bytes.length > maxBytes || base64url(bytes) !== value) return null;
    return bytes;
  } catch {
    return null;
  }
}

export function validSecret(value) {
  return typeof value === 'string' && value.length === 43 && decodeBase64url(value, 32) !== null;
}

function plainObject(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function exactFields(value, fields) {
  return plainObject(value) && Object.keys(value).length === fields.length
    && fields.every(field => Object.hasOwn(value, field));
}

function validTime(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

function checkTime(ts, now) {
  if (!validTime(now)) throw new ProtocolError('invalid_time');
  if (now - ts > LIFETIME_MS) throw new ProtocolError('expired_envelope', 401);
  if (ts - now > FUTURE_SKEW_MS) throw new ProtocolError('future_envelope', 401);
}

function canonicalEnvelope(envelope) {
  return JSON.stringify({ v: envelope.v, id: envelope.id, ts: envelope.ts, iv: envelope.iv, ct: envelope.ct });
}

function checkedEnvelope(envelope, now) {
  if (!exactFields(envelope, ['v', 'id', 'ts', 'iv', 'ct']) || envelope.v !== 1
    || !decodeBase64url(envelope.id, 16) || !validTime(envelope.ts)
    || !decodeBase64url(envelope.iv, 12) || !decodeBase64url(envelope.ct, 16, MAX_PLAINTEXT_BYTES + 16)) {
    throw new ProtocolError('invalid_envelope');
  }
  if (encoder.encode(canonicalEnvelope(envelope)).length > MAX_ENVELOPE_BYTES) {
    throw new ProtocolError('invalid_envelope');
  }
  checkTime(envelope.ts, now);
  return envelope;
}

function checkedContext(context) {
  if (!exactFields(context, ['id', 'ts', 'requestHash']) || !decodeBase64url(context.id, 16)
    || !validTime(context.ts) || !decodeBase64url(context.requestHash, 32)) {
    throw new ProtocolError('invalid_context');
  }
  return context;
}

async function requestContext(envelope) {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(canonicalEnvelope(envelope)));
  return Object.freeze({ id: envelope.id, ts: envelope.ts, requestHash: base64url(new Uint8Array(digest)) });
}

async function keys(secret) {
  if (!validSecret(secret)) throw new ProtocolError('invalid_secret', 503);
  // Cache only the current pair, rather than retaining every rotated secret.
  if (cachedSecret !== secret || !cachedKeys) {
    cachedSecret = secret;
    cachedKeys = (async () => {
      const material = await crypto.subtle.importKey('raw', decodeBase64url(secret, 32), 'HKDF', false, ['deriveKey']);
      const derive = direction => crypto.subtle.deriveKey({
        name: 'HKDF', hash: 'SHA-256', salt: encoder.encode(DOMAIN),
        info: encoder.encode(`${DOMAIN}:${direction}`),
      }, material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
      const [request, response] = await Promise.all([derive('request'), derive('response')]);
      return { request, response };
    })();
  }
  return cachedKeys;
}

function additionalData(direction, envelope, context) {
  const fields = [DOMAIN, 1, direction, 'POST', PATH, envelope.id, envelope.ts];
  if (direction === 'response') fields.push(context.requestHash);
  return encoder.encode(JSON.stringify(fields));
}

function payloadBytes(payload) {
  if (!plainObject(payload)) throw new ProtocolError('invalid_payload');
  let bytes;
  try { bytes = encoder.encode(JSON.stringify(payload)); } catch { throw new ProtocolError('invalid_payload'); }
  if (bytes.length > MAX_PLAINTEXT_BYTES) throw new ProtocolError('invalid_payload');
  return bytes;
}

async function encrypt(secret, direction, payload, id, ts, context) {
  const plaintext = payloadBytes(payload);
  const key = (await keys(secret))[direction];
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const envelope = { v: 1, id, ts, iv: base64url(iv), ct: '' };
  const ciphertext = await crypto.subtle.encrypt({
    name: 'AES-GCM', iv, additionalData: additionalData(direction, envelope, context), tagLength: 128,
  }, key, plaintext);
  envelope.ct = base64url(new Uint8Array(ciphertext));
  return envelope;
}

async function decrypt(secret, direction, envelope, context) {
  const key = (await keys(secret))[direction];
  let plaintext;
  try {
    plaintext = await crypto.subtle.decrypt({
      name: 'AES-GCM', iv: decodeBase64url(envelope.iv, 12),
      additionalData: additionalData(direction, envelope, context), tagLength: 128,
    }, key, decodeBase64url(envelope.ct, 16, MAX_PLAINTEXT_BYTES + 16));
  } catch {
    throw new ProtocolError('authentication_failed', 401);
  }
  let payload;
  try { payload = JSON.parse(decoder.decode(plaintext)); } catch { throw new ProtocolError('invalid_payload'); }
  if (!plainObject(payload)) throw new ProtocolError('invalid_payload');
  return payload;
}

export async function sealRequest(secret, payload, { now = Date.now() } = {}) {
  if (!validTime(now)) throw new ProtocolError('invalid_time');
  const id = base64url(crypto.getRandomValues(new Uint8Array(16)));
  const envelope = await encrypt(secret, 'request', payload, id, now);
  return { envelope, context: await requestContext(envelope) };
}

export async function openRequest(secret, envelope, { now = Date.now() } = {}) {
  checkedEnvelope(envelope, now);
  const payload = await decrypt(secret, 'request', envelope);
  return { payload, context: await requestContext(envelope) };
}

export async function sealResponse(secret, payload, context) {
  checkedContext(context);
  return encrypt(secret, 'response', payload, context.id, context.ts, context);
}

export async function openResponse(secret, envelope, context, { now = Date.now() } = {}) {
  checkedContext(context);
  checkedEnvelope(envelope, now);
  if (envelope.id !== context.id || envelope.ts !== context.ts) throw new ProtocolError('response_mismatch', 401);
  return decrypt(secret, 'response', envelope, context);
}
