import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { gsap } from 'gsap';
import { directionsInGroup, STATUS_LABELS } from '../directions.js';
import { AdaptiveHomePlan } from '../adaptive/Plan.jsx';
import { LEARNING_GROUPS } from '../adaptive/groups.js';

// The dashboard enters once per page load; later visits show it immediately.
let entered = false;

const paths = {
  arrow: <path d="M5 12h14m-5-5 5 5-5 5" />,
  down: <path d="M12 5v14m-5-5 5 5 5-5" />,
  search: <><circle cx="10.75" cy="10.75" r="6.25" /><path d="m15.5 15.5 4.5 4.5" /></>,
  flame: <path d="M12 21c3.6 0 6-2.5 6-5.9 0-3.3-2.2-5.4-3.7-7.6-.4 1.8-1.4 2.9-2.6 3.4.2-2.6-.8-5.3-3.2-7.4.1 3.2-2.5 5.5-2.5 9.4C6 18.5 8.4 21 12 21Z" />,
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  book: <><path d="M4 5.5A1.5 1.5 0 0 1 5.5 4H11v16H5.5A1.5 1.5 0 0 1 4 18.5Z" /><path d="M13 4h5.5A1.5 1.5 0 0 1 20 5.5v13a1.5 1.5 0 0 1-1.5 1.5H13Z" /></>,
  review: <><path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3" /><path d="M4 4.5v4h4" /><path d="M12 8.5V12l2.5 1.75" /></>,
  chat: <><path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H4v-7.5a7.5 7.5 0 1 1 16 0Z" /><path d="M8.5 10h7M8.5 13.5h4.5" /></>,
  trophy: <><path d="M8 4h8v5a4 4 0 0 1-8 0Z" /><path d="M8 6H5v1.5A3 3 0 0 0 8 10.5M16 6h3v1.5a3 3 0 0 1-3 3M12 13v3.5M8.5 20h7" /></>,
  calendar: <><rect x="4" y="5.5" width="16" height="14.5" rx="2" /><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4" /></>,
};

function Icon({ name, className = '' }) {
  return <svg className={`ah-icon ${className}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">{paths[name]}</svg>;
}

const fallbackSubjects = [
  { id: 'algebra', title: 'Алгебра', href: '#subject/algebra', mastered: 0, total: 0, percent: 0, next: null },
  { id: 'geometry', title: 'Геометрия', href: '#subject/geometry', mastered: 0, total: 0, percent: 0, next: null },
];


function greeting(date = new Date()) {
  const hour = date.getHours();
  return hour < 5 ? 'Доброй ночи' : hour < 12 ? 'Доброе утро' : hour < 18 ? 'Добрый день' : 'Добрый вечер';
}

const lessonsWord = count => {
  const tens = count % 100, ones = count % 10;
  if (tens > 10 && tens < 20) return 'уроков';
  return ones === 1 ? 'урок' : ones > 1 && ones < 5 ? 'урока' : 'уроков';
};

function SubjectCard({ subject, grade }) {
  const next = subject.next;
  const percent = subject.total ? Math.round(subject.mastered / subject.total * 100) : 0;
  return <article className={`ah-subject ah-subject--${subject.id}`} data-rise>
    <div className="ah-subject__head">
      <h3><a href={subject.href}>{subject.title}</a></h3>
      <span className="ah-chip">{grade ? `${grade} класс` : '7–11 классы'}</span>
    </div>
    <div className="ah-subject__next">
      <span>{next?.resuming ? 'Продолжить' : 'Следующая тема'}</span>
      <strong>{next?.title || 'Выбрать тему'}</strong>
      {next && next.grade !== grade && <small>{next.grade} класс · основа для текущей темы</small>}
    </div>
    <div className="ah-meter" aria-hidden={subject.total ? undefined : true}>
      <div className="ah-meter__row"><span>Закреплено {subject.mastered} из {subject.total} тем</span><b>{percent}%</b></div>
      <progress value={subject.mastered} max={subject.total || 1} aria-label={`${subject.title}: закреплено тем`}>{percent}%</progress>
      <i className="ah-meter__track" aria-hidden="true"><i data-fill style={{ width: `${percent}%` }} /></i>
    </div>
    <div className="ah-subject__actions">
      {next && <a className="ah-btn ah-btn--soft" href={next.href}>{next.resuming ? 'Продолжить урок' : 'Начать урок'}<Icon name="arrow" /></a>}
      <a className="ah-link" href={subject.href}>Все темы</a>
    </div>
  </article>;
}

const tools = [
  { href: '#classroom', icon: 'book', tone: 'blue', title: 'Мои классы', text: 'Задания и учебные классы' },
  { href: '#topics', icon: 'book', tone: 'blue', title: 'Справочник', text: 'Теория и примеры решений' },
  { href: '#review', icon: 'review', tone: 'violet', title: 'Повторение', text: null },
  { href: '#chat', icon: 'chat', tone: 'teal', title: 'Сообщения', text: 'Переписка с учениками' },
];

const fallbackExams = directionsInGroup('exam').map(item => ({ ...item, statusLabel: STATUS_LABELS[item.status] }));

function ExamCard({ exam }) {
  const soon = exam.status === 'soon';
  return <a className={`ah-exam ah-exam--${exam.tone}${soon ? ' is-soon' : ''}`} href={exam.href} data-rise aria-label={`${exam.title}: ${exam.statusLabel}`}>
    <span className="ah-exam__top">
      <strong className="ah-exam__title">{exam.title}</strong>
      <span className={`ah-exam__badge ah-exam__badge--${exam.status}`}>{exam.statusLabel}</span>
    </span>
    <span className="ah-exam__text">{exam.summary}</span>
    {exam.fullTitle && <small className="ah-exam__full">{exam.fullTitle}</small>}
    <span className="ah-exam__go">{soon ? 'Подробнее' : 'Открыть'}<Icon name="arrow" /></span>
  </a>;
}

// Narrow screens get a short search hint, so it never breaks off mid-word.
const SEARCH_HINT = "Тема или условие задачи — например, квадратные уравнения";
const SEARCH_HINT_SHORT = "Тема или условие задачи";
const SEARCH_HINT_TINY = "Тема или задача";
const NARROW = "(max-width: 560px)";
const TINY = "(max-width: 359px)";
function useSearchHint() {
  const pick = () => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return SEARCH_HINT;
    if (window.matchMedia(TINY).matches) return SEARCH_HINT_TINY;
    return window.matchMedia(NARROW).matches ? SEARCH_HINT_SHORT : SEARCH_HINT;
  };
  const [hint, setHint] = useState(pick);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return undefined;
    const queries = [window.matchMedia(NARROW), window.matchMedia(TINY)];
    const update = () => setHint(pick());
    update();
    queries.forEach(query => query.addEventListener?.("change", update));
    return () => queries.forEach(query => query.removeEventListener?.("change", update));
  }, []);
  return hint;
}

function Home({ prompt = 'Какую тему разобрать?', initialQuery = '', homeData = {}, adaptiveApi, adaptiveUserId }) {
  const searchHint = useSearchHint();
  const root = useRef(null);
  const subjects = homeData.subjects?.length ? homeData.subjects : fallbackSubjects;
  const current = homeData.currentLesson;
  const name = homeData.name;
  const completed = Number.isSafeInteger(homeData.completed) ? homeData.completed : 0;
  const streak = Number.isSafeInteger(homeData.streak) ? homeData.streak : 0;
  const due = Array.isArray(homeData.due) ? homeData.due : [];
  const dueCount = Number.isSafeInteger(homeData.dueCount) ? homeData.dueCount : due.length;
  const week = Array.isArray(homeData.week) ? homeData.week : [];
  const activeDays = week.filter(day => day.active).length;

  // One authored moment: the hero settles, cards rise and meters fill to real values.
  useLayoutEffect(() => {
    const host = root.current;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (!host || reduced) { entered = true; return undefined; }
    const ctx = gsap.context(() => {
      // Only animate what this screen has: GSAP warns about every missing target.
      const rise = host.querySelectorAll('[data-rise]'), fill = host.querySelectorAll('[data-fill]');
      if (!entered && rise.length) gsap.from(rise, { y: 14, autoAlpha: 0, duration: .55, ease: 'expo.out', stagger: .045, delay: .05, clearProps: 'transform,opacity,visibility' });
      if (fill.length) gsap.from(fill, { scaleX: 0, transformOrigin: '0 50%', duration: 1, ease: 'expo.out', stagger: .08, delay: entered ? 0 : .2 });
      host.querySelectorAll('[data-count]').forEach(element => {
        const target = Number(element.dataset.count);
        if (!Number.isFinite(target) || target <= 0) return;
        const counter = { value: 0 };
        gsap.to(counter, { value: target, duration: .9, ease: 'expo.out', delay: entered ? 0 : .2,
          onUpdate: () => { element.textContent = String(Math.round(counter.value)); },
          onComplete: () => { element.textContent = String(target); } });
      });
    }, host);
    entered = true;
    return () => ctx.revert();
  }, []);

  return <div className="ah-home ah-dash" ref={root}>
    <div className="ah-dash__top">
      <form id="home-search-form" className="ah-home__search ah-search" role="search" aria-label="Разбор темы">
        <label className="home-search-prompt" htmlFor="home-search-input">{prompt}</label>
        <Icon name="search" className="ah-search__icon" />
        <input id="home-search-input" name="query" maxLength={2000} type="search" autoComplete="off" enterKeyHint="search" placeholder={searchHint} defaultValue={initialQuery} />
        <button type="submit" className="ah-search__submit" aria-label="Разобрать тему"><Icon name="arrow" /></button>
      </form>
      <div className="ah-dash__stats" aria-label="Твои показатели">
        <span className="ah-stat ah-stat--streak" title="Дней подряд с занятиями"><Icon name="flame" /><strong data-count={streak}>{streak}</strong><span className="sr-only">дней подряд</span></span>
        <span className="ah-stat" title="Пройдено уроков"><Icon name="check" /><strong data-count={completed}>{completed}</strong><span className="sr-only">{lessonsWord(completed)} пройдено</span></span>
      </div>
    </div>

    <div className="ah-dash__grid">
      <div className="ah-dash__main">
        <section className="ah-hero" aria-labelledby="home-title">
          <div className="ah-hero__copy">
            <a className="ah-hero__pill" href="#settings" data-rise><Icon name="calendar" />{homeData.grade ? `${homeData.grade} класс` : 'Учебный профиль'}<span className="ah-hero__pill-extra"> · алгебра и геометрия</span></a>
            <h1 id="home-title" data-rise>{greeting()}{name ? <>, <span>{name}!</span></> : '!'}</h1>
            <p className="ah-hero__lead" data-rise>{current
              ? <>Следующий урок — <strong>«{current.title}»</strong>, 30–45 минут.</>
              : 'Выбери тему в разделе «Уроки».'}</p>
            <div className="ah-hero__actions" data-rise>
              {current
                ? <a className="ah-btn ah-btn--primary" href={current.href}>{current.resuming ? 'Продолжить урок' : 'Начать урок'}<Icon name="arrow" /></a>
                : <a className="ah-btn ah-btn--primary" href="#classes">Открыть уроки<Icon name="arrow" /></a>}
              <button type="button" className="ah-btn ah-btn--ghost" data-about-scroll>Мои предметы<Icon name="down" /></button>
            </div>
          </div>
        </section>

        <AdaptiveHomePlan api={adaptiveApi} userId={adaptiveUserId} />

        <section className="ah-dash__section" aria-labelledby="learning-groups-title">
          <div className="ah-section-head"><div><h2 id="learning-groups-title">Направления обучения</h2><p className="ah-section-lead">Выбери, чем хочешь заниматься</p></div></div>
          <div className="learning-group-grid">{LEARNING_GROUPS.map(group => <a key={group.id} className="learning-group-card" href={`#learning/${group.id}`}>
            <strong>{group.title}</strong><span>{group.subjects.map(([,title]) => title).join(' · ')}</span><span className="learning-group-card__link">Открыть <Icon name="arrow" /></span>
          </a>)}</div>
        </section>

        <section className="ah-dash__section" id="about-intro" aria-labelledby="about-title">
          <div className="ah-section-head"><h2 id="about-title" tabIndex={-1}>{homeData.groups?.school?.title || 'Школьная программа'}</h2><div className="adaptive-learning-links"><a className="ah-link" href="#learning">Учебные материалы<Icon name="arrow" /></a><a className="ah-link" href="#classes">Все уроки<Icon name="arrow" /></a></div></div>
          <div className="ah-subjects">{subjects.map(subject => <SubjectCard key={subject.id} subject={subject} grade={homeData.grade} />)}</div>
        </section>

        <section className="ah-dash__section" aria-labelledby="exams-title">
          <div className="ah-section-head"><div><h2 id="exams-title">{homeData.groups?.exam?.title || 'Подготовка к экзаменам'}</h2><p className="ah-section-lead">{homeData.groups?.exam?.lead}</p></div></div>
          <div className="ah-exams">{(homeData.exams ?? fallbackExams).map(exam => <ExamCard key={exam.id} exam={exam} />)}</div>
        </section>

        <section className="ah-dash__section" aria-labelledby="tools-title">
          <div className="ah-section-head"><h2 id="tools-title">Инструменты</h2></div>
          <div className="ah-tools">
            {tools.map(tool => <a key={tool.href} className={`ah-tool ah-tool--${tool.tone}`} href={tool.href} data-rise>
              <span className="ah-tool__icon"><Icon name={tool.icon} /></span>
              <span className="ah-tool__text"><strong>{tool.title}</strong><small>{tool.text ?? (dueCount ? `${dueCount} ${dueCount === 1 ? 'тема ждёт' : 'тем ждут'} повторения` : 'Вернуться к изученному')}</small></span>
              <Icon name="arrow" className="ah-tool__arrow" />
            </a>)}
          </div>
        </section>
      </div>

      <aside className="ah-dash__rail" aria-label="Неделя и повторение">
        <section className="ah-panel ah-week" aria-labelledby="week-title" data-rise>
          <div className="ah-panel__head"><h2 id="week-title">Неделя</h2><a className="ah-link" href="#progress">Прогресс</a></div>
          <div className="ah-week__summary">
            <span className="ah-week__flame"><Icon name="flame" /></span>
            <p><strong data-count={streak}>{streak}</strong> <span>{streak === 1 ? 'день' : streak > 1 && streak < 5 ? 'дня' : 'дней'} подряд</span></p>
            <small>{activeDays ? `Занятия в ${activeDays} из 7 дней` : 'Начни серию сегодня'}</small>
          </div>
          <ol className="ah-week__days" aria-label="Дни занятий на этой неделе">
            {week.map((day, index) => <li key={index} className={`${day.active ? 'is-active' : ''} ${day.today ? 'is-today' : ''}`}>
              <i aria-hidden="true">{day.active ? <Icon name="check" /> : null}</i>
              <span>{day.label}</span>
              <span className="sr-only">{day.today ? ', сегодня' : ''}: {day.active ? 'занимался' : 'без занятий'}</span>
            </li>)}
          </ol>
          <p className="ah-week__total"><strong>{completed}</strong> {lessonsWord(completed)} пройдено за всё время</p>
        </section>

        <section className="ah-panel ah-due" aria-labelledby="due-title" data-rise>
          <div className="ah-panel__head"><h2 id="due-title">Повторение</h2>{dueCount > 0 && <span className="ah-count">{dueCount}</span>}</div>
          {due.length
            ? <ul className="ah-due__list">{due.map(lesson => <li key={lesson.id}><a href={lesson.href}>
                <span className={`ah-due__dot ah-due__dot--${lesson.subject}`} aria-hidden="true" />
                <span><strong>{lesson.title}</strong><small>{lesson.subject === 'geometry' ? 'Геометрия' : 'Алгебра'} · {lesson.grade} класс</small></span>
                <Icon name="arrow" />
              </a></li>)}</ul>
            : <p className="ah-empty">Повторять пока нечего. После практики темы вернутся сюда через день, потом через 3, 7 и 14 дней.</p>}
          <a className="ah-btn ah-btn--soft ah-btn--block" href="#review">Открыть повторение</a>
        </section>

        <a className="ah-panel ah-rank" href="#rating" data-rise>
          <span className="ah-tool__icon ah-tool__icon--amber"><Icon name="trophy" /></span>
          <span><strong>Рейтинг</strong><small>20 баллов за каждую подтверждённую тему</small></span>
          <Icon name="arrow" className="ah-tool__arrow" />
        </a>
      </aside>
    </div>
  </div>;
}

/** The app retains routing and data ownership; updates keep the mounted form. */
export function mountHome(element, options = {}) {
  let props = { prompt: 'Какую тему разобрать?', initialQuery: '', ...options };
  const root = createRoot(element, { onUncaughtError: options.onError || (() => {}) });
  let destroyed = false;
  const render = () => flushSync(() => root.render(<Home {...props} />));
  try { render(); } catch (error) { root.unmount(); throw error; }
  return {
    update(next = {}) {
      if (destroyed) return;
      props = { ...props, ...next };
      render();
      // Only an explicit account-owner transition clears the learner's draft.
      if (Object.hasOwn(next, 'initialQuery')) {
        const input = element.querySelector?.('#home-search-input');
        if (input) input.value = next.initialQuery;
      }
    },
    destroy() { if (!destroyed) { destroyed = true; root.unmount(); } },
  };
}
