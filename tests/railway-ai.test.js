import test from 'node:test';
import assert from 'node:assert/strict';
import { createChatCompletionsAI } from '../server/railway-runtime.js';

test('Z.ai receives the configured model and visible-answer budget with thinking disabled', async () => {
  const controller = new AbortController();
  const messages = [{ role: 'user', content: 'Почему 2 + 2 = 4?' }];
  const ai = createChatCompletionsAI({
    AI_API_KEY: 'test-key', AI_BASE_URL: 'https://api.z.ai/api/paas/v4/',
    AI_MODEL: 'glm-4.7-flash', AI_THINKING_TYPE: 'disabled',
  }, async (url, init) => {
    assert.equal(url, 'https://api.z.ai/api/paas/v4/chat/completions');
    assert.equal(init.headers.Authorization, 'Bearer test-key');
    assert.equal(init.signal, controller.signal);
    assert.deepEqual(JSON.parse(init.body), {
      model: 'glm-4.7-flash', messages, stream: false, max_tokens: 480,
      temperature: 0.2, thinking: { type: 'disabled' },
    });
    return Response.json({ choices: [{ message: { content: 'Складываем две пары.', reasoning_content: 'internal' } }] });
  });
  assert.deepEqual(await ai.run('legacy-model', { messages, max_tokens: 480, temperature: 0.2, signal: controller.signal }),
    { response: 'Складываем две пары.' });
});

test('other compatible providers do not receive an unconfigured thinking parameter', async () => {
  const ai = createChatCompletionsAI({ OPENAI_API_KEY: 'test-key' }, async (url, init) => {
    assert.equal(url, 'https://api.openai.com/v1/chat/completions');
    const body = JSON.parse(init.body);
    assert.equal(body.model, 'configured-model');
    assert.equal(Object.hasOwn(body, 'thinking'), false);
    return Response.json({ choices: [{ message: { content: [{ type: 'text', text: 'Ответ' }] } }] });
  });
  assert.deepEqual(await ai.run('configured-model', { messages: [] }), { response: 'Ответ' });
});

test('missing credentials never issue an upstream request', async () => {
  const ai = createChatCompletionsAI({}, () => { throw new Error('must not fetch'); });
  await assert.rejects(ai.run('glm-4.7-flash'), { message: 'model_provider_unavailable' });
});

test('provider errors stay generic and internal reasoning is never used as a reply', async () => {
  const failed = createChatCompletionsAI({ AI_API_KEY: 'test-key' }, async () => new Response('private provider details', { status: 401 }));
  await assert.rejects(failed.run('glm-4.7-flash'), { message: 'model_provider_failed' });
  const reasoningOnly = createChatCompletionsAI({ AI_API_KEY: 'test-key' }, async () => Response.json({ choices: [{ message: { reasoning_content: 'internal' } }] }));
  assert.deepEqual(await reasoningOnly.run('glm-4.7-flash'), {});
});
