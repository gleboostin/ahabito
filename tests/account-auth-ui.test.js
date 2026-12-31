import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderAuthLoading, accountIdentityView, accountCredentialsView, passwordStrength } from '../dist/account-auth-ui.js';

const inputNames = html => [...html.matchAll(/<input\b[^>]*\bname="([^"]+)"/g)].map(match => match[1]);
// The «how did you hear about us» answers may name Telegram; that is not a login provider.
const noOldAuth = html => assert.doesNotMatch(html.replace(/<legend class="sr-only">Откуда ты о нас узнал<\/legend>[\s\S]*?<\/fieldset>/, ''), /Telegram|Google|[Ee]mail|почт|письм|auth-telegram|auth-google|auth-resend|forgot-password|reset-password|verify-email|google-password/);

function assertNicknameField(html, hint = true) {
  assert.match(html, /<span>Имя пользователя<\/span>/);
  assert.match(html, /name="username" type="text" autocomplete="username" autocapitalize="none" spellcheck="false" maxlength="64" required/);
  assert.doesNotMatch(html.match(/<input[^>]*name="username"[^>]*>/)[0], /pattern=|minlength=/);
  assert.match(html, /<form[^>]*novalidate/);
  if (hint) assert.match(html, /Регистр не важен/);
}

test('initial loading retains brand and status without a premature form', () => {
  const html = renderAuthLoading();
  assert.match(html, /alt="Ahabito"/);
  assert.match(html, /<main\b[^>]*id="main-content"/);
  assert.match(html, /role="status" aria-live="polite"[^>]*>[\s\S]*Открываем Ahabito…/);
  assert.doesNotMatch(html, /<form\b|<input\b|<button\b|недоступ|role="alert"/);
  noOldAuth(html);
});

test('legacy accounts without passwords can set their first nickname and password', () => {
  const html = accountCredentialsView({ user: { id: 'legacy', username: null, hasPassword: false } });
  assert.match(html, /data-auth-form="credentials" method="post"/);
  assert.deepEqual(inputNames(html), ['username', 'password']);
  assertNicknameField(html);
  assert.match(html, /autocomplete="new-password"/);
  assert.match(html, /Твои занятия и прогресс сохранятся/);
  assert.doesNotMatch(html, /currentPassword/);
  noOldAuth(html);
});

test('legacy accounts with a password must supply it before adding new credentials', () => {
  const html = accountCredentialsView({ user: { id: 'legacy', username: null, hasPassword: true }, username: 'New_Nick', busy: true });
  assert.deepEqual(inputNames(html), ['username', 'currentPassword', 'password']);
  assert.match(html, /required value="New_Nick"/);
  assert.match(html, /name="currentPassword" type="password" autocomplete="current-password" minlength="1" maxlength="128" required/);
  assert.match(html, /name="password" type="password" autocomplete="new-password" minlength="12" maxlength="128" required/);
  assert.match(html, /От 12 до 128 символов/);
  assert.match(html, /data-auth-form="credentials" method="post" aria-busy="true"/);
  assert.match(html, /<fieldset disabled>/);
  assert.match(html, /Сохраняем…/);
});

test('credentials setup is hidden for guests and complete accounts but retains existing nicknames when needed', () => {
  assert.equal(accountCredentialsView(), '');
  assert.equal(accountCredentialsView({ user: { username: 'done', hasPassword: true } }), '');
  const html = accountCredentialsView({ user: { username: 'existing', hasPassword: false } });
  assert.match(html, /required value="existing"/);
  assert.doesNotMatch(html, /currentPassword/);
});

test('credentials setup escapes errors and nicknames and never reflects secrets', () => {
  const html = accountCredentialsView({ user: { username: '<unsafe>', hasPassword: false }, error: '<script>x</script>', info: '<b>Saved</b>', password: 'new-secret', currentPassword: 'old-secret' });
  assert.match(html, /value="&lt;unsafe&gt;"/);
  assert.match(html, /&lt;script&gt;x&lt;\/script&gt;/);
  assert.match(html, /&lt;b&gt;Saved&lt;\/b&gt;/);
  assert.doesNotMatch(html, /<script>|<unsafe>|new-secret|old-secret/);
  for (const input of html.match(/<input[^>]*type="password"[^>]*>/g)) assert.doesNotMatch(input, /value=/);
});

test('identity prefers the verified server nickname and retains old display names as fallback', () => {
  const named = accountIdentityView({ user: { username: 'math_user', displayName: 'Old Name', telegramUsername: 'old_tg', email: 'old@example.test' } });
  assert.match(named, /<h2 id="account-identity-title">math_user<\/h2>/);
  assert.doesNotMatch(named, /Old Name|old_tg|old@example/);
  const fallback = accountIdentityView({ user: { displayName: '<Глеб> & "Имя"' }, error: '<script>bad()</script>' });
  assert.match(fallback, /&lt;Глеб&gt; &amp; &quot;Имя&quot;/);
  assert.match(fallback, /&lt;script&gt;bad\(\)&lt;\/script&gt;/);
  assert.doesNotMatch(fallback, /<script>/);
});

test('admin navigation still requires the explicit server role', () => {
  assert.match(accountIdentityView({ user: { username: 'admin_user', role: 'admin' } }), /href="#admin"/);
  for (const user of [{ username: 'admin' }, { isAdmin: true }, { role: 'Admin' }, { role: '<admin>' }, { role: 'learner' }]) {
    assert.doesNotMatch(accountIdentityView({ user }), /href="#admin"/);
  }
});

test('account sync claims completion only when confirmed and keeps retry and logout controls', () => {
  const user = { username: 'math_user' };
  assert.match(accountIdentityView({ user, syncStatus: 'synced' }), /Прогресс сохранён в аккаунте/);
  assert.match(accountIdentityView({ user, syncStatus: 'syncing' }), /Сохраняем прогресс…/);
  for (const syncStatus of ['offline', 'error']) {
    const html = accountIdentityView({ user, syncStatus });
    assert.match(html, /data-action="auth-sync-retry"/);
    assert.doesNotMatch(html, /Прогресс сохранён/);
  }
  const html = accountIdentityView({ user, syncStatus: '<img onerror=x>', busy: true });
  assert.match(html, /account-sync--idle/);
  assert.match(html, /data-action="auth-logout" disabled/);
  assert.doesNotMatch(html, /<img onerror=x>/);
});

test('guest identity offers login without authenticated controls', () => {
  const html = accountIdentityView();
  assert.match(html, /Без аккаунта/);
  assert.match(html, /href="#auth"/);
  assert.doesNotMatch(html, /auth-logout|auth-sync-retry|#admin|Прогресс сохранён/);
});


test('password strength rates new passwords from 0 to 4', () => {
  assert.equal(passwordStrength('short'), 0);
  assert.equal(passwordStrength('abcdefghijkl'), 1);
  assert.equal(passwordStrength('Matematika-2026!'), 4);
});
