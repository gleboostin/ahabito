// Keep the existing controls: toggling never copies a password into view state.
export function togglePasswordVisibility(button) {
  const form = button?.closest?.('form[data-auth-form]');
  if (!form || button.form !== form || button.type !== 'button' || button.disabled || button.matches(':disabled')
    || form.getAttribute('aria-busy') === 'true') return false;
  const targetId = button.getAttribute('aria-controls');
  const input = [...form.querySelectorAll('input')].find(control => control.id === targetId);
  if (!input || input.form !== form || !['password', 'currentPassword'].includes(input.name)
    || !['password', 'text'].includes(input.type) || input.disabled || input.matches(':disabled')) return false;

  const doc = button.ownerDocument;
  const focused = doc?.activeElement;
  let selection;
  try { selection = [input.selectionStart, input.selectionEnd, input.selectionDirection]; } catch { /* Older hosts can omit selection APIs. */ }
  const visible = input.type === 'password';
  try { input.type = visible ? 'text' : 'password'; } catch { return false; }
  if (focused && doc.activeElement !== focused) focused.focus({ preventScroll: true });
  if (selection?.[0] != null && selection[1] != null) {
    try { input.setSelectionRange(...selection); } catch { /* Visibility still works without selection APIs. */ }
  }
  button.setAttribute('aria-pressed', String(visible));
  button.setAttribute('aria-label', visible ? 'Скрыть пароль' : 'Показать пароль');
  button.setAttribute('data-visible', String(visible));
  return true;
}
