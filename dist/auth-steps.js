// Moves through the registration wizard without re-rendering the form, so
// typed answers stay where they are. Each «Далее» checks only its own step.
import { normalizeUsername } from './username.js';
import { profileFieldErrors } from './account-fields.js';
import { REGISTER_STEPS } from './account-auth-ui.js';

const usernameError = 'Укажи имя от 2 до 32 символов. Можно писать по-русски, использовать латиницу, цифры, пробелы, точку, _ и -.';
const passwordError = 'В пароле должно быть от 12 до 128 символов.';

const stepsOf = form => form?.querySelector?.('[data-auth-steps]') ?? null;
export const currentStep = form => Number(stepsOf(form)?.dataset?.step ?? REGISTER_STEPS.length - 1);
const totalSteps = form => valueOf(form, 'accountType') === 'teacher' ? 1 : REGISTER_STEPS.length;
export const isLastStep = form => !stepsOf(form) || currentStep(form) >= totalSteps(form) - 1;

function valueOf(form, name) {
  const fields = [...form.querySelectorAll(`[name="${name}"]`)];
  const checked = fields.find(field => field.type === 'radio' && field.checked);
  if (fields.some(field => field.type === 'radio')) return checked ? checked.value : '';
  return fields[0]?.value ?? '';
}

/** Returns {field, message} for the first problem on a step, or null. */
export function stepError(form, step) {
  for (const field of REGISTER_STEPS[step]?.fields ?? []) {
    const value = valueOf(form, field);
    if (field === 'username' && !normalizeUsername(value)) return { field, message: usernameError };
    if (field === 'password' && (value.length < 12 || value.length > 128)) return { field, message: passwordError };
    if (!['username', 'password'].includes(field)) {
      const message = profileFieldErrors({ grade: valueOf(form, 'grade'), birthDate: valueOf(form, 'birthDate'), goal: valueOf(form, 'goal'), source: valueOf(form, 'source') })[field];
      if (message) return { field, message };
    }
  }
  return null;
}

function clearErrors(section) {
  section.querySelectorAll('.auth-field-error').forEach(node => node.remove());
  section.querySelectorAll('.is-invalid').forEach(node => node.classList.remove('is-invalid'));
  section.querySelectorAll('[aria-invalid]').forEach(node => node.removeAttribute('aria-invalid'));
}

function showError(form, { field, message }) {
  const control = form.querySelector(`[name="${field}"]`);
  const holder = control?.closest('.auth-field');
  if (!holder) return;
  holder.classList.add('is-invalid');
  const error = form.ownerDocument.createElement('p');
  error.className = 'auth-field-error';
  error.id = `auth-${field}-error`;
  error.setAttribute('role', 'alert');
  error.textContent = message;
  (holder.querySelector('.account-auth-password-control') ?? holder.querySelector('.auth-grade__options, .auth-choices__list') ?? control).after(error);
  if (control.type !== 'radio') { control.setAttribute('aria-invalid', 'true'); control.focus({ preventScroll: true }); }
  holder.classList.remove('is-shaking'); void holder.offsetWidth; holder.classList.add('is-shaking');
}

/** Shows step `next`, animating in the direction of travel. */
export function goToStep(form, next) {
  const steps = stepsOf(form);
  if (!steps) return false;
  const from = currentStep(form), total = totalSteps(form);
  next = Math.max(0, Math.min(total - 1, next));
  if (next === from) return false;
  const direction = next > from ? 'forward' : 'back';
  const sections = [...steps.querySelectorAll('[data-auth-step]')];
  sections.forEach(section => {
    const index = Number(section.dataset.authStep);
    section.hidden = index !== next;
    section.classList.remove('is-entering-forward', 'is-entering-back');
    if (index === next) { void section.offsetWidth; section.classList.add(`is-entering-${direction}`); }
  });
  steps.dataset.step = String(next);
  const number = steps.querySelector('[data-auth-step-number]');
  if (number) number.textContent = String(next + 1);
  const bar = steps.querySelector('.auth-stepper__bar i');
  if (bar) bar.style.width = `${(next + 1) / total * 100}%`;
  const back = form.querySelector('[data-action="register-step-back"]');
  const forward = form.querySelector('[data-action="register-step-next"]');
  const finish = form.querySelector('.auth-step-finish');
  if (back) back.hidden = next === 0;
  if (forward) forward.hidden = next === total - 1;
  if (finish) finish.hidden = next !== total - 1;
  const section = sections.find(item => Number(item.dataset.authStep) === next);
  const focusTarget = section?.querySelector('input:not([type="radio"])') ?? section?.querySelector('input:checked') ?? section?.querySelector('.auth-step__title');
  focusTarget?.focus?.({ preventScroll: true });
  return true;
}

/** «Далее»: validate the visible step, then move on. Returns true when it moved. */
export function nextStep(form) {
  const step = currentStep(form);
  const section = stepsOf(form)?.querySelector(`[data-auth-step="${step}"]`);
  if (!section) return false;
  clearErrors(section);
  const problem = stepError(form, step);
  if (problem) { showError(form, problem); return false; }
  return goToStep(form, step + 1);
}

export const previousStep = form => goToStep(form, currentStep(form) - 1);

/** Update the wizard when a teacher chooses the shorter registration path. */
export function syncAccountType(form) {
  const steps = stepsOf(form);
  if (!steps) return;
  const total = totalSteps(form), current = currentStep(form);
  const number = steps.querySelector('[data-auth-step-total]');
  if (number) number.textContent = String(total);
  const bar = steps.querySelector('.auth-stepper__bar i');
  if (bar) bar.style.width = `${(current + 1) / total * 100}%`;
  const forward = form.querySelector('[data-action="register-step-next"]');
  const finish = form.querySelector('.auth-step-finish');
  if (forward) forward.hidden = current >= total - 1;
  if (finish) finish.hidden = current < total - 1;
}
