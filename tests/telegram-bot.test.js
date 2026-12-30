import test from 'node:test';
import assert from 'node:assert/strict';
import { APP_URL, BOT_COMMANDS, actionsForUpdate, buildReply } from '../bot/src/replies.js';
import { createWebhookHandler } from '../bot/src/webhook.js';
import { onRequest } from '../functions/api/telegram.js';

// Deliberately invalid placeholder; every API call below uses an in-memory fake.
const env = { TELEGRAM_BOT_TOKEN: 'test-placeholder-not-a-token', TELEGRAM_WEBHOOK_SECRET: 'unit_test_secret' };
const message = (text = '/start', update_id = 1) => ({ update_id, message: { message_id: 10, chat: { id: 1234, type: 'private' }, from: { id: 1234 }, text } });
const request = (value, { secret = env.TELEGRAM_WEBHOOK_SECRET, method = 'POST', type = 'application/json', headers = {} } = {}) => new Request('https://example.test/api/telegram', {
  method, headers: { 'Content-Type': type, 'X-Telegram-Bot-Api-Secret-Token': secret, ...headers },
  ...(method === 'POST' ? { body: typeof value === 'string' ? value : JSON.stringify(value) } : {}),
});
const success = () => Response.json({ ok: true, result: { message_id: 11 } });
const callback = (data = 'how', update_id = 20) => ({ update_id, callback_query: {
  id: 'callback-1', data, from: { id: 1234 }, message: { message_id: 10, chat: { id: 1234, type: 'private' } },
} });

test('all bot commands open the intended Mini App route; welcome includes four sections', () => {
  assert.deepEqual(BOT_COMMANDS.map(item => item.command), ['start', 'learn', 'lessons', 'review', 'progress', 'help']);
  for (const [command, route] of [['start', 'today'], ['learn', 'today'], ['lessons', 'classes'], ['review', 'review'], ['progress', 'progress'], ['help', 'today']]) {
    const [action] = actionsForUpdate(message(`/${command}@AhabitoBot`));
    assert.equal(action.method, 'sendMessage');
    assert.equal(action.body.chat_id, 1234);
    assert.equal(action.body.reply_markup.inline_keyboard[0][0].web_app.url, `${APP_URL}#${route}`);
    assert.ok(action.body.text.length > 20);
  }
  const sections = buildReply('start').reply_markup.inline_keyboard.flat().filter(item => item.web_app);
  assert.deepEqual(sections.map(item => item.text), ['Главная', 'Уроки', 'Прогресс', 'Мой аккаунт']);
  assert.deepEqual(sections.map(item => item.web_app.url), ['today', 'classes', 'progress', 'account'].map(route => `${APP_URL}#${route}`));
  assert.ok(buildReply('help').text.includes('30–45'));
  assert.ok(buildReply('about').text.includes('никнейм и пароль'));
  assert.ok(buildReply('about').text.includes('на другом устройстве'));
});

test('callbacks edit the bot card and dismiss Telegram loading; unknown data is only acknowledged', () => {
  for (const data of ['how', 'about']) {
    const actions = actionsForUpdate(callback(data));
    assert.deepEqual(actions.map(action => action.method), ['answerCallbackQuery', 'editMessageText']);
    assert.equal(actions[1].body.message_id, 10);
    assert.equal(actions[1].body.chat_id, 1234);
  }
  assert.deepEqual(actionsForUpdate(callback('not-supported')).map(action => action.method), ['answerCallbackQuery']);
});

test('unknown command matching an inherited object property shows the regular help menu', () => {
  const [action] = actionsForUpdate(message('/constructor'));
  assert.equal(action.method, 'sendMessage');
  assert.deepEqual(action.body, { chat_id: 1234, ...buildReply('unknown') });
  assert.equal(action.body.reply_markup.inline_keyboard[0][0].web_app.url, `${APP_URL}#today`);
  assert.ok(action.body.text.includes('Выбери раздел ниже'));
});

test('only private messages are answered, and unknown text is not reflected in replies', () => {
  for (const type of ['group', 'supergroup', 'channel']) {
    const update = message(); update.message.chat.type = type;
    assert.deepEqual(actionsForUpdate(update), []);
    const query = callback(); query.callback_query.message.chat.type = type;
    assert.deepEqual(actionsForUpdate(query), []);
  }
  assert.deepEqual(actionsForUpdate({ update_id: 10, edited_message: message().message }), []);
  const query = callback(); query.callback_query.from.id = 999;
  assert.deepEqual(actionsForUpdate(query), []);
  const update = message(); delete update.message.text;
  assert.deepEqual(actionsForUpdate(update), []);
  const text = 'my-personal-name-and-data';
  assert.ok(!JSON.stringify(actionsForUpdate(message(text))).includes(text));
});

test('webhook rejects missing/wrong secrets before parsing or calling Telegram', async () => {
  let calls = 0;
  const handle = createWebhookHandler({ fetchImpl: async () => { calls++; return success(); } });
  for (const secret of ['', 'wrong', `${env.TELEGRAM_WEBHOOK_SECRET}x`, 'x'.repeat(300)]) {
    const req = request('malformed json', { secret });
    const result = await handle(req, env);
    assert.equal(result.status, 403);
    assert.equal(req.bodyUsed, false);
  }
  assert.equal(calls, 0);
  assert.equal((await handle(request(message()), {})).status, 503);
  assert.equal((await handle(request(message()), { ...env, TELEGRAM_WEBHOOK_SECRET: '' })).status, 503);
  assert.equal((await handle(request(null, { method: 'GET' }), env)).status, 405);
  assert.equal((await onRequest({ request: request(null, { method: 'GET' }), env })).status, 405);
});

test('webhook bounds actual and declared body length and requires valid JSON updates', async () => {
  const handle = createWebhookHandler({ fetchImpl: () => assert.fail('No outgoing request expected') });
  assert.equal((await handle(request(message(), { type: 'text/plain' }), env)).status, 415);
  for (const value of ['{oops', 'null', '[]', '{}', '{"update_id":-1}', '{"update_id":1.5}']) assert.equal((await handle(request(value), env)).status, 400);
  assert.equal((await handle(request(message(), { headers: { 'Content-Length': '65537' } }), env)).status, 413);
  assert.equal((await handle(request(' '.repeat(65537)), env)).status, 413);
  const group = message(); group.message.chat.type = 'group';
  assert.equal((await handle(request(group), env)).status, 200);
});

test('valid webhook sends JSON to Telegram and acknowledges duplicate deliveries once per warm handler', async () => {
  const calls = [];
  const handle = createWebhookHandler({ fetchImpl: async (url, options) => { calls.push({ url, options }); return success(); } });
  assert.equal((await handle(request(message()), env)).status, 200);
  assert.equal((await handle(request(message()), env)).status, 200);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, `https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`);
  assert.equal(calls[0].options.method, 'POST');
  assert.equal(JSON.parse(calls[0].options.body).chat_id, 1234);
  assert.ok(calls[0].options.signal instanceof AbortSignal);
  assert.ok(!calls[0].options.body.includes(env.TELEGRAM_BOT_TOKEN));
});

test('simultaneous deliveries share the same pending request', async () => {
  let calls = 0, finish;
  const handle = createWebhookHandler({ fetchImpl: async () => { calls++; return new Promise(resolve => { finish = resolve; }); } });
  const first = handle(request(message()), env);
  const second = handle(request(message()), env);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls, 1);
  finish(success());
  assert.deepEqual((await Promise.all([first, second])).map(result => result.status), [200, 200]);
});

test('temporary API errors request webhook retry without exposing token, URL or user data', async () => {
  let calls = 0;
  const handle = createWebhookHandler({ fetchImpl: async () => {
    calls++;
    if (calls === 1) throw new Error(`Network URL bot${env.TELEGRAM_BOT_TOKEN}, private user data`);
    return success();
  } });
  const failed = await handle(request(message()), env);
  assert.equal(failed.status, 502);
  assert.equal(await failed.text(), 'Bot temporarily unavailable');
  assert.equal((await handle(request(message()), env)).status, 200);
  assert.equal(calls, 2);
  for (const code of [401, 429, 500, 503]) {
    const failing = createWebhookHandler({ fetchImpl: async () => Response.json({ ok: false, error_code: code, description: 'private data' }, { status: code }) });
    assert.equal((await failing(request(message()), env)).status, 502);
  }
});

test('blocked chat and stale edits are acknowledged, not retried indefinitely', async () => {
  for (const code of [400, 403]) {
    let calls = 0;
    const handle = createWebhookHandler({ fetchImpl: async () => { calls++; return Response.json({ ok: false, error_code: code }, { status: code }); } });
    assert.equal((await handle(request(message()), env)).status, 200);
    assert.equal((await handle(request(message()), env)).status, 200);
    assert.equal(calls, 1);
  }
});

test('retry after a partial callback failure only repeats its unfinished action in the same isolate', async () => {
  const methods = [];
  const handle = createWebhookHandler({ fetchImpl: async url => {
    methods.push(url.split('/').at(-1));
    return methods.length === 2 ? Response.json({ ok: false, error_code: 500 }, { status: 500 }) : success();
  } });
  assert.equal((await handle(request(callback()), env)).status, 502);
  assert.equal((await handle(request(callback()), env)).status, 200);
  assert.deepEqual(methods, ['answerCallbackQuery', 'editMessageText', 'editMessageText']);
});

test('the in-memory deduplication expires and is not claimed to persist across isolate restarts', async () => {
  let timestamp = 0, calls = 0;
  const handle = createWebhookHandler({ now: () => timestamp, fetchImpl: async () => { calls++; return success(); } });
  await handle(request(message()), env);
  timestamp += 24 * 60 * 60 * 1000;
  await handle(request(message()), env);
  assert.equal(calls, 2);
});
