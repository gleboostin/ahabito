import { lessonText } from './content-copy.js';
import { getLearningPlan } from './learner.js';
import { lessonReady } from './curriculum.js';
import { isRecapBlocking } from './recap.js';
import { studySubject, pendingSubjectLesson } from './subject-study.js';
import { LESSON_DURATION_LABEL } from './learning-format.js';

// The catalogue owns study controls; the main page introduces Ahabito.
// UI helpers are supplied by the caller to keep this module independent of ui.js.
export function studyDashboardView(state, stats, lessons, { esc, icon, subjectName, subjectPicker }) {
  const copyEsc = value => esc(lessonText(value));
  const subject = studySubject(state, lessons);
  const grade = state.learner?.profile?.grade ?? state.grade;
  const plan = { ...getLearningPlan({ ...state, grade }, lessons, subject), grade };
  const next = subject ? pendingSubjectLesson(state, lessons, subject)
    || plan.recommended[0]
    || (stats?.due || []).find(lesson => lesson.grade <= grade && lesson.subject === subject) : null;
  const isResume = !!next && !!state.drafts?.[next.id] && !state.drafts[next.id].resultSaved;
  const isDone = !!next && !plan.recommended.some(lesson => lesson.id === next.id)
    && lessonReady(state.progress[next.id], next);
  const shortReview = isDone || (isResume && state.drafts[next.id].mode === 'review');
  const pendingRecap = isResume && isRecapBlocking(state.drafts[next.id].recap, lessons)
    ? lessons.find(lesson => lesson.id === state.drafts[next.id].recap.sourceLessonId) : null;
  const actionLabel = pendingRecap || (isResume && shortReview) ? 'Продолжить повторение'
    : isResume ? 'Продолжить урок' : isDone ? 'Потренироваться' : 'Начать урок';
  const nextStatus = pendingRecap ? 'Сначала повторение' : shortReview ? 'Повторение'
    : isResume ? 'Текущий урок' : 'Следующий урок';

  return `<section class="study-dashboard" aria-label="Твои занятия">
    <section class="mentor-subjects" aria-label="Выбор предмета"><span class="mentor-card-label">Выбери предмет</span>${subjectPicker(state, lessons)}<a class="mentor-course-link" href="${subject ? `#subject/${subject}` : '#topics'}">${subject ? 'Все темы предмета' : 'Поиск по всем темам'} ${icon('arrow')}</a></section>
    <div class="study-dashboard-current">
      ${next ? `<section class="study-session" aria-labelledby="next-lesson-title"><div class="study-session-top"><span class="study-session-label">${nextStatus}</span><span class="study-subject">${subjectName(next.subject)} · ${next.grade} класс</span></div><h2 id="next-lesson-title">${copyEsc(next.title)}</h2>${pendingRecap ? `<p class="study-session-description">Повторим: ${copyEsc(pendingRecap.title)}</p>` : ''}<div class="study-session-format">${icon('clock')}${shortReview ? '3 задания' : `Примерно ${LESSON_DURATION_LABEL}`}</div><div class="study-session-actions"><button class="home-lesson-continue" data-lesson="${esc(next.id)}" aria-label="${actionLabel}: ${copyEsc(next.title)}"><span>${actionLabel}</span>${icon('arrow')}</button><a class="study-reference" href="#theory/${esc(next.id)}">Читать теорию</a></div></section>` : `<section class="home-empty study-empty"><h2>${subject ? 'Новых уроков пока нет' : 'Выбери предмет для начала'}</h2>${subject ? `<a class="button button-primary" href="#subject/${subject}">Все темы предмета ${icon('arrow')}</a>` : ''}</section>`}
    </div>
  </section>`;
}
