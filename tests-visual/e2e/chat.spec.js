// The messenger with an attachment on the dev server, which keeps files on
// disk next to its database when no bucket is configured.
import { test, expect } from '@playwright/test';
import { registerLearner, unique } from './helpers.js';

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
