import { esc, icon } from './ui.js';
import { GRADES, GOALS, SOURCES } from './account-fields.js';
import { birthDateBounds } from './learner.js';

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

const fieldError = (id, message) => message ? `<p class="auth-field-error" id="${id}" role="alert">${esc(message)}</p>` : '';
const spinner = '<span class="auth-spinner" aria-hidden="true"></span>';

function authTabs(registering, busy) {
  const tab = (mode, label, selected) => `<button type="button" role="tab" class="auth-tab" aria-selected="${selected}"${selected ? '' : ` data-action="auth-mode" data-mode="${mode}"`}${busy && !selected ? ' disabled' : ''}>${label}</button>`;
  return `<div class="auth-tabs" role="tablist" aria-label="Вход или регистрация">${tab('login', 'Вход', !registering)}${tab('register', 'Регистрация', registering)}</div>`;
}

function authUsernameField(username, registering, error) {
  const describedBy = [registering ? 'auth-username-hint' : '', error ? 'auth-username-error' : ''].filter(Boolean).join(' ');
  return `<div class="account-auth-field auth-field${error ? ' is-invalid' : ''}">
    <label for="auth-username"><span>Имя пользователя</span></label>
    <input id="auth-username" name="username" type="text" autocomplete="username" autocapitalize="none" spellcheck="false" maxlength="64" required value="${esc(string(username))}" placeholder="${registering ? 'Например, Алия или alina_math' : 'Твой никнейм'}"${describedBy ? ` aria-describedby="${describedBy}"` : ''}${error ? ' aria-invalid="true"' : ''}${registering ? ' data-auth-live="username"' : ''}>
    ${fieldError('auth-username-error', error)}
    ${registering ? '<p class="account-auth-field-hint" id="auth-username-hint" data-auth-hint="username">Русские или латинские буквы, цифры, пробел, точка, _ и -. От 2 до 32 символов. <span class="visually-hidden">Регистр не важен.</span></p>' : ''}
  </div>`;
}

function authPasswordField(registering, error) {
  const describedBy = [registering ? 'auth-password-hint' : '', error ? 'auth-password-error' : ''].filter(Boolean).join(' ');
  return `<div class="account-auth-field account-auth-password auth-field${error ? ' is-invalid' : ''}">
    <label for="auth-password">Пароль</label>
    <div class="account-auth-password-control"><input id="auth-password" name="password" type="password" autocomplete="${registering ? 'new-password' : 'current-password'}" minlength="${registering ? 12 : 1}" maxlength="128" required placeholder="${registering ? 'Минимум 12 символов' : 'Введи пароль'}"${describedBy ? ` aria-describedby="${describedBy}"` : ''}${error ? ' aria-invalid="true"' : ''}${registering ? ' data-auth-live="password"' : ''}><button class="account-password-toggle" type="button" data-action="auth-toggle-password" aria-controls="auth-password" aria-label="Показать пароль" aria-pressed="false">${eyeIcon}</button></div>
    ${fieldError('auth-password-error', error)}
    ${registering ? `<div class="auth-strength" data-auth-strength="0" aria-hidden="true"><span></span><span></span><span></span><span></span></div>
    <p class="account-auth-field-hint auth-password-rule" id="auth-password-hint" data-auth-hint="password"><span class="auth-rule-mark" aria-hidden="true"></span><span>От 12 до 128 символов</span><span class="auth-strength-label" data-auth-strength-label></span></p>` : ''}
  </div>`;
}

const PROFILE_FIELDS = ['grade', 'birthDate', 'goal', 'source'];
/** Registration asks for the learner profile on the same screen as the credentials. */
// Registration is a short wizard: one question per step, «Далее» between
// them, and a single request at the end. Steps only show and hide parts of
// one form, so answers stay in the fields while the learner moves around.
export const REGISTER_STEPS = [
  { fields: ['username', 'password'], title: 'Придумай имя и пароль', lead: 'С ними ты будешь входить в Ahabito.' },
  { fields: ['grade'], title: 'В каком ты классе?', lead: 'Подберём программу твоего класса.' },
  { fields: ['birthDate'], title: 'Когда у тебя день рождения?', lead: 'Дату видишь только ты и администратор.' },
  { fields: ['goal'], title: 'Чего хочешь добиться?', lead: 'От цели зависит, с чего начнём.' },
  { fields: ['source'], title: 'Откуда ты о нас узнал?', lead: 'Последний вопрос — и короткий тест.' },
];
export const stepOfField = field => Math.max(0, REGISTER_STEPS.findIndex(step => step.fields.includes(field)));

function choiceCards(name, options, value, error, invalid, described) {
  return `<fieldset class="account-auth-field auth-field auth-choices${invalid}"${described}><legend class="sr-only">${name === 'goal' ? 'Цель' : 'Откуда ты о нас узнал'}</legend>
      <div class="auth-choices__list">${options.map(item => `<label class="auth-choice"><input type="radio" name="${name}" value="${esc(item.id)}"${value === item.id ? ' checked' : ''}><span><strong>${esc(item.label)}</strong>${item.description ? `<small>${esc(item.description)}</small>` : ''}</span></label>`).join('')}</div>
      ${fieldError(`auth-${name}-error`, error)}
    </fieldset>`;
}

function registerSteps({ username, profile = {}, errorField = '', error = '', active = 0 }) {
  const err = field => errorField === field ? error : '';
  const invalid = field => errorField === field ? ' is-invalid' : '';
  const described = field => errorField === field ? ` aria-describedby="auth-${field}-error" aria-invalid="true"` : '';
  const bounds = birthDateBounds();
  const bodies = [
    `<fieldset class="account-auth-field auth-field auth-choices"><legend>Я регистрируюсь как</legend><div class="auth-choices__list">
      <label class="auth-choice"><input type="radio" name="accountType" value="student"${profile.accountType !== 'teacher' ? ' checked' : ''}><span><strong>Ученик</strong><small>Учиться и присоединяться к классу</small></span></label>
      <label class="auth-choice"><input type="radio" name="accountType" value="teacher"${profile.accountType === 'teacher' ? ' checked' : ''}><span><strong>Учитель</strong><small>Создавать классы после подтверждения администратором</small></span></label>
    </div></fieldset>${authUsernameField(username, true, err('username'))}${authPasswordField(true, err('password'))}`,
    `<fieldset class="account-auth-field auth-field auth-grade${invalid('grade')}"${described('grade')}><legend class="sr-only">Класс</legend>
      <div class="auth-grade__options">${GRADES.map(grade => `<label><input type="radio" name="grade" value="${grade}"${Number(profile.grade) === grade ? ' checked' : ''}><span>${grade}</span></label>`).join('')}</div>
      ${fieldError('auth-grade-error', err('grade'))}
    </fieldset>`,
    `<div class="account-auth-field auth-field${invalid('birthDate')}">
      <label for="auth-birthDate" class="sr-only">Дата рождения</label>
      <input id="auth-birthDate" name="birthDate" type="date" required min="${bounds.min}" max="${bounds.max}" value="${esc(string(profile.birthDate))}"${described('birthDate')}>
      ${fieldError('auth-birthDate-error', err('birthDate'))}
    </div>`,
    choiceCards('goal', GOALS, profile.goal, err('goal'), invalid('goal'), described('goal')),
    choiceCards('source', SOURCES, profile.source, err('source'), invalid('source'), described('source')),
  ];
  return `<div class="auth-steps" data-auth-steps data-step="${active}">
      <div class="auth-stepper" aria-hidden="true"><span>Шаг <b data-auth-step-number>${active + 1}</b> из <b data-auth-step-total>${profile.accountType === 'teacher' ? 1 : REGISTER_STEPS.length}</b></span><div class="auth-stepper__bar"><i style="width:${(active + 1) / (profile.accountType === 'teacher' ? 1 : REGISTER_STEPS.length) * 100}%"></i></div></div>
      ${REGISTER_STEPS.map((step, index) => `<section class="auth-step" data-auth-step="${index}" aria-labelledby="auth-step-title-${index}"${index === active ? '' : ' hidden'}>
        <h2 class="auth-step__title" id="auth-step-title-${index}" tabindex="-1">${step.title}</h2>
        <p class="auth-step__lead">${step.lead}</p>
        ${bodies[index]}
      </section>`).join('')}
    </div>`;
}

/** Render nickname/password forms. Authentication belongs to the caller. */
export function renderAuth({ mode = 'login', busy = false, error = '', errorField = '', allowGuest = true, providers = {}, username = '', info = '', profile = {} } = {}) {
  const screen = mode === 'register' ? 'register' : 'login';
  const registering = screen === 'register';
  const available = providers?.username !== false;
  const locked = busy || !available;
  const inline = ['username', 'password', ...(registering ? PROFILE_FIELDS : [])].includes(errorField) ? errorField : '';
  const generalError = inline ? '' : error;
  const submitLabel = busy ? `${spinner}${registering ? 'Создаём аккаунт…' : 'Входим…'}` : registering ? 'Зарегистрироваться' : 'Войти';
  // After an error the wizard reopens on the step that holds the field, or on
  // the last step when the server rejected the whole request.
  const active = registering ? (profile.accountType === 'teacher' ? 0 : inline ? stepOfField(inline) : error ? REGISTER_STEPS.length - 1 : 0) : 0;
  const lastStep = profile.accountType === 'teacher' || active === REGISTER_STEPS.length - 1;
  return `<div class="account-auth-page auth-studio">${authBackdrop()}
    <main class="account-auth-main" id="main-content" tabindex="-1">
      <section class="account-auth-card auth-card" aria-labelledby="account-auth-title">
        ${authBrand()}
        ${authTabs(registering, busy)}
        <header class="auth-heading">
          <h1 id="account-auth-title">${registering ? 'Регистрация' : 'Вход'}</h1>
          ${registering ? '' : '<p class="account-auth-lead">Войди, чтобы продолжить занятия с того же места.</p>'}
        </header>
        ${available ? '' : `<p class="auth-notice" role="status">${registering ? 'Регистрация' : 'Вход'} по паролю сейчас отключён на сервере. Пока можно заниматься без аккаунта — прогресс сохранится в этом браузере.</p>`}
        ${infoView(info)}${errorView(generalError)}
        <form class="account-auth-form" data-auth-form="${screen}" method="post" aria-busy="${busy}" novalidate><fieldset${locked ? ' disabled' : ''}>
          ${registering ? registerSteps({ username, profile, errorField: inline, error, active }) : `${authUsernameField(username, false, inline === 'username' ? error : '')}${authPasswordField(false, inline === 'password' ? error : '')}`}
          ${registering ? `<div class="auth-step-actions">
            <button type="button" class="button button-ghost auth-step-back" data-action="register-step-back"${active === 0 ? ' hidden' : ''}${locked ? ' disabled' : ''}>Назад</button>
            <button type="button" class="button button-primary auth-submit auth-step-next" data-action="register-step-next"${lastStep ? ' hidden' : ''}${locked ? ' disabled' : ''}>Далее</button>
            <button type="submit" class="button button-primary auth-submit auth-step-finish"${lastStep ? '' : ' hidden'}${locked ? ' disabled' : ''}>${submitLabel}</button>
          </div>` : `<button type="submit" class="button button-primary auth-submit"${locked ? ' disabled' : ''}>${submitLabel}</button>`}
        </fieldset></form>
        ${registering ? '<p class="auth-terms">Нажимая «Зарегистрироваться», ты принимаешь <a href="/terms.html" target="_blank" rel="noopener">условия использования</a> и <a href="/privacy.html" target="_blank" rel="noopener">политику конфиденциальности</a>.</p>' : ''}
        <p class="account-auth-switch">${registering ? 'Уже есть аккаунт?' : 'Ещё нет аккаунта?'} <button type="button" data-action="auth-mode" data-mode="${registering ? 'login' : 'register'}"${busy ? ' disabled' : ''}>${registering ? 'Войти' : 'Зарегистрироваться'}</button></p>
        ${allowGuest ? `<div class="account-auth-guest"><span class="auth-divider"><span>или</span></span><button type="button" class="button button-ghost auth-guest-button" data-action="auth-guest"${busy ? ' disabled' : ''}>Продолжить без аккаунта</button><p>Прогресс останется только в этом браузере.</p></div>` : ''}
      </section>
      ${legalLinks()}
    </main>
  </div>`;
}

/** Live hints for the registration form; returns the rendered strength (0–4). */
export function passwordStrength(value) {
  if (typeof value !== 'string' || !value) return 0;
  let score = value.length >= 12 ? 1 : 0;
  if (score && value.length >= 16) score++;
  if (score && /[a-zа-яё]/u.test(value) && /[A-ZА-ЯЁ0-9]/u.test(value)) score++;
  if (score && /[^\p{L}\p{N}]/u.test(value)) score++;
  return Math.min(score, 4);
}
const strengthLabels = ['', 'Надёжность: слабый', 'Надёжность: средний', 'Надёжность: хороший', 'Надёжность: отличный'];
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
