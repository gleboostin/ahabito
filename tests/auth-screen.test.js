import { test } from 'node:test';
import assert from 'node:assert/strict';
import { authScreenView, guestPrefill } from '../dist/auth-screen.js';

const now = new Date('2026-12-31T12:00:00Z');
const section = (html, key) => html.match(new RegExp(`<section[^>]*aria-labelledby="auth-step-title-${key}"[^>]*>[\\s\\S]*?</section>`))?.[0] ?? '';

test('one screen holds both tabs; the chosen tab decides which panel is visible', () => {
  const login = authScreenView({ now });
  assert.match(login, /id="auth-tab-login"[^>]*aria-selected="true"/);
  assert.match(login, /id="auth-tab-register"[^>]*aria-selected="false"/);
  assert.match(login, /data-auth-panel="login">/);
  assert.match(login, /data-auth-panel="register" hidden/);
  const register = authScreenView({ mode: 'register', now });
  assert.match(register, /data-auth-panel="login" hidden/);
  assert.match(register, /data-auth-panel="register">/);
  assert.match(register, /data-auth-panel="done" hidden/);
});

test('login asks only for nickname and password; nothing from old providers', () => {
  const html = authScreenView({ now });
  const form = html.match(/<form[^>]*data-auth-form="login"[\s\S]*?<\/form>/)[0];
  assert.deepEqual([...form.matchAll(/<input\b[^>]*\bname="([^"]+)"/g)].map(m => m[1]), ['username', 'password']);
  assert.match(form, /autocomplete="current-password"/);
  assert.match(form, /novalidate/);
  // «Telegram» may appear only as an answer to «откуда ты о нас узнал».
  assert.doesNotMatch(html.replace(/<select id="reg-source"[\s\S]*?<\/select>/, ''), /Telegram|Google|[Ee]mail|почт|Код приглашения|invite/);
});

test('registration starts with role, nickname with a live check and a new password', () => {
  const html = authScreenView({ mode: 'register', now });
  const first = section(html, 'student-0');
  assert.match(first, /name="accountType" value="student" checked/);
  assert.match(first, /name="accountType" value="teacher"/);
  assert.match(first, /id="reg-username"[^>]*data-auth-username-live|data-auth-username-live[^>]*id="reg-username"/);
  assert.match(first, /data-auth-username-status aria-live="polite"/);
  assert.match(first, /autocomplete="new-password"/);
  assert.match(html, /Шаг <b data-auth-step-number>1<\/b> из <b data-auth-step-total>3<\/b>/);
  assert.match(section(html, 'student-1'), /hidden/);
  assert.match(section(html, 'teacher-1'), /name="displayName"[\s\S]*name="school"/);
  assert.doesNotMatch(html, /name="inviteCode"|Код приглашения/);
});

test('the birth date only accepts learners from 8 years old', () => {
  const html = authScreenView({ mode: 'register', now });
  assert.match(html, /id="reg-birthDate"[^>]*min="1926-01-01" max="2018-12-31"/);
});

test('guest answers fill the form and the transfer box appears only with guest progress', () => {
  const prefill = guestPrefill({ learner: { profile: { name: 'Аня', grade: 9, goal: 'exams' } } });
  assert.deepEqual(prefill, { username: 'Аня', grade: 9, goal: 'exams' });
  const html = authScreenView({ mode: 'register', prefill, guestProgress: true, now });
  assert.match(html, /id="reg-username"[^>]*value="Аня"|value="Аня"[^>]*id="reg-username"/);
  assert.match(html, /name="grade" value="9" checked/);
  assert.match(html, /name="goal" value="exams" checked/);
  assert.match(html, /name="importGuest" value="1" checked[\s\S]*Перенести мои занятия/);
  assert.doesNotMatch(authScreenView({ mode: 'register', prefill, now }), /importGuest/);
  // The login tab never inherits the guest's name.
  assert.match(html.match(/<input[^>]*id="login-username"[^>]*>/)[0], /value=""/);
});

test('an invalid guest name is not offered as a nickname', () => {
  assert.equal(guestPrefill({ learner: { profile: { name: '!!!', grade: 8 } } }).username, '');
  assert.deepEqual(guestPrefill(null), { username: '', grade: null, goal: '' });
});

test('values are escaped, passwords are never prefilled, guest entry can be hidden', () => {
  const html = authScreenView({ mode: 'register', prefill: { username: '"><script>bad()</script>' }, allowGuest: false, now });
  assert.doesNotMatch(html, /<script>bad/);
  assert.doesNotMatch(html, /type="password"[^>]*value=/);
  assert.doesNotMatch(html, /data-action="auth-guest"/);
  assert.match(authScreenView({ now }), /data-action="auth-guest">Продолжить без аккаунта/);
});

test('when sign-in is switched off the forms are locked with an explanation', () => {
  const html = authScreenView({ available: false, now });
  assert.match(html, /class="auth-notice" role="status"/);
  assert.equal((html.match(/<fieldset disabled>/g) || []).length, 2);
});

test('the teacher confirmation and the legal links are part of the screen', () => {
  const html = authScreenView({ now });
  assert.match(html, /Заявка отправлена/);
  assert.match(html, /data-auth-continue>Перейти на главную/);
  for (const page of ['privacy', 'terms']) assert.match(html, new RegExp(`href="/${page}\\.html" target="_blank" rel="noopener"`));
});
