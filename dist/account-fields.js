// Registration fields shared by the browser form and the server validator.
import { GOALS, validBirthDate } from './learner.js';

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
    const age = now.getFullYear() - Number(birthDate.slice(0, 4));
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
