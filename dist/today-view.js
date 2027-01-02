// «Сегодня»: the learner's day built from stored progress, the active content
// pack and the rating API. Nothing here is sample data: every lesson, review,
// week day and leader comes from state, lessons or the server.
import { lessonText } from './content-copy.js';
import { getSubjectLearningPlans } from './learner.js';
import { createHomeData } from './redesign/home-data.js';
import { LESSON_STAGES, lessonStage, stagePercent } from './lesson-stages.js';
import { LESSON_DURATION_LABEL } from './learning-format.js';
import { filterLessons } from './course-filter.js';
import { skyIcon } from './sky-icons.js';
import { skyArt } from './sky-art.js';
import { openStudentCard } from './student-card.js';
import { skyAvatar, rankMark } from './sky-avatar.js';

const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const subjectTitle = subject => subject === 'geometry' ? 'Геометрия' : 'Алгебра';
const plural = (n, one, few, many) => n % 100 >= 11 && n % 100 <= 14 ? many : n % 10 === 1 ? one : n % 10 >= 2 && n % 10 <= 4 ? few : many;

export function todayDateLabel(now = new Date()) {
  try {
    const text = new Intl.DateTimeFormat('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' }).format(now);
    return text.charAt(0).toUpperCase() + text.slice(1);
  } catch { return ''; }
}

const lessonItem = (state, lesson) => {
  const stage = lessonStage(state, lesson);
  return { id: lesson.id, title: lessonText(lesson.title), subject: lesson.subject, grade: lesson.grade, stage, percent: stagePercent(stage) };
};

/** Presentation snapshot for «Сегодня»; reads records, never writes them. */
export function createTodayData(state = {}, lessons = [], { stats, name = '', course = '' } = {}) {
  const home = createHomeData(state, lessons, { stats, name });
  const pool = filterLessons(lessons, course);
  const subjects = course ? home.subjects.filter(subject => subject.id === course) : home.subjects;
  const currentSummary = course ? subjects[0]?.next : home.currentLesson ?? subjects.find(subject => subject.next)?.next;
  const current = currentSummary ? lessons.find(lesson => lesson.id === currentSummary.id) : null;
  const plans = getSubjectLearningPlans(state, lessons);
  const queues = subjects.map(subject => plans[subject.id]?.recommended ?? []);
  const upcoming = [];
  // Alternate subjects so both stay visible; skip the lesson in the hero.
  for (let i = 0; upcoming.length < 4 && queues.some(queue => i < queue.length); i++) {
    for (const queue of queues) {
      const lesson = queue[i];
      if (lesson && lesson.id !== current?.id && !upcoming.some(item => item.id === lesson.id) && upcoming.length < 4) upcoming.push(lessonItem(state, lesson));
    }
  }
  const due = (Array.isArray(stats?.due) ? stats.due : []).filter(lesson => pool.includes(lesson));
  const week = home.week;
  return {
    name: home.name,
    grade: home.grade,
    course,
    current: current ? { ...lessonItem(state, current), resuming: Boolean(currentSummary.resuming) } : null,
    due: due.slice(0, 3).map(lesson => ({ id: lesson.id, title: lessonText(lesson.title), subject: lesson.subject, grade: lesson.grade })),
    dueCount: due.length,
    upcoming,
    week,
    activeDays: week.filter(day => day.active).length,
    streak: home.streak,
    subjects: subjects.map(({ id, title, percent, mastered, total }) => ({ id, title, percent, mastered, total })),
  };
}

const subjectIcon = subject => skyIcon(subject === 'geometry' ? 'geometry' : 'algebra');
const courseName = item => `${subjectTitle(item.subject)} ${item.grade}`;

function heroView(data) {
  const lesson = data.current;
  if (!lesson) {
    return `<section class="sky-card sky-hero" aria-labelledby="today-hero-title">
      ${skyArt('practice', 'sky-art sky-hero__art')}
      <div class="sky-hero__body">
        <div class="sky-hero__meta"><span class="sky-label">${skyIcon('check')}Программа пройдена</span></div>
        <h2 id="today-hero-title">Все уроки плана завершены</h2>
        <div class="sky-milestone"><p>Загляни в повторение или выбери тему другого класса.</p></div>
        <a class="sky-cta" href="#courses">Открыть курсы${skyIcon('arrow')}</a>
      </div>
    </section>`;
  }
  const stage = lesson.stage;
  const reached = stage.started ? stage.index : stage.done - 1;
  const segments = LESSON_STAGES.map((name, index) => `<i class="${index <= Math.max(reached, stage.index) ? 'is-filled' : ''}" title="${name}"></i>`).join('');
  return `<section class="sky-card sky-hero" aria-labelledby="today-hero-title">
      ${skyArt(lesson.subject, 'sky-art sky-hero__art')}
      <div class="sky-hero__body">
        <div class="sky-hero__meta"><span class="sky-label">${subjectIcon(lesson.subject)}${courseName(lesson)}</span><span class="sky-meta">${skyIcon('clock')}${LESSON_DURATION_LABEL}</span></div>
        <h2 id="today-hero-title">${esc(lesson.title)}</h2>
        <div class="sky-milestone">
          <p>Этап ${stage.index + 1} из ${LESSON_STAGES.length} <b>·</b> <strong>${stage.label}</strong></p>
          <div class="sky-segments" role="progressbar" aria-label="Этапы урока" aria-valuemin="0" aria-valuemax="${LESSON_STAGES.length}" aria-valuenow="${stage.done}" aria-valuetext="Пройдено этапов: ${stage.done} из ${LESSON_STAGES.length}">${segments}</div>
        </div>
        <button type="button" class="sky-cta" data-lesson="${esc(lesson.id)}">${stage.started ? 'Продолжить занятие' : 'Начать занятие'}${skyIcon('arrow')}</button>
      </div>
    </section>`;
}

function reviewView(data) {
  const rows = data.due.map(item => `<li class="sky-review__row">
      <span class="sky-tile sky-tile--sm sky-tile--${item.subject}">${subjectIcon(item.subject)}</span>
      <span class="sky-review__text"><h3>${esc(item.title)}</h3><span class="sky-meta">${subjectTitle(item.subject)}<i></i>${item.grade} класс</span></span>
      <button type="button" class="sky-repeat" data-review="${esc(item.id)}" aria-label="Повторить: ${esc(item.title)}">Повторить</button>
    </li>`).join('');
  const more = data.dueCount > data.due.length ? `<a class="sky-link sky-review__more" href="#review">Ещё ${data.dueCount - data.due.length}${skyIcon('arrow')}</a>` : '';
  return `<section class="sky-card sky-panel sky-review" aria-labelledby="today-review-title">
      <div class="sky-panel__head"><h2 id="today-review-title">Повторить сегодня</h2><span class="sky-due" aria-label="всего ${data.dueCount}">${data.dueCount}</span></div>
      ${rows ? `<ul class="sky-review__list">${rows}</ul>${more}` : `<div class="sky-review__done"><span class="sky-link">${skyIcon('check')}Сегодня повторять нечего</span><p>На сегодня заданий больше нет. Пройденные темы вернутся сюда через 1, 3, 7 и 14 дней.</p></div>`}
    </section>`;
}

function upcomingView(data) {
  const rows = data.upcoming.map(item => {
    const verb = item.stage.started ? 'Продолжить' : 'Начать';
    return `<li class="sky-up__row">
      <span class="sky-tile sky-tile--${item.subject}">${subjectIcon(item.subject)}</span>
      <span class="sky-up__info"><button type="button" class="sky-up__title" data-lesson="${esc(item.id)}">${esc(item.title)}</button><span class="sky-meta">${subjectTitle(item.subject)}<i></i>${skyIcon('clock')}${LESSON_DURATION_LABEL}</span></span>
      <span class="sky-up__progress"><span class="sky-bar" aria-hidden="true"><i style="--value:${item.percent / 100}"></i></span><strong>${item.percent}%</strong></span>
      <button type="button" class="sky-begin" data-lesson="${esc(item.id)}" aria-label="${verb}: ${esc(item.title)}">${verb}${skyIcon('right')}</button>
    </li>`;
  }).join('');
  return `<section class="sky-card sky-panel sky-up" aria-labelledby="today-upcoming-title">
      <div class="sky-panel__head"><h2 id="today-upcoming-title">Ближайшие уроки</h2><a class="sky-link" href="#courses">Все курсы${skyIcon('arrow')}</a></div>
      ${rows ? `<ul class="sky-up__list">${rows}</ul>` : `<div class="sky-up__empty"><p>В плане больше нет уроков.</p><a class="sky-link" href="#courses">Открыть программу${skyIcon('arrow')}</a></div>`}
    </section>`;
}

function weekView(data) {
  const days = data.week.map(day => `<li class="sky-week__day${day.active ? ' is-reached' : ''}${day.today ? ' is-now' : ''}"${day.today ? ' aria-current="date"' : ''}><span>${esc(day.label)}</span><i aria-hidden="true">${day.active ? skyIcon('check') : day.today ? '<b></b>' : ''}</i><span class="sr-only">${day.active ? 'занимался' : 'без занятий'}</span></li>`).join('');
  return `<div class="sky-week" aria-labelledby="today-week-title">
      <div class="sky-week__head"><h2 id="today-week-title">Прогресс недели</h2><strong>${data.activeDays} из 7 ${plural(data.activeDays, 'дня', 'дней', 'дней')}</strong></div>
      <ol class="sky-week__days">${days}</ol>
    </div>`;
}

const leadersShell = () => `<div class="sky-leaders" aria-labelledby="today-leaders-title">
      <div class="sky-leaders__head"><h2 id="today-leaders-title">Лидеры рейтинга</h2><a class="sky-leaders__all" href="#rating">Топ-5</a></div>
      <div id="today-leaders" aria-live="polite"><p class="sky-empty" role="status">Загружаем рейтинг…</p></div>
    </div>`;

const resultsView = data => `<section class="sky-card sky-panel sky-results" aria-label="Неделя и рейтинг">${weekView(data)}${leadersShell()}</section>`;

const nameOf = row => String(row?.displayName || row?.username || 'Ученик');

/** Top five of the server rating, each opening the public student card. */
export function leadersMarkup(data) {
  const rows = (Array.isArray(data?.rankings) ? data.rankings : []).filter(row => Number(row.place) >= 1 && Number(row.place) <= 5).sort((a, b) => Number(a.place) - Number(b.place));
  if (!rows.length) return '<p class="sky-empty">Рейтинг пока пуст: в него попадут ученики с подтверждёнными темами.</p>';
  return `<ol class="sky-leaders__list">${rows.map(row => {
    const place = Number(row.place), points = Number(row.points) || 0;
    const inner = `${rankMark(place)}<span class="sky-leaders__avatar" aria-hidden="true">${skyAvatar(row.id || nameOf(row), 30)}</span><b class="sky-leaders__name">${esc(nameOf(row))}${row.isCurrent ? ' · ты' : ''}</b><strong class="sky-leaders__points">${points.toLocaleString('ru-RU')} <span>${plural(points, 'балл', 'балла', 'баллов')}</span></strong>`;
    const body = typeof row.id === 'string' && row.id
      ? `<button type="button" class="sky-leaders__row" data-student-card="${esc(row.id)}" aria-haspopup="dialog" title="Открыть профиль">${inner}</button>`
      : `<span class="sky-leaders__row">${inner}</span>`;
    return `<li class="${row.isCurrent ? 'is-current' : ''}"${row.isCurrent ? ' aria-current="true"' : ''}>${body}</li>`;
  }).join('')}</ol>`;
}

export function mountTodayLeaders(root, { api, user, onNavigate = value => { location.hash = value; } } = {}) {
  const host = () => root?.querySelector?.('#today-leaders');
  let disposed = false;
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  if (!host()) return { destroy() {} };
  if (!user?.id || typeof api !== 'function') {
    host().innerHTML = '<p class="sky-empty">Рейтинг видят ученики с аккаунтом.</p><a class="sky-btn sky-btn--soft sky-btn--sm" href="#auth">Войти в аккаунт</a>';
    return { destroy() { disposed = true; } };
  }
  Promise.resolve(api('/api/rating', { signal: controller?.signal })).then(data => {
    if (!disposed && host()) host().innerHTML = leadersMarkup(data);
  }).catch(error => {
    if (disposed || error?.name === 'AbortError' || !host()) return;
    host().innerHTML = `<p class="sky-empty" role="alert">${error?.status === 401 ? 'Войди в аккаунт, чтобы увидеть рейтинг.' : 'Не удалось загрузить рейтинг.'}</p>`;
  });
  const onClick = event => {
    const card = event.target.closest?.('[data-student-card]');
    if (!card || !host()?.contains(card)) return;
    const id = card.dataset.studentCard;
    openStudentCard({ api, id, self: id === user.id, opener: card, doc: root.ownerDocument, onMessage: peer => onNavigate(`chat/${peer}`) });
  };
  root.addEventListener('click', onClick);
  return { destroy() { if (disposed) return; disposed = true; controller?.abort(); root.removeEventListener('click', onClick); } };
}

/** The whole page. `askForm` is the tutor question form from ui.js. */
export function skyTodayView(data, { askForm = '', now = new Date() } = {}) {
  const greeting = data.name ? `Привет, ${esc(data.name)}!` : 'Привет!';
  return `<div class="sky-page sky-today">
    <header class="sky-page__head">
      <div class="sky-page__title"><h1 id="home-title">${greeting}</h1><span class="sky-grade">${data.grade} класс</span></div>
      <span class="sky-date">${skyIcon('calendar')}${esc(todayDateLabel(now))}</span>
    </header>
    <div class="sky-dashboard${data.course ? ' is-filtered' : ''}">${heroView(data)}${reviewView(data)}${upcomingView(data)}${resultsView(data)}</div>
    <section class="sky-card sky-panel sky-ask" aria-labelledby="today-ask-title">
      <div class="sky-panel__head"><h2 id="today-ask-title">Спросить ИИ-репетитора</h2><span class="sky-meta">Тема или условие задачи — разберём по шагам</span></div>
      ${askForm}
    </section>
  </div>`;
}
