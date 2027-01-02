import { SECURITY_HEADERS } from './security-headers.js';

export class HttpError extends Error {
  constructor(status, code, message = code) { super(message); this.status = status; this.code = code; }
}

export function json(value, status = 200, headers = {}) {
  return new Response(JSON.stringify(value), { status, headers: {
    'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store',
    ...SECURITY_HEADERS, 'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
    'Cross-Origin-Resource-Policy': 'same-origin', ...headers,
  } });
}

export async function readBytes(request, max = 1024 * 1024, { timeoutMs = 15000 } = {}) {
  if (Number(request.headers.get('content-length')) > max) throw new HttpError(413, 'payload_too_large');
  if (!request.body) throw new HttpError(400, 'invalid_body');
  const reader = request.body.getReader();
  const chunks = []; let size = 0, finished = false, timer;
  let rejectDeadline;
  const deadline = new Promise((_, reject) => { rejectDeadline = reject; });
  const abort = () => rejectDeadline(new HttpError(408, 'request_timeout', 'Запрос прерван. Попробуйте ещё раз.'));
  timer = setTimeout(abort, timeoutMs);
  request.signal.addEventListener('abort', abort, { once: true });
  if (request.signal.aborted) abort();
  try {
    while (true) {
      const {done, value} = await Promise.race([reader.read(), deadline]);
      if (done) { finished = true; break; }
      size += value.byteLength;
      if (size > max) throw new HttpError(413, 'payload_too_large');
      chunks.push(value);
    }
  } finally {
    clearTimeout(timer);
    request.signal.removeEventListener('abort', abort);
    // Cancellation must not await an untrusted stream's cancel implementation.
    if (!finished) void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size); let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return bytes;
}

export async function readJson(request, max = 1024 * 1024, { timeoutMs = 15000 } = {}) {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type') || '')) throw new HttpError(415, 'json_required');
  const bytes = await readBytes(request, max, { timeoutMs });
  let body;
  try { body = JSON.parse(new TextDecoder().decode(bytes)); } catch { throw new HttpError(400, 'invalid_json'); }
  if (!body || Array.isArray(body) || typeof body !== 'object') throw new HttpError(400, 'invalid_json');
  return body;
}

export function cookie(request, name) {
  const value = (request.headers.get('cookie') || '').split(';').map(s => s.trim()).find(s => s.startsWith(`${name}=`));
  return value ? value.slice(name.length + 1) : '';
}

export function setCookie(name, value, maxAge, sameSite = 'Lax', { secure = true } = {}) {
  return `${name}=${value}; Path=/; HttpOnly;${secure ? ' Secure;' : ''} SameSite=${sameSite}; Max-Age=${maxAge}`;
}

export function appendCookies(response, values) {
  for (const value of values) response.headers.append('Set-Cookie', value);
  return response;
}
