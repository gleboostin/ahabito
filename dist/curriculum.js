import { lessonText } from './content-copy.js';
import { textbooks as addedTextbooks } from './pack/index.js';
// Sources come from the content pack; a lesson's source.book refers to one of them.
export const textbooks = Object.fromEntries(addedTextbooks.map(book => [book.id, book]));

export const chapterLabel = chapter => !chapter ? '' : chapter.number === '0' ? 'Введение' : chapter.number === 'Приложение' ? 'Приложение' : `Глава ${chapter.number}`;

export const plural = (n, one, few, many) => n % 100 >= 11 && n % 100 <= 14
  ? many : n % 10 === 1 ? one : n % 10 >= 2 && n % 10 <= 4 ? few : many;
export const lessonCount = n => `${n} ${plural(n, 'урок', 'урока', 'уроков')}`;

export function curriculumOrder(a, b) {
  return (a.chapter?.order ?? 0) - (b.chapter?.order ?? 0)
    || Math.min(...(a.source?.paragraphs ?? [0])) - Math.min(...(b.source?.paragraphs ?? [0]))
    || Math.max(...(a.source?.paragraphs ?? [0])) - Math.max(...(b.source?.paragraphs ?? [0]));
}

/** The catalogue and the learning route share textbook order, independent of starter IDs. */
export function orderedCourseLessons(lessons, { grade, subject = 'both', includeAdvanced = true } = {}) {
  return lessons.filter(lesson => (grade == null || lesson.grade === Number(grade))
      && (subject === 'both' || subject === 'all' || lesson.subject === subject)
      && (includeAdvanced || !lesson.advanced))
    .sort((a, b) => a.grade - b.grade || a.subject.localeCompare(b.subject)
      || curriculumOrder(a, b) || a.id.localeCompare(b.id));
}

function validCourseEvidence(evidence) {
  return [1, 2].includes(evidence?.version) && Number.isFinite(evidence.at) && evidence.at > 0
    && Number.isInteger(evidence.total) && evidence.total >= 6
    && Number.isInteger(evidence.correct) && evidence.correct >= 0 && evidence.correct <= evidence.total
    && Number.isInteger(evidence.helped) && evidence.helped >= 0 && evidence.helped <= evidence.total;
}

/** Finishing an old three-question lesson keeps its history, but does not complete the expanded course. */
export function lessonReady(progress, lesson, after = 0) {
  const evidence = progress?.courseEvidence;
  if (!validCourseEvidence(evidence) || evidence.at <= after
      || evidence.correct !== evidence.total || evidence.helped !== 0) return false;
  const latest = progress?.evidence;
  const validLatest = Number.isFinite(latest?.at) && latest.total === lesson.questions.length
    && Number.isInteger(latest.correct) && latest.correct >= 0 && latest.correct <= latest.total
    && Number.isInteger(latest.helped) && latest.helped >= 0 && latest.helped <= latest.total
    && ['base', 'review'].includes(latest.bank) && ['learn', 'review'].includes(latest.mode);
  return !(validLatest && latest.at > evidence.at && (latest.correct < latest.total || latest.helped > 0));
}

export function groupChapters(lessons) {
  const groups = new Map();
  for (const lesson of orderedCourseLessons(lessons)) {
    const chapter = lesson.chapter ?? { id: 'intro', number: '', title: 'Первые уроки', order: 0 };
    if (!groups.has(chapter.id)) groups.set(chapter.id, { ...chapter, lessons: [] });
    groups.get(chapter.id).lessons.push(lesson);
  }
  return [...groups.values()];
}

export const normalizeSearch = value => String(value).toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim();

const searchStopWords = new Set(['как', 'найти', 'вычислить', 'что', 'такое', 'чему', 'равен', 'равна', 'равно', 'это', 'в', 'на', 'по', 'и']);
// Authored lesson objects are read-only after loading. Key by object, not lesson
// ID: replacing a lesson with revised content automatically builds a new index.
const searchTextCache = new WeakMap();
function searchableLessonText(lesson) {
  const cached = searchTextCache.get(lesson);
  if (cached !== undefined) return cached;
  const sections = (lesson.theory.sections ?? []).flatMap(section => Object.values(section));
  const text = normalizeSearch([
    lesson.title, lesson.description, lesson.theory.body, lesson.theory.heading, lesson.theory.formula,
    lesson.theory.example, ...sections, ...(lesson.keywords ?? []), ...(lesson.mistakes ?? []),
    lesson.chapter?.title ?? '', lesson.tag, lesson.subject === 'algebra' ? 'алгебра' : 'геометрия',
  ].flatMap(value => [value, lessonText(value)]).join(' '));
  searchTextCache.set(lesson, text);
  return text;
}

export function searchLessons(lessons, { query = '', grade = 'all', subject = 'all' } = {}) {
  const tokens = normalizeSearch(query).split(' ').filter(token => token && !searchStopWords.has(token));
  return lessons.filter(lesson => {
    if (grade !== 'all' && lesson.grade !== Number(grade) || subject !== 'all' && lesson.subject !== subject) return false;
    if (!tokens.length) return true;
    const text = searchableLessonText(lesson);
    return tokens.every(token => text.includes(token));
  }).sort((a, b) => a.grade - b.grade || a.subject.localeCompare(b.subject) || curriculumOrder(a, b));
}
