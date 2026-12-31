// A classmate's public card from the chat header and the rating: tags and
// earned achievements are there, the personal note is not.
import { test, expect } from '@playwright/test';
import { registerLearner, unique } from './helpers.js';

const NOTE = 'Моя личная заметка про себя';

async function call(page, method, path, data) {
  const { csrfToken } = await (await page.request.get('/api/auth/session')).json();
  const response = await page.request.fetch(path, { method, data, headers: { 'x-csrf-token': csrfToken, origin: new URL(page.url()).origin } });
  expect(response.ok(), `${method} ${path}`).toBe(true);
  return response.json();
}

// Ann finishes a lesson and fills «В чём я хорош», as the app would save it.
async function prepareAnn(page) {
  await call(page, 'PATCH', '/api/chat/settings', { discoverable: true });
  const { state, revision } = await call(page, 'GET', '/api/account/progress');
  state.learner.profile.strengths = ['quadratic-equations', 'olympiad'];
  state.learner.profile.about = NOTE;
  state.progress = { ...state.progress, 'algebra-7-linear-equations': { completedAt: Date.now() - 60_000, dueAt: Date.now() + 86_400_000, stage: 1, reviewCount: 0, lastAwardDate: '' } };
  await call(page, 'PUT', '/api/account/progress', { state, expectedRevision: revision });
  return (await call(page, 'GET', '/api/auth/session')).user.id;
}

async function expectCard(page, annName) {
  const card = page.locator('dialog.student-card');
  await expect(card).toBeVisible();
  await expect(card.locator('#student-card-title')).toHaveText(annName);
  await expect(card).toContainText('8 класс');
  await expect(card.locator('.acc-tags li')).toHaveText(['Квадратные уравнения', 'Олимпиадные задачи']);
  await expect(card.locator('[data-achievement="first-lesson"]')).toContainText('Первый урок');
  await expect(card.locator('[data-achievement="lessons-10"]')).toHaveCount(0);
  await expect(card).not.toContainText(NOTE);
  return card;
}

async function fits(page, width) {
  // The layout settles a frame after the window is resized.
  await expect.poll(async () => { const box = await page.locator('.student-card__panel').boundingBox(); return box.x >= 0 && box.x + box.width <= width; }).toBe(true);
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  expect(await page.locator('.student-card__panel').evaluate(panel => panel.scrollWidth <= panel.clientWidth)).toBe(true);
}

test('a classmate card opens from the chat and the rating, without the personal note', async ({ browser }) => {
  test.setTimeout(90_000);
  const errors = [];
  const contexts = [await browser.newContext(), await browser.newContext()];
  const [ann, bob] = await Promise.all(contexts.map(context => context.newPage()));
  for (const page of [ann, bob]) page.on('pageerror', error => errors.push(error.message));
  const [annName, bobName] = [unique('ann'), unique('bob')];
  await registerLearner(ann, annName);
  await registerLearner(bob, bobName);
  const annId = await prepareAnn(ann);
  const cardJson = [];
  bob.on('response', async response => { if (response.url().includes('/api/students/')) cardJson.push(await response.text()); });

  // From the chat header: Escape closes it and focus returns to the header.
  await bob.goto(`/#chat/${annId}`);
  const header = bob.locator('.student-chat__identity .student-card-opener');
  await expect(header).toContainText(annName);
  await header.click();
  const card = await expectCard(bob, annName);
  await expect(card.getByRole('button', { name: 'Написать сообщение' })).toBeVisible();
  await bob.keyboard.press('Escape');
  await expect(card).toHaveCount(0);
  await expect(header).toBeFocused();

  // The cross and a click outside close it too.
  await header.click();
  await expectCard(bob, annName);
  await bob.getByRole('button', { name: 'Закрыть карточку' }).click();
  await expect(bob.locator('dialog.student-card')).toHaveCount(0);
  await header.click();
  await expectCard(bob, annName);
  await bob.mouse.click(5, 5);
  await expect(bob.locator('dialog.student-card')).toHaveCount(0);

  // From the rating (its list is fixed here so Ann is on it): «Написать» opens the thread.
  await bob.route('**/api/rating', route => route.fulfill({ json: { total: 1, metric: 'confirmed_lessons', currentRank: null,
    rankings: [{ id: annId, username: annName, displayName: annName, completedTopics: 1, points: 20, place: 1, isCurrent: false }] } }));
  await bob.goto('/#rating');
  await bob.locator('[data-student-card]', { hasText: annName }).first().click();
  await expectCard(bob, annName);
  if (process.env.CARD_SHOTS) await bob.screenshot({ path: `${process.env.CARD_SHOTS}/card-rating.png` });

  // Phone widths, in the dark theme: the card fits without sideways scroll.
  await bob.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
  // The theme fades in, so wait for the dark surface rather than reading it once.
  await expect.poll(() => bob.locator('.student-card__panel').evaluate(panel => Math.max(...getComputedStyle(panel).backgroundColor.match(/\d+/g).slice(0, 3).map(Number)))).toBeLessThan(80);
  for (const width of [320, 375]) {
    await bob.setViewportSize({ width, height: 700 });
    await fits(bob, width);
    if (process.env.CARD_SHOTS) await bob.screenshot({ path: `${process.env.CARD_SHOTS}/card-${width}.png` });
  }
  await bob.locator('dialog.student-card').getByRole('button', { name: 'Написать сообщение' }).click();
  await expect(bob).toHaveURL(new RegExp(`#chat/${annId}$`));
  await expect(bob.locator('.student-chat__identity')).toContainText(annName);

  // The answer itself never carried the note or other private fields.
  expect(cardJson.length).toBeGreaterThan(0);
  for (const body of cardJson) for (const secret of [NOTE, 'about', 'birth', 'email', '2011-04-12']) expect(body).not.toContain(secret);
  await Promise.all(contexts.map(context => context.close()));
  expect(errors).toEqual([]);
});
