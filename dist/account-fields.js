// Registration fields shared by the browser form and the server validator.
import { GOALS, FOCUSES, validBirthDate } from './learner.js';

export const GRADES = [7, 8, 9, 10, 11];
export const SOURCES = [
  { id: 'friends', label: 'От друзей или одноклассников' },
  { id: 'school', label: 'В школе, от учителя' },
  { id: 'telegram', label: 'Telegram' },
  { id: 'instagram', label: 'Instagram' },
  { id: 'tiktok', label: 'TikTok' },
  { id: 'youtube', label: 'YouTube' },
  { id: 'search', label: 'Поиск в интернете' },
  { id: 'other', label: 'Другое' },
];
export { GOALS, validBirthDate };

/** Returns {field: message} for every invalid registration profile field. */
export function profileFieldErrors({ grade, birthDate, goal, source } = {}, now = new Date()) {
  const errors = {};
  if (!GRADES.includes(Number(grade))) errors.grade = 'Выбери класс.';
  if (!validBirthDate(birthDate, now)) errors.birthDate = 'Укажи дату рождения.';
  else {
    const [year, month, date] = birthDate.split('-').map(Number);
    const age = now.getFullYear() - year - ((now.getMonth() + 1 < month || (now.getMonth() + 1 === month && now.getDate() < date)) ? 1 : 0);
    if (age < 8 || age > 100) errors.birthDate = 'Проверь дату рождения.';
  }
  if (!GOALS.some(item => item.id === goal)) errors.goal = 'Выбери цель.';
  if (!SOURCES.some(item => item.id === source)) errors.source = 'Расскажи, откуда ты о нас узнал.';
  return errors;
}

/** The learner profile a new account starts with; the knowledge test follows. */
export function initialLearnerState(freshState, { name, grade, birthDate, goal }) {
  const state = freshState();
  state.grade = Number(grade);
  state.learner = {
    ...state.learner,
    onboarded: true,
    profile: { name: String(name).slice(0, 40), grade: Number(grade), country: '', goal, focus: 'both', birthDate },
    setup: { ...state.learner.setup, step: 0, name: String(name).slice(0, 40), grade: Number(grade), goal, focus: 'both', birthDate },
    assessment: null, assessmentDraft: null,
  };
  return state;
}

/** Guest lessons, XP and activity move into a new account; the profile given
 * at registration stays. A guest test result is kept only for the same grade. */
export function mergeGuestProgress(guestState, accountState) {
  const learner = accountState?.learner || {}, grade = learner.profile?.grade;
  const guestResult = guestState?.learner?.assessment;
  // Subjects are not asked at sign-up: a new account studies both, unless the
  // guest already chose one. Changing it later lives in #settings.
  const guestFocus = [guestState?.learner?.profile?.focus, guestState?.learner?.setup?.focus].find(focus => FOCUSES.some(item => item.id === focus));
  const focus = guestFocus || learner.profile?.focus || 'both';
  return { ...guestState, grade: grade ?? guestState?.grade,
    learner: { ...learner,
      ...(learner.profile ? { profile: { ...learner.profile, focus } } : {}),
      ...(learner.setup ? { setup: { ...learner.setup, focus } } : {}),
      assessment: guestResult && guestResult.grade === grade ? guestResult : learner.assessment ?? null,
      assessmentDraft: guestState?.learner?.assessmentDraft?.grade === grade ? guestState.learner.assessmentDraft : null } };
}
