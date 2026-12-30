import { HttpError, json } from './http.js';
import { randomToken, sha256, equal, hmac, hex, sixDigitCode } from './crypto.js';
import { authLimit, identityUser, signIn, providers } from './auth.js';

function telegramProfile(value) {
  if (!value || !Number.isSafeInteger(value.id) || value.id <= 0 || value.is_bot === true || typeof value.first_name !== 'string') throw new HttpError(400, 'invalid_telegram_user');
  return { subject: String(value.id), name: [value.first_name, value.last_name].filter(s => typeof s === 'string').join(' ').trim() || 'Ученик',
    telegramUsername: typeof value.username === 'string' && /^[A-Za-z0-9_]{1,32}$/.test(value.username) ? value.username : null };
}

export async function telegramInitUser(initData, env, now) {
  if (typeof initData !== 'string' || initData.length > 16000) throw new HttpError(400, 'invalid_telegram_data');
  const params = new URLSearchParams(initData);
  const keys = [...params.keys()];
  if (new Set(keys).size !== keys.length) throw new HttpError(400, 'invalid_telegram_data');
  const given = params.get('hash');
  if (!/^[a-f0-9]{64}$/.test(given || '')) throw new HttpError(401, 'invalid_telegram_signature');
  const date = Number(params.get('auth_date')) * 1000;
  if (!Number.isSafeInteger(date) || date > now + 30000 || now - date > 300000) throw new HttpError(401, 'telegram_data_expired');
  params.delete('hash');
  const data = [...params.entries()].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([key,value]) => `${key}=${value}`).join('\n');
  const secret = await hmac('WebAppData', env.TELEGRAM_BOT_TOKEN);
  if (!equal(given, hex(await hmac(secret, data)))) throw new HttpError(401, 'invalid_telegram_signature');
  let raw; try { raw = JSON.parse(params.get('user')); } catch { throw new HttpError(400, 'invalid_telegram_user'); }
  const profile = telegramProfile(raw);
  const result = await env.ACCOUNTS_DB.prepare('INSERT OR IGNORE INTO used_auth_tokens(token_hash,expires_at) VALUES(?,?)').bind(await sha256(`telegram:${given}`), date + 300000).run();
  if (result.meta.changes !== 1) throw new HttpError(409, 'telegram_data_used');
  await env.ACCOUNTS_DB.prepare('DELETE FROM used_auth_tokens WHERE expires_at<?').bind(now).run();
  return identityUser(env, 'telegram', profile.subject, profile, now);
}

export async function telegramAuth(request, env, {url, body, now}) {
  if (!providers(env).telegram) throw new HttpError(503, 'telegram_unavailable');
  const action = url.pathname.split('/').at(-1);
  await authLimit(request, env, `telegram-${action}`, null, now, action === 'poll' ? 240 : 12);
  if (action === 'init') return signIn(await telegramInitUser(body.initData, env, now), env, now);
  if (action === 'start') {
    const id = randomToken(16), pollToken = randomToken(), start = randomToken(24), code = sixDigitCode(), expiresAt = now + 5 * 60000;
    await env.ACCOUNTS_DB.prepare('INSERT INTO telegram_challenges(id,poll_hash,start_hash,code,created_at,expires_at) VALUES(?,?,?,?,?,?)').bind(id, await sha256(pollToken), await sha256(start), code, now, expiresAt).run();
    await env.ACCOUNTS_DB.prepare('DELETE FROM telegram_challenges WHERE expires_at<?').bind(now - 86400000).run();
    const username = String(env.TELEGRAM_BOT_USERNAME).replace(/^@/, '');
    if (!/^[A-Za-z0-9_]{5,32}$/.test(username)) throw new HttpError(503, 'telegram_unavailable');
    return json({ challengeId: id, pollToken, telegramUrl: `https://t.me/${username}?start=login_${start}`, expiresAt, code });
  }
  if (action === 'poll') {
    if (!/^[A-Za-z0-9_-]{22}$/.test(body.challengeId || '') || !/^[A-Za-z0-9_-]{43}$/.test(body.pollToken || '')) throw new HttpError(400, 'invalid_challenge');
    const challenge = await env.ACCOUNTS_DB.prepare('SELECT * FROM telegram_challenges WHERE id=? AND poll_hash=?').bind(body.challengeId, await sha256(body.pollToken)).first();
    if (!challenge || challenge.expires_at <= now || challenge.status === 'used') throw new HttpError(410, 'challenge_expired');
    if (challenge.status !== 'approved') return json({ status: 'pending', expiresAt: challenge.expires_at });
    const claimed = await env.ACCOUNTS_DB.prepare("UPDATE telegram_challenges SET status='used' WHERE id=? AND status='approved' AND expires_at>? RETURNING user_id").bind(challenge.id, now).first();
    if (!claimed) throw new HttpError(410, 'challenge_expired');
    const user = await env.ACCOUNTS_DB.prepare('SELECT * FROM users WHERE id=?').bind(claimed.user_id).first();
    return signIn(user, env, now);
  }
  throw new HttpError(404, 'not_found');
}

/** Called only after Telegram's webhook secret has been verified by the webhook handler. */
export async function telegramAuthActions(update, env, {now = Date.now()} = {}) {
  const text = update.message?.text;
  const start = typeof text === 'string' && text.match(/^\/start(?:@[A-Za-z0-9_]+)?\s+login_([A-Za-z0-9_-]{32})$/);
  const callback = update.callback_query;
  const confirm = typeof callback?.data === 'string' && callback.data.match(/^auth:([A-Za-z0-9_-]{22})$/);
  if (!start && !confirm) return null;
  if (!env.ACCOUNTS_DB) return start ? [{method:'sendMessage',body:{chat_id:update.message.chat.id,text:'Вход пока недоступен. Попробуйте позже.'}}] : [{method:'answerCallbackQuery',body:{callback_query_id:callback.id,text:'Вход пока недоступен.'}}];
  if (start) {
    const message = update.message;
    if (message.chat?.type !== 'private' || message.chat.id !== message.from?.id) return [];
    const profile = telegramProfile(message.from);
    const challenge = await env.ACCOUNTS_DB.prepare("UPDATE telegram_challenges SET status='presented',telegram_id=?,telegram_json=? WHERE start_hash=? AND expires_at>? AND (status='pending' OR (status='presented' AND telegram_id=?)) RETURNING id,code").bind(profile.subject, JSON.stringify(profile), await sha256(start[1]), now, profile.subject).first();
    return [{ method: 'sendMessage', body: {chat_id: message.chat.id,
      text: challenge ? `Вход в Ahabito\n\nКод в браузере: ${challenge.code}\n\nНажимайте «Подтвердить вход» только если вы сами начали вход на сайте и этот код совпадает с кодом в вашем браузере. Если ссылку прислал другой человек, не подтверждайте её.` : 'Эта ссылка входа уже использована или устарела. Начните вход на сайте заново.',
      ...(challenge ? {reply_markup:{inline_keyboard:[[{text:'Подтвердить вход',callback_data:`auth:${challenge.id}`}]]}} : {}),
    }}];
  }
  if (callback.message?.chat?.type !== 'private' || callback.message.chat.id !== callback.from?.id) return [];
  const profile = telegramProfile(callback.from);
  const challenge = await env.ACCOUNTS_DB.prepare("SELECT * FROM telegram_challenges WHERE id=? AND telegram_id=? AND status='presented' AND expires_at>?").bind(confirm[1], profile.subject, now).first();
  if (!challenge) return [{method:'answerCallbackQuery',body:{callback_query_id:callback.id,text:'Ссылка устарела или уже использована.'}}];
  let user;
  try { user = await identityUser(env, 'telegram', profile.subject, profile, now); }
  catch (error) {
    if (error instanceof HttpError && error.code === 'account_blocked') return [{method:'answerCallbackQuery',body:{callback_query_id:callback.id,text:'Доступ к аккаунту ограничен.'}}];
    throw error;
  }
  const changed = await env.ACCOUNTS_DB.prepare("UPDATE telegram_challenges SET status='approved',user_id=? WHERE id=? AND telegram_id=? AND status='presented' AND expires_at>? RETURNING id").bind(user.id, challenge.id, profile.subject, now).first();
  return [
    {method:'answerCallbackQuery',body:{callback_query_id:callback.id,text:changed ? 'Вход подтверждён' : 'Ссылка уже использована'}},
    {method:'editMessageText',body:{chat_id:callback.message.chat.id,message_id:callback.message.message_id,text:'Вход подтверждён. Вернитесь в браузер — ваш аккаунт откроется автоматически.',reply_markup:{inline_keyboard:[]}}},
  ];
}
