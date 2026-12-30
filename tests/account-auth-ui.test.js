import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderAuth, renderAuthLoading, accountIdentityView, accountCredentialsView } from '../dist/account-auth-ui.js';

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

test('login has only nickname and current password, with a registration link', () => {
  const html = renderAuth({ username: 'My_Nick' });
  assert.deepEqual(inputNames(html), ['username', 'password']);
  assertNicknameField(html, false);
  assert.match(html, /data-auth-form="login" method="post"/);
  assert.match(html, /required value="My_Nick"/);
  assert.match(html, /name="password" type="password" autocomplete="current-password" minlength="1" maxlength="128" required/);
  assert.doesNotMatch(html, /data-mode="login"/);
  assert.match(html, /role="tab" class="auth-tab" aria-selected="true">Вход</);
  assert.match(html, /data-mode="register"[^>]*>Зарегистрироваться/);
  assert.match(html, /data-action="auth-toggle-password" aria-controls="auth-password" aria-label="Показать пароль" aria-pressed="false"/);
  noOldAuth(html);
});

const registerInputs = ['accountType', 'accountType', 'username', 'password', 'grade', 'grade', 'grade', 'grade', 'grade', 'birthDate', 'goal', 'goal', 'goal', 'goal', ...Array(8).fill('source')];
test('registration is a five-step wizard: one question per step, «Далее» between them, no email verification', () => {
  const html = renderAuth({ mode: 'register', providers: { username: true } });
  assert.deepEqual(inputNames(html), registerInputs);
  assert.equal((html.match(/<section class="auth-step" data-auth-step="/g) || []).length, 5);
  assert.equal((html.match(/data-auth-step="\d"[^>]*hidden/g) || []).length, 4, 'only the first step is visible');
  assert.match(html, /Шаг <b data-auth-step-number>1<\/b> из <b data-auth-step-total>5<\/b>/);
  assert.match(html, /name="accountType" value="student" checked/);
  assert.match(html, /name="accountType" value="teacher"/);
  assert.match(html, /data-action="register-step-next"[^>]*>Далее</);
  assert.match(html, /data-action="register-step-back" hidden/);
  assert.match(html, /class="button button-primary auth-submit auth-step-finish" hidden>Зарегистрироваться/);
  assert.match(html, /Откуда ты о нас узнал/);
  assert.match(html, /name="birthDate" type="date" required/);
  assertNicknameField(html);
  assert.match(html, /data-auth-form="register" method="post"/);
  assert.match(html, /name="password" type="password" autocomplete="new-password" minlength="12" maxlength="128" required/);
  assert.match(html, /От 12 до 128 символов/);
  assert.match(html, /data-mode="login"[^>]*>Войти/);
  assert.doesNotMatch(html, /confirmPassword|name="name"|name="code"/);
  noOldAuth(html);
});

test('legacy provider modes, pending identities and challenges cannot restore removed flows', () => {
  for (const mode of ['browser', 'telegram', 'google-password', 'verify-email', 'forgot-password', 'reset-password']) {
    const html = renderAuth({ mode, providers: { telegram: true, google: true, email: true, emailLogin: true },
      challenge: { telegramUrl: 'https://t.me/old_bot?start=login', code: '918273' },
      googlePending: { email: 'private@example.test', requiresPasswordSetup: true }, pendingEmail: 'private@example.test' });
    assert.deepEqual(inputNames(html), ['username', 'password']);
    assert.match(html, /data-auth-form="login"/);
    assert.doesNotMatch(html, /private@example|918273|https:\/\/t.me/);
    noOldAuth(html);
  }
});

test('username provider gating keeps a locked form with an explanation and no old providers', () => {
  for (const mode of ['login', 'register']) {
    const html = renderAuth({ mode, providers: { username: false, telegram: true, email: true, google: true } });
    assert.deepEqual(inputNames(html), mode === 'register' ? registerInputs : ['username', 'password']);
    assert.match(html, /<fieldset disabled>/);
    assert.match(html, mode === 'register' ? /data-action="register-step-next" disabled/ : /type="submit" class="button button-primary auth-submit" disabled/);
    assert.match(html, /по паролю сейчас отключён на сервере/);
    assert.match(html, /data-action="auth-guest"/);
    noOldAuth(html);
  }
});

test('guest entry explains browser storage and can be omitted', () => {
  const html = renderAuth();
  assert.match(html, /data-action="auth-guest"/);
  assert.match(html, /Прогресс останется только в этом браузере/);
  assert.doesNotMatch(renderAuth({ allowGuest: false }), /auth-guest/);
});

test('form values and feedback are escaped while password prefills are never rendered', () => {
  for (const mode of ['login', 'register']) {
    const html = renderAuth({ mode, username: '"><script>bad()</script>', error: '<img src=x>', info: '<b>Notice</b>', password: 'never-prefill-password' });
    assert.match(html, /&quot;&gt;&lt;script&gt;bad\(\)&lt;\/script&gt;/);
    assert.match(html, /&lt;img src=x&gt;/);
    assert.match(html, /&lt;b&gt;Notice&lt;\/b&gt;/);
    assert.doesNotMatch(html, /<script>|<img src=x>|<b>Notice|never-prefill-password/);
    assert.match(html, /role="alert"/);
    assert.match(html, /role="status" aria-live="polite"/);
    for (const input of html.match(/<input[^>]*type="password"[^>]*>/g)) assert.doesNotMatch(input, /value=/);
  }
});

test('busy auth forms prevent duplicate submits and mode switching', () => {
  const html = renderAuth({ mode: 'register', busy: true });
  assert.match(html, /data-auth-form="register" method="post" aria-busy="true"/);
  assert.match(html, /<fieldset disabled>/);
  assert.match(html, /type="submit" class="button button-primary auth-submit auth-step-finish" hidden disabled>/);
  assert.match(html, /data-action="register-step-next" disabled/);
  assert.match(html, /Создаём аккаунт…/);
  assert.match(html, /data-mode="login" disabled/);
  assert.doesNotMatch(html, /data-mode="register"/);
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

test('privacy and terms remain available in both public modes', () => {
  for (const mode of ['login', 'register']) {
    const html = renderAuth({ mode, busy: true, allowGuest: false });
    assert.match(html, /<nav class="account-auth-legal" aria-label="Информация о сервисе">/);
    for (const page of ['privacy', 'terms']) {
      assert.match(html, new RegExp(`href="/${page}\\.html" target="_blank" rel="noopener"`));
    }
  }
});

test('field errors render under their field and live hints rate passwords', async () => {
  const { passwordStrength } = await import('../dist/account-auth-ui.js');
  const taken = renderAuth({ mode: 'register', error: 'Такое имя уже занято.', errorField: 'username' });
  assert.match(taken, /id="auth-username"[^>]*aria-describedby="auth-username-hint auth-username-error"[^>]*aria-invalid="true"/);
  assert.match(taken, /<p class="auth-field-error" id="auth-username-error" role="alert">Такое имя уже занято\.<\/p>/);
  assert.doesNotMatch(taken, /class="account-auth-error"/);
  const general = renderAuth({ error: 'Никнейм или пароль не подошли.' });
  assert.match(general, /class="account-auth-error" role="alert"/);
  assert.doesNotMatch(general, /aria-invalid/);
  assert.equal(passwordStrength('short'), 0);
  assert.equal(passwordStrength('abcdefghijkl'), 1);
  assert.equal(passwordStrength('Matematika-2026!'), 4);
});

test('registration keeps entered profile answers and shows a profile error under its field', () => {
  const html = renderAuth({ mode: 'register', profile: { grade: 10, birthDate: '2009-02-01', goal: 'exams', source: '' }, error: 'Расскажи, откуда ты о нас узнал.', errorField: 'source' });
  assert.match(html, /value="10" checked/);
  assert.match(html, /value="2009-02-01"/);
  assert.match(html, /name="goal" value="exams" checked/);
  assert.match(html, /id="auth-source-error" role="alert">Расскажи, откуда ты о нас узнал\./);
  assert.match(html, /data-auth-step="4" aria-labelledby="auth-step-title-4">/, 'the wizard reopens on the step with the error');
  assert.match(html, /data-auth-step="0"[^>]*hidden/);
  const taken = renderAuth({ mode: 'register', username: 'Аня', error: 'Это имя уже занято.', errorField: 'username' });
  assert.match(taken, /data-auth-step="0" aria-labelledby="auth-step-title-0">/, 'a taken name sends the learner back to step one');
  assert.doesNotMatch(html, /class="account-auth-error"/);
});
