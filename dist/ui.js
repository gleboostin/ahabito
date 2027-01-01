import { achievements } from './achievements.js';
import { learnerTheory } from './learner-guides.js';
import { lessonText } from './content-copy.js';
import { getLearningPlan } from './learner.js';
import { getAdaptiveState } from './adaptive.js';
import { textbooks, chapterLabel, groupChapters, lessonCount, plural, lessonReady } from './curriculum.js';
import { geometryDiagram } from './geometry-visuals.js';
import { geometryQuestionDiagram } from './question-diagrams.js';
import { personalPlanView } from './adaptive-ui.js';
import { studySubject } from './subject-study.js';
import { LESSON_DURATION_LABEL } from './learning-format.js';
import { cardNavigationView, navItems } from './card-nav-view.js';
import { skyIcon } from './sky-icons.js';
import { readCourseFilter } from './course-filter.js';
import { studyDashboardView } from './study-dashboard.js';
import { aboutContentView } from './about-home.js';
import { theoryReaderView } from './theory-ui.js';
import { sectionArtwork } from './section-art.js';
import { renderAccountProfile } from './account-profile-view.js';

export const esc = (value) => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const paths = {
  home: '<path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1Z"/>',
  topics: '<rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/>',
  review: '<path d="M3 10a9 9 0 1 1 2 8M3 4v6h6"/><path d="M12 7v5l3 2"/>',
  progress: '<path d="M5 20v-7M12 20V4M19 20V9"/>',
  chat: '<path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5H4l-2 2V11.5a9.5 9.5 0 0 1 19 0Z"/><path d="M7 9h9M7 13h6"/>',
  trophy: '<path d="M7 3h10v6a5 5 0 0 1-10 0ZM7 5H4v3a4 4 0 0 0 4 4M17 5h3v3a4 4 0 0 1-4 4M12 14v6M8 21h8"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21v-2a8 8 0 0 1 16 0v2"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',
  arrow: '<path d="M4 12h16m-6-6 6 6-6 6"/>',
  chevron: '<path d="m9 5 7 7-7 7"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  fire: '<path d="M12 3s1 5-3 8c0 0-2-1-2-4-7 9-2 15 5 15 8 0 10-10 4-15 0 4-2 5-2 5s2-5-2-9Z"/>',
  star: '<path d="m12 2 3 6.5 7 .9-5 5 1.2 7.1-6.2-3.4-6.2 3.4L7 14.4l-5-5 7-.9Z"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  book: '<path d="M12 5v16M3 3c4-1 7 0 9 2 2-2 5-3 9-2v16c-4-1-7 0-9 2-2-2-5-3-9-2Z"/>',
  bulb: '<path d="M8 17c0-4-3-4-3-9a7 7 0 0 1 14 0c0 5-3 5-3 9ZM9 21h6M9 17h6"/>',
  sound: '<path d="m11 5-6 4H2v6h3l6 4ZM15 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14"/>',
  back: '<path d="M20 12H4m6-6-6 6 6 6"/>',
  flag: '<path d="M5 21V3m0 1c6-4 8 4 14 0v10c-6 4-8-4-14 0"/>',
};
export const icon = (name, className = '') => `<svg class="icon ${className}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] || paths.book}</svg>`;
export const minutesLabel = n => `${n} ${n === 1 ? 'минута' : n < 5 ? 'минуты' : 'минут'}`;
export const daysLabel = n => n % 100 >= 11 && n % 100 <= 14 ? 'дней' : n % 10 === 1 ? 'день' : n % 10 >= 2 && n % 10 <= 4 ? 'дня' : 'дней';
export const subjectName = (subject) => subject === 'algebra' ? 'Алгебра' : 'Геометрия';
export const copyEsc = value => esc(lessonText(value));

export function art(type = 'cube', large = false) {
  const geometry = {
    cube: '<path d="m60 25 43 24v50l-43 25-43-25V49Z M17 49l43 25 43-25 M60 74v50" /><path class="art-dashed" d="M60 25v50M17 99l43-24 43 24"/><path class="art-fill" d="m17 72 43-23 43 50H60Z"/>',
    triangle: '<path d="m18 111 43-87 43 87Z"/><path class="art-dashed" d="M61 24v87"/><path d="M50 111v-11h11M32 111a22 22 0 0 0-5-18"/><text x="67" y="85">α</text>',
    pythagoras: '<path d="M27 106V37l69 69Z"/><path d="M27 92h14v14"/><text x="10" y="77">a</text><text x="55" y="124">b</text><text x="67" y="65">c</text>',
    circle: '<circle cx="60" cy="74" r="43"/><path d="m60 74 36-24M17 74h86"/><circle class="art-dot" cx="60" cy="74" r="3"/><text x="78" y="75">r</text>',
    cone: '<path d="M25 108 60 24 95 108"/><ellipse cx="60" cy="108" rx="35" ry="13"/><path class="art-dashed" d="M60 24v84"/>',
    sphere: '<circle cx="60" cy="74" r="42"/><ellipse class="art-dashed" cx="60" cy="74" rx="42" ry="13"/><path d="M60 74 89 44"/><text x="75" y="59">R</text>',
    cylinder: '<ellipse cx="60" cy="35" rx="35" ry="15"/><path d="M25 35v73c0 20 70 20 70 0V35"/><ellipse class="art-dashed" cx="60" cy="108" rx="35" ry="15"/><path d="M60 35h35"/><text x="70" y="27">r</text>',
    parabola: '<path class="art-dashed" d="M12 101h96M60 18v110"/><path d="M19 25Q60 166 101 25"/><text x="89" y="122">x</text>',
    equation: '<text class="art-equation" x="60" y="85" text-anchor="middle">x + 2</text><path d="M27 101h66"/><text x="60" y="128" text-anchor="middle">= 5</text>',
    root: '<path d="m14 72 15-8 16 37 23-70h42"/><text class="art-equation" x="83" y="83" text-anchor="middle">9</text>',
    power: '<text class="art-equation" x="36" y="98">a</text><text x="78" y="53">n</text>',
    derivative: '<path class="art-dashed" d="M14 110h96M22 17v104"/><path d="M28 100Q56 99 98 23M28 116l73-75"/><circle class="art-dot" cx="67" cy="70" r="4"/>',
  };
  return `<svg class="math-art ${large ? 'math-art-large' : ''}" viewBox="0 0 120 145" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true">${geometry[type] || geometry.cube}</svg>`;
}
export function bottomNavigationView() {
  return `<nav class="pill-nav" aria-label="Основная навигация"><div class="pill-nav__stage"><span class="pill-nav__indicator" aria-hidden="true"></span><div class="pill-nav__links">${navItems.map(([id,ico,label])=>`<a class="pill-nav__item" href="#${id}" data-nav-key="${id}">${skyIcon(ico,'icon')}<span class="pill-nav__label">${label}</span></a>`).join('')}</div></div></nav>`;
}
export const brandHeader = () => `<header class="site-header"><a class="site-brand" href="#today" aria-label="Ahabito — главная"><img src="./assets/ahabito-wordmark.jpg" alt="Ahabito" width="1774" height="887"></a></header>`;
export function shell(page = 'today', _state = {}, stats = {}, account = null) {
  return `<div class="workspace editorial-workspace sky-workspace">
    ${cardNavigationView(page, stats.due?.length ?? 0, { name: _state.learner?.profile?.name, grade: _state.learner?.profile?.grade ?? _state.grade }, account, { streak: stats.streak ?? 0, course: readCourseFilter() })}
    <main id="main-content" tabindex="-1"></main>
  </div>`;
}
export function gradePicker(grade) {
  return `<label class="grade-picker"><span class="sr-only">Выбрать класс</span><select id="grade-select" aria-label="Выбрать класс">${[7,8,9,10,11].map(n=>`<option value="${n}" ${n === grade ? 'selected' : ''}>${n} класс</option>`).join('')}</select>${icon('down')}</label>`;
}
export function lessonCard(lesson, state, ordinal = null) {
  const progress = state.progress[lesson.id];
  const isDone = lessonReady(progress, lesson);
  const hasDraft = !!state.drafts?.[lesson.id] && !state.drafts[lesson.id].resultSaved;
  const action = hasDraft ? 'Продолжить урок' : isDone ? 'Повторить тему' : 'Начать урок';
  return `<article class="topic-card-shell ${hasDraft ? 'is-current' : ''}" data-topic-choice><button type="button" class="topic-card ${isDone ? 'topic-done' : ''}" data-action="select-topic" data-topic-id="${esc(lesson.id)}" aria-expanded="false" aria-label="Выбрать тему: ${copyEsc(lesson.title)}">
    <span class="topic-card-body"><span class="topic-eyebrow">${ordinal == null ? subjectName(lesson.subject) : `Тема ${ordinal}`}<span>·</span>${lesson.grade} класс${lesson.advanced ? '<span class="advanced-label">Углубление</span>' : ''}</span><strong>${copyEsc(lesson.title)}</strong><span class="topic-description">${copyEsc(lesson.description)}</span>${hasDraft || isDone ? `<span class="topic-meta">${hasDraft ? 'Продолжить урок' : 'Практика пройдена'}</span>` : ''}</span>
    </button><div class="topic-choice-actions" data-topic-actions hidden><button type="button" class="button button-primary" data-lesson="${esc(lesson.id)}" aria-label="${action}: ${copyEsc(lesson.title)}">${action}</button></div></article>`;
}
export const grades = [7,8,9,10,11];
export function gradeTabs(grade, mode = 'home') {
  return `<nav class="grade-tabs" aria-label="Выбрать класс">${grades.map(n => mode === 'home'
    ? `<button class="grade-tab ${n === grade ? 'selected' : ''}" data-grade="${n}" aria-pressed="${n === grade}"><strong>${n}</strong><span>класс</span></button>`
    : `<a class="grade-tab ${n === grade ? 'selected' : ''}" href="#class/${n}" ${n === grade ? 'aria-current="page"' : ''}><strong>${n}</strong><span>класс</span></a>`).join('')}</nav>`;
}
export function classesView(state, lessons, stats) {
  const grade = state.learner?.profile?.grade ?? state.grade;
  const subject = studySubject(state, lessons);
  return `<section class="section-intro section-intro--lessons"><div class="section-intro__copy"><div><h1>Уроки</h1><p>${grade} класс</p></div><a href="#topics" class="text-link">${icon('search')} Поиск по всем темам</a></div>${sectionArtwork(subject === 'geometry' ? 'pythagoras' : 'algebra')}</section>
  ${studyDashboardView(state, stats, lessons, {esc, icon, subjectName, subjectPicker})}
  ${subject ? gradeCurriculumView(grade, state, lessons, [subject]) : ''}`;
}
function gradeCurriculumView(grade, state, lessons, subjects = ['algebra','geometry']) {
  const pool=lessons.filter(l=>l.grade === grade);
  return subjects.map(subject=>{
    const subjectLessons=pool.filter(l=>l.subject === subject);
    const chapters=groupChapters(subjectLessons);
    const ordinals=new Map(chapters.flatMap(chapter=>chapter.lessons).map((lesson,index)=>[lesson.id,index+1]));
    return `<section class="subject-section" aria-labelledby="subject-${subject}"><div class="section-heading"><div><h2 id="subject-${subject}">${subjectName(subject)}</h2><p>${subject === 'algebra' ? 'Выражения, уравнения, функции и работа с данными' : 'Фигуры, доказательства, теория и задачи'}</p></div><span class="subject-count">${lessonCount(subjectLessons.length)}</span></div>
    ${chapters.map((chapter,index)=>{
      if(chapter.id === 'intro') return `<div class="topic-grid">${chapter.lessons.map(l=>lessonCard(l,state,ordinals.get(l.id))).join('')}</div>`;
      const done=chapter.lessons.filter(l=>lessonReady(state.progress[l.id],l)).length;
      return `<details class="curriculum-chapter" ${index === 0 ? 'open' : ''}><summary><span class="chapter-copy"><strong>${esc(chapter.title)}</strong><small>${lessonCount(chapter.lessons.length)} · закреплено ${done} из ${chapter.lessons.length}</small></span>${icon('down')}</summary><div class="chapter-lessons"><div class="topic-grid">${chapter.lessons.map(l=>lessonCard(l,state,ordinals.get(l.id))).join('')}</div></div></details>`;
    }).join('')}</section>`;
  }).join('');
}
export function classView(grade, state, lessons) {
  const pool=lessons.filter(l=>l.grade === grade);
  const completed=pool.filter(l=>lessonReady(state.progress[l.id],l)).length;
  return `<nav class="breadcrumbs" aria-label="Путь к странице"><a href="#classes">Уроки</a>${icon('chevron')}<span>${grade} класс</span></nav>
  <section class="section-intro section-intro--lessons"><div class="section-intro__copy"><div><h1>${grade} класс</h1><p>Алгебра и геометрия</p></div><span class="class-progress-label">Закреплено ${completed} из ${pool.length} уроков</span></div>${sectionArtwork('algebra')}</section>
  ${gradeTabs(grade,'class')}
  ${gradeCurriculumView(grade, state, lessons)}
  <div class="class-search-row"><span>Нужна тема из другого класса?</span><a href="#topics" class="text-link">${icon('search')} Поиск по всем темам</a></div><p class="content-note">После практики тема появится в повторении. За чтение теории очки не начисляются.${grade >= 10 ? ' В Ahabito общий учебник разделён между 10 и 11 классами. В твоей школе темы могут идти в другом порядке.' : ''}</p>`;
}
function homeLearningPlan(state, lessons, subject = studySubject(state, lessons)) {
  const grade = state.learner?.profile?.grade ?? state.grade;
  return { ...getLearningPlan({ ...state, grade }, lessons, subject), grade };
}
export function subjectPicker(state, lessons) {
  const selected = studySubject(state, lessons);
  return `<div class="study-subject-choice" role="group" aria-label="Предмет для занятий">${['algebra', 'geometry'].map(subject => `<button type="button" class="study-subject-button ${selected === subject ? 'is-selected' : ''}" data-action="choose-subject" data-subject="${subject}" aria-pressed="${selected === subject}">${subjectName(subject)}</button>`).join('')}</div>`;
}
export function homeSearchPrompt(state, accountDisplayName = '') {
  const name = accountDisplayName.trim() || state.learner?.profile?.name?.trim();
  return `${name ? `${name}, какую` : 'Какую'} тему разобрать?`;
}
export function todayView(state, stats, lessons, accountDisplayName = '') {
  const searchPrompt = homeSearchPrompt(state, accountDisplayName);
  return `<div class="today-home editorial-home mentor-home about-home">
    <section class="mentor-hero" aria-labelledby="home-title">
      <div class="hero-math-background" aria-hidden="true">
        <svg class="hero-math-mark hero-math-mark--graph" viewBox="0 0 160 140" fill="none" focusable="false">
          <path class="hero-math-grid" d="M24 20v100m32-100v100m32-100v100m32-100v100M16 32h128M16 64h128M16 96h128"/>
          <path d="M16 112h130m-9-5 9 5-9 5M40 126V14m-5 9 5-9 5 9"/>
          <path class="hero-math-curve" d="M56 32c12 83 42 108 74 0"/>
          <circle cx="93" cy="94" r="3" fill="currentColor" stroke="none"/>
        </svg>
        <svg class="hero-math-mark hero-math-mark--triangle" viewBox="0 0 140 150" fill="none" focusable="false">
          <path class="hero-math-face" d="M26 122 61 24l60 98Z"/>
          <path d="m26 122 35-98 60 98ZM61 24v98"/>
          <path class="hero-math-grid" d="M61 110h12v12"/>
          <circle cx="26" cy="122" r="3" fill="currentColor" stroke="none"/>
          <circle cx="61" cy="24" r="3" fill="currentColor" stroke="none"/>
          <circle cx="121" cy="122" r="3" fill="currentColor" stroke="none"/>
        </svg>
        <span class="hero-math-mark hero-math-mark--equation">a² + b² = c²</span>
        <span class="hero-math-mark hero-math-mark--root">√x</span>
        <span class="hero-math-mark hero-math-mark--plus">+</span>
        <span class="hero-math-mark hero-math-mark--equals">=</span>
      </div>
      <div class="mentor-welcome" data-motion-item><h1 class="home-title" id="home-title">Математика<br><span>7–11 классов.</span></h1></div>
    </section>
    <form id="home-search-form" data-motion-item class="home-search study-search" role="search" aria-label="Разбор темы">${icon('search')}<span class="home-search-field"><input id="home-search-input" name="query" maxlength="2000" type="search" autocomplete="off" enterkeyhint="search" placeholder=" " aria-label="Какую тему хотите разобрать?"><label class="home-search-prompt" for="home-search-input" aria-hidden="true">${esc(searchPrompt)}</label></span><button type="submit" class="home-search-submit" aria-label="Разобрать тему">${icon('arrow')}</button></form>
    <button type="button" class="about-scroll" data-about-scroll>Узнать об Ahabito ${icon('down')}</button>
    ${aboutContentView(lessons, {icon})}
  </div>`;
}
export function learningPlanView(state, lessons) {
  const plan = homeLearningPlan(state, lessons);
  const selected = studySubject(state, lessons);
  const displayPlan = plan;
  return `<nav class="breadcrumbs" aria-label="Путь к странице"><a href="#today">Главная</a>${icon('chevron')}<span>Учебный план</span></nav><section class="section-intro section-intro--plan"><div class="section-intro__copy"><div><h1>Учебный план</h1><p>${plan.grade} класс · ${selected ? subjectName(selected) : 'Алгебра и геометрия'}</p></div><a class="text-link" href="#class/${plan.grade}">Темы ${plan.grade} класса ${icon('arrow')}</a></div>${sectionArtwork(selected === 'geometry' ? 'pythagoras' : 'algebra')}</section>${!plan.personalized ? `<div class="gentle-note">${icon('flag')}<p>Сейчас темы идут по программе класса. Пройди тест, чтобы добавить нужные темы для повторения.</p><a class="text-link" href="#assessment">Подобрать программу ${icon('arrow')}</a></div>` : ''}${subjectPicker(state, lessons)}${selected ? personalPlanView(displayPlan, lessons) : '<p class="study-plan-note">Выбери предмет, чтобы открыть список тем.</p>'}`;
}
export function topicsView(state, filters) {
  return `<section class="section-intro section-intro--topics"><div class="section-intro__copy"><div><h1>Поиск тем</h1><p>Алгебра и геометрия · 7–11 классы</p></div></div>${sectionArtwork('algebra')}</section>
  <div class="library-controls"><label class="search-field">${icon('search')}<input id="topic-search" type="search" autocomplete="off" placeholder="Название темы или формула" value="${esc(filters.query)}" aria-label="Поиск темы"><kbd>/</kbd></label><label class="grade-picker"><span class="sr-only">Класс для поиска</span><select id="library-grade" aria-label="Класс для поиска"><option value="all">Все классы</option>${[7,8,9,10,11].map(n=>`<option value="${n}" ${String(n) === filters.grade ? 'selected' : ''}>${n} класс</option>`).join('')}</select>${icon('down')}</label></div>
  <div class="filter-row"><div class="segmented" role="group" aria-label="Предмет">${[['all','Все предметы'],['algebra','Алгебра'],['geometry','Геометрия']].map(([id,label])=>`<button class="${filters.subject === id ? 'selected' : ''}" data-subject="${id}" aria-pressed="${filters.subject === id}">${label}</button>`).join('')}</div><span class="library-note">Все учебники · 7–11 классы</span></div>
  <div id="topic-results" aria-live="polite"></div>
  <p class="content-note">${icon('bulb')} Например: «биссектриса», «как найти площадь», «гомотетия».</p>`;
}
export function topicResults(state, lessons) {
  return lessons.length ? `<div class="results-caption">${lessons.length} ${plural(lessons.length,'тема','темы','тем')} найдено</div><div class="topic-grid library-grid">${lessons.map(l=>lessonCard(l,state)).join('')}</div>` : `<div class="empty-state"><span class="empty-icon">${icon('search')}</span><h2>Тема не найдена</h2><p>Попробуй «уравнения», «корни» или выбери все классы.</p><button class="button button-primary" data-action="clear-filters">Показать все темы</button></div>`;
}
export function reviewView(state, stats, lessons) {
  const learned = lessons.filter(l=>state.progress[l.id]?.completedAt);
  return `<nav class="breadcrumbs" aria-label="Путь к странице"><a href="#progress">Прогресс</a>${icon('chevron')}<span>Повторение</span></nav><section class="section-intro section-intro--review"><div class="section-intro__copy"><div><h1>Повторение</h1><p>Вопросы и задачи по пройденным темам.</p></div></div>${sectionArtwork('progress')}</section>
  <div class="review-banner"><div><h2>${stats.due.length ? 'Темы для повторения' : learned.length ? 'На сегодня повторений нет' : 'Пройди первый урок'}</h2><p>${stats.due.length ? 'В каждом повторении — три задания по теме.' : learned.length ? 'Следующая дата указана у каждой темы. Повторить её можно и раньше.' : 'После первого урока здесь появятся задания для повторения.'}</p></div>${!learned.length ? '<a class="button button-primary" href="#topics">Выбрать тему '+icon('arrow')+'</a>' : ''}</div>
  ${learned.length ? `<div class="section-heading"><h2>Пройденные темы</h2><span class="subtle-text">${learned.length} ${plural(learned.length,'тема','темы','тем')}</span></div><div class="review-list">${learned.map(l=>{
    const p=state.progress[l.id], due=p.dueAt <= Date.now();
    return `<div class="review-item"><span class="review-art">${art(l.icon)}</span><div class="review-item-copy"><span class="topic-eyebrow">${subjectName(l.subject)} · ${l.grade} класс</span><h3>${esc(l.title)}</h3><span class="review-status ${due ? 'is-due' : ''}">${due ? 'Пора повторить' : `Повторить ${new Date(p.dueAt).toLocaleDateString('ru-RU',{day:'numeric',month:'long'})}`} · ${p.reviewCount ? `повторений: ${p.reviewCount}` : 'ещё не повторял'}</span></div><button class="button ${due ? 'button-primary' : 'button-ghost'}" data-review="${l.id}">${due ? 'Повторить' : 'Практиковаться'}${icon('arrow')}</button></div>`;
  }).join('')}</div>` : ''}
  <div class="gentle-note"><p>Если в заданиях будут ошибки, следующее повторение будет раньше.</p></div>`;
}
function learnerProfileView(state, lessons) {
  const learner = state.learner;
  const p = learner?.profile;
  if (!p) return '';
  const plan = getLearningPlan(state,lessons);
  return `<section class="learner-card"><div class="section-heading"><h2>Данные ученика</h2><button class="text-link" data-action="edit-profile">Изменить ${icon('arrow')}</button></div><dl class="learner-details"><div><dt>Имя</dt><dd>${esc(p.name)}</dd></div><div><dt>Мой класс</dt><dd>${p.grade} класс</dd></div><div><dt>Страна или программа</dt><dd>${esc(p.country || 'Не указана')}</dd></div><div><dt>Цель</dt><dd>${esc(plan.goalLabel)}</dd></div><div><dt>Предметы</dt><dd>${esc(plan.focusLabel)}</dd></div><div><dt>Формат урока</dt><dd>Примерно ${LESSON_DURATION_LABEL}, с перерывами по необходимости</dd></div></dl><div class="learner-actions">${learner.assessmentDraft ? '<button class="button button-primary" data-action="start-assessment">Продолжить диагностику '+icon('arrow')+'</button>' : `<button class="button button-primary" data-action="${learner.assessment ? 'retake-assessment' : 'start-assessment'}">${learner.assessment ? 'Обновить программу' : 'Подобрать программу'} ${icon('arrow')}</button>`}${learner.assessment && !learner.assessmentDraft ? `<a class="button button-ghost" href="#assessment">${learner.assessment.version === 2 ? 'Результат теста и учебный план' : `Прежний тест: ${learner.assessment.correct} из ${learner.assessment.total}`}</a>` : ''}</div>${learner.assessmentDraft ? `<p class="form-hint">Сохранено ответов: ${learner.assessmentDraft.answers.length}${learner.assessmentDraft.version === 2 ? ` из ${getAdaptiveState(learner.assessmentDraft).maxQuestions}` : ' из 6'}. Можно продолжить с этого места.</p>` : ''}</section>`;
}
export function progressView(state, stats, lessons) {
  const completed = lessons.filter(l=>state.progress[l.id]?.completedAt);
  const mastered = completed.filter(l=>lessonReady(state.progress[l.id],l)).length;
  const dueCount = stats.due?.length ?? 0;
  // The same achievements as on #account, so both pages always agree.
  const badgeIcons={'first-lesson':'flag','lessons-10':'book','lessons-25':'book','tasks-50':'check','streak-7':'fire','days-30':'clock','first-review':'review','durable-5':'star','strong-algebra':'trophy','strong-geometry':'trophy'};
  const badges=achievements(state,lessons,stats).map(item=>({icon:badgeIcons[item.id]||'star',name:item.name,desc:item.detail,done:item.earned}));
  return `<section class="section-intro section-intro--progress"><div class="section-intro__copy"><div><h1>Прогресс</h1><p>Результаты занятий</p></div><a href="#plan" class="text-link">Учебный план ${icon('arrow')}</a></div>${sectionArtwork('progress')}</section>
  <section class="profile-stats"><div><strong>${state.xp}</strong><span>очков опыта</span></div><div>${icon('book')}<strong>${mastered}</strong><span>тем закреплено</span></div><div>${icon('fire')}<strong>${stats.streak}</strong><span>${daysLabel(stats.streak)} подряд</span></div></section>
  <section class="review-banner progress-review"><div><h2>Повторение</h2><p>${dueCount ? `К повторению: ${dueCount} ${plural(dueCount,'тема','темы','тем')}.` : completed.length ? 'На сегодня повторений нет. Можно потренироваться по пройденным темам.' : 'Здесь появятся задания по пройденным темам.'}</p></div><a class="button button-primary" href="#review">Открыть повторение ${icon('arrow')}</a></section>
  <div class="section-heading"><h2>Достижения</h2></div><section class="badge-grid">${badges.map(b=>`<article class="achievement ${b.done ? 'earned' : ''}"><span class="achievement-icon">${icon(b.icon)}</span><h3>${b.name}</h3><p>${b.desc}</p><span class="achievement-label">${b.done ? 'Получено' : 'Не получено'}</span></article>`).join('')}</section>
  <section class="profile-history"><div class="section-heading"><h2>История занятий</h2><a href="#classes" class="text-link">К урокам ${icon('arrow')}</a></div>${completed.length ? `<div class="topic-grid">${completed.map(l=>lessonCard(l,state)).join('')}</div>` : '<div class="empty-inline">Здесь появятся темы после завершения уроков.</div>'}</section>`;
}
export function ratingView() {
  return `<section class="rating-page" aria-labelledby="rating-title"><header class="rating-heading"><div><h1 id="rating-title">Рейтинг</h1><p>20 баллов за каждую подтверждённую тему.</p></div><span class="rating-period">Все занятия</span></header><div id="rating-content" aria-live="polite"><p class="social-loading" role="status">Загружаем рейтинг…</p></div></section>`;
}
export function accountView(state, stats, lessons, signedIn = false, period = 7, user = null, sync = 'idle') {
  return renderAccountProfile(state,stats,lessons,{signedIn,period,user,sync});
}
// Retain the old export for callers using the previous profile page name.
export const profileView = accountView;
export function lessonView(session, lesson, state) {
  const total = lesson.questions.length;
  const isIntro = session.step === -1, isResult = session.step >= total;
  const step = isIntro ? 0 : Math.min(total, session.step);
  return `<div class="lesson-page">${brandHeader()}<header class="lesson-top"><button class="icon-button" data-action="leave-lesson" aria-label="Выйти из урока">${icon('close')}</button><span class="lesson-step-label">${session.mode === 'review' ? 'Повторение' : 'Теория и практика'}</span></header><div class="lesson-progress-row"><div class="lesson-progress" role="progressbar" aria-label="Прогресс урока" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${step}"><span style="width:${step / total * 100}%"></span></div><span>${step} / ${total}</span></div>
  <main class="lesson-main" id="main-content" tabindex="-1">
    ${isIntro ? introView(lesson) : isResult ? resultView(session, lesson, state) : questionView(session,lesson)}
  </main><footer class="lesson-footer"><span>Подсказки доступны в каждом задании</span><span>${subjectName(lesson.subject)} · ${lesson.grade} класс</span></footer></div>`;
}
function theorySummary(lesson) {
  lesson = {...lesson, theory:learnerTheory(lesson)};
  return `<div class="theory-card ${lesson.diagram ? 'has-diagram' : ''}">${lesson.diagram ? '' : `<div class="theory-visual">${art(lesson.icon,true)}</div>`}<div class="theory-content"><span class="pill-label">${icon('book')} Правило</span><h2>${copyEsc(lesson.theory.heading)}</h2><p>${copyEsc(lesson.theory.body)}</p><div class="formula">${esc(lesson.theory.formula)}</div></div></div>${geometryDiagram(lesson.diagram)}<div class="example-card"><span>${icon('bulb')}</span><div><strong>Пример решения</strong><p>${copyEsc(lesson.theory.example)}</p></div></div>`;
}
export function detailedTheory(lesson) {
  const sections=learnerTheory(lesson).sections;
  return `<div class="theory-sections">${sections.map(section=>`<section class="theory-section"><h3>${copyEsc(section.heading)}</h3><p>${copyEsc(section.body)}</p>${section.formula ? `<div class="formula">${esc(section.formula)}</div>` : ''}${section.example ? `<p class="theory-worked-example"><strong>Пример.</strong> ${copyEsc(section.example)}</p>` : ''}${section.proof ? `<details class="proof-details"><summary>Доказательство</summary><p>${copyEsc(section.proof)}</p></details>` : ''}</section>`).join('')}</div>${lesson.mistakes?.length ? `<aside class="theory-mistakes"><h3>${icon('bulb')} Частые ошибки</h3><ul>${lesson.mistakes.map(mistake=>`<li>${copyEsc(mistake)}</li>`).join('')}</ul></aside>` : ''}`;
}
export function sourceView(lesson) {
  if (!lesson.source) return '';
  const source=lesson.source, book=textbooks[source.book];
  if (!book) return '';
  const location = source.part === 'appendix' ? 'Приложение' : chapterLabel(lesson.chapter);
  return `<details class="lesson-source"><summary>Учебник и исходные задания</summary><p><strong>${esc(book.title)}</strong><br>${esc(book.authors)}.<br>${esc(book.edition)}.</p><p>${esc(location)} · ${esc(book.paragraphLabel ?? 'п.')} ${(source.paragraphs ?? []).map(esc).join(', ')} · с. ${(source.pages ?? []).map(esc).join('–')}.</p>${source.exercises?.length ? `<p>Задания и примеры на основе № ${source.exercises.map(esc).join(', ')}.</p>` : ''}<p>${esc(source.adaptation ?? 'Теория изложена своими словами. Условия упражнений адаптированы для приложения.')}</p>${book.allocationNote ? `<p>${esc(book.allocationNote)}</p>` : ''}<small>Указаны печатные страницы учебника.${book.pdfPageOffset === 1 ? ' В прикреплённом PDF номер страницы на 1 больше.' : ''}</small></details>`;
}
export function theoryView(lesson) {
  return `<div class="theory-reader"><nav class="breadcrumbs" aria-label="Путь к странице"><a href="#classes">Уроки</a>${icon('chevron')}<a href="#class/${lesson.grade}">${lesson.grade} класс</a>${icon('chevron')}<span>Теория</span></nav><section class="page-heading"><div><span class="eyebrow">${subjectName(lesson.subject)}${lesson.chapter ? ` · ${esc(chapterLabel(lesson.chapter))}` : ''}${lesson.advanced ? ' · УГЛУБЛЕНИЕ' : ''}</span><h1>${copyEsc(lesson.title)}</h1><p>Правила, примеры и образец записи решения.</p></div></section>${theoryReaderView(lesson,{esc,icon})}${sourceView(lesson)}<div class="theory-reader-actions"><button class="button button-primary" data-practice="${lesson.id}">Перейти к практике ${icon('arrow')}</button><a class="text-link" href="#class/${lesson.grade}">Все уроки ${lesson.grade} класса</a></div></div>`;
}
function introView(lesson) {
  return `<div class="lesson-intro"><span class="eyebrow">${lesson.advanced ? 'УГЛУБЛЕНИЕ · ПО ЖЕЛАНИЮ' : 'ТЕОРИЯ'}</span><h1>${copyEsc(lesson.title)}</h1><p class="lesson-intro-subtitle">Теория, пример решения и ${lesson.questions.length} ${plural(lesson.questions.length,'задание','задания','заданий')}.</p>${theorySummary(lesson)}${lesson.theory.sections?.length ? `<details class="theory-deeper"><summary>Подробная теория ${icon('down')}</summary>${detailedTheory(lesson)}</details>` : ''}<button class="button button-primary button-wide" data-action="start-questions">Перейти к заданиям ${icon('arrow')}</button>${sourceView(lesson)}</div>`;
}
function questionSource(question) {
  const source=question.source;
  if (!source || source.kind === 'original' || !source.page) return '';
  return `<p class="question-source">${source.exercise ? `На основе № ${esc(source.exercise)}` : `По пункту ${esc(source.paragraph ?? '')}`} · с. ${esc(source.page)} учебника</p>`;
}
function questionView(session, lesson) {
  const explanation=learnerTheory(lesson);
  const q=lesson.questions[session.step], checked=session.checked;
  return `<div class="question-view"><div class="question-heading"><span class="eyebrow">ЗАДАНИЕ · ${session.step + 1} ИЗ ${lesson.questions.length}</span><button class="text-link" data-action="toggle-theory">${icon('book')} ${session.showTheory ? 'Скрыть теорию' : 'Вспомнить теорию'}</button></div><h1>${copyEsc(q.prompt)}</h1>${geometryQuestionDiagram(lesson, q)}<p class="question-instruction">Выбери один ответ</p>
  ${session.showTheory ? `<div class="inline-theory"><strong>${copyEsc(explanation.heading)}</strong><p>${copyEsc(explanation.body)}</p><span class="formula">${esc(explanation.formula)}</span>${explanation.sections.length ? `<details class="theory-deeper"><summary>Подробная теория</summary>${detailedTheory(lesson)}</details>` : ''}</div>` : ''}
  <div class="answer-options" role="group" aria-label="Варианты ответа">${q.options.map((o,i)=>`<button class="answer-option ${session.selected === i ? 'is-selected' : ''} ${checked && i === q.answer ? 'is-correct' : ''} ${checked && session.selected === i && i !== q.answer ? 'is-wrong' : ''}" data-answer="${i}" aria-pressed="${session.selected === i}" ${checked ? 'disabled' : ''}><span class="answer-letter">${['А','Б','В','Г'][i]}</span><span>${esc(o)}</span><span class="answer-indicator">${checked && i === q.answer ? icon('check') : checked && session.selected === i ? icon('close') : ''}</span></button>`).join('')}</div>
  ${checked ? `<div class="answer-feedback ${session.selected === q.answer ? 'feedback-correct' : 'feedback-learn'}" role="status"><span>${icon(session.selected === q.answer ? 'check' : 'bulb')}</span><div><strong>${session.selected === q.answer ? 'Верно' : 'В ответе есть ошибка'}</strong><p>${copyEsc(q.explanation)}</p>${questionSource(q)}</div></div><button class="button button-primary button-wide" data-action="next-question">${session.step === lesson.questions.length-1 ? 'Посмотреть результат' : 'Дальше'}${icon('arrow')}</button>` : `<div class="question-actions"><button class="hint-button" data-action="hint">${icon('bulb')}${session.hint ? 'Подсказка открыта' : 'Нужна подсказка'}</button><button class="button button-primary" data-action="check-answer" ${session.selected == null ? 'disabled' : ''}>Проверить ${icon('arrow')}</button></div>${session.hint ? `<div class="hint-text" role="status">${copyEsc(q.hint)}</div>` : ''}`}
  </div>`;
}
function resultView(session, lesson, state) {
  const correct=session.answers.filter(a=>a.correct).length;
  return `<div class="result-view"><div class="result-check">${icon('check')}</div><h1>Урок завершён</h1><p>${correct === lesson.questions.length ? 'Все задания решены верно. Повтори тему в указанную дату.' : 'В некоторых заданиях были ошибки. На повторении можно решить их ещё раз.'}</p><div class="result-metrics"><div>${icon('check')}<strong>${correct} / ${lesson.questions.length}</strong><span>верных ответов</span></div><div><strong>+${session.earned || 0} XP</strong><span>${session.earned ? 'за урок' : 'тренировка завершена'}</span></div></div><div class="result-next">${icon('review')}<div><strong>${esc(session.nextReviewLabel || 'Следующее повторение')}</strong><span>Попробуй решить задания без подсказок.</span></div></div><a class="button button-primary button-wide" href="#today">${state?.learner?.assessment?.version === 2 ? 'К занятиям' : 'К занятиям'} ${icon('arrow')}</a><a class="text-link result-library" href="#topics">Выбрать другую тему</a></div>`;
}
