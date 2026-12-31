// The AI tutor on a server with no model provider, as after `npm run dev`
// without a key: the chat opens, explains itself and loses nothing.
import { test, expect } from '@playwright/test';
import { E2E_PASSWORD } from './accounts.js';

const unique = prefix => `${prefix}_${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;

async function registerLearner(page) {
  await page.goto('/#auth');
  const screen = page.locator('[data-auth-screen]');
  await screen.getByRole('tab', { name: 'Регистрация' }).click();
  await screen.locator('label.auth-choice', { hasText: 'Ученик' }).click();
  await screen.locator('#reg-username').fill(unique('tutor'));
  await expect(screen.locator('[data-auth-username-status]')).toHaveText('Никнейм свободен');
  await screen.locator('#reg-password').fill(E2E_PASSWORD);
  await screen.getByRole('button', { name: 'Далее' }).click();
  await screen.locator('.auth-grade__options label', { hasText: /^8$/ }).click();
  await screen.locator('#reg-birthDate').fill('2011-04-12');
  await screen.getByRole('button', { name: 'Далее' }).click();
  await screen.locator('label.auth-choice', { hasText: 'Готовиться к экзаменам' }).click();
  await screen.locator('#reg-source').selectOption('school');
  await screen.getByRole('button', { name: 'Зарегистрироваться' }).click();
  await page.getByRole('link', { name: 'Пройти позже' }).click();
  await expect(page).toHaveURL(/#today$/);
}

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

  // The bottom navigation opens the same chat.
  await page.goto('/#today');
  await page.locator('nav').getByRole('link', { name: 'Уроки' }).click();
  await expect(page.locator('.tutor-error')).toContainText('не подключён');

  expect(tutorRequests).toEqual([]);
  expect(errors).toEqual([]);
});
