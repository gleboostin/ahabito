import { activeNavIndex } from './gooey-nav.js';

export const navItems = [
  ['today', 'home', 'Главная'],
  ['classes', 'topics', 'Уроки'],
  ['chat', 'chat', 'Чат'],
  ['rating', 'trophy', 'Рейтинг'],
  ['account', 'user', 'Мой аккаунт'],
];

// Study tools live under the primary sections; each is an existing route.
const studyItems = [
  ['topics', 'search', 'Справочник'],
  ['review', 'review', 'Повторение'],
  ['progress', 'progress', 'Прогресс'],
  ['classroom', 'school', 'Мои классы'],
  ['adaptive', 'practice', 'Адаптивная практика'],
];

// One stroke family (24px grid, 1.7 stroke) shared with ui.js icons.
const glyphs = {
  home: '<path d="M4 10.5 12 4l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5.5h-5V20H5a1 1 0 0 1-1-1Z"/>',
  topics: '<path d="M4 5.5A1.5 1.5 0 0 1 5.5 4H11v16H5.5A1.5 1.5 0 0 1 4 18.5Z"/><path d="M13 4h5.5A1.5 1.5 0 0 1 20 5.5v13a1.5 1.5 0 0 1-1.5 1.5H13Z"/><path d="M7 8h1.5M15.5 8H17"/>',
  chat: '<path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H4v-7.5a7.5 7.5 0 1 1 16 0Z"/><path d="M8.5 10h7M8.5 13.5h4.5"/>',
  trophy: '<path d="M8 4h8v5a4 4 0 0 1-8 0Z"/><path d="M8 6H5v1.5A3 3 0 0 0 8 10.5M16 6h3v1.5a3 3 0 0 1-3 3M12 13v3.5M8.5 20h7M10 16.5h4V20h-4Z"/>',
  user: '<circle cx="12" cy="8.5" r="3.75"/><path d="M5 20c.9-3.4 3.6-5.25 7-5.25S18.1 16.6 19 20"/>',
  search: '<circle cx="10.75" cy="10.75" r="6.25"/><path d="m15.5 15.5 4.5 4.5"/>',
  review: '<path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3"/><path d="M4 4.5v4h4"/><path d="M12 8.5V12l2.5 1.75"/>',
  progress: '<path d="M4 20h16"/><path d="M6.5 20v-5M11.5 20v-9M16.5 20V6"/>',
  school: '<path d="M3 9l9-5 9 5-9 5-9-5Z"/><path d="M7 11.5v4.2c0 2.7 10 2.7 10 0v-4.2M21 9v6"/>',
  practice: '<path d="M4.5 6.5h15M4.5 12h9M4.5 17.5h6"/><path d="m15 16 2 2 3.5-4"/>',
};
const glyph = name => `<svg class="app-sidebar__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${glyphs[name]}</svg>`;
const escapeText = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);

function studyRoute(page) {
  const key = String(page ?? '').replace(/^#\/?/, '');
  if (key === 'adaptive/map') return 'adaptive';
  return studyItems.some(([route]) => route === key) ? key : null;
}

/** The sidebar card reflects the real account state: a signed-in account shows
 * its nickname; a local learner profile without an account says so and offers
 * sign-in instead of looking like an account. */
export function sidebarProfileView(learner = {}, account = null) {
  const grade = Number.isInteger(learner?.grade) ? `${learner.grade} класс` : 'Учебный профиль';
  const nick = String(account?.username || '').trim(), shown = String(account?.displayName || '').trim();
  const rawAccount = nick && shown && shown.toLowerCase().normalize('NFKC') === nick ? shown : nick || shown;
  const accountName = escapeText(rawAccount);
  if (rawAccount) {
    return `<a class="app-sidebar__profile" href="#account" aria-label="Аккаунт: ${accountName}">
        <span class="app-sidebar__avatar" aria-hidden="true">${escapeText([...rawAccount][0].toUpperCase())}</span>
        <span class="app-sidebar__who"><strong>${accountName}</strong><small>${grade}</small></span>
      </a>`;
  }
  const name = escapeText(learner?.name || '').trim();
  return `<a class="app-sidebar__profile app-sidebar__profile--guest" href="#auth" aria-label="${name ? `${name}, без аккаунта. ` : ''}Войти или создать аккаунт">
        <span class="app-sidebar__avatar" aria-hidden="true">${glyph('user')}</span>
        <span class="app-sidebar__who"><strong>${name || 'Без аккаунта'}</strong><small>${name ? 'Без аккаунта · Войти' : 'Войти или создать аккаунт'}</small></span>
      </a>`;
}

/**
 * Desktop sidebar: brand and theme toggle, five primary sections, study tools
 * and the learner. Phones show the brand bar and the bottom navigation from ui.js.
 */
export function cardNavigationView(page = 'today', due = 0, learner = {}, account = null) {
  const activeRoute = navItems[activeNavIndex(page)][0];
  const activeStudy = studyRoute(page);
  const dueCount = Number.isSafeInteger(due) && due > 0 ? due : 0;
  const link = ([route, name, label]) => `
      <a class="card-nav__link" data-card-nav-link="${route}" href="#${route}"${route === activeRoute ? ' aria-current="page"' : ''}>
        ${glyph(name)}<span>${label}</span>
      </a>`;
  const study = ([route, name, label]) => `
      <a class="card-nav__link card-nav__link--study${route === activeStudy ? ' is-active' : ''}" data-sidebar-link="${route}" href="#${route}"${route === activeStudy ? ' aria-current="true"' : ''}>
        ${glyph(name)}<span>${label}</span>${route === 'review' && dueCount ? `<em class="app-sidebar__badge"><span class="sr-only">К повторению: </span>${dueCount}</em>` : ''}
      </a>`;

  return `<header class="card-nav app-sidebar">
    <div class="card-nav__panel">
      <div class="app-sidebar__brand">
        <a class="card-nav__logo" href="#today" aria-label="Ahabito — главная"><img src="./assets/ahabito-wordmark.jpg" alt="" width="1774" height="887" draggable="false"></a>
        <button type="button" class="app-theme-toggle" data-theme-toggle aria-pressed="false" aria-label="Включить тёмную тему" title="Тёмная тема">
          <svg class="app-theme-toggle__moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10Z"/></svg>
          <svg class="app-theme-toggle__sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/></svg>
        </button>
      </div>
      <nav class="card-nav__bar" aria-label="Основная навигация">
        <div class="card-nav__links">${navItems.map(link).join('')}</div>
      </nav>
      <nav class="app-sidebar__study" aria-label="Учёба">
        <p class="app-sidebar__label" aria-hidden="true">Учёба</p>
        ${studyItems.map(study).join('')}
      </nav>
      ${sidebarProfileView(learner, account)}
    </div>
  </header>`;
}
