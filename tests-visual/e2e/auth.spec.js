// Sign-up and sign-in end to end: the real server, an empty temporary
// database and the built app. Nicknames are unique per run.
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { E2E_ADMIN, E2E_PASSWORD } from './accounts.js';
import { registerLearner } from './helpers.js';

const guestFixture = JSON.parse(readFileSync(new URL('../fixtures/guest-state.json', import.meta.url), 'utf8'));

test.describe.configure({ mode: 'serial' });

const unique = prefix => `${prefix}_${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;
const card = page => page.locator('[data-auth-screen]');

async function openRegistration(page) {
  await page.goto('/#auth');
  await card(page).getByRole('tab', { name: 'Регистрация' }).click();
  await expect(card(page).locator('[data-auth-panel="register"]')).toBeVisible();
}

async function fillCredentials(page, nickname, role = 'Ученик') {
  const screen = card(page);
  await screen.locator('label.auth-choice', { hasText: role }).click();
  await screen.locator('#reg-username').fill(nickname);
  await expect(screen.locator('[data-auth-username-status]')).toHaveText('Никнейм свободен');
  await screen.locator('#reg-password').fill(E2E_PASSWORD);
  await screen.getByRole('button', { name: 'Далее' }).click();
}

async function finishStudent(page, { grade = '9', goal = 'Готовиться к экзаменам' } = {}) {
  const screen = card(page);
  await screen.locator('.auth-grade__options label', { hasText: new RegExp(`^${grade}$`) }).click();
  await screen.locator('#reg-birthDate').fill('2011-04-12');
  await screen.getByRole('button', { name: 'Далее' }).click();
  await screen.locator('label.auth-choice', { hasText: goal }).click();
  await screen.locator('#reg-source').selectOption('school');
}

async function signIn(page, nickname, password) {
  await page.goto('/#auth');
  const screen = card(page);
  await screen.locator('#login-username').fill(nickname);
  await screen.locator('#login-password').fill(password);
  await screen.getByRole('button', { name: 'Войти' }).click();
}

async function signOut(page) {
  await page.goto('/#account');
  await page.getByRole('button', { name: 'Выйти из аккаунта' }).click();
  await expect(page).toHaveURL(/#auth$/);
}

test('a learner registers in three steps, postpones the test, signs out and back in', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const nickname = unique('learner');
  await openRegistration(page);

  // Step 1 checks itself before moving on, and the error sits under its field.
  await card(page).getByRole('button', { name: 'Далее' }).click();
  await expect(card(page).locator('#reg-username-error')).toHaveText('Придумай никнейм.');
  await expect(card(page).locator('#reg-username')).toBeFocused();

  await fillCredentials(page, nickname);
  await expect(card(page).locator('[data-auth-step-number]')).toHaveText('2');
  await finishStudent(page);
  // Subjects are not a sign-up question; they live in #settings.
  await expect(card(page)).not.toContainText(/Что (хочешь )?изучать|Алгебра и геометрия/);
  await card(page).getByRole('button', { name: 'Зарегистрироваться' }).click();

  await expect(page).toHaveURL(/#assessment$/);
  await expect(page.getByRole('heading', { name: 'Мини-тест знаний' })).toBeVisible();
  await page.getByRole('link', { name: 'Пройти позже' }).click();
  await expect(page).toHaveURL(/#today$/);

  await page.evaluate(() => localStorage.setItem('ahabito.theme', 'dark'));
  await signOut(page);
  expect(await page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith('ahabito.')))).toEqual(['ahabito.theme']);

  // A wrong password keeps the nickname, clears the password and says why.
  await signIn(page, nickname.toUpperCase(), 'not-the-password');
  await expect(card(page).locator('[data-auth-alert]')).toContainText('не подошли');
  await expect(card(page).locator('#login-password')).toHaveValue('');
  await expect(card(page).locator('#login-password')).toBeFocused();

  await card(page).locator('#login-password').fill(E2E_PASSWORD);
  await card(page).getByRole('button', { name: 'Войти' }).click();
  // «Пройти позже» was remembered with the account.
  await expect(page).toHaveURL(/#today$/);
  expect(errors).toEqual([]);
});

test('a teacher applies, an administrator approves, and the teacher can create classes', async ({ browser }) => {
  test.setTimeout(120_000);
  const teacherContext = await browser.newContext(), adminContext = await browser.newContext();
  const teacher = await teacherContext.newPage(), admin = await adminContext.newPage();
  const nickname = unique('teacher');

  await openRegistration(teacher);
  await fillCredentials(teacher, nickname, 'Учитель');
  await expect(card(teacher).locator('[data-auth-step-total]')).toHaveText('2');
  await expect(card(teacher).getByText('Код приглашения')).toHaveCount(0);
  await card(teacher).locator('#reg-displayName').fill('Анна Петровна');
  await card(teacher).locator('#reg-school').fill('Школа № 7');
  await card(teacher).getByRole('button', { name: 'Зарегистрироваться' }).click();
  await expect(card(teacher).getByRole('heading', { name: 'Заявка отправлена' })).toBeVisible();
  await card(teacher).getByRole('button', { name: 'Перейти на главную' }).click();
  await expect(teacher).toHaveURL(/#today$/);
  await expect(teacher.locator('.teacher-banner')).toContainText('Заявка учителя на проверке');

  await signIn(admin, E2E_ADMIN.username, E2E_ADMIN.password);
  await expect(admin).toHaveURL(/#admin$/);
  const requests = admin.locator('.admin-teachers');
  const row = requests.locator('.admin-teacher', { hasText: `@${nickname}` });
  await expect(row).toContainText('Анна Петровна');
  await expect(row).toContainText('Школа № 7');
  await row.getByRole('button', { name: 'Одобрить' }).click();
  await expect(admin.locator('.admin-message')).toContainText(`@${nickname} подтверждён`);
  await expect(requests.locator('.admin-teacher', { hasText: `@${nickname}` })).toHaveCount(0);
  // The operator opens classes without being sent through the learner questionnaire.
  await admin.goto('/#classroom');
  await expect(admin).toHaveURL(/#classroom$/);

  await teacher.reload();
  await expect(teacher.locator('.teacher-banner')).toHaveCount(0);
  await teacher.goto('/#classroom');
  await expect(teacher.getByRole('heading', { name: 'Создать класс' })).toBeVisible();
  await expect(teacher.getByRole('heading', { name: 'Присоединиться по коду' })).toHaveCount(0);
  const studentContext = await browser.newContext();
  const student = await studentContext.newPage(), studentName = unique('classmate');
  await registerLearner(student, studentName);
  await teacher.getByPlaceholder('Например, 9А').fill('Проверочный класс');
  await teacher.getByRole('button', { name: 'Создать', exact: true }).click();
  const invite = teacher.locator('.classroom-sections code');
  await expect(invite).toBeVisible();
  const code = await invite.textContent();
  await student.goto('/#classroom');
  await student.getByLabel('Код приглашения').fill(code);
  await student.getByRole('button', { name: 'Отправить заявку' }).click();
  await expect(student.getByText('Заявка отправлена учителю.')).toBeVisible();
  await teacher.getByRole('button', { name: /Проверочный класс/ }).click();
  const member = teacher.locator('.classroom-list li').filter({ hasText: studentName });
  await expect(member).toBeVisible();
  await member.getByRole('button', { name: 'Принять' }).click();
  await expect(member).toContainText('в классе');
  await teacher.getByPlaceholder('Например, линейные уравнения').fill('Работа по математике');
  const topic = teacher.locator('.classroom-field select').last();
  await expect(topic.locator('option')).not.toHaveCount(1);
  await topic.selectOption({ index: 1 });
  const task = teacher.locator('.classroom-materials input[type=checkbox]').first();
  await expect(task).toBeVisible();
  await task.check();
  await teacher.getByRole('button', { name: 'Назначить классу' }).click();
  await expect(teacher.getByText('Работа сохранена.')).toBeVisible();
  await student.reload();
  await student.getByRole('button', { name: /Проверочный класс/ }).click();
  await student.locator('.classroom-list li').filter({ hasText: 'Работа по математике' }).getByRole('button', { name: 'Открыть' }).click();
  await student.locator('.classroom-work input[type=radio]').first().check();
  await student.locator('.classroom-work').getByRole('button', { name: 'Проверить' }).click();
  await expect(student.locator('.classroom-work .adaptive-feedback')).toBeVisible();
  await teacher.locator('.classroom-list li').filter({ hasText: 'Работа по математике' }).getByRole('button', { name: 'Результаты' }).click();
  await expect(teacher.getByText(new RegExp(studentName + '.*1 из 1'))).toBeVisible();
  await studentContext.close();
  await teacherContext.close(); await adminContext.close();
});

test('guest lessons move into the new account with «Перенести мои занятия»', async ({ page }) => {
  // A guest who finished the questionnaire (name Алия, grade 8) and one lesson.
  const guest = { ...guestFixture, xp: 40,
    progress: { 'algebra-8-square-roots': { completedAt: Date.now() - 60_000, dueAt: Date.now() + 86_400_000, stage: 1, reviewCount: 0, lastAwardDate: '' } } };
  await page.goto('/#today');
  await page.evaluate(state => localStorage.setItem('ahabito.progress.v1', JSON.stringify(state)), guest);
  await page.reload();
  await openRegistration(page);

  // The guest's answers are already filled in; the nickname is the user's choice.
  await expect(card(page).locator('#reg-username')).toHaveValue('Алия');
  await fillCredentials(page, unique('guest'));
  await expect(card(page).locator('input[name="grade"][value="8"]')).toBeChecked();
  await card(page).locator('#reg-birthDate').fill('2012-03-03');
  await card(page).getByRole('button', { name: 'Далее' }).click();
  await expect(card(page).locator('input[name="goal"][value="understand"]')).toBeChecked();
  await card(page).locator('#reg-source').selectOption('friends');
  await expect(card(page).getByRole('checkbox', { name: /Перенести мои занятия/ })).toBeChecked();
  await card(page).getByRole('button', { name: 'Зарегистрироваться' }).click();

  await expect(page).not.toHaveURL(/#auth$/);
  const account = await page.evaluate(async () => (await fetch('/api/account/progress')).json());
  expect(account.state.xp).toBe(40);
  expect(Object.keys(account.state.progress)).toContain('algebra-8-square-roots');
  expect(account.state.learner.profile.grade).toBe(8);
  // No second «перенести занятия?» question after the sign-up.
  await expect(page.locator('[data-action="auth-setup-import"]')).toHaveCount(0);
});

test('a guest profile asks class and goal, then the school — never which subjects', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/#auth');
  await card(page).locator('[data-action="auth-guest"]').click();
  await expect(page).toHaveURL(/#onboarding$/);
  await page.locator('#quiz-input').fill('Гость');
  await page.locator('#quiz-input').press('Enter');
  await page.locator('[data-setup-field="grade"][data-setup-value="8"]').click();
  await page.locator('[data-action="setup-next"]').click();
  await page.locator('[data-setup-field="goal"]').first().click();
  await page.locator('[data-action="setup-next"]').click();
  await expect(page.locator('#quiz-title')).toHaveText('Где ты учишься?');
  await expect(page.locator('[data-setup-field="focus"]')).toHaveCount(0);
  await expect(page.locator('[role="progressbar"]').first()).toHaveAttribute('aria-valuemax', '4');
  // Back goes to the goal, not to a hidden subject step.
  await page.locator('[data-action="setup-back"]').click();
  await expect(page.locator('#quiz-title')).toHaveText('Какая у тебя цель?');
  expect(errors).toEqual([]);
});
