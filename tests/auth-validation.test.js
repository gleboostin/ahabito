import test from 'node:test';
import assert from 'node:assert/strict';
import { loginErrors, registerErrors, stepErrors, stepOfField, firstErrorField, exactAge, registrationBirthBounds, MESSAGES } from '../dist/auth-validation.js';

const now = new Date(2026, 11, 31);
const student = { accountType: 'student', username: 'Алия', password: 'a'.repeat(12), grade: 8, birthDate: '2012-05-14', goal: 'understand', source: 'friends' };

test('sign-in asks for what is missing instead of applying registration rules', () => {
  assert.deepEqual(loginErrors({ username: '', password: '' }), { username: MESSAGES.loginUsernameEmpty, password: MESSAGES.loginPasswordEmpty });
  assert.deepEqual(loginErrors({ username: 'x', password: 'short' }), { username: MESSAGES.loginUsernameInvalid });
  assert.deepEqual(loginErrors({ username: 'old_user', password: 'p' }), {});
  assert.deepEqual(loginErrors({ username: 'old_user', password: 'p'.repeat(129) }), { password: MESSAGES.passwordTooLong });
});

test('students need a complete profile and must be at least eight years old', () => {
  assert.deepEqual(registerErrors(student, now), {});
  assert.equal(registerErrors({ ...student, birthDate: '2019-01-01' }, now).birthDate, MESSAGES.birthDateYoung);
  assert.equal(registerErrors({ ...student, birthDate: '2018-12-31' }, now).birthDate, undefined);
  assert.equal(registerErrors({ ...student, birthDate: '2019-01-01' }, new Date(2027, 0, 1)).birthDate, undefined);
  assert.equal(registerErrors({ ...student, birthDate: '' }, now).birthDate, MESSAGES.birthDateEmpty);
  assert.equal(registerErrors({ ...student, password: 'short' }, now).password, MESSAGES.passwordShort);
  assert.equal(exactAge('2018-12-31', now), 8);
  assert.equal(exactAge('2019-01-01', now), 7);
  assert.deepEqual(registrationBirthBounds(now), { min: '1926-01-01', max: '2018-12-31' });
});

test('teachers give a name for students and may add a school', () => {
  const teacher = { accountType: 'teacher', username: 'teacher_1', password: 'b'.repeat(12), displayName: 'Анна Петровна', school: '' };
  assert.deepEqual(registerErrors(teacher, now), {});
  assert.equal(registerErrors({ ...teacher, displayName: 'А' }, now).displayName, MESSAGES.displayName);
  assert.equal(registerErrors({ ...teacher, school: 'ш'.repeat(101) }, now).school, MESSAGES.school);
  assert.equal(registerErrors({ ...teacher, accountType: 'parent' }, now).accountType, MESSAGES.accountType);
});

test('steps check only their own fields and errors map back to their step', () => {
  assert.deepEqual(stepErrors('student', 1, { ...student, grade: '', goal: '' }, now), { grade: MESSAGES.grade });
  assert.deepEqual(stepErrors('student', 0, { ...student, grade: '' }, now), {});
  assert.equal(stepOfField('student', 'source'), 2);
  assert.equal(stepOfField('teacher', 'school'), 1);
  assert.equal(stepOfField('teacher', 'username'), 0);
  assert.equal(firstErrorField('student', { source: 'x', username: 'y' }), 'username');
});

test('teacher names and schools keep signs such as «№» as typed', async () => {
  const { cleanSchool, cleanDisplayName } = await import('../dist/auth-validation.js');
  assert.equal(cleanSchool('  Школа   № 7 '), 'Школа № 7');
  assert.equal(cleanDisplayName('Анна\u0000Петровна'), 'Анна Петровна');
});
