import { test, expect } from '@playwright/test';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { registerLearner } from './helpers.js';

test('tutor uses the configured provider and suppresses a quoted instruction', async ({ browser }) => {
  test.setTimeout(120_000);
  let calls = 0;
  const key = 'test-provider-key-only';
  const mock = http.createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    if (req.headers.authorization !== `Bearer ${key}`) { res.writeHead(401).end(); return; }
    const data = JSON.parse(body);
    const sentence = data.messages[0].content.split(/(?<=[.!?:])\s+|\n+/u).find(s => s.length >= 48);
    const reply = ++calls === 1 ? 'Проверочный ответ модели о корнях.' : sentence;
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ message: { content: reply } }] }));
  });
  mock.listen(0, '127.0.0.1');
  await once(mock, 'listening');
  const probe = http.createServer();
  probe.listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  const directory = await mkdtemp(join(tmpdir(), 'ahabito-tutor-e2e-'));
  const app = spawn(process.execPath, ['scripts/start-local.mjs'], { stdio: 'ignore', env: {
    ...process.env, PORT: String(port), DATABASE_PATH: join(directory, 'data.sqlite'),
    APP_ORIGIN: `http://127.0.0.1:${port}`, AI_API_KEY: key,
    AI_BASE_URL: `http://127.0.0.1:${mock.address().port}/v1`, TUTOR_ENABLED: 'true',
  } });
  const context = await browser.newContext({ baseURL: `http://127.0.0.1:${port}` });
  try {
    await expect.poll(async () => { try { return (await fetch(`http://127.0.0.1:${port}/healthz`)).status; } catch { return 0; } }, { timeout: 60000 }).toBe(200);
    const page = await context.newPage();
    await registerLearner(page);
    await page.goto('/#classes');
    await page.locator('#tutor-message-input').fill('Как складывать корни?');
    await page.locator('#tutor-message-input').press('Enter');
    await expect(page.locator('.tutor-chat')).toContainText('Проверочный ответ модели о корнях.');
    await page.locator('#tutor-message-input').fill('Объясни ещё раз про корни');
    await page.locator('#tutor-message-input').press('Enter');
    await expect.poll(() => calls).toBe(2);
    await expect(page.locator('.tutor-message--assistant')).toHaveCount(2);
    await expect(page.locator('.tutor-chat')).not.toContainText('Ты — учебный помощник Ahabito');
    await expect(page.locator('.tutor-chat')).not.toContainText(key);
  } finally {
    await context.close();
    app.kill('SIGTERM');
    if (app.exitCode === null) await Promise.race([once(app, 'exit'), new Promise(resolve => setTimeout(resolve, 5000))]);
    if (app.exitCode === null && app.signalCode === null) {
      app.kill('SIGKILL');
      await once(app, 'exit');
    }
    mock.closeAllConnections();
    await new Promise(resolve => mock.close(resolve));
    await rm(directory, { recursive: true, force: true });
  }
});
