// Achievements earned from real progress, and the learner's own «В чём я хорош».
// Everything here is derived from validated state: nothing is awarded for
// opening a page, and self-described strengths come from a fixed list.

/** Topics and skills a learner can mark as strong. Ids are stored; labels are shown. */
export const STRENGTH_TAGS = [
  { id: 'linear-equations', label: 'Линейные уравнения' },
  { id: 'quadratic-equations', label: 'Квадратные уравнения' },
  { id: 'fractions', label: 'Дроби' },
  { id: 'roots-powers', label: 'Корни и степени' },
  { id: 'functions', label: 'Функции и графики' },
  { id: 'word-problems', label: 'Текстовые задачи' },
  { id: 'plane-geometry', label: 'Геометрия на плоскости' },
  { id: 'triangles', label: 'Треугольники' },
  { id: 'proofs', label: 'Доказательства' },
  { id: 'mental-math', label: 'Быстрый счёт' },
  { id: 'olympiad', label: 'Олимпиадные задачи' },
  { id: 'explaining', label: 'Объяснять другим' },
];
export const MAX_STRENGTHS = 5;
export const MAX_ABOUT = 140;

/** Known tag ids in list order, without repeats, at most MAX_STRENGTHS. */
export function readStrengths(value) {
  if (!Array.isArray(value)) return [];
  const chosen = new Set(value.filter(id => typeof id === 'string'));
  return STRENGTH_TAGS.filter(tag => chosen.has(tag.id)).map(tag => tag.id).slice(0, MAX_STRENGTHS);
}

/** A short line about oneself: one line, no control characters, bounded. */
export function readAbout(value) {
  if (typeof value !== 'string') return '';
  return Array.from(value.normalize('NFC').replace(/[\u0000-\u001f\u007f\u2028\u2029]+/gu, ' ').replace(/\s+/gu, ' ').trim()).slice(0, MAX_ABOUT).join('').trim();
}

export const strengthLabel = id => STRENGTH_TAGS.find(tag => tag.id === id)?.label || '';

const done = (state, lesson) => Number.isFinite(state.progress?.[lesson.id]?.completedAt) && state.progress[lesson.id].completedAt > 0;
const count = value => Number.isSafeInteger(value) && value > 0 ? value : 0;

/** Tasks answered correctly, as recorded by finished lessons (latest attempt per topic). */
export function solvedTasks(state, lessons) {
  return lessons.reduce((sum, lesson) => {
    const progress = state.progress?.[lesson.id];
    if (!progress) return sum;
    return sum + Math.max(count(progress.courseEvidence?.correct), count(progress.evidence?.correct));
  }, 0);
}

/** The longest run of consecutive study days ever, not only the current one. */
export function bestStreak(activity = []) {
  const days = [...new Set(Array.isArray(activity) ? activity : [])]
    .filter(day => /^\d{4}-\d{2}-\d{2}$/.test(day)).map(day => Date.parse(`${day}T00:00:00Z`)).filter(Number.isFinite).sort((a, b) => a - b);
  let best = 0, run = 0, previous = null;
  for (const day of days) {
    run = previous !== null && day - previous === 86_400_000 ? run + 1 : 1;
    best = Math.max(best, run);
    previous = day;
  }
  return best;
}

const SUBJECTS = { algebra: ['алгебра', 'алгебре'], geometry: ['геометрия', 'геометрии'] };
// A subject counts as strong after enough topics, nearly all solved without hints.
const STRONG_MIN_TOPICS = 5, STRONG_SHARE = 0.8;

/** Subjects with a high share of topics finished independently. */
export function strongSubjects(state, lessons) {
  return Object.keys(SUBJECTS).filter(subject => {
    const finished = lessons.filter(lesson => lesson.subject === subject && done(state, lesson));
    if (finished.length < STRONG_MIN_TOPICS) return false;
    const independent = finished.filter(lesson => {
      const progress = state.progress[lesson.id];
      return progress.evidence?.independent === true || (progress.courseEvidence && count(progress.courseEvidence.errors) === 0 && count(progress.courseEvidence.helpRequests) === 0);
    }).length;
    return independent / finished.length >= STRONG_SHARE;
  });
}

/** Every achievement with its real progress, earned or not. */
export function achievements(state = {}, lessons = [], stats = {}) {
  const completed = lessons.filter(lesson => done(state, lesson)).length;
  const solved = solvedTasks(state, lessons);
  const streak = Math.max(count(stats.streak), bestStreak(state.activity));
  const days = new Set(Array.isArray(state.activity) ? state.activity : []).size;
  const reviewed = lessons.filter(lesson => count(state.progress?.[lesson.id]?.reviewCount) > 0).length;
  const durable = lessons.filter(lesson => state.progress?.[lesson.id]?.retentionEvidence).length;
  const strong = strongSubjects(state, lessons);
  const goal = (id, name, detail, value, target) => ({ id, name, detail, earned: value >= target, value: Math.min(value, target), target });
  return [
    goal('first-lesson', 'Первый урок', 'Пройти первую тему', completed, 1),
    goal('lessons-10', '10 тем пройдено', 'Пройти десять тем', completed, 10),
    goal('lessons-25', '25 тем пройдено', 'Пройти двадцать пять тем', completed, 25),
    goal('tasks-50', '50 задач решено', 'Верно решить 50 задач в уроках', solved, 50),
    goal('streak-7', '7 дней подряд', 'Заниматься неделю без пропусков', streak, 7),
    goal('days-30', '30 дней занятий', 'Заниматься в 30 разных дней', days, 30),
    goal('first-review', 'Первое повторение', 'Вернуться к теме по расписанию', reviewed, 1),
    goal('durable-5', 'Помню надолго', 'Без подсказок повторить пять тем', durable, 5),
    ...Object.entries(SUBJECTS).map(([subject, [name, dative]]) => ({
      id: `strong-${subject}`, name: `Сильная сторона: ${name}`, detail: `${STRONG_MIN_TOPICS}+ тем по ${dative}, почти все без подсказок`,
      earned: strong.includes(subject), value: strong.includes(subject) ? 1 : 0, target: 1,
    })),
  ];
}
