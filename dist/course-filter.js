// The header's course switcher. Algebra and geometry come from the active
// content pack and narrow "Сегодня" and "Курсы"; SAT Math and ОРТ are courses
// of the adaptive trainer; IELTS has no material yet and says so.
export const COURSE_FILTER_KEY = 'ahabito.course';

export const COURSES = Object.freeze([
  { id: 'algebra', label: 'Алгебра', icon: 'algebra', kind: 'pack' },
  { id: 'geometry', label: 'Геометрия', icon: 'geometry', kind: 'pack' },
  { id: 'sat', label: 'SAT Math', icon: 'sat', kind: 'trainer', href: '#adaptive' },
  { id: 'ort', label: 'ОРТ', icon: 'ort', kind: 'trainer', href: '#adaptive' },
  { id: 'ielts', label: 'IELTS', icon: 'ielts', kind: 'soon' },
]);

const packIds = new Set(COURSES.filter(course => course.kind === 'pack').map(course => course.id));

export const validCourseFilter = value => packIds.has(value) ? value : '';

export function readCourseFilter(storage = globalThis.localStorage) {
  try { return validCourseFilter(storage?.getItem?.(COURSE_FILTER_KEY) ?? ''); } catch { return ''; }
}

export function writeCourseFilter(value, storage = globalThis.localStorage) {
  const next = validCourseFilter(value);
  try {
    if (next) storage?.setItem?.(COURSE_FILTER_KEY, next);
    else storage?.removeItem?.(COURSE_FILTER_KEY);
  } catch {}
  return next;
}

export const courseLabel = id => COURSES.find(course => course.id === id)?.label ?? 'Все курсы';

/** Lessons of the selected pack subject, or all of them. */
export const filterLessons = (lessons, filter) => filter ? lessons.filter(lesson => lesson.subject === filter) : lessons;
