// Behaviour of the Sky header: the course and account menus, the ⌘K topic
// search and the sliding indicator under the section tabs. The header itself
// is re-rendered with every route (card-nav-view.js); this controller is bound
// once and works through delegation, so it survives those re-renders.
import { searchLessons } from './curriculum.js';
import { lessonText } from './content-copy.js';
import { skyIcon } from './sky-icons.js';
import { navItems } from './card-nav-view.js';

const escapeText = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const subjectLabel = subject => subject === 'geometry' ? 'Геометрия' : 'Алгебра';
const noop = () => {};

const shortcuts = [
  ...navItems.map(([route, iconName, label]) => ({ route, iconName, label })),
  { route: 'classes', iconName: 'tutor', label: 'ИИ-репетитор' },
  { route: 'review', iconName: 'review', label: 'Повторение' },
  { route: 'rating', iconName: 'trophy', label: 'Рейтинг' },
];

/** Search results for the palette: lessons first, then matching sections. */
export function paletteResults(lessons, query, limit = 8) {
  const text = String(query ?? '').trim();
  if (!text) return { lessons: [], sections: shortcuts };
  const needle = text.toLowerCase();
  return {
    lessons: searchLessons(lessons, { query: text }).slice(0, limit),
    sections: shortcuts.filter(item => item.label.toLowerCase().includes(needle)),
  };
}

export function paletteView(lessons, query) {
  const { lessons: found, sections } = paletteResults(lessons, query);
  const text = String(query ?? '').trim();
  const lessonRows = found.map(lesson => `<li><a class="sky-palette__row" href="#theory/${escapeText(lesson.id)}" data-palette-option><span class="sky-tile sky-tile--sm sky-tile--${lesson.subject === 'geometry' ? 'geometry' : 'algebra'}">${skyIcon(lesson.subject === 'geometry' ? 'geometry' : 'algebra')}</span><span class="sky-palette__text"><strong>${escapeText(lessonText(lesson.title))}</strong><small>${subjectLabel(lesson.subject)} · ${lesson.grade} класс</small></span>${skyIcon('right', 'sky-palette__go')}</a></li>`).join('');
  const sectionRows = sections.map(item => `<li><a class="sky-palette__row" href="#${item.route}" data-palette-option><span class="sky-palette__glyph">${skyIcon(item.iconName)}</span><span class="sky-palette__text"><strong>${item.label}</strong></span>${skyIcon('right', 'sky-palette__go')}</a></li>`).join('');
  const ask = text ? `<li><button type="button" class="sky-palette__row sky-palette__ask" data-palette-option data-palette-ask>${skyIcon('tutor', 'sky-palette__glyph-icon')}<span class="sky-palette__text"><strong>Спросить ИИ-репетитора</strong><small>«${escapeText(text.slice(0, 80))}»</small></span>${skyIcon('right', 'sky-palette__go')}</button></li>` : '';
  const empty = text && !found.length && !sections.length ? `<p class="sky-palette__empty">Тема не найдена. Попробуй «корни», «площадь» или спроси репетитора.</p>` : '';
  return `${found.length ? `<p class="sky-palette__label">Темы</p><ul class="sky-palette__list">${lessonRows}</ul>` : ''}${sections.length ? `<p class="sky-palette__label">${text ? 'Разделы' : 'Перейти'}</p><ul class="sky-palette__list">${sectionRows}</ul>` : ''}${empty}${ask ? `<ul class="sky-palette__list sky-palette__list--ask">${ask}</ul>` : ''}`;
}

export function createSkyHeader({ doc = globalThis.document, win = globalThis.window, lessons = [], onCourse = noop, onAsk = noop } = {}) {
  if (!doc?.addEventListener || !win) return { sync: noop, openSearch: noop, closeMenus: noop };
  let lastIndicator = null, palette = null, activeOption = -1;

  const closeMenus = (except = null) => {
    doc.querySelectorAll?.('[data-sky-menu]').forEach(menu => {
      if (menu === except) return;
      const toggle = menu.querySelector('[data-sky-menu-toggle]'), popover = menu.querySelector('[data-sky-popover]');
      if (popover && !popover.hidden) { popover.hidden = true; toggle?.setAttribute('aria-expanded', 'false'); }
    });
  };

  const options = () => [...(palette?.querySelectorAll('[data-palette-option]') ?? [])];
  const highlight = index => {
    const list = options();
    activeOption = list.length ? (index + list.length) % list.length : -1;
    list.forEach((option, i) => option.classList.toggle('is-active', i === activeOption));
    list[activeOption]?.scrollIntoView?.({ block: 'nearest' });
  };
  const paint = () => {
    const input = palette.querySelector('input');
    palette.querySelector('[data-palette-results]').innerHTML = paletteView(lessons, input.value);
    highlight(0);
  };
  const closeSearch = () => { if (palette?.open) palette.close(); };
  const openSearch = () => {
    if (!doc.createElement) return;
    closeMenus();
    if (!palette) {
      palette = doc.createElement('dialog');
      palette.className = 'sky-palette';
      palette.setAttribute('aria-label', 'Поиск по темам');
      palette.innerHTML = `<form method="dialog" class="sky-palette__field" role="search">${skyIcon('search')}<input type="search" name="q" autocomplete="off" enterkeyhint="go" maxlength="200" placeholder="Тема, формула или раздел" aria-label="Поиск по темам и разделам"><kbd>Esc</kbd></form><div class="sky-palette__results" data-palette-results></div>`;
      doc.body.append(palette);
      const input = palette.querySelector('input');
      input.addEventListener('input', paint);
      palette.addEventListener('keydown', event => {
        if (event.key === 'ArrowDown') { event.preventDefault(); highlight(activeOption + 1); }
        else if (event.key === 'ArrowUp') { event.preventDefault(); highlight(activeOption - 1); }
        else if (event.key === 'Enter' && event.target === input) { event.preventDefault(); options()[activeOption]?.click(); }
      });
      palette.addEventListener('click', event => {
        if (event.target === palette) { closeSearch(); return; }
        const option = event.target.closest?.('[data-palette-option]');
        if (!option) return;
        const query = input.value.trim();
        closeSearch();
        if (option.hasAttribute('data-palette-ask')) onAsk(query);
      });
      palette.addEventListener('close', () => { input.value = ''; });
    }
    paint();
    palette.showModal?.();
    palette.querySelector('input')?.focus();
  };

  doc.addEventListener('click', event => {
    const target = event.target;
    if (!target?.closest) return;
    if (target.closest('[data-sky-search]')) { openSearch(); return; }
    const toggle = target.closest('[data-sky-menu-toggle]');
    if (toggle) {
      const menu = toggle.closest('[data-sky-menu]'), popover = menu?.querySelector('[data-sky-popover]');
      if (!popover) return;
      const opening = popover.hidden;
      closeMenus(menu);
      popover.hidden = !opening;
      toggle.setAttribute('aria-expanded', String(opening));
      if (opening) popover.querySelector('button:not([aria-disabled]), a')?.focus({ preventScroll: true });
      return;
    }
    const chip = target.closest('[data-course-filter]');
    if (chip && !chip.disabled) { onCourse(chip.dataset.courseFilter || ''); return; }
    const course = target.closest('[data-course]');
    if (course && course.closest('[data-sky-menu]')) { closeMenus(); onCourse(course.dataset.course || ''); return; }
    if (!target.closest('[data-sky-popover]') || target.closest('a')) closeMenus();
  });
  doc.addEventListener('keydown', event => {
    if ((event.metaKey || event.ctrlKey) && !event.altKey && String(event.key).toLowerCase() === 'k') {
      event.preventDefault();
      if (palette?.open) closeSearch(); else openSearch();
      return;
    }
    if (event.key === 'Escape') {
      const open = doc.querySelector?.('[data-sky-popover]:not([hidden])');
      if (open) { closeMenus(); open.closest('[data-sky-menu]')?.querySelector('[data-sky-menu-toggle]')?.focus(); }
    }
  });

  /** Places the tab indicator under the current section. It starts from where
   * the previous route left it, so a route change slides instead of jumping. */
  const sync = () => {
    const nav = doc.querySelector?.('.sky-tabs');
    const indicator = nav?.querySelector('.sky-tabs__indicator');
    if (!indicator?.style || !nav.getBoundingClientRect) return;
    const link = nav.querySelector('[aria-current="page"]');
    const box = nav.getBoundingClientRect();
    if (!link || !box.width) { indicator.style.opacity = '0'; lastIndicator = null; return; }
    const rect = link.getBoundingClientRect();
    const next = { x: rect.left - box.left, w: rect.width };
    const reduced = win.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (lastIndicator && !reduced) {
      indicator.style.transition = 'none';
      indicator.style.transform = `translateX(${lastIndicator.x}px) scaleX(${lastIndicator.w / 100})`;
      void indicator.offsetWidth;
      indicator.style.transition = '';
    }
    indicator.style.transform = `translateX(${next.x}px) scaleX(${next.w / 100})`;
    indicator.style.opacity = '1';
    lastIndicator = next;
  };
  win.addEventListener?.('resize', () => { lastIndicator = null; sync(); }, { passive: true });

  return { sync, openSearch, closeMenus };
}
