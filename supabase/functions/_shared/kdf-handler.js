import { scrypt } from 'node:crypto';
import { ProtocolError, openRequest, sealResponse, validSecret } from './password-protocol.js';

const BODY_LIMIT = 4096;
const PATHS = new Set(['/functions/v1/ahabito-kdf', '/ahabito-kdf']);
const PARAMETERS = Object.freeze({ N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 });
const HEX_KEY = /^[a-f0-9]{64}$/;
// Shared across handlers in this isolate. Never allocate several scrypt buffers
// concurrently when the platform sends overlapping requests to one worker.
let deriving = false;

function json(value, status = 200, headers = {}) {
  return new Response(JSON.stringify(value), { status, headers: {
    'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff', ...headers,
  } });
}

async function readEnvelope(request) {
  const declared = request.headers.get('content-length');
  if (declared !== null && (!/^\d+$/.test(declared) || Number(declared) > BODY_LIMIT)) {
    throw new ProtocolError('payload_too_large', 413);
  }
  if (!request.body) throw new ProtocolError('invalid_json');
  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > BODY_LIMIT) {
        await reader.cancel();
        throw new ProtocolError('payload_too_large', 413);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  try { return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); }
  catch { throw new ProtocolError('invalid_json'); }
}

function validPayload(payload) {
  return payload && Object.keys(payload).length === 2 && Object.hasOwn(payload, 'prehash')
    && Object.hasOwn(payload, 'salt') && typeof payload.prehash === 'string' && HEX_KEY.test(payload.prehash)
    && typeof payload.salt === 'string' && /^[A-Za-z0-9_-]{24}$/.test(payload.salt);
}

function derive(prehash, salt) {
  return new Promise((resolve, reject) => {
    scrypt(prehash, salt, 32, PARAMETERS, (error, key) => {
      if (error) reject(error);
      else resolve(key.toString('hex'));
    });
  });
}

export function createKdfHandler({ now = Date.now, deriveImpl = derive } = {}) {
  return async function handleKdf(request, env = {}) {
    try {
      const url = new URL(request.url);
      if (!PATHS.has(url.pathname) || url.search) return json({ error: 'not_found' }, 404);
      if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405, { Allow: 'POST' });
      if (!/^application\/json(?:\s*;.*)?$/i.test(request.headers.get('content-type') || '')) {
        return json({ error: 'json_required' }, 415);
      }
      if (!validSecret(env.KDF_SERVICE_KEY)) return json({ error: 'service_unavailable' }, 503);
      const envelope = await readEnvelope(request);
      const { payload, context } = await openRequest(env.KDF_SERVICE_KEY, envelope, { now: now() });
      if (!validPayload(payload)) return json({ error: 'invalid_payload' }, 400);
      if (deriving) return json({ error: 'busy' }, 429, { 'Retry-After': '1' });
      deriving = true;
      let key;
      try { key = await deriveImpl(payload.prehash, payload.salt); }
      finally { deriving = false; }
      if (typeof key !== 'string' || !HEX_KEY.test(key)) return json({ error: 'service_unavailable' }, 503);
      return json(await sealResponse(env.KDF_SERVICE_KEY, { key }, context));
    } catch (error) {
      // Never serialize exceptions, passwords, prehashes, keys, bodies or auth
      // headers. Platform invocation logs contain only encrypted envelopes.
      if (error instanceof ProtocolError) return json({ error: error.code }, error.status);
      return json({ error: 'service_unavailable' }, 503);
    }
  };
}
