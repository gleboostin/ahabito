// The sign-in and registration screen. It renders once and then changes only
// the parts that need it, so typed answers and focus survive validation.
// Passwords stay in their fields and in the request body, never in state.
import { esc } from './ui.js';
import { normalizeUsername, formatUsername } from './username.js';
import { GRADES, GOALS, SOURCES } from './account-fields.js';
import { accountError } from './account-flow.js';
import { authBrand, legalLinks, passwordStrength } from './account-auth-ui.js';
import { MESSAGES, loginErrors, usernameErrors, registerErrors, stepErrors, stepsFor, stepOfField, firstErrorField,
  registrationBirthBounds, accountTypeOf, PASSWORD_MIN, PASSWORD_MAX, TEACHER_NAME_MAX, SCHOOL_MAX } from './auth-validation.js';

const eyeIcon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/><path class="password-eye-slash" d="m4 4 16 16"/></svg>';
const spinner = '<span class="auth-spinner" aria-hidden="true"></span>';
const strengthLabels = ['', 'Надёжность: слабый', 'Надёжность: средний', 'Надёжность: хороший', 'Надёжность: отличный'];
const meaningful = state => Boolean(state?.learner?.onboarded || Object.keys(state?.progress || {}).length || state?.xp > 0 || state?.activity?.length);
const LOGIN_FAILED = 'Никнейм или пароль не подошли. Проверь и попробуй ещё раз.';

const STEP_COPY = {
  'student-0': ['Создай аккаунт', 'С никнеймом и паролем ты будешь входить в Ahabito.'],
  'student-1': ['Класс и возраст', 'Подберём программу твоего класса.'],
  'student-2': ['Цель', 'Последний шаг — и короткий тест знаний.'],
  'teacher-0': ['Создай аккаунт', 'С никнеймом и паролем ты будешь входить в Ahabito.'],
  'teacher-1': ['Как представить тебя ученикам', 'Администратор проверит заявку и откроет создание классов.'],
};

function textField({ id, name, label, value = '', type = 'text', autocomplete = 'off', placeholder = '', hint = '', maxlength = 64, optional = false, extra = '' }) {
  const describedBy = hint ? ` aria-describedby="${id}-hint"` : '';
  return `<div class="account-auth-field auth-field" data-field="${name}">
    <label for="${id}"><span>${label}</span>${optional ? ' <small class="auth-optional">необязательно</small>' : ''}</label>
    <input id="${id}" name="${name}" type="${type}" autocomplete="${autocomplete}" maxlength="${maxlength}" value="${esc(value)}" placeholder="${esc(placeholder)}"${describedBy}${extra}>
    ${hint ? `<p class="account-auth-field-hint" id="${id}-hint">${hint}</p>` : ''}
  </div>`;
}

function passwordField({ id, current }) {
  return `<div class="account-auth-field account-auth-password auth-field" data-field="password">
    <label for="${id}">Пароль</label>
    <div class="account-auth-password-control"><input id="${id}" name="password" type="password" autocomplete="${current ? 'current-password' : 'new-password'}" maxlength="${PASSWORD_MAX}" placeholder="${current ? 'Введи пароль' : `Минимум ${PASSWORD_MIN} символов`}"${current ? '' : ` aria-describedby="${id}-hint" data-auth-strength-input`}><button class="account-password-toggle" type="button" data-action="auth-toggle-password" aria-controls="${id}" aria-label="Показать пароль" aria-pressed="false">${eyeIcon}</button></div>
    ${current ? '' : `<div class="auth-strength" data-auth-strength="0" aria-hidden="true"><span></span><span></span><span></span><span></span></div>
    <p class="account-auth-field-hint auth-password-rule" id="${id}-hint" data-auth-password-rule><span class="auth-rule-mark" aria-hidden="true"></span><span>От ${PASSWORD_MIN} до ${PASSWORD_MAX} символов</span><span class="auth-strength-label" data-auth-strength-label></span></p>`}
  </div>`;
}

function choiceList(name, legend, options, value, { compact = false } = {}) {
  return `<fieldset class="account-auth-field auth-field auth-choices${compact ? ' auth-choices--compact' : ''}" data-field="${name}"><legend>${legend}</legend>
    <div class="auth-choices__list">${options.map(item => `<label class="auth-choice"><input type="radio" name="${name}" value="${esc(item.id)}"${value === item.id ? ' checked' : ''}><span><strong>${esc(item.label)}</strong>${item.description ? `<small>${esc(item.description)}</small>` : ''}</span></label>`).join('')}</div>
  </fieldset>`;
}

function stepSection(key, index, body, hidden) {
  const [title, lead] = STEP_COPY[key];
  const forType = key.split('-')[0];
  return `<section class="auth-step" data-auth-step="${index}"${index ? ` data-for="${forType}"` : ''} aria-labelledby="auth-step-title-${key}"${hidden ? ' hidden' : ''}>
    <h2 class="auth-step__title" id="auth-step-title-${key}" tabindex="-1"${index === 0 ? ' data-step-title-shared' : ''}>${title}</h2>
    <p class="auth-step__lead">${lead}</p>
    ${body}
  </section>`;
}

/** Static markup of the screen. `prefill` comes from the guest profile. */
export function authScreenView({ mode = 'login', available = true, allowGuest = true, prefill = {}, guestProgress = false, now = new Date() } = {}) {
  const registering = mode === 'register';
  const bounds = registrationBirthBounds(now);
  const grade = GRADES.includes(Number(prefill.grade)) ? Number(prefill.grade) : null;
  const tab = (id, label, selected) => `<button type="button" role="tab" class="auth-tab" id="auth-tab-${id}" aria-controls="auth-panel-${id}" aria-selected="${selected}" tabindex="${selected ? 0 : -1}" data-auth-tab="${id}">${label}</button>`;
  const lock = available ? '' : ' disabled';
  const credentials = `<fieldset class="account-auth-field auth-field auth-choices auth-role" data-field="accountType"><legend>Я регистрируюсь как</legend><div class="auth-choices__list auth-role__list">
      <label class="auth-choice"><input type="radio" name="accountType" value="student" checked><span><strong>Ученик</strong><small>Учиться и вступать в классы</small></span></label>
      <label class="auth-choice"><input type="radio" name="accountType" value="teacher"><span><strong>Учитель</strong><small>Вести классы после проверки</small></span></label>
    </div></fieldset>
    ${textField({ id: 'reg-username', name: 'username', label: 'Никнейм', value: prefill.username || '', autocomplete: 'username', placeholder: 'Например, Алия или alina_math', hint: 'Русские или латинские буквы, цифры, пробел, точка, _ и -. От 2 до 32 символов.', extra: ' autocapitalize="none" spellcheck="false" data-auth-username-live' })}
    <p class="auth-field-status" data-auth-username-status aria-live="polite"></p>
    ${passwordField({ id: 'reg-password', current: false })}`;
  const studentGrade = `<fieldset class="account-auth-field auth-field auth-grade" data-field="grade"><legend>Класс</legend>
      <div class="auth-grade__options">${GRADES.map(value => `<label><input type="radio" name="grade" value="${value}"${grade === value ? ' checked' : ''}><span>${value}</span></label>`).join('')}</div>
    </fieldset>
    <div class="account-auth-field auth-field" data-field="birthDate">
      <label for="reg-birthDate"><span>Дата рождения</span></label>
      <input id="reg-birthDate" name="birthDate" type="date" autocomplete="bday" min="${bounds.min}" max="${bounds.max}" aria-describedby="reg-birthDate-hint">
      <p class="account-auth-field-hint" id="reg-birthDate-hint">Регистрироваться можно с 8 лет. Дату видишь только ты и администратор.</p>
    </div>`;
  const studentGoal = `${choiceList('goal', 'Чего хочешь добиться?', GOALS, GOALS.some(item => item.id === prefill.goal) ? prefill.goal : '', { compact: true })}
    <div class="account-auth-field auth-field" data-field="source">
      <label for="reg-source"><span>Откуда ты о нас узнал?</span></label>
      <select id="reg-source" name="source" required><option value="" selected disabled>Выбери вариант</option>${SOURCES.map(item => `<option value="${esc(item.id)}">${esc(item.label)}</option>`).join('')}</select>
    </div>
    ${guestProgress ? `<label class="auth-check" data-field="importGuest"><input type="checkbox" name="importGuest" value="1" checked><span><strong>Перенести мои занятия</strong><small>Уроки и очки, пройденные без аккаунта в этом браузере, сохранятся в новом аккаунте.</small></span></label>` : ''}`;
  const teacherProfile = `${textField({ id: 'reg-displayName', name: 'displayName', label: 'Имя для учеников', autocomplete: 'name', placeholder: 'Например, Анна Петровна', maxlength: TEACHER_NAME_MAX })}
    ${textField({ id: 'reg-school', name: 'school', label: 'Школа', autocomplete: 'organization', placeholder: 'Например, школа № 7, Алматы', maxlength: SCHOOL_MAX, optional: true })}`;

  return `<div class="account-auth-page auth-studio">
    <main class="account-auth-main" id="main-content" tabindex="-1">
      <section class="account-auth-card auth-card" aria-label="Вход и регистрация" data-auth-screen>
        ${authBrand()}
        <div class="auth-tabs" role="tablist" aria-label="Вход или регистрация" data-auth-tabs>${tab('login', 'Вход', !registering)}${tab('register', 'Регистрация', registering)}</div>
        ${available ? '' : '<p class="auth-notice" role="status">Вход по паролю сейчас отключён на сервере. Пока можно заниматься без аккаунта — прогресс сохранится в этом браузере.</p>'}
        <div class="auth-alert-slot" data-auth-alert></div>

        <section class="auth-panel" id="auth-panel-login" role="tabpanel" aria-labelledby="auth-tab-login" data-auth-panel="login"${registering ? ' hidden' : ''}>
          <header class="auth-heading"><h1 tabindex="-1">Вход</h1><p class="account-auth-lead">Войди, чтобы продолжить занятия с того же места.</p></header>
          <form class="account-auth-form" data-auth-form="login" method="post" novalidate><fieldset${lock}>
            ${textField({ id: 'login-username', name: 'username', label: 'Никнейм', autocomplete: 'username', placeholder: 'Твой никнейм', extra: ' autocapitalize="none" spellcheck="false"' })}
            ${passwordField({ id: 'login-password', current: true })}
            <button type="submit" class="button button-primary auth-submit" data-auth-submit>Войти</button>
          </fieldset></form>
          <p class="account-auth-switch">Ещё нет аккаунта? <button type="button" data-auth-tab="register">Зарегистрироваться</button></p>
        </section>

        <section class="auth-panel" id="auth-panel-register" role="tabpanel" aria-labelledby="auth-tab-register" data-auth-panel="register"${registering ? '' : ' hidden'}>
          <header class="auth-heading"><h1 tabindex="-1">Регистрация</h1></header>
          <form class="account-auth-form" data-auth-form="register" method="post" novalidate><fieldset${lock}>
            <div class="auth-steps" data-auth-steps data-step="0" data-account-type="student">
              <div class="auth-stepper" aria-hidden="true"><span>Шаг <b data-auth-step-number>1</b> из <b data-auth-step-total>3</b></span><div class="auth-stepper__bar"><i style="width:33.3333%"></i></div></div>
              <p class="sr-only" aria-live="polite" data-auth-step-announce></p>
              ${stepSection('student-0', 0, credentials, false)}
              ${stepSection('student-1', 1, studentGrade, true)}
              ${stepSection('student-2', 2, studentGoal, true)}
              ${stepSection('teacher-1', 1, teacherProfile, true)}
            </div>
            <div class="auth-step-actions">
              <button type="button" class="button button-ghost auth-step-back" data-auth-back hidden>Назад</button>
              <button type="button" class="button button-primary auth-submit auth-step-next" data-auth-next>Далее</button>
              <button type="submit" class="button button-primary auth-submit auth-step-finish" data-auth-submit hidden>Зарегистрироваться</button>
            </div>
          </fieldset></form>
          <p class="auth-terms">Нажимая «Зарегистрироваться», ты принимаешь <a href="/terms.html" target="_blank" rel="noopener">условия использования</a> и <a href="/privacy.html" target="_blank" rel="noopener">политику конфиденциальности</a>.</p>
          <p class="account-auth-switch">Уже есть аккаунт? <button type="button" data-auth-tab="login">Войти</button></p>
        </section>

        <section class="auth-panel auth-done" data-auth-panel="done" hidden aria-labelledby="auth-done-title">
          <div class="auth-done__mark" aria-hidden="true">✓</div>
          <h1 id="auth-done-title" tabindex="-1">Заявка отправлена</h1>
          <p class="account-auth-lead">Аккаунт учителя создан. Администратор проверит заявку — после подтверждения в разделе «Мои классы» появится создание классов. Пока можно пользоваться Ahabito как обычно.</p>
          <button type="button" class="button button-primary auth-submit" data-auth-continue>Перейти на главную</button>
        </section>

        ${allowGuest ? `<div class="account-auth-guest" data-auth-guest-block><span class="auth-divider"><span>или</span></span><button type="button" class="button button-ghost auth-guest-button" data-action="auth-guest">Продолжить без аккаунта</button><p>Прогресс останется только в этом браузере.</p></div>` : ''}
      </section>
      ${legalLinks()}
    </main>
  </div>`;
}

/** Guest answers that may be carried into the registration form. */
export function guestPrefill(state) {
  const profile = state?.learner?.profile || null;
  const name = profile?.name ? formatUsername(profile.name) : null;
  return { username: name && normalizeUsername(name) ? name : '', grade: profile?.grade ?? null, goal: profile?.goal ?? '' };
}

export function createAuthScreen({ client, getGuestState = () => null, onAuthenticated = () => {}, now = () => new Date(), debounceMs = 400 } = {}) {
  let card = null, controller = null, timer = null, busy = false, destroyed = false;
  let check = { value: '', state: 'idle', promise: null };

  const $ = selector => card?.querySelector(selector) ?? null;
  const form = mode => $(`form[data-auth-form="${mode}"]`);
  const steps = () => $('[data-auth-steps]');
  const accountType = () => accountTypeOf(form('register')?.querySelector('input[name="accountType"]:checked')?.value);
  const step = () => Number(steps()?.dataset.step || 0);
  const activeMode = () => $('[data-auth-panel="register"]')?.hidden === false ? 'register' : 'login';

  function values(mode) {
    const data = Object.fromEntries(new FormData(form(mode)));
    if (mode === 'register') data.accountType = accountTypeOf(data.accountType);
    return data;
  }

  // ----- messages -----
  function alertMessage(message) {
    const slot = $('[data-auth-alert]');
    if (!slot) return;
    slot.innerHTML = message ? `<p class="account-auth-error" role="alert">${esc(message)}</p>` : '';
  }
  function fieldHolder(scope, field) { return scope?.querySelector(`[data-field="${field}"]`) ?? null; }
  function clearField(scope, field) {
    const holder = fieldHolder(scope, field);
    if (!holder) return;
    holder.classList.remove('is-invalid');
    holder.querySelector('.auth-field-error')?.remove();
    for (const control of holder.querySelectorAll('input, select')) {
      control.removeAttribute('aria-invalid');
      const described = (control.getAttribute('aria-describedby') || '').split(' ').filter(id => id && !id.endsWith('-error'));
      if (described.length) control.setAttribute('aria-describedby', described.join(' ')); else control.removeAttribute('aria-describedby');
    }
  }
  function showField(scope, field, message) {
    const holder = fieldHolder(scope, field);
    if (!holder) return false;
    clearField(scope, field);
    holder.classList.add('is-invalid');
    const prefix = scope.dataset.authForm === 'login' ? 'login' : 'reg';
    const error = card.ownerDocument.createElement('p');
    error.className = 'auth-field-error';
    error.id = `${prefix}-${field}-error`;
    error.textContent = message;
    const anchor = holder.querySelector('.account-auth-password-control') ?? holder.querySelector('.auth-grade__options, .auth-choices__list') ?? holder.querySelector('input, select');
    anchor.after(error);
    for (const control of holder.querySelectorAll('input, select')) {
      control.setAttribute('aria-invalid', 'true');
      const described = new Set((control.getAttribute('aria-describedby') || '').split(' ').filter(Boolean));
      described.add(error.id);
      control.setAttribute('aria-describedby', [...described].join(' '));
    }
    return true;
  }
  function focusField(scope, field) {
    const holder = fieldHolder(scope, field);
    const control = holder?.querySelector('input:checked') ?? holder?.querySelector('input:not([type="hidden"]), select');
    control?.focus({ preventScroll: false });
  }
  /** Shows each message under its field and focuses the first one. */
  function showErrors(mode, errors, order) {
    const scope = form(mode);
    for (const field of Object.keys(errors)) showField(scope, field, errors[field]);
    const first = order(errors);
    if (first) focusField(scope, first);
  }

  // ----- tabs -----
  function show(mode = 'login', { focus = false } = {}) {
    if (!card) return;
    const registering = mode === 'register';
    for (const name of ['login', 'register']) {
      const selected = (name === 'register') === registering;
      const tabButton = $(`#auth-tab-${name}`);
      tabButton?.setAttribute('aria-selected', String(selected));
      tabButton?.setAttribute('tabindex', selected ? '0' : '-1');
      const panel = $(`[data-auth-panel="${name}"]`);
      if (panel) panel.hidden = !selected;
    }
    // Leaving a tab drops its password and errors; nicknames never cross tabs.
    const left = form(registering ? 'login' : 'register');
    left?.querySelectorAll('input[type="password"]').forEach(input => { input.value = ''; });
    left?.querySelectorAll('[data-field]').forEach(holder => clearField(left, holder.dataset.field));
    alertMessage('');
    (card.ownerDocument || globalThis.document).title = `${registering ? 'Регистрация' : 'Вход'} · Ahabito`;
    if (focus) form(mode)?.querySelector('input:not([type="radio"]):not([type="checkbox"])')?.focus();
  }

  // ----- registration steps -----
  function applyStep(next, { focus = true } = {}) {
    const holder = steps();
    if (!holder) return;
    const type = accountType(), total = stepsFor(type).length;
    next = Math.max(0, Math.min(total - 1, next));
    const direction = next >= step() ? 'forward' : 'back';
    holder.dataset.step = String(next);
    holder.dataset.accountType = type;
    for (const section of holder.querySelectorAll('[data-auth-step]')) {
      const visible = Number(section.dataset.authStep) === next && (!section.dataset.for || section.dataset.for === type);
      const was = !section.hidden;
      section.hidden = !visible;
      section.classList.remove('is-entering-forward', 'is-entering-back');
      if (visible && !was) { void section.offsetWidth; section.classList.add(`is-entering-${direction}`); }
    }
    holder.querySelector('[data-auth-step-number]').textContent = String(next + 1);
    holder.querySelector('[data-auth-step-total]').textContent = String(total);
    holder.querySelector('.auth-stepper__bar i').style.width = `${(next + 1) / total * 100}%`;
    const title = holder.querySelector(`[data-auth-step]:not([hidden]) .auth-step__title`);
    const announce = holder.querySelector('[data-auth-step-announce]');
    if (announce) announce.textContent = `Шаг ${next + 1} из ${total}: ${title?.textContent || ''}`;
    $('[data-auth-back]').hidden = next === 0;
    $('[data-auth-next]').hidden = next === total - 1;
    $('[data-auth-submit][type="submit"].auth-step-finish').hidden = next !== total - 1;
    if (focus && next > 0) {
      const section = holder.querySelector('[data-auth-step]:not([hidden])');
      (section?.querySelector('input:checked') ?? section?.querySelector('input:not([type="checkbox"]), select') ?? title)?.focus({ preventScroll: true });
    }
  }

  async function nextStep() {
    if (busy) return false;
    const current = step(), data = values('register'), scope = form('register');
    for (const field of stepsFor(data.accountType)[current]) clearField(scope, field);
    const errors = stepErrors(data.accountType, current, data, now());
    if (current === 0 && !errors.username) {
      const result = await availability(data.username, { immediate: true });
      if (destroyed) return false;
      if (result === 'taken') errors.username = MESSAGES.usernameTaken;
    }
    if (Object.keys(errors).length) { showErrors('register', errors, found => firstErrorField(data.accountType, found)); return false; }
    applyStep(current + 1);
    return true;
  }

  // ----- live nickname check -----
  function setStatus(text, tone = '') {
    const status = $('[data-auth-username-status]');
    if (!status) return;
    status.textContent = text;
    status.dataset.tone = tone;
  }
  function availability(value, { immediate = false } = {}) {
    const normalized = normalizeUsername(value);
    if (!normalized) return Promise.resolve('invalid');
    if (check.value === normalized && check.promise) return check.promise;
    clearTimeout(timer);
    controller?.abort();
    controller = new AbortController();
    const signal = controller.signal;
    check = { value: normalized, state: 'checking', promise: null };
    setStatus('Проверяем никнейм…');
    check.promise = (async () => {
      try {
        const result = await client.api(`/api/auth/username/available?username=${encodeURIComponent(value)}`, { signal });
        if (signal.aborted || check.value !== normalized) return 'stale';
        check.state = result.available ? 'free' : result.error === 'username_taken' ? 'taken' : 'invalid';
        if (result.available) setStatus('Никнейм свободен', 'ok');
        else { setStatus(''); showField(form('register'), 'username', result.message || MESSAGES.usernameTaken); }
        return check.state;
      } catch {
        // Offline or rate limited: the registration request checks it again.
        if (check.value === normalized) { check = { value: '', state: 'idle', promise: null }; setStatus(''); }
        return 'unknown';
      }
    })();
    if (immediate) return check.promise;
    return check.promise;
  }
  function scheduleAvailability(input) {
    clearTimeout(timer);
    controller?.abort();
    check = { value: '', state: 'idle', promise: null };
    setStatus('');
    const value = input.value;
    if (!value.trim()) return;
    timer = setTimeout(() => {
      if (destroyed) return;
      const local = usernameErrors(value).username;
      if (local) { if (Array.from(value.trim()).length >= 2) showField(form('register'), 'username', local); return; }
      void availability(value);
    }, debounceMs);
  }

  function updateStrength() {
    const input = $('[data-auth-strength-input]');
    if (!input) return;
    const value = input.value, score = passwordStrength(value);
    $('[data-auth-strength]')?.setAttribute('data-auth-strength', String(score));
    $('[data-auth-password-rule]')?.classList.toggle('is-met', value.length >= PASSWORD_MIN && value.length <= PASSWORD_MAX);
    const label = $('[data-auth-strength-label]');
    if (label) label.textContent = strengthLabels[score];
  }

  // ----- requests -----
  function setBusy(mode, value) {
    busy = value;
    const scope = form(mode);
    if (!scope) return;
    scope.setAttribute('aria-busy', String(value));
    scope.querySelector('fieldset').disabled = value;
    card.querySelectorAll('[data-auth-tab], [data-action="auth-guest"]').forEach(button => { button.disabled = value; });
    const submit = scope.querySelector('[data-auth-submit]');
    if (submit) submit.innerHTML = value ? `${spinner}${mode === 'register' ? 'Создаём аккаунт…' : 'Входим…'}` : mode === 'register' ? 'Зарегистрироваться' : 'Войти';
  }
  function requestFailure(mode, error) {
    const code = error?.code, fields = error?.data?.fields || error?.details;
    if (code === 'rate_limited') {
      const seconds = Number(error?.data?.retryAfter);
      return alertMessage(seconds > 0 ? `Слишком много попыток. Попробуй снова через ${seconds < 90 ? `${seconds} с` : `${Math.ceil(seconds / 60)} мин`}.` : accountError(error));
    }
    if (mode === 'login') {
      if (fields && typeof fields === 'object') return showErrors('login', fields, found => ['username', 'password'].find(field => found[field]));
      if (code === 'invalid_credentials') {
        const password = form('login').querySelector('input[name="password"]');
        password.value = '';
        alertMessage(LOGIN_FAILED);
        password.focus();
        return;
      }
      return alertMessage(accountError(error));
    }
    const type = accountType();
    const errors = fields && typeof fields === 'object' ? fields : code === 'username_taken' ? { username: MESSAGES.usernameTaken } : null;
    if (errors) {
      // A server answer about one field reopens the step that holds it.
      const first = firstErrorField(type, errors);
      applyStep(stepOfField(type, first), { focus: false });
      const visible = Object.fromEntries(Object.entries(errors).filter(([field]) => stepOfField(type, field) === step()));
      showErrors('register', visible, found => firstErrorField(type, found));
      if (code === 'username_taken') { check = { value: '', state: 'idle', promise: null }; setStatus(''); }
      return;
    }
    if (code === 'invalid_progress') return alertMessage('Не удалось перенести занятия. Сними галочку «Перенести мои занятия» или обнови страницу.');
    if (code === 'already_signed_in') return alertMessage('Ты уже вошёл в аккаунт. Выйди из него, чтобы создать новый.');
    alertMessage(accountError(error));
  }

  async function submitLogin() {
    if (busy) return;
    const scope = form('login'), data = values('login');
    alertMessage('');
    ['username', 'password'].forEach(field => clearField(scope, field));
    const errors = loginErrors(data);
    if (Object.keys(errors).length) return showErrors('login', errors, found => ['username', 'password'].find(field => found[field]));
    setBusy('login', true);
    try {
      const result = await client.api('/api/auth/username/login', { method: 'POST', body: { username: normalizeUsername(data.username), password: data.password } });
      if (destroyed) return;
      const adopted = await client.adoptSession(result);
      if (destroyed) return;
      if (adopted?.user?.id !== result?.user?.id) throw Object.assign(new Error('unauthorized'), { code: 'unauthorized' });
      setBusy('login', false);
      onAuthenticated({ mode: 'login', user: adopted.user });
    } catch (error) {
      if (destroyed) return;
      setBusy('login', false);
      requestFailure('login', error);
    }
  }

  async function submitRegister() {
    if (busy) return;
    const data = values('register'), type = data.accountType, scope = form('register');
    alertMessage('');
    stepsFor(type).flat().forEach(field => clearField(scope, field));
    const errors = registerErrors(data, now());
    if (Object.keys(errors).length) {
      const first = firstErrorField(type, errors);
      applyStep(stepOfField(type, first), { focus: false });
      const visible = Object.fromEntries(Object.entries(errors).filter(([field]) => stepOfField(type, field) === step()));
      return showErrors('register', visible, found => firstErrorField(type, found));
    }
    const guest = type === 'student' && data.importGuest ? getGuestState() : null;
    const body = type === 'teacher'
      ? { username: formatUsername(data.username), password: data.password, accountType: 'teacher', displayName: data.displayName, school: data.school || '' }
      : { username: formatUsername(data.username), password: data.password, accountType: 'student', grade: Number(data.grade), birthDate: data.birthDate,
        goal: data.goal, source: data.source, ...(guest && meaningful(guest) ? { importGuest: guest } : {}) };
    setBusy('register', true);
    try {
      const result = await client.api('/api/auth/username/register', { method: 'POST', body });
      if (destroyed) return;
      const adopted = await client.adoptSession(result);
      if (destroyed) return;
      if (adopted?.user?.id !== result?.user?.id) throw Object.assign(new Error('unauthorized'), { code: 'unauthorized' });
      setBusy('register', false);
      const outcome = { mode: 'register', user: adopted.user, imported: Boolean(body.importGuest) };
      if (type === 'teacher') return showTeacherDone(outcome);
      onAuthenticated(outcome);
    } catch (error) {
      if (destroyed) return;
      setBusy('register', false);
      requestFailure('register', error);
    }
  }

  function showTeacherDone(outcome) {
    for (const node of card.querySelectorAll('[data-auth-panel], [data-auth-tabs], [data-auth-guest-block]')) node.hidden = node.dataset.authPanel !== 'done';
    alertMessage('');
    (card.ownerDocument || globalThis.document).title = 'Заявка отправлена · Ahabito';
    const done = $('[data-auth-panel="done"]');
    done.querySelector('[data-auth-continue]').addEventListener('click', () => onAuthenticated(outcome), { once: true });
    done.querySelector('h1')?.focus();
  }

  // ----- events -----
  function onClick(event) {
    const target = event.target.closest?.('button');
    if (!target || target.disabled || !card.contains(target)) return;
    if (target.dataset.authTab) { event.preventDefault(); show(target.dataset.authTab, { focus: true }); }
    else if (target.hasAttribute('data-auth-next')) { event.preventDefault(); void nextStep(); }
    else if (target.hasAttribute('data-auth-back')) { event.preventDefault(); applyStep(step() - 1); }
  }
  function onKeydown(event) {
    // Arrow keys move between the two tabs, as in a standard tablist.
    if (!event.target.matches?.('[role="tab"]') || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const next = activeMode() === 'login' ? 'register' : 'login';
    show(next);
    $(`#auth-tab-${next}`)?.focus();
  }
  function onInput(event) {
    const control = event.target, scope = control.form;
    if (!scope || !card.contains(scope)) return;
    const holder = control.closest('[data-field]');
    if (holder) clearField(scope, holder.dataset.field);
    if (control.matches('[data-auth-username-live]')) scheduleAvailability(control);
    if (control.matches('[data-auth-strength-input]')) updateStrength();
    if (control.name === 'accountType') applyStep(0, { focus: false });
  }
  function onSubmit(event) {
    const scope = event.target;
    if (!card.contains(scope) || !scope.dataset.authForm) return;
    event.preventDefault();
    event.stopPropagation();
    if (scope.dataset.authForm === 'login') return void submitLogin();
    // Enter on an earlier step means «Далее», not «Зарегистрироваться».
    if (step() < stepsFor(accountType()).length - 1) return void nextStep();
    void submitRegister();
  }

  return {
    /** Draws the screen into `host` and wires it. */
    mount(host, { mode = 'login', available = true, allowGuest = true } = {}) {
      this.unmount();
      destroyed = false;
      const guest = getGuestState();
      host.innerHTML = authScreenView({ mode, available, allowGuest, prefill: guestPrefill(guest), guestProgress: meaningful(guest), now: now() });
      card = host.querySelector('[data-auth-screen]');
      card.addEventListener('click', onClick);
      card.addEventListener('keydown', onKeydown);
      card.addEventListener('input', onInput);
      card.addEventListener('change', onInput);
      card.addEventListener('submit', onSubmit);
      show(mode);
      return card;
    },
    show,
    get mode() { return activeMode(); },
    nextStep,
    unmount() {
      destroyed = true;
      clearTimeout(timer);
      controller?.abort();
      busy = false;
      check = { value: '', state: 'idle', promise: null };
      if (card) for (const [type, handler] of [['click', onClick], ['keydown', onKeydown], ['input', onInput], ['change', onInput], ['submit', onSubmit]]) card.removeEventListener(type, handler);
      card = null;
    },
  };
}
