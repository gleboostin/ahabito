import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeUsername, formatUsername, USERNAME_MIN_LENGTH, USERNAME_MAX_LENGTH } from '../dist/username.js';
import { normalizedUsername } from '../server/username-auth.js';

test('shared username normalization supports readable Latin and Cyrillic names and preserves display casing', () => {
  assert.equal(USERNAME_MIN_LENGTH, 2);
  assert.equal(USERNAME_MAX_LENGTH, 32);
  for (const [input, canonical, display] of [
    ['  Анна  Иванова ', 'анна иванова', 'Анна Иванова'], ['Ян', 'ян', 'Ян'],
    ['  Étienne-DUPONT_2. ', 'étienne-dupont_2.', 'Étienne-DUPONT_2.'],
    ['  Аня\t Иванова\n', 'аня иванова', 'Аня Иванова'],
    ['ＦｕｌｌＷｉｄｔｈ', 'fullwidth', 'FullWidth'], ['E\u0301mile', 'émile', 'Émile'],
    ['eXISTING_name', 'existing_name', 'eXISTING_name'], ['a'.repeat(32), 'a'.repeat(32), 'a'.repeat(32)],
  ]) {
    assert.equal(normalizeUsername(input), canonical);
    assert.equal(formatUsername(input), display);
    assert.equal(normalizedUsername(input), canonical);
    assert.equal(normalizeUsername(canonical), canonical, 'canonical lookup is idempotent');
  }
});

test('shared username normalization rejects unsupported characters, invisible impersonation and oversized input', () => {
  for (const input of [null, undefined, 4, '', ' ', 'я', 'a'.repeat(33), ' '.repeat(257), '用户', 'العربية', 'Αλέξης', '🙂🙂',
    'user@name', 'user/name', 'a\u0000b', 'a\u200bb', 'a\u202eb', '\u0301ab', 'İnci']) {
    assert.equal(normalizeUsername(input), null, JSON.stringify(input));
    assert.equal(formatUsername(input), null, JSON.stringify(input));
    assert.throws(() => normalizedUsername(input), error => error.code === 'invalid_username');
  }
  assert.notEqual(normalizeUsername('papa'), normalizeUsername('рара'), 'Latin/Cyrillic lookalikes never silently claim an existing account');
});
