// Learning directions shown in the home catalogue. One record per direction;
// the home page, routes and stub pages all read from here.
//
// status:
//   'active' — the direction has content and opens its own module (href).
//   'soon'   — the direction is announced; its page is a stub at #exam/<id>.
//
// sections: the future table of contents. Each entry will describe one part
// of the exam the way subjects describe a course: { id, title, lessonIds }.
// It is intentionally empty for directions whose programme is not written yet;
// see docs/directions.md for how to add topics and lessons later.

export const DIRECTION_GROUPS = [
  { id: 'school', title: 'Школьная программа', lead: 'Алгебра и геометрия 7–11 классов' },
  { id: 'exam', title: 'Подготовка к экзаменам', lead: 'Национальные и международные экзамены' },
];

export const DIRECTIONS = [
  { id: 'algebra', group: 'school', status: 'active', title: 'Алгебра', href: '#subject/algebra', tone: 'algebra' },
  { id: 'geometry', group: 'school', status: 'active', title: 'Геометрия', href: '#subject/geometry', tone: 'geometry' },
  { id: 'sat-math', group: 'exam', status: 'active', title: 'SAT Math', fullTitle: 'SAT · раздел Math', tone: 'amber',
    summary: 'Адаптивная практика · 5 разделов', href: '#adaptive', sections: [] },
  { id: 'nct', group: 'exam', status: 'soon', title: 'НЦТ', fullTitle: 'Национальное централизованное тестирование', tone: 'violet',
    summary: 'Выпускной экзамен по школьной программе', href: '#exam/nct', sections: [] },
  { id: 'ort', group: 'exam', status: 'soon', title: 'ОРТ', fullTitle: 'Общереспубликанское тестирование', tone: 'teal',
    summary: 'Тест для поступления в вузы', href: '#exam/ort', sections: [] },
  { id: 'ielts', group: 'exam', status: 'soon', title: 'IELTS', fullTitle: 'International English Language Testing System', tone: 'blue',
    summary: 'Международный экзамен по английскому', href: '#exam/ielts', sections: [] },
  { id: 'sat-verbal', group: 'exam', status: 'soon', title: 'SAT Verbal', fullTitle: 'SAT · раздел Reading and Writing', tone: 'geometry',
    summary: 'Чтение и письмо на английском', href: '#exam/sat-verbal', sections: [] },
];

export const STATUS_LABELS = { active: 'Доступно', soon: 'Скоро' };

const byId = new Map(DIRECTIONS.map(direction => [direction.id, direction]));
export const directionById = id => byId.get(id) ?? null;
export const directionsInGroup = group => DIRECTIONS.filter(direction => direction.group === group);

/** Exam ids that open the shared stub page instead of their own module. */
export const EXAM_STUB_IDS = DIRECTIONS.filter(direction => direction.group === 'exam' && direction.status === 'soon').map(direction => direction.id);

/** `exam/<id>` route target: a stub id, a redirect for active modules, or null. */
export function examRoute(id) {
  const direction = byId.get(id);
  if (!direction || direction.group !== 'exam') return null;
  return direction.status === 'soon' ? `exam/${id}` : direction.href.slice(1);
}
