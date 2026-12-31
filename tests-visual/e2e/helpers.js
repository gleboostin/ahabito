// Shared steps for end-to-end specs: a fresh learner registered through the real screens.
import { expect } from '@playwright/test';
import { E2E_PASSWORD } from './accounts.js';

export const unique = prefix => `${prefix}_${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;

export async function registerLearner(page, nickname = unique('learner')) {
  await page.goto('/#auth');
  const screen = page.locator('[data-auth-screen]');
  await screen.getByRole('tab', { name: 'Регистрация' }).click();
  await screen.locator('label.auth-choice', { hasText: 'Ученик' }).click();
  await screen.locator('#reg-username').fill(nickname);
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
  return nickname;
}

