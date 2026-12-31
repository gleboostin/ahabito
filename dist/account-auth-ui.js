import { esc, icon } from './ui.js';

const string = value => typeof value === 'string' ? value.trim() : '';
const errorView = error => string(error) ? `<p class="account-auth-error" role="alert">${esc(string(error))}</p>` : '';
const infoView = info => string(info) ? `<p class="account-auth-info" role="status" aria-live="polite">${esc(string(info))}</p>` : '';
export const authBrand = () => '<svg width="0" height="0" class="account-brand-filter" aria-hidden="true"><defs><filter id="auth-wordmark-ink" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values="0 0 0 0 .133 0 0 0 0 .169 0 0 0 0 .282 -1 -1 -1 0 2.3"/></filter></defs></svg><a class="account-auth-brand" href="#today" aria-label="Ahabito — главная"><img src="./assets/ahabito-wordmark.jpg" alt="Ahabito" width="1774" height="887"></a>';
export const authBackdrop = () => '';
const eyeIcon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/><path class="password-eye-slash" d="m4 4 16 16"/></svg>';
export const legalLinks = () => '<nav class="account-auth-legal" aria-label="Информация о сервисе"><a href="/privacy.html" target="_blank" rel="noopener">Конфиденциальность</a><a href="/terms.html" target="_blank" rel="noopener">Условия использования</a></nav>';

export function registrationProgress(step, total = 6) {
  return `<div class="registration-progress" aria-label="Регистрация, шаг ${step} из ${total}"><div role="progressbar" aria-label="Регистрация" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${step}"><span style="width:${Math.min(step,total)/total*100}%"></span></div><span>${step} / ${total}</span></div>`;
}
export function registrationFrame(content, {className = '', cardClass = '', toolbar = ''} = {}) {
  return `<div class="account-auth-page registration-quiz ${className}">${authBackdrop()}<main class="account-auth-main quiz-main" id="main-content" tabindex="-1"><section class="account-auth-card registration-card ${cardClass}">${authBrand()}${toolbar ? `<div class="registration-toolbar">${toolbar}</div>` : ''}${content}</section>${legalLinks()}</main></div>`;
}
export function registrationTransferView({busy = false, error = ''} = {}) {
  return registrationFrame(`<section class="quiz-stage"><h1>Перенести твои занятия?</h1><p class="quiz-lead">На этом устройстве есть прогресс без аккаунта. Его можно сохранить в новом аккаунте.</p>${errorView(error)}<div class="quiz-actions"><button type="button" class="button button-primary" data-action="auth-setup-import"${busy ? ' disabled' : ''}>${busy ? 'Переносим занятия…' : 'Перенести занятия'}</button><button type="button" class="button button-ghost" data-action="auth-setup-fresh"${busy ? ' disabled' : ''}>Продолжить без переноса</button></div><p class="account-auth-note">Копия без аккаунта останется в этом браузере.</p></section>`);
}
function usernameField(username, prefix = 'auth', hint = true) {
  return `<label class="account-auth-field" for="${prefix}-username"><span>Имя пользователя</span><input id="${prefix}-username" name="username" type="text" autocomplete="username" autocapitalize="none" spellcheck="false" maxlength="64" required value="${esc(string(username))}" placeholder="Например, Алия или alina_math"${hint ? ` aria-describedby="${prefix}-username-hint"` : ''}></label>${hint ? `<p class="account-auth-field-hint" id="${prefix}-username-hint">Можно имя на русском или латинице. От 2 до 32 символов. <span class="visually-hidden">Регистр не важен.</span></p>` : ''}`;
}

function passwordField({ current = false, name = 'password', prefix = 'auth', label = 'Пароль' } = {}) {
  const id = `${prefix}-${name}`;
  return `<div class="account-auth-field account-auth-password"><label for="${id}">${label}</label><div class="account-auth-password-control"><input id="${id}" name="${name}" type="password" autocomplete="${current ? 'current-password' : 'new-password'}" minlength="${current ? 1 : 12}" maxlength="128" required${current ? '' : ` aria-describedby="${prefix}-password-hint"`} placeholder="${current ? 'Введи пароль' : 'Придумай пароль'}"><button class="account-password-toggle" type="button" data-action="auth-toggle-password" aria-controls="${id}" aria-label="Показать пароль" aria-pressed="false">${eyeIcon}</button></div></div>${current ? '' : `<p class="account-auth-field-hint" id="${prefix}-password-hint">От 12 до 128 символов.</p>`}`;
}

/** Session discovery has no provider availability or sign-in choices yet. */
export function renderAuthLoading() {
  return `<div class="account-auth-page">${authBackdrop()}
    <main class="account-auth-main" id="main-content" tabindex="-1">
      <section class="account-auth-card account-auth-loading" aria-label="Загрузка Ahabito">${authBrand()}
        <p class="account-auth-status" role="status" aria-live="polite"><span class="account-auth-pulse" aria-hidden="true"></span>Открываем Ahabito…</p>
      </section>
    </main>
  </div>`;
}

/** Password strength from 0 to 4, shown while a new password is typed. */
export function passwordStrength(value) {
  if (typeof value !== 'string' || !value) return 0;
  let score = value.length >= 12 ? 1 : 0;
  if (score && value.length >= 16) score++;
  if (score && /[a-zа-яё]/u.test(value) && /[A-ZА-ЯЁ0-9]/u.test(value)) score++;
  if (score && /[^\p{L}\p{N}]/u.test(value)) score++;
  return Math.min(score, 4);
}
const strengthLabels = ['', 'Надёжность: слабый', 'Надёжность: средний', 'Надёжность: хороший', 'Надёжность: отличный'];
/** Live hints for the credential setup form on the account page. */
export function updateAuthLiveHints(form, edited = null) {
  // Editing a field clears only that field's stale server/validation message.
  const field = edited?.closest?.('.auth-field.is-invalid, fieldset.auth-grade.is-invalid');
  if (field) {
    field.classList?.remove('is-invalid');
    edited.removeAttribute?.('aria-invalid');
    field.querySelector?.('.auth-field-error')?.remove?.();
  }
  const password = form?.querySelector?.('[data-auth-live="password"]');
  if (password) {
    const value = typeof password.value === 'string' ? password.value : '';
    const score = passwordStrength(value);
    form.querySelector('[data-auth-strength]')?.setAttribute?.('data-auth-strength', String(score));
    const rule = form.querySelector('[data-auth-hint="password"]');
    rule?.classList?.toggle('is-met', value.length >= 12 && value.length <= 128);
    const label = form.querySelector('[data-auth-strength-label]');
    if (label) label.textContent = strengthLabels[score];
  }
}

/** Existing authenticated accounts add credentials without replacing learning data. */
export function accountCredentialsView({ user = null, busy = false, error = '', info = '', username } = {}) {
  if (!user || (string(user.username) && user.hasPassword === true)) return '';
  const hasPassword = user.hasPassword === true;
  const nickname = username === undefined ? user.username : username;
  return `<section class="account-credentials" aria-labelledby="account-credentials-title">
    <span class="account-auth-eyebrow">Вход в аккаунт</span>
    <h2 id="account-credentials-title">Добавь никнейм и пароль</h2>
    <p class="account-auth-lead">Используй их для следующего входа. Твои занятия и прогресс сохранятся.</p>
    ${infoView(info)}${errorView(error)}
    <form class="account-auth-form" data-auth-form="credentials" method="post" aria-busy="${busy}" novalidate><fieldset${busy ? ' disabled' : ''}>
      ${usernameField(nickname, 'credentials')}
      ${hasPassword ? passwordField({ current: true, name: 'currentPassword', prefix: 'credentials', label: 'Текущий пароль' }) : ''}
      ${passwordField({ prefix: 'credentials', label: hasPassword ? 'Новый пароль' : 'Пароль' })}
      <button type="submit" class="button button-primary"${busy ? ' disabled' : ''}>${busy ? 'Сохраняем…' : 'Сохранить данные для входа'}</button>
    </fieldset></form>
  </section>`;
}

const syncLabels = {
  idle: 'Аккаунт подключён',
  syncing: 'Сохраняем прогресс…',
  synced: 'Прогресс сохранён в аккаунте',
  offline: 'Нет соединения. Изменения остаются на этом устройстве.',
  error: 'Не удалось сохранить последние изменения в аккаунте.',
  pending: 'Изменения сохранены на устройстве. Отправляем в аккаунт…',
  loading: 'Загружаем прогресс…',
  conflict: 'Прогресс изменился на другом устройстве. Выбери, какую версию оставить.',
};

/** Pass the authenticated server user; this view never establishes identity or grants roles. */
export function accountIdentityView({ user = null, syncStatus = 'idle', error = '', busy = false } = {}) {
  if (!user) return `<section class="account-identity account-identity--guest" aria-labelledby="account-identity-title">
    <div class="account-identity-avatar" aria-hidden="true">${icon('user')}</div>
    <div class="account-identity-copy"><span class="account-auth-eyebrow">Учебный аккаунт</span><h2 id="account-identity-title">Без аккаунта</h2><p>Войди, чтобы продолжать занятия на других устройствах.</p></div>
    <div class="account-identity-actions"><a class="button button-primary" href="#auth">Войти в аккаунт</a></div>
    ${errorView(error)}
  </section>`;

  const name = string(user.username) || string(user.displayName) || string(user.name) || 'Ученик Ahabito';
  const status = Object.hasOwn(syncLabels, syncStatus) ? syncStatus : 'idle';
  const retry = ['error', 'offline'].includes(status);
  return `<section class="account-identity" aria-labelledby="account-identity-title">
    <div class="account-identity-avatar" aria-hidden="true">${esc(Array.from(name)[0].toLocaleUpperCase('ru'))}</div>
    <div class="account-identity-copy"><span class="account-auth-eyebrow">Аккаунт Ahabito</span><h2 id="account-identity-title">${esc(name)}</h2></div>
    <div class="account-identity-actions">${user.role === 'admin' ? `<a class="button button-ghost" href="#admin">Панель администратора ${icon('arrow')}</a>` : ''}<button type="button" class="text-link" data-action="auth-logout"${busy ? ' disabled' : ''}>${busy ? 'Выходим…' : 'Выйти'}</button></div>
    <div class="account-sync account-sync--${status}"><p role="status" aria-live="polite">${icon(status === 'synced' ? 'check' : status === 'syncing' ? 'clock' : 'review')}<span>${syncLabels[status]}</span></p>${retry ? `<button type="button" class="text-link" data-action="auth-sync-retry"${busy ? ' disabled' : ''}>Повторить</button>` : ''}</div>
    ${errorView(error)}
  </section>`;
}
