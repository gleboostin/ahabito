import { activeNavIndex } from './gooey-nav.js';
import { skyIcon } from './sky-icons.js';
import { COURSES, courseLabel } from './course-filter.js';

// The five primary sections, shared by the header tabs and the phone dock.
export const navItems = [
  ['today', 'home', 'Сегодня'],
  ['courses', 'courses', 'Курсы'],
  ['adaptive', 'target', 'Тренажёр'],
  ['classroom', 'users', 'Классы'],
  ['chat', 'chats', 'Чаты'],
];

const escapeText = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);

function accountName(account) {
  const nick = String(account?.username || '').trim(), shown = String(account?.displayName || '').trim();
  return nick && shown && shown.toLowerCase().normalize('NFKC') === nick ? shown : nick || shown;
}

/** The identity card at the top of the avatar menu reflects the real account
 * state: a signed-in account shows its nickname; a local learner profile
 * without an account says so and offers sign-in instead. */
export function sidebarProfileView(learner = {}, account = null) {
  const grade = Number.isInteger(learner?.grade) ? `${learner.grade} класс` : 'Учебный профиль';
  const rawAccount = accountName(account);
  const accountText = escapeText(rawAccount);
  if (rawAccount) {
    return `<a class="app-sidebar__profile" href="#account" aria-label="Аккаунт: ${accountText}">
        <span class="app-sidebar__avatar" aria-hidden="true">${escapeText([...rawAccount][0].toUpperCase())}</span>
        <span class="app-sidebar__who"><strong>${accountText}</strong><small>${grade}</small></span>
      </a>`;
  }
  const name = escapeText(learner?.name || '').trim();
  return `<a class="app-sidebar__profile app-sidebar__profile--guest" href="#auth" aria-label="${name ? `${name}, без аккаунта. ` : ''}Войти или создать аккаунт">
        <span class="app-sidebar__avatar" aria-hidden="true">${skyIcon('user')}</span>
        <span class="app-sidebar__who"><strong>${name || 'Без аккаунта'}</strong><small>${name ? 'Без аккаунта · Войти' : 'Войти или создать аккаунт'}</small></span>
      </a>`;
}

const themeToggle = () => `<button type="button" class="app-theme-toggle sky-icon-button" data-theme-toggle aria-pressed="false" aria-label="Включить тёмную тему" title="Тёмная тема">
          <svg class="app-theme-toggle__moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10Z"/></svg>
          <svg class="app-theme-toggle__sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/></svg>
        </button>`;

function courseMenu(course) {
  const all = `<button type="button" class="sky-popover__item${course ? '' : ' is-selected'}" data-course="" aria-pressed="${!course}">${skyIcon('grid')}<span>Все курсы</span>${course ? '' : skyIcon('check', 'sky-popover__check')}</button>`;
  const items = COURSES.map(item => {
    const tile = `<span class="sky-tile sky-tile--sm sky-tile--${item.id === 'algebra' ? 'algebra' : item.id}">${skyIcon(item.icon)}</span>`;
    if (item.kind === 'pack') return `<button type="button" class="sky-popover__item${course === item.id ? ' is-selected' : ''}" data-course="${item.id}" aria-pressed="${course === item.id}">${tile}<span>${item.label}</span>${course === item.id ? skyIcon('check', 'sky-popover__check') : ''}</button>`;
    if (item.kind === 'trainer') return `<a class="sky-popover__item" href="${item.href}">${tile}<span>${item.label}<small>Тренажёр</small></span></a>`;
    return `<span class="sky-popover__item is-soon" aria-disabled="true">${tile}<span>${item.label}<small>Скоро</small></span></span>`;
  }).join('');
  return `<div class="sky-menu" data-sky-menu>
        <button type="button" class="sky-switcher" aria-expanded="false" aria-controls="sky-course-menu" data-sky-menu-toggle>${skyIcon('grid')}<span class="sky-switcher__label">${escapeText(courseLabel(course))}</span>${skyIcon('down', 'sky-switcher__chevron')}</button>
        <div class="sky-popover" id="sky-course-menu" data-sky-popover hidden>${all}${items}</div>
      </div>`;
}

function accountMenu(learner, account, due) {
  const name = accountName(account);
  const avatar = name ? `<span class="sky-avatar" aria-hidden="true">${escapeText([...name][0].toUpperCase())}</span>` : `<span class="sky-avatar sky-avatar--guest" aria-hidden="true">${skyIcon('user')}</span>`;
  const badge = due > 0 ? `<em class="sky-badge"><span class="sr-only">К повторению: </span>${due}</em>` : '';
  const links = [
    ['account', 'user', 'Мой аккаунт'],
    ['classes', 'tutor', 'ИИ-репетитор'],
    ['review', 'review', 'Повторение', badge],
    ['progress', 'progress', 'Прогресс'],
    ['rating', 'trophy', 'Рейтинг'],
  ].map(([route, iconName, label, extra = '']) => `<a class="sky-popover__item" href="#${route}" data-sidebar-link="${route}">${skyIcon(iconName)}<span>${label}</span>${extra}</a>`).join('');
  return `<div class="sky-menu" data-sky-menu>
        <button type="button" class="sky-avatar-button" aria-expanded="false" aria-controls="sky-account-menu" aria-label="${name ? `Аккаунт ${escapeText(name)}` : 'Профиль'}" data-sky-menu-toggle>${avatar}${skyIcon('down', 'sky-switcher__chevron')}</button>
        <div class="sky-popover sky-popover--end" id="sky-account-menu" data-sky-popover hidden>
          ${sidebarProfileView(learner, account)}
          <div class="sky-popover__list">${links}</div>
        </div>
      </div>`;
}

/**
 * The application header: brand and course switcher, five section tabs,
 * search (⌘K), the streak, the theme toggle and the account menu. On phones
 * the tabs move to the bottom dock (ui.js bottomNavigationView).
 */
export function cardNavigationView(page = 'today', due = 0, learner = {}, account = null, { streak = 0, course = '' } = {}) {
  const activeIndex = activeNavIndex(page);
  const dueCount = Number.isSafeInteger(due) && due > 0 ? due : 0;
  const days = Number.isSafeInteger(streak) && streak > 0 ? streak : 0;
  const tabs = navItems.map(([route, , label], index) => `<a class="sky-tabs__link" data-card-nav-link="${route}" data-sky-tab href="#${route}"${index === activeIndex ? ' aria-current="page"' : ''}>${label}</a>`).join('');
  return `<header class="sky-header app-header">
    <div class="sky-header__row">
      <div class="sky-header__start">
        <a class="sky-brand" href="#today" aria-label="Ahabito — на главную"><img src="./assets/ahabito-wordmark.jpg" alt="" width="1774" height="887" draggable="false"></a>
        ${courseMenu(course)}
      </div>
      <nav class="sky-tabs" aria-label="Основная навигация"><span class="sky-tabs__indicator" aria-hidden="true"></span>${tabs}</nav>
      <div class="sky-header__actions">
        <button type="button" class="sky-search-button" data-sky-search aria-keyshortcuts="Meta+K Control+K" aria-label="Поиск по темам">${skyIcon('search')}<kbd>⌘K</kbd></button>
        <a class="sky-streak" href="#progress" aria-label="Серия занятий: ${days}">${skyIcon('flame')}<b>${days}</b></a>
        ${themeToggle()}
        ${accountMenu(learner, account, dueCount)}
      </div>
    </div>
  </header>`;
}
