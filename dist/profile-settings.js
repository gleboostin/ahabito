// Learner profile settings: one form with every answer, saved together.
import { esc } from './ui.js';
import { GOALS, FOCUSES } from './learner.js';
import { registrationBirthBounds, exactAge, MIN_AGE, MAX_AGE } from './auth-validation.js';
import { registrationFrame } from './account-auth-ui.js';

const GRADES = [7, 8, 9, 10, 11];
const radio = (name, value, label, checked, description = '') => `<label class="auth-choice"><input type="radio" name="${name}" value="${esc(value)}"${checked ? ' checked' : ''}><span><strong>${esc(label)}</strong>${description ? `<small>${esc(description)}</small>` : ''}</span></label>`;

export function profileSettingsView(learner, { error = '', field = '' } = {}) {
  const profile = learner?.profile || {};
  const bounds = registrationBirthBounds();
  const invalid = name => field === name ? ' is-invalid' : '';
  const message = name => field === name && error ? `<p class="auth-field-error" id="settings-${name}-error">${esc(error)}</p>` : '';
  return registrationFrame(`<form class="account-auth-form profile-settings__form" id="profile-settings-form" novalidate>
      <h1>Учебный профиль</h1>
      <p class="account-auth-lead">Изменения сохраняются сразу для всех устройств. Если сменить класс или предметы, мини-тест можно будет пройти заново.</p>
      <div class="account-auth-field auth-field${invalid('name')}" data-field="name"><label for="settings-name"><span>Имя</span></label><input id="settings-name" name="name" type="text" maxlength="40" autocomplete="nickname" value="${esc(profile.name || '')}"${field === 'name' ? ' aria-invalid="true" aria-describedby="settings-name-error"' : ''}>${message('name')}</div>
      <fieldset class="account-auth-field auth-field auth-grade" data-field="grade"><legend>Класс</legend><div class="auth-grade__options">${GRADES.map(grade => `<label><input type="radio" name="grade" value="${grade}"${profile.grade === grade ? ' checked' : ''}><span>${grade}</span></label>`).join('')}</div></fieldset>
      <fieldset class="account-auth-field auth-field auth-choices auth-choices--compact" data-field="goal"><legend>Цель</legend><div class="auth-choices__list">${GOALS.map(goal => radio('goal', goal.id, goal.label, profile.goal === goal.id)).join('')}</div></fieldset>
      <fieldset class="account-auth-field auth-field auth-choices auth-choices--compact" data-field="focus"><legend>Что изучать</legend><div class="auth-choices__list">${FOCUSES.map(focus => radio('focus', focus.id, focus.label, profile.focus === focus.id)).join('')}</div></fieldset>
      <div class="account-auth-field auth-field" data-field="country"><label for="settings-country"><span>Страна или школьная программа</span> <small class="auth-optional">необязательно</small></label><input id="settings-country" name="country" type="text" maxlength="60" value="${esc(profile.country || '')}"></div>
      <div class="account-auth-field auth-field${invalid('birthDate')}" data-field="birthDate"><label for="settings-birthDate"><span>Дата рождения</span> <small class="auth-optional">необязательно</small></label><input id="settings-birthDate" name="birthDate" type="date" min="${bounds.min}" max="${bounds.max}" value="${esc(profile.birthDate || '')}"${field === 'birthDate' ? ' aria-invalid="true" aria-describedby="settings-birthDate-error"' : ''}>${message('birthDate')}</div>
      <div class="auth-step-actions"><a class="button button-ghost auth-step-back" href="#account">Отмена</a><button type="submit" class="button button-primary auth-submit">Сохранить</button></div>
    </form>`, { className: 'auth-studio profile-settings', toolbar: '<span></span><a class="text-link" href="#account">В аккаунт</a>' });
}

/** Reads the settings form; returns {profile} or {error, field}. */
export function profileFromSettings(fields, previous = {}) {
  const get = name => String(fields.get(name) ?? '').trim();
  const name = Array.from(get('name').replace(/[\u0000-\u001f\u007f]/g, ' ')).slice(0, 40).join('').trim();
  if (!name) return { error: 'Укажи имя или никнейм.', field: 'name' };
  const grade = Number(get('grade'));
  const goal = get('goal'), focus = get('focus'), birthDate = get('birthDate');
  if (!GRADES.includes(grade)) return { error: 'Выбери класс.', field: 'grade' };
  if (birthDate) {
    const real = /^\d{4}-\d{2}-\d{2}$/.test(birthDate) && !Number.isNaN(Date.parse(`${birthDate}T00:00:00Z`)) && new Date(`${birthDate}T00:00:00Z`).toISOString().slice(0, 10) === birthDate;
    const age = real ? exactAge(birthDate) : null;
    if (age === null || age > MAX_AGE) return { error: 'Проверь дату рождения.', field: 'birthDate' };
    if (age < MIN_AGE) return { error: `Пользоваться Ahabito можно с ${MIN_AGE} лет.`, field: 'birthDate' };
  }
  return { profile: { name, grade, country: get('country').slice(0, 60),
    goal: GOALS.some(item => item.id === goal) ? goal : previous.goal || 'understand',
    focus: FOCUSES.some(item => item.id === focus) ? focus : previous.focus || 'both',
    ...(birthDate ? { birthDate } : {}) } };
}
