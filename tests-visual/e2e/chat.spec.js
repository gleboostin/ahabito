// The messenger with an attachment on the dev server, which keeps files on
// disk next to its database when no bucket is configured.
import { test, expect } from '@playwright/test';
import { registerLearner, unique } from './helpers.js';
import { E2E_ADMIN } from './accounts.js';

// A 2×2 PNG: real image bytes, so the server's type check accepts it.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEElEQVR4nGPQiHoGRAwQCgAkdgWhdk6owgAAAABJRU5ErkJggg==', 'base64');

async function discoverable(page) {
  const { csrfToken } = await (await page.request.get('/api/auth/session')).json();
  const origin = new URL(page.url()).origin;
  const response = await page.request.patch('/api/chat/settings', { data: { discoverable: true }, headers: { 'x-csrf-token': csrfToken, origin } });
  expect(response.status()).toBe(200);
}

async function openThread(page, nickname) {
  await page.goto('/#chat');
  const contact = page.locator('.student-chat button', { hasText: nickname }).first();
  // On narrow screens the contact list opens from the empty thread.
  const choose = page.getByRole('button', { name: 'Выбрать ученика' });
  await expect(contact.or(choose).first()).toBeVisible();
  if (!(await contact.isVisible())) await choose.click();
  await contact.click();
  await expect(page).toHaveURL(/#chat\/.+/);
}

test('a learner sends a picture and the classmate opens it', async ({ browser }) => {
  const errors = [];
  const contexts = [await browser.newContext(), await browser.newContext()];
  const [sender, receiver] = await Promise.all(contexts.map(context => context.newPage()));
  for (const page of [sender, receiver]) page.on('pageerror', error => errors.push(error.message));
  const [senderName, receiverName] = [unique('sender'), unique('receiver')];
  await registerLearner(sender, senderName);
  await registerLearner(receiver, receiverName);
  await discoverable(sender);
  await discoverable(receiver);

  await openThread(sender, receiverName);
  await sender.locator('.student-chat__composer input[type="file"]').setInputFiles({ name: 'решение.png', mimeType: 'image/png', buffer: PNG });
  await expect(sender.locator('.chat-selected-file')).toContainText('решение.png');
  await sender.getByRole('button', { name: 'Отправить сообщение' }).click();

  const picture = sender.locator('.student-chat img[src*="/api/chat/attachments/"]');
  await expect(picture).toHaveCount(1);
  // The sent file leaves the composer, so it is not sent twice.
  await expect(sender.locator('.chat-selected-file')).toHaveCount(0);
  await expect(sender.locator('.student-chat__composer')).not.toHaveClass(/has-attachment/);

  await openThread(receiver, senderName);
  const received = receiver.locator('.student-chat img[src*="/api/chat/attachments/"]');
  await expect(received).toHaveCount(1);
  await expect.poll(() => received.evaluate(image => image.complete && image.naturalWidth)).toBe(2);

  await Promise.all(contexts.map(context => context.close()));
  expect(errors).toEqual([]);
});

async function api(page, method, path, data) {
  const { csrfToken } = await (await page.request.get('/api/auth/session')).json();
  const response = await page.request.fetch(path, { method, data, headers: { 'x-csrf-token': csrfToken, origin: new URL(page.url()).origin } });
  expect(response.ok()).toBe(true);
  return response.json();
}
const userId = async page => (await (await page.request.get('/api/auth/session')).json()).user.id;

test('a student reports a message and an administrator resolves it', async ({ browser }) => {
  const contexts = [await browser.newContext(), await browser.newContext(), await browser.newContext()];
  try {
    const [sender, receiver] = await Promise.all(contexts.map(context => context.newPage()));
    const [senderName, receiverName] = [unique('warning'), unique('report')];
    await registerLearner(sender, senderName);
    await registerLearner(receiver, receiverName);
    await discoverable(sender);
    await discoverable(receiver);
    await openThread(sender, receiverName);
    await sender.locator('#student-chat-message').fill('Код из смс 123456');
    await sender.getByRole('button', { name: 'Отправить сообщение' }).click();
    await expect(sender.locator('.chat-send-warning')).toBeVisible();
    await sender.getByRole('button', { name: 'Всё равно отправить' }).click();
    await expect(sender.locator('.student-chat__bubble')).toHaveText('Код из смс 123456');
    await openThread(receiver, senderName);
    await receiver.locator('[data-chat-action="report-message"]').click();
    const dialog = receiver.locator('dialog.report-dialog');
    await dialog.locator('input[value="personal_data"]').check();
    await dialog.getByRole('button', { name: 'Отправить жалобу' }).click();
    await expect(dialog).toContainText('Жалоба отправлена');
    const admin = await contexts[2].newPage();
    await admin.goto('/#auth');
    await admin.locator('#login-username').fill(E2E_ADMIN.username);
    await admin.locator('#login-password').fill(E2E_ADMIN.password);
    await admin.getByRole('button', { name: 'Войти' }).click();
    await expect(admin).not.toHaveURL(/#auth$/);
    await admin.goto('/#admin');
    const report = admin.locator('.admin-report').filter({ hasText: senderName });
    await expect(report).toBeVisible();
    await expect(report).toContainText('Код из смс 123456');
    await report.getByRole('button', { name: 'Решено' }).click();
    await expect(report).toHaveCount(0);
  } finally {
    await Promise.all(contexts.map(context => context.close()));
  }
});

test('two learners talk live: search, no duplicates, incoming without reload, unread, phone screen', async ({ browser }) => {
  test.setTimeout(90_000);
  const errors = [];
  const contexts = [await browser.newContext(), await browser.newContext()];
  const [ann, bob] = await Promise.all(contexts.map(context => context.newPage()));
  for (const page of [ann, bob]) page.on('pageerror', error => errors.push(error.message));
  const [annName, bobName] = [unique('ann'), unique('bob')];
  await registerLearner(ann, annName);
  await registerLearner(bob, bobName);
  await discoverable(ann);
  await discoverable(bob);
  await bob.setViewportSize({ width: 375, height: 740 });

  // Search finds the classmate; opening the thread loads it once and puts the cursor in the composer.
  await ann.goto('/#chat');
  await ann.getByRole('button', { name: 'Выбрать ученика' }).click();
  await ann.locator('#chat-contact-search').fill(bobName.slice(0, 7));
  await expect(ann.locator('.student-chat__contact')).toHaveCount(1);
  await expect(ann.locator('.student-chat__contact')).toContainText(bobName);
  const threadLoads = [];
  ann.on('request', request => { if (new URL(request.url()).pathname === '/api/chat/messages' && request.method() === 'GET' && !request.url().includes('after=')) threadLoads.push(request.url()); });
  await ann.locator('.student-chat__contact', { hasText: bobName }).click();
  await expect(ann).toHaveURL(/#chat\/.+/);
  await expect(ann.locator('#student-chat-message')).toBeFocused();
  expect(threadLoads).toHaveLength(1);

  // A double click sends once; the next message typed during sending is kept and goes after it.
  const box = ann.locator('#student-chat-message');
  await box.fill('Привет! Решил номер 5?');
  await ann.getByRole('button', { name: 'Отправить сообщение' }).dblclick();
  await box.fill('Там ответ 12');
  await box.press('Enter');
  const annBubbles = ann.locator('.student-chat__message.is-mine .student-chat__bubble');
  await expect(annBubbles).toHaveText(['Привет! Решил номер 5?', 'Там ответ 12']);
  await expect(box).toHaveValue('');
  // Shift+Enter is a new line, not a send.
  await box.fill('строка');
  await box.press('Shift+Enter');
  await expect(box).toHaveValue('строка\n');
  await expect(annBubbles).toHaveCount(2);
  await box.fill('');

  // On a phone the list shows the unread count, and it grows without a reload.
  await bob.goto('/#chat');
  await bob.getByRole('button', { name: 'Выбрать ученика' }).click();
  const fromAnn = bob.locator('.student-chat__contact', { hasText: annName });
  await expect(fromAnn.locator('.chat-unread')).toHaveText('2');
  await api(ann, 'POST', '/api/chat/messages', { recipientId: await userId(bob), text: 'И ещё номер 6' });
  await expect(fromAnn.locator('.chat-unread')).toHaveText('3', { timeout: 15_000 });

  // Opening the thread reads it: the counter goes at once.
  await fromAnn.click();
  await expect(bob.locator('.student-chat__bubble')).toHaveText(['Привет! Решил номер 5?', 'Там ответ 12', 'И ещё номер 6']);
  await expect(bob.locator('.chat-unread')).toHaveCount(0);

  // New messages arrive without a reload and the thread stays at the newest one.
  const bobId = await userId(bob);
  for (let i = 1; i <= 12; i++) await api(ann, 'POST', '/api/chat/messages', { recipientId: bobId, text: `Шаг ${i}\nподробнее` });
  await expect(bob.locator('.student-chat__bubble').last()).toHaveText('Шаг 12\nподробнее', { timeout: 15_000 });
  await expect.poll(() => bob.locator('.student-chat__log').evaluate(log => log.scrollHeight - log.clientHeight - log.scrollTop)).toBeLessThan(64);
  await expect(bob.locator('.student-chat__message')).toHaveCount(15);

  // The phone screen fits: no sideways scroll, and the composer is on screen above the tab bar.
  expect(await bob.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  const composer = await bob.locator('.student-chat__composer').boundingBox();
  const tabBar = await bob.locator('nav.pill-nav').boundingBox();
  expect(composer.y + composer.height).toBeLessThanOrEqual(tabBar.y);

  // The other side sees «Печатает…» while bob types, and his answer without a reload.
  await bob.locator('#student-chat-message').fill('Сейчас посмотрю');
  await expect(ann.locator('.chat-peer-presence')).toHaveText('Печатает…', { timeout: 12_000 });
  await bob.locator('#student-chat-message').press('Enter');
  await expect(ann.locator('.student-chat__message.is-theirs .student-chat__bubble')).toHaveText(['Сейчас посмотрю'], { timeout: 15_000 });

  await Promise.all(contexts.map(context => context.close()));
  expect(errors).toEqual([]);
});
