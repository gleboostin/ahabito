// Sign-in and registration rules shared by the browser form and the server.
// Each function returns {field: message}; an empty object means valid.
import { normalizeUsername } from './username.js';
import { GRADES, GOALS, SOURCES, validBirthDate } from './account-fields.js';

export const PASSWORD_MIN = 12;
export const PASSWORD_MAX = 128;
export const MIN_AGE = 8;
export const MAX_AGE = 100;
export const TEACHER_NAME_MIN = 2;
export const TEACHER_NAME_MAX = 60;
export const SCHOOL_MAX = 100;
export const ACCOUNT_TYPES = ['student', 'teacher'];

export const MESSAGES = {
  loginUsernameEmpty: 'Введи никнейм.',
  loginUsernameInvalid: 'Проверь никнейм: от 2 до 32 символов, без лишних знаков.',
  loginPasswordEmpty: 'Введи пароль.',
  passwordTooLong: `Пароль — не длиннее ${PASSWORD_MAX} символов.`,
  usernameEmpty: 'Придумай никнейм.',
  usernameInvalid: 'От 2 до 32 символов: русские или латинские буквы, цифры, пробел, точка, _ и -.',
  usernameTaken: 'Этот никнейм уже занят. Добавь цифры или фамилию.',
  passwordShort: `Пароль — минимум ${PASSWORD_MIN} символов.`,
  accountType: 'Выбери, кто ты: ученик или учитель.',
  grade: 'Выбери класс.',
  birthDateEmpty: 'Укажи дату рождения.',
  birthDateInvalid: 'Проверь дату рождения.',
  birthDateYoung: `Регистрироваться можно с ${MIN_AGE} лет.`,
  goal: 'Выбери цель.',
  source: 'Выбери, откуда ты о нас узнал.',
  displayName: `Укажи имя для учеников: от ${TEACHER_NAME_MIN} до ${TEACHER_NAME_MAX} символов.`,
  school: `Название школы — до ${SCHOOL_MAX} символов.`,
};

/** Registration steps per role; every field belongs to exactly one step. */
export const REGISTER_FLOW = {
  student: [['accountType', 'username', 'password'], ['grade', 'birthDate'], ['goal', 'source']],
  teacher: [['accountType', 'username', 'password'], ['displayName', 'school']],
};
export const accountTypeOf = value => value === 'teacher' ? 'teacher' : 'student';
export const stepsFor = accountType => REGISTER_FLOW[accountTypeOf(accountType)];
export const stepOfField = (accountType, field) => Math.max(0, stepsFor(accountType).findIndex(fields => fields.includes(field)));

const text = value => typeof value === 'string' ? value : '';
// NFC keeps signs such as «№» as typed; nicknames use their own stricter rule.
const clean = value => text(value).normalize('NFC').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().replace(/\s+/gu, ' ');
const day = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const yearsBefore = (now, years) => new Date(now.getFullYear() - years, now.getMonth(), now.getDate());

/** Whole years between a YYYY-MM-DD birth date and `now`. */
export function exactAge(birthDate, now = new Date()) {
  const [year, month, date] = text(birthDate).split('-').map(Number);
  let age = now.getFullYear() - year;
  if (now.getMonth() + 1 < month || (now.getMonth() + 1 === month && now.getDate() < date)) age--;
  return age;
}

/** Date input limits for registration: from MAX_AGE years ago to MIN_AGE years ago. */
export function registrationBirthBounds(now = new Date()) {
  const oldest = yearsBefore(now, MAX_AGE + 1); oldest.setDate(oldest.getDate() + 1);
  return { min: day(oldest), max: day(yearsBefore(now, MIN_AGE)) };
}

export const cleanDisplayName = value => Array.from(clean(value)).slice(0, TEACHER_NAME_MAX + 1).join('');
export const cleanSchool = value => Array.from(clean(value)).slice(0, SCHOOL_MAX + 1).join('');

export function loginErrors({ username, password } = {}) {
  const errors = {};
  if (!text(username).trim()) errors.username = MESSAGES.loginUsernameEmpty;
  else if (!normalizeUsername(username)) errors.username = MESSAGES.loginUsernameInvalid;
  if (!text(password)) errors.password = MESSAGES.loginPasswordEmpty;
  else if (text(password).length > PASSWORD_MAX) errors.password = MESSAGES.passwordTooLong;
  return errors;
}

export function usernameErrors(username) {
  if (!text(username).trim()) return { username: MESSAGES.usernameEmpty };
  return normalizeUsername(username) ? {} : { username: MESSAGES.usernameInvalid };
}

export function newPasswordErrors(password) {
  const value = text(password);
  if (value.length < PASSWORD_MIN) return { password: MESSAGES.passwordShort };
  return value.length > PASSWORD_MAX ? { password: MESSAGES.passwordTooLong } : {};
}

export function studentProfileErrors({ grade, birthDate, goal, source } = {}, now = new Date()) {
  const errors = {};
  if (!GRADES.includes(Number(grade))) errors.grade = MESSAGES.grade;
  if (!text(birthDate)) errors.birthDate = MESSAGES.birthDateEmpty;
  else if (!validBirthDate(birthDate, now) || exactAge(birthDate, now) > MAX_AGE) errors.birthDate = MESSAGES.birthDateInvalid;
  else if (exactAge(birthDate, now) < MIN_AGE) errors.birthDate = MESSAGES.birthDateYoung;
  if (!GOALS.some(item => item.id === goal)) errors.goal = MESSAGES.goal;
  if (!SOURCES.some(item => item.id === source)) errors.source = MESSAGES.source;
  return errors;
}

export function teacherProfileErrors({ displayName, school } = {}) {
  const errors = {};
  const name = Array.from(clean(displayName)).length;
  if (name < TEACHER_NAME_MIN || name > TEACHER_NAME_MAX) errors.displayName = MESSAGES.displayName;
  if (Array.from(clean(school)).length > SCHOOL_MAX) errors.school = MESSAGES.school;
  return errors;
}

/** Every registration problem, keyed by field, in step order. */
export function registerErrors(data = {}, now = new Date()) {
  const errors = {};
  if (data.accountType !== undefined && !ACCOUNT_TYPES.includes(data.accountType)) errors.accountType = MESSAGES.accountType;
  Object.assign(errors, usernameErrors(data.username), newPasswordErrors(data.password));
  Object.assign(errors, accountTypeOf(data.accountType) === 'teacher' ? teacherProfileErrors(data) : studentProfileErrors(data, now));
  return errors;
}

/** Problems on one registration step only, for «Далее». */
export function stepErrors(accountType, step, data = {}, now = new Date()) {
  const fields = stepsFor(accountType)[step] ?? [];
  const all = registerErrors({ ...data, accountType: accountTypeOf(accountType) }, now);
  return Object.fromEntries(Object.entries(all).filter(([field]) => fields.includes(field)));
}

/** The first field with a problem, following the order of the form. */
export function firstErrorField(accountType, errors) {
  return stepsFor(accountType).flat().find(field => errors[field]) ?? Object.keys(errors)[0] ?? '';
}
