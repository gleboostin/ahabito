// The AI tutor on a server with no model provider, as after `npm run dev`
// without a key: the chat opens, explains itself and loses nothing.
import { test, expect } from '@playwright/test';
import { registerLearner } from './helpers.js';

test('without a configured model the tutor says so, keeps the question and sends nothing', async ({ page }) => {
  const errors = [], tutorRequests = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => { if (request.url().includes('/api/tutor/')) tutorRequests.push(request.url()); });
  await page.setViewportSize({ width: 375, height: 812 });
  await registerLearner(page);

  // The home search is one way into the chat.
  await page.locator('#home-search-input').fill('Что такое $x^2$?');
  await page.locator('#home-search-input').press('Enter');
  await expect(page).toHaveURL(/#classes$/);

  const notice = page.locator('.tutor-error');
  await expect(notice).toHaveCount(1);
  await expect(notice).toContainText('ИИ-репетитор на этом сервере пока не подключён');
  await expect(page.locator('[data-tutor-action="retry"]')).toHaveCount(0);
  await expect(page.locator('#tutor-message-input')).toHaveValue('Что такое $x^2$?');
  await expect(page.locator('.tutor-message')).toHaveCount(0);

  // Sending again changes nothing and the layout stays within the phone screen.
  await page.locator('#tutor-message-input').press('Enter');
  await expect(page.locator('#tutor-message-input')).toHaveValue('Что такое $x^2$?');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  // The account menu in the header opens the same chat.
  await page.goto('/#today');
  await page.locator('[aria-controls="sky-account-menu"]').click();
  await page.locator('#sky-account-menu').getByRole('link', { name: /ИИ-репетитор/ }).click();
  await expect(page.locator('.tutor-error')).toContainText('не подключён');

  expect(tutorRequests).toEqual([]);
  expect(errors).toEqual([]);
});
