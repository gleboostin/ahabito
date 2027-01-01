// «Курсы»: the chapters of the active content pack for one class, as module
// cards with real progress. SAT Math and ОРТ live in the adaptive trainer;
// IELTS has no material yet and is shown as such.
import { lessonText } from './content-copy.js';
import { groupChapters, lessonReady, chapterLabel } from './curriculum.js';
import { lessonStage, LESSON_STAGES } from './lesson-stages.js';
import { LESSON_DURATION_LABEL } from './learning-format.js';
import { COURSES } from './course-filter.js';
import { skyIcon } from './sky-icons.js';

const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const subjectTitle = subject => subject === 'geometry' ? 'Геометрия' : 'Алгебра';
const GRADES = [7, 8, 9, 10, 11];

export const coursesGrade = (route, fallback) => {
  const match = /^courses\/(7|8|9|10|11)$/.exec(String(route ?? ''));
  if (match) return Number(match[1]);
  return GRADES.includes(Number(fallback)) ? Number(fallback) : 7;
};

function lessonStatus(state, lesson) {
  if (lessonReady(state.progress?.[lesson.id], lesson)) return { key: 'done', text: 'Изучено', action: 'Повторить' };
  const stage = lessonStage(state, lesson);
  if (stage.started) return { key: 'active', text: `Этап ${stage.index + 1} из ${LESSON_STAGES.length}: ${stage.label}`, action: 'Продолжить' };
  if (state.progress?.[lesson.id]?.completedAt) return { key: 'active', text: 'Нужно закрепить', action: 'Закрепить' };
  return { key: 'new', text: 'Не начато', action: 'Начать' };
}

/** Modules of one class: each chapter of each selected subject. */
export function courseModules(state, lessons, { grade, course = '' } = {}) {
  const subjects = course ? [course] : ['algebra', 'geometry'];
  return subjects.flatMap(subject => groupChapters(lessons.filter(lesson => lesson.grade === grade && lesson.subject === subject)).map(chapter => {
    const rows = chapter.lessons.map(lesson => ({ id: lesson.id, title: lessonText(lesson.title), status: lessonStatus(state, lesson) }));
    const done = rows.filter(row => row.status.key === 'done').length;
    return {
      id: `${subject}-${grade}-${chapter.id}`, subject, grade,
      label: chapterLabel(chapter), title: lessonText(chapter.title || 'Первые уроки'),
      rows, done, total: rows.length, percent: rows.length ? Math.round(done / rows.length * 100) : 0,
    };
  }));
}

const statusMark = key => `<span class="sky-status sky-status--${key}" aria-hidden="true">${key === 'done' ? skyIcon('check') : ''}</span>`;

function moduleCard(module) {
  const titleId = `module-${esc(module.id)}`;
  return `<article class="sky-card sky-module" aria-labelledby="${titleId}">
      <header class="sky-module__head">
        <span class="sky-tile sky-tile--${module.subject}">${skyIcon(module.subject)}</span>
        <span class="sky-module__title"><small>${subjectTitle(module.subject)} ${module.grade}${module.label ? ` · ${esc(module.label)}` : ''}</small><strong id="${titleId}">${esc(module.title)}</strong></span>
        <b class="sky-module__percent" aria-label="Изучено ${module.done} из ${module.total}">${module.percent}%</b>
      </header>
      <span class="sky-bar" aria-hidden="true"><i style="--value:${module.percent / 100}"></i></span>
      <ol class="sky-module__lessons">${module.rows.map(row => `<li class="sky-module__lesson is-${row.status.key}">
        ${statusMark(row.status.key)}
        <span class="sky-row__text"><strong>${esc(row.title)}</strong><small>${esc(row.status.text)}<span class="sky-dot"></span>${LESSON_DURATION_LABEL}</small></span>
        <button type="button" class="sky-link sky-module__action" data-lesson="${esc(row.id)}" aria-label="${row.status.action}: ${esc(row.title)}">${row.status.action}${skyIcon('right')}</button>
      </li>`).join('')}</ol>
    </article>`;
}

function filters(course, grade) {
  const chip = item => {
    if (item.kind === 'pack') return `<button type="button" class="sky-filter" data-course-filter="${item.id}" aria-pressed="${course === item.id}">${item.label}</button>`;
    if (item.kind === 'trainer') return `<a class="sky-filter" href="${item.href}">${item.label}${skyIcon('arrow')}</a>`;
    return `<button type="button" class="sky-filter" disabled title="Материалы готовятся">${item.label}<small>скоро</small></button>`;
  };
  return `<div class="sky-filters" role="group" aria-label="Курс"><button type="button" class="sky-filter" data-course-filter="" aria-pressed="${!course}">Все</button>${COURSES.map(chip).join('')}</div>
    <nav class="sky-grades" aria-label="Класс">${GRADES.map(value => `<a class="sky-grades__link" href="#courses/${value}"${value === grade ? ' aria-current="page"' : ''}>${value}<span class="sr-only"> класс</span></a>`).join('')}</nav>`;
}

export function coursesView(state, lessons, { grade, course = '', ownGrade } = {}) {
  const modules = courseModules(state, lessons, { grade, course });
  const pool = lessons.filter(lesson => lesson.grade === grade && (!course || lesson.subject === course));
  const done = pool.filter(lesson => lessonReady(state.progress?.[lesson.id], lesson)).length;
  return `<div class="sky-page sky-courses">
    <header class="sky-page__head">
      <div class="sky-page__title"><h1>Курсы</h1><span class="sky-chip sky-chip--outline">${grade} класс${grade === ownGrade ? ' · мой' : ''}</span></div>
      <span class="sky-meta">${skyIcon('check')}Изучено ${done} из ${pool.length}</span>
    </header>
    <div class="sky-courses__bar">${filters(course, grade)}</div>
    ${modules.length ? `<div class="sky-courses__grid">${modules.map(moduleCard).join('')}</div>` : `<section class="sky-card"><p class="sky-empty">В активном пакете пока нет уроков для ${grade} класса.</p></section>`}
    <section class="sky-card sky-courses__more">
      <div class="sky-ask__copy"><span class="sky-tile sky-tile--sat">${skyIcon('sat')}</span><div><h2>SAT Math и ОРТ</h2><p class="sky-muted">Экзаменационные курсы идут в тренажёре: диагностика, карта навыков и задания по уровню.</p></div></div>
      <a class="sky-btn sky-btn--soft" href="#adaptive">Открыть тренажёр${skyIcon('arrow')}</a>
    </section>
  </div>`;
}
