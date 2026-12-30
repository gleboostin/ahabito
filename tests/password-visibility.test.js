import test from 'node:test';
import assert from 'node:assert/strict';
import { togglePasswordVisibility } from '../dist/password-visibility.js';

function fixture({ name = 'password', busy = false, disabledButton = false, disabledInput = false, disabledFieldset = false, focus = 'input' } = {}) {
  const doc = { activeElement: null };
  const attributes = new Map([['aria-controls', `credentials-${name}`], ['aria-label', 'Показать пароль'], ['aria-pressed', 'false']]);
  const form = {
    getAttribute: key => key === 'aria-busy' ? String(busy) : null,
    querySelectorAll: selector => { assert.equal(selector, 'input'); return [input]; },
    set innerHTML(_value) { assert.fail('Toggling must never render the form again'); },
  };
  let type = 'password';
  const input = {
    id: `credentials-${name}`, name, form, disabled: disabledInput,
    value: 'typed password stays here', selectionStart: 3, selectionEnd: 12, selectionDirection: 'backward',
    get type() { return type; },
    set type(next) {
      type = next;
      // Model a host which resets selection and focus while switching input type.
      this.selectionStart = this.selectionEnd = 0; this.selectionDirection = 'none'; doc.activeElement = null;
    },
    matches: selector => { assert.equal(selector, ':disabled'); return disabledInput || disabledFieldset; },
    focus(options) { assert.equal(options.preventScroll, true); doc.activeElement = this; },
    setSelectionRange(start, end, direction) { this.selectionStart = start; this.selectionEnd = end; this.selectionDirection = direction; },
  };
  const button = {
    type: 'button', form, disabled: disabledButton, ownerDocument: doc,
    closest: selector => { assert.equal(selector, 'form[data-auth-form]'); return form; },
    matches: selector => { assert.equal(selector, ':disabled'); return disabledButton || disabledFieldset; },
    getAttribute: key => attributes.get(key) ?? null,
    setAttribute: (key, value) => attributes.set(key, value),
    focus(options) { assert.equal(options.preventScroll, true); doc.activeElement = this; },
  };
  doc.activeElement = focus === 'input' ? input : button;
  return { button, input, form, doc, attributes };
}

test('show and hide retain the password, selection, input node and focused control', () => {
  for (const name of ['password', 'currentPassword']) {
    for (const focus of ['input', 'button']) {
      const { button, input, doc, attributes } = fixture({ name, focus });
      const focused = doc.activeElement;
      for (const visible of [true, false]) {
        assert.equal(togglePasswordVisibility(button), true);
        assert.equal(input.type, visible ? 'text' : 'password');
        assert.equal(input.value, 'typed password stays here');
        assert.deepEqual([input.selectionStart, input.selectionEnd, input.selectionDirection], [3, 12, 'backward']);
        assert.equal(doc.activeElement, focused);
        assert.equal(attributes.get('aria-pressed'), String(visible));
        assert.equal(attributes.get('data-visible'), String(visible));
        assert.equal(attributes.get('aria-label'), visible ? 'Скрыть пароль' : 'Показать пароль');
      }
    }
  }
});

test('busy and disabled forms or controls cannot reveal a password', () => {
  for (const options of [{ busy: true }, { disabledButton: true }, { disabledInput: true }, { disabledFieldset: true }]) {
    const { button, input, attributes } = fixture(options);
    assert.equal(togglePasswordVisibility(button), false);
    assert.equal(input.type, 'password');
    assert.equal(attributes.get('aria-pressed'), 'false');
  }
});

test('aria-controls cannot target another form or a nickname field', () => {
  for (const alter of [
    f => f.attributes.set('aria-controls', 'another-password'),
    f => { f.input.form = {}; },
    f => { f.button.form = {}; },
    f => { f.input.name = 'username'; },
    f => { f.button.type = 'submit'; },
    f => { f.button.closest = () => null; },
  ]) {
    const f = fixture(); alter(f);
    assert.equal(togglePasswordVisibility(f.button), false);
    assert.equal(f.input.type, 'password');
    assert.equal(f.attributes.get('aria-pressed'), 'false');
  }
});

test('older selection APIs cannot break the visibility control', () => {
  const { button, input, attributes } = fixture();
  Object.defineProperty(input, 'selectionStart', { get() { throw new Error('Selection unsupported'); }, set() {} });
  assert.equal(togglePasswordVisibility(button), true);
  assert.equal(input.type, 'text');
  assert.equal(attributes.get('aria-label'), 'Скрыть пароль');
});
