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

const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const subjectTitle = subject => subject === 'geometry' ? 'Геометрия' : 'Алгебра';
const initials = value => Array.from(String(value || '?').trim()).slice(0, 2).join('').toUpperCase();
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

function heroView(data) {
  const lesson = data.current;
  if (!lesson) {
    return `<section class="sky-card sky-hero" aria-labelledby="today-hero-title">
      <div class="sky-hero__copy">
        <span class="sky-chip">${skyIcon('check')}Программа пройдена</span>
        <h2 class="sky-hero__title" id="today-hero-title">Все уроки плана завершены</h2>
        <p class="sky-muted">Загляни в повторение или выбери тему другого класса в курсах.</p>
        <div class="sky-hero__actions"><a class="sky-btn sky-btn--primary" href="#courses">Открыть курсы ${skyIcon('arrow')}</a></div>
      </div>
      <div class="sky-hero__art">${skyArt('practice')}</div>
    </section>`;
  }
  const stage = lesson.stage;
  const segments = LESSON_STAGES.map((name, index) => `<i class="${index < stage.done ? 'is-done' : index === stage.index && stage.started ? 'is-current' : ''}" title="${name}"></i>`).join('');
  const action = stage.started ? 'Продолжить занятие' : 'Начать урок';
  return `<section class="sky-card sky-hero" aria-labelledby="today-hero-title">
      <div class="sky-hero__copy">
        <div class="sky-hero__meta"><span class="sky-chip sky-chip--${lesson.subject}">${skyIcon(lesson.subject)}${subjectTitle(lesson.subject)} · ${lesson.grade} класс</span><span class="sky-meta">${skyIcon('clock')}${LESSON_DURATION_LABEL}</span></div>
        <h2 class="sky-hero__title" id="today-hero-title">${esc(lesson.title)}</h2>
        <p class="sky-hero__stage">Этап ${stage.index + 1} из ${LESSON_STAGES.length}<span class="sky-dot"></span><b>${stage.label}</b></p>
        <div class="sky-segments" role="progressbar" aria-label="Этапы урока" aria-valuemin="0" aria-valuemax="${LESSON_STAGES.length}" aria-valuenow="${stage.done}" aria-valuetext="Пройдено этапов: ${stage.done} из ${LESSON_STAGES.length}">${segments}</div>
        <div class="sky-hero__actions"><button type="button" class="sky-btn sky-btn--primary" data-lesson="${esc(lesson.id)}">${action} ${skyIcon('arrow')}</button><a class="sky-btn sky-btn--ghost" href="#theory/${esc(lesson.id)}">${skyIcon('book')}Конспект</a></div>
      </div>
      <div class="sky-hero__art">${skyArt(lesson.subject)}</div>
    </section>`;
}

function reviewView(data) {
  const rows = data.due.map(item => `<li class="sky-row">
      <span class="sky-tile sky-tile--sm sky-tile--${item.subject}">${skyIcon(item.subject)}</span>
      <span class="sky-row__text"><strong>${esc(item.title)}</strong><small>${subjectTitle(item.subject)}<span class="sky-dot"></span>${item.grade} класс</small></span>
      <button type="button" class="sky-btn sky-btn--warm sky-btn--sm" data-review="${esc(item.id)}" aria-label="Повторить: ${esc(item.title)}">Повторить</button>
    </li>`).join('');
  return `<section class="sky-card sky-review" aria-labelledby="today-review-title">
      <div class="sky-card__head"><h2 id="today-review-title">Повторить сегодня${data.dueCount ? ` <span class="sky-badge" aria-label="всего ${data.dueCount}">${data.dueCount}</span>` : ''}</h2>${data.dueCount > data.due.length ? '<a class="sky-link" href="#review">Все' + skyIcon('arrow') + '</a>' : ''}</div>
      ${rows ? `<ul class="sky-list">${rows}</ul>` : `<p class="sky-empty">Сегодня повторять нечего. Пройденные темы вернутся сюда через день, потом через 3, 7 и 14 дней.</p>`}
    </section>`;
}

function upcomingView(data) {
  const rows = data.upcoming.map(item => `<li class="sky-row sky-row--lesson">
      <span class="sky-tile sky-tile--${item.subject}">${skyIcon(item.subject)}</span>
      <span class="sky-row__text"><strong>${esc(item.title)}</strong><small>${subjectTitle(item.subject)}<span class="sky-dot"></span>${item.grade} класс<span class="sky-dot"></span>${item.stage.started ? `Этап ${item.stage.index + 1}: ${item.stage.label}` : LESSON_DURATION_LABEL}</small></span>
      <span class="sky-row__meter"><span class="sky-bar" aria-hidden="true"><i style="--value:${item.percent / 100}"></i></span><b>${item.percent}%</b></span>
      <button type="button" class="sky-btn sky-btn--soft sky-btn--sm" data-lesson="${esc(item.id)}" aria-label="${item.stage.started ? 'Продолжить' : 'Начать'}: ${esc(item.title)}">${item.stage.started ? 'Продолжить' : 'Начать'}${skyIcon('right')}</button>
    </li>`).join('');
  return `<section class="sky-card sky-upcoming" aria-labelledby="today-upcoming-title">
      <div class="sky-card__head"><h2 id="today-upcoming-title">Ближайшие уроки</h2><a class="sky-link" href="#courses">Все курсы${skyIcon('arrow')}</a></div>
      ${rows ? `<ul class="sky-list">${rows}</ul>` : '<p class="sky-empty">В плане больше нет уроков. Открой курсы, чтобы выбрать тему.</p>'}
    </section>`;
}

function weekView(data) {
  const days = data.week.map(day => `<li class="sky-week__day${day.active ? ' is-active' : ''}${day.today ? ' is-today' : ''}"${day.today ? ' aria-current="date"' : ''}><span>${esc(day.label)}</span><i aria-hidden="true">${day.active ? skyIcon('check') : ''}</i><span class="sr-only">${day.active ? 'занимался' : 'без занятий'}</span></li>`).join('');
  return `<section class="sky-card sky-week" aria-labelledby="today-week-title">
      <div class="sky-card__head"><h2 id="today-week-title">Прогресс недели</h2><small>${data.activeDays} из 7 ${plural(data.activeDays, 'дня', 'дней', 'дней')}</small></div>
      <ol class="sky-week__days">${days}</ol>
      <div class="sky-week__goal"><span class="sky-bar" aria-hidden="true"><i style="--value:${data.activeDays / 7}"></i></span><small>${data.streak ? `Серия: ${data.streak} ${plural(data.streak, 'день', 'дня', 'дней')} подряд` : 'Позанимайся сегодня, чтобы начать серию'}</small></div>
    </section>`;
}

const leadersShell = () => `<section class="sky-card sky-leaders" aria-labelledby="today-leaders-title">
      <div class="sky-card__head"><h2 id="today-leaders-title">Лидеры рейтинга</h2><a class="sky-link" href="#rating">Рейтинг${skyIcon('arrow')}</a></div>
      <div id="today-leaders" aria-live="polite"><p class="sky-empty" role="status">Загружаем рейтинг…</p></div>
    </section>`;

const nameOf = row => String(row?.displayName || row?.username || 'Ученик');

/** Top five of the server rating, each opening the public student card. */
export function leadersMarkup(data) {
  const rows = (Array.isArray(data?.rankings) ? data.rankings : []).filter(row => Number(row.place) >= 1 && Number(row.place) <= 5).sort((a, b) => Number(a.place) - Number(b.place));
  if (!rows.length) return '<p class="sky-empty">Рейтинг пока пуст: в него попадут ученики с подтверждёнными темами.</p>';
  return `<ol class="sky-leaders__list">${rows.map(row => {
    const place = Number(row.place), points = Number(row.points) || 0;
    const person = `<span class="sky-leaders__avatar" aria-hidden="true">${esc(initials(nameOf(row)))}</span><span class="sky-leaders__name">${esc(nameOf(row))}${row.isCurrent ? ' · ты' : ''}</span>`;
    const who = typeof row.id === 'string' && row.id ? `<button type="button" class="sky-leaders__person" data-student-card="${esc(row.id)}" aria-haspopup="dialog" title="Открыть профиль">${person}</button>` : `<span class="sky-leaders__person">${person}</span>`;
    return `<li class="sky-leaders__row${row.isCurrent ? ' is-current' : ''}"${row.isCurrent ? ' aria-current="true"' : ''}><span class="sky-leaders__place${place <= 3 ? ` is-medal place-${place}` : ''}" aria-label="Место ${place}">${place}</span>${who}<span class="sky-leaders__points">${points.toLocaleString('ru-RU')} <small>${plural(points, 'балл', 'балла', 'баллов')}</small></span></li>`;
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
      <div class="sky-page__title"><h1 id="home-title">${greeting}</h1><span class="sky-chip sky-chip--outline">${data.grade} класс</span></div>
      <span class="sky-meta">${skyIcon('calendar')}${esc(todayDateLabel(now))}</span>
    </header>
    <div class="sky-today__grid">
      <div class="sky-today__main">${heroView(data)}${upcomingView(data)}</div>
      <div class="sky-today__side">${reviewView(data)}${weekView(data)}${leadersShell()}</div>
    </div>
    <section class="sky-card sky-ask" aria-labelledby="today-ask-title">
      <div class="sky-ask__copy"><span class="sky-tile sky-tile--review">${skyIcon('tutor')}</span><div><h2 id="today-ask-title">Спросить ИИ-репетитора</h2><p class="sky-muted">Тема или условие задачи — репетитор разберёт по шагам, с формулами.</p></div></div>
      ${askForm}
    </section>
  </div>`;
}
