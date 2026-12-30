// Light/dark theme: an explicit choice is stored per browser; otherwise the
// system preference applies. The toggle lives in the shell navigation.
export const THEME_KEY = 'ahabito.theme';
const META_COLORS = { light: '#f2f4f9', dark: '#0e1220' };

function systemTheme(host = window) {
  return host.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function storedTheme(host = window) {
  try {
    const value = host.localStorage?.getItem(THEME_KEY);
    return value === 'light' || value === 'dark' ? value : null;
  } catch { return null; }
}

/** The theme currently shown: the saved choice, else the system's. */
export function currentTheme(host = window) {
  return storedTheme(host) ?? systemTheme(host);
}

function paintControls(doc, theme) {
  const dark = theme === 'dark';
  doc.querySelectorAll('[data-theme-toggle]').forEach(button => {
    // A freshly rendered button takes its state without animating the icon:
    // apply it with transitions off, flush styles, then re-enable them.
    const fresh = !button.dataset.themeReady;
    if (fresh) { button.dataset.themeReady = 'true'; button.classList.add('is-instant'); }
    button.setAttribute('aria-pressed', String(dark));
    button.setAttribute('aria-label', dark ? 'Включить светлую тему' : 'Включить тёмную тему');
    button.title = dark ? 'Светлая тема' : 'Тёмная тема';
    if (fresh) { void button.offsetWidth; button.classList.remove('is-instant'); }
  });
  doc.querySelector('meta[name="theme-color"]')?.setAttribute('content', META_COLORS[theme]);
}

export function applyTheme(theme, { doc = document, host = window, persist = true } = {}) {
  const next = theme === 'dark' ? 'dark' : 'light';
  doc.documentElement.setAttribute('data-theme', next);
  if (persist) { try { host.localStorage?.setItem(THEME_KEY, next); } catch { /* session-only choice */ } }
  paintControls(doc, next);
  return next;
}

/** Wires every present and future [data-theme-toggle] button; call once. */
export function bindThemeToggle(doc = document, host = window) {
  doc.addEventListener('click', event => {
    const button = event.target.closest?.('[data-theme-toggle]');
    if (!button) return;
    const next = currentTheme(host) === 'dark' ? 'light' : 'dark';
    // A brief class lets colours cross-fade without animating every transition.
    const root = doc.documentElement;
    const reduced = host.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (!reduced) {
      root.classList.add('is-theme-switching');
      host.setTimeout(() => root.classList.remove('is-theme-switching'), 260);
    }
    applyTheme(next, { doc, host });
  });
  // Follow the system while the learner has made no explicit choice.
  host.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change', () => {
    if (!storedTheme(host)) paintControls(doc, systemTheme(host));
  });
  paintControls(doc, currentTheme(host));
  return { refresh: () => paintControls(doc, currentTheme(host)) };
}
