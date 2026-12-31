// A learner marks what they are good at in #settings and sees it, with real achievements, on #account.
import { test, expect } from '@playwright/test';
import { registerLearner } from './helpers.js';

test('strengths and a short note chosen in settings appear on the account page', async ({ page }) => {
  await registerLearner(page);
  await page.goto('/#account');
  const strengths = page.locator('.acc-strengths');
  await expect(strengths.getByRole('heading', { name: 'В чём я хорош' })).toBeVisible();
  await expect(strengths).toContainText('Отметь темы');
  // A new account has achievements to aim for, none earned for simply signing up.
  await expect(page.locator('.acc-badge')).toHaveCount(10);
  await expect(page.locator('.acc-badge.is-earned')).toHaveCount(0);
  await expect(page.locator('[data-achievement="lessons-10"]')).toContainText('0 из 10');

  await strengths.getByRole('link', { name: 'Изменить' }).click();
  await expect(page).toHaveURL(/#settings$/);
  const form = page.locator('#profile-settings-form');
  for (const tag of ['Квадратные уравнения', 'Олимпиадные задачи', 'Быстрый счёт']) await form.locator('label.profile-tag', { hasText: tag }).click();
  await form.locator('#settings-about').fill('пиши в t.me/someone');
  await form.getByRole('button', { name: 'Сохранить' }).click();
  await expect(form.locator('#settings-about-error')).toContainText('Убери контакты');
  await expect(form.locator('input[name="strengths"]:checked')).toHaveCount(3);
  await form.locator('#settings-about').fill('Люблю задачи на движение');
  await form.getByRole('button', { name: 'Сохранить' }).click();

  await expect(page).toHaveURL(/#account$/);
  await expect(page.locator('.acc-tags li')).toHaveText(['Квадратные уравнения', 'Быстрый счёт', 'Олимпиадные задачи']);
  await expect(page.locator('.acc-strengths__about')).toHaveText('Люблю задачи на движение');
  // Saved with the account: still there after a reload.
  await page.reload();
  await expect(page.locator('.acc-tags li')).toHaveCount(3);
});
