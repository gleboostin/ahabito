import { actionsForUpdate } from './replies.js';

const MAX_BODY_BYTES = 64 * 1024;
const MAX_RECENT_UPDATES = 2048;
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const API_TIMEOUT_MS = 8000;

function response(status, message, headers = {}) {
  return new Response(message, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', ...headers } });
}

function matchesSecret(actual, expected) {
  // Compare the full allowed header length without returning at the first mismatch.
  let different = actual.length ^ expected.length;
  for (let i = 0; i < 256; i++) different |= (actual.charCodeAt(i) || 0) ^ (expected.charCodeAt(i) || 0);
  return different === 0;
}

async function readUpdate(request) {
  const declaredLength = Number(request.headers.get('content-length'));
  if (Number.isFinite(declaredLength) && declaredLength > MAX_BODY_BYTES) throw new RangeError();
  if (!request.body) throw new SyntaxError();
  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BODY_BYTES) {
        await reader.cancel();
        throw new RangeError();
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return JSON.parse(new TextDecoder().decode(bytes));
}

async function sendAction(action, token, fetchImpl) {
  const abort = new AbortController();
  const timeout = setTimeout(() => abort.abort(), API_TIMEOUT_MS);
  try {
    const result = await fetchImpl(`https://api.telegram.org/bot${token}/${action.method}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(action.body), signal: abort.signal,
    });
    const payload = await result.json();
    if (result.ok && payload?.ok === true) return;
    const code = Number(payload?.error_code) || result.status;
    // Blocked chats, stale callback queries and repeated edits cannot be fixed by retrying.
    // Do not include Telegram's descriptions (which can contain message data) in errors/logs.
    if (code === 400 || code === 403) return;
    throw new Error('telegram_request_failed');
  } finally {
    clearTimeout(timeout);
  }
}

export function createWebhookHandler({ fetchImpl = globalThis.fetch, now = Date.now, onUpdate = null } = {}) {
  // Best-effort deduplication only within a warm isolate. Completed entries keep
  // no response payload. Failed/in-flight actions are retained for safe retries.
  // A restart or a delivery to another isolate can still repeat a response; this is
  // not durable exactly-once delivery. Successful actions are retained across local retries.
  const recent = new Map();

  return async function handleWebhook(request, env = {}) {
    if (request.method !== 'POST') return response(405, 'Method not allowed', { Allow: 'POST' });
    const token = env.TELEGRAM_BOT_TOKEN;
    const secret = env.TELEGRAM_WEBHOOK_SECRET;
    if (typeof token !== 'string' || !token || typeof secret !== 'string' ||
        !/^[A-Za-z0-9_-]{1,256}$/.test(secret)) return response(503, 'Bot unavailable');
    if (!matchesSecret(request.headers.get('X-Telegram-Bot-Api-Secret-Token') || '', secret)) return response(403, 'Forbidden');
    if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type') || '')) return response(415, 'Expected JSON');

    let update;
    try { update = await readUpdate(request); }
    catch (error) { return response(error instanceof RangeError ? 413 : 400, 'Invalid update'); }
    if (!update || Array.isArray(update) || !Number.isSafeInteger(update.update_id) || update.update_id < 0) return response(400, 'Invalid update');

    const timestamp = now();
    for (const [id, item] of recent) if (!item.pending && timestamp - item.time >= CACHE_TTL_MS) recent.delete(id);
    let entry = recent.get(update.update_id);
    if (!entry) {
      // Bounded cache, including failed entries. Do not evict an in-flight request.
      if (recent.size >= MAX_RECENT_UPDATES) {
        const oldest = [...recent].find(([, item]) => !item.pending);
        if (oldest) recent.delete(oldest[0]);
        else return response(503, 'Try again later');
      }
      entry = { time: timestamp, completed: false, nextAction: 0, pending: null, actions: null };
      recent.set(update.update_id, entry);
    }
    if (entry.completed) return response(200, 'OK');
    if (!entry.pending) {
      entry.pending = (async () => {
        try {
          const appUrl = env.APP_ORIGIN ? `${new URL(env.APP_ORIGIN).origin}/` : undefined;
          entry.actions ??= (onUpdate ? await onUpdate(update, env, { now: timestamp }) : null) ?? actionsForUpdate(update, appUrl);
          const actions = entry.actions;
          while (entry.nextAction < actions.length) {
            await sendAction(actions[entry.nextAction], token, fetchImpl);
            entry.nextAction++;
          }
          entry.completed = true;
          entry.actions = null;
          return true;
        } catch {
          // Never log the fetch error: its URL includes the bot token.
          return false;
        }
      })();
    }
    const pending = entry.pending;
    const completed = await pending;
    if (entry.pending === pending) entry.pending = null;
    return completed ? response(200, 'OK') : response(502, 'Bot temporarily unavailable');
  };
}
