import { esc, copyEsc, icon, subjectName } from './ui.js';
import { getLearningPlan } from './learner.js';
import { groupChapters, lessonCount, lessonReady, orderedCourseLessons } from './curriculum.js';
import { pendingSubjectLesson, validStudySubject } from './subject-study.js';
import { isRecapBlocking } from './recap.js';
import { LESSON_DURATION_LABEL } from './learning-format.js';
import { sectionArtwork } from './section-art.js';

const draftFor = (state, id) => {
  const draft = state.drafts?.[id] ?? (state.draft?.lessonId === id ? state.draft : null);
  return draft && !draft.resultSaved ? draft : null;
};

function materialRow(lesson, state, { history = false, currentId = null, assignedIds = new Set(), spaceSubject = lesson.subject } = {}) {
  const progress = state.progress?.[lesson.id];
  const ready = lessonReady(progress, lesson) && !assignedIds.has(lesson.id);
  const pending = draftFor(state, lesson.id);
  const status = pending ? 'Продолжить урок' : ready ? 'Закреплено'
    : progress?.completedAt ? 'Нужно закрепить' : currentId === lesson.id ? 'Текущий урок' : '';
  const action = pending ? 'Продолжить урок' : history && ready ? 'Повторить тему' : 'Начать урок';
  return `<li class="subject-material ${ready ? 'is-mastered' : ''} ${pending || currentId === lesson.id ? 'is-current' : ''}" data-topic-choice>
    <button class="subject-material__lesson" type="button" data-action="select-topic" data-topic-id="${esc(lesson.id)}" aria-expanded="false" aria-label="Выбрать тему: ${copyEsc(lesson.title)}">
      <span class="subject-material__copy"><strong>${copyEsc(lesson.title)}</strong><span>${spaceSubject !== lesson.subject ? `${subjectName(lesson.subject)} · ` : ''}${lesson.grade} класс${status ? ` · ${status}` : ''}${lesson.advanced ? ' · Углубление' : ''}</span></span>
    </button>
    <div class="topic-choice-actions" data-topic-actions hidden><button type="button" class="button button-primary" data-lesson="${esc(lesson.id)}" aria-label="${action}: ${copyEsc(lesson.title)}">${action}</button></div>
  </li>`;
}

function currentLessonView(next, state, lessons, plan, grade, subject) {
  const draft = draftFor(state, next.id);
  const assigned = plan.recommended.some(lesson => lesson.id === next.id);
  const review = draft?.mode === 'review' || (!draft && !assigned && lessonReady(state.progress?.[next.id], next));
  const recap = draft && isRecapBlocking(draft.recap, lessons)
    ? lessons.find(lesson => lesson.id === draft.recap.sourceLessonId && lesson.subject === next.subject) : null;
  const action = recap || draft && review ? 'Продолжить повторение' : draft ? 'Продолжить урок'
    : review ? 'Повторить тему' : 'Начать урок';
  const status = recap ? 'Сначала повторение' : review ? 'Повторение' : draft ? 'Текущий урок' : 'Следующий урок';
  const bridge = next.subject !== subject;
  return `<section class="study-session subject-current" data-subject-current aria-labelledby="subject-current-title">
    <div class="study-session-top"><span class="study-session-label">${bridge ? `Подготовка к ${subject === 'geometry' ? 'геометрии' : 'алгебре'}` : status}</span><span class="study-subject">${bridge ? `${subjectName(next.subject)} · ` : ''}${next.grade} класс</span></div>
    <h2 id="subject-current-title">${copyEsc(next.title)}</h2>
    ${recap ? `<p class="study-session-description">Повторим: ${copyEsc(recap.title)}</p>`
      : next.grade < grade ? `<p class="study-session-description">Повторение материала ${next.grade} класса.</p>` : ''}
    <div class="study-session-format">${icon('clock')}${review ? '3 задания' : `Примерно ${LESSON_DURATION_LABEL}`}</div>
    <div class="study-session-actions"><button class="home-lesson-continue" type="button" data-lesson="${esc(next.id)}" aria-label="${action}: ${copyEsc(next.title)}"><span>${action}</span>${icon('arrow')}</button><a class="study-reference" href="#theory/${esc(next.id)}">Читать теорию</a></div>
  </section>`;
}

function catalogView(course, state, grade, currentId, assignedIds) {
  const grades = [...new Set(course.map(lesson => lesson.grade))];
  return `<details class="subject-catalog"><summary><span><strong>Все темы</strong><small>7–11 классы · ${lessonCount(course.length)}</small></span>${icon('down')}</summary>
    <div class="subject-catalog__grades">${grades.map(item => {
      const pool = course.filter(lesson => lesson.grade === item);
      return `<details class="subject-grade" ${item === grade ? 'open' : ''}><summary><strong>${item} класс</strong><span>${lessonCount(pool.length)}</span>${icon('down')}</summary><div class="subject-grade__chapters">${groupChapters(pool).map(chapter => `<section class="subject-chapter"><h3>${esc(chapter.title)}</h3><ul class="subject-materials">${chapter.lessons.map(lesson => materialRow(lesson, state, { currentId, assignedIds })).join('')}</ul></section>`).join('')}</div></details>`;
    }).join('')}</div>
  </details>`;
}

/** A subject space reads shared learning records without creating or awarding progress. */
export function subjectSpaceView(state, stats, lessons, subject) {
  if (!validStudySubject(subject)) return '';
  const plan = getLearningPlan(state, lessons, subject);
  const grade = plan.grade;
  const course = orderedCourseLessons(lessons, { subject });
  // Keep prerequisite bridges in order; the catalogue and history remain subject-specific.
  const recommended = plan.recommended;
  const assignedIds = new Set(recommended.map(lesson => lesson.id));
  const next = pendingSubjectLesson(state, lessons, subject) || recommended[0]
    || (stats.due ?? []).find(lesson => lesson.subject === subject && lesson.grade <= grade);
  const currentCourse = course.filter(lesson => lesson.grade === grade);
  const mastered = currentCourse.filter(lesson => lessonReady(state.progress?.[lesson.id], lesson) && !assignedIds.has(lesson.id)).length;
  const learned = course.filter(lesson => state.progress?.[lesson.id]?.completedAt)
    .sort((a, b) => state.progress[b.id].completedAt - state.progress[a.id].completedAt);
  const upcoming = recommended.filter(lesson => lesson.id !== next?.id).slice(0, 3);
  const complete = currentCourse.length > 0 && mastered === currentCourse.length;
  return `<div class="subject-space" data-subject-space="${subject}">
    <header class="subject-space__heading section-intro section-intro--${subject}"><div class="section-intro__copy"><div><h1>${subjectName(subject)}</h1><p>${grade} класс</p></div><span class="subject-space__count">Закреплено ${mastered} из ${currentCourse.length}</span></div>${sectionArtwork(subject === 'geometry' ? 'pythagoras' : 'algebra')}</header>
    ${next ? currentLessonView(next, state, lessons, plan, grade, subject) : `<section class="subject-space__empty" data-subject-current><h2>${complete ? `Темы ${grade} класса закреплены` : 'Новых уроков пока нет'}</h2><p>${complete ? 'Можно повторить пройденное или открыть другую тему ниже.' : 'Доступные темы появятся в этом разделе.'}</p></section>`}
    <section class="subject-section-block" data-subject-history aria-labelledby="subject-history-title"><div class="subject-section-heading"><h2 id="subject-history-title">Пройденный материал</h2>${learned.length ? `<span>${lessonCount(learned.length)}</span>` : ''}</div>
      ${learned.length ? `<ul class="subject-materials">${learned.slice(0, 3).map(lesson => materialRow(lesson, state, { history: true, assignedIds })).join('')}</ul>${learned.length > 3 ? `<details class="subject-history-more"><summary>Ещё ${lessonCount(learned.length - 3)} ${icon('down')}</summary><ul class="subject-materials">${learned.slice(3).map(lesson => materialRow(lesson, state, { history: true, assignedIds })).join('')}</ul></details>` : ''}` : '<p class="subject-space__note">Здесь появятся завершённые уроки.</p>'}
    </section>
    ${upcoming.length ? `<section class="subject-section-block" aria-labelledby="subject-upcoming-title"><div class="subject-section-heading"><h2 id="subject-upcoming-title">Дальше по программе</h2></div><ol class="subject-materials subject-upcoming">${upcoming.map(lesson => materialRow(lesson, state, { assignedIds, spaceSubject: subject })).join('')}</ol></section>` : ''}
    ${course.length ? catalogView(course, state, grade, next?.id, assignedIds) : ''}
  </div>`;
}
