// Telegram adds launch parameters after the app's hash route. They are host
// metadata, not part of a lesson ID or evidence of a signed-in learner.
export function appRouteFromHash(hash = '') {
  return String(hash).replace(/^#/, '').split(/[?&]/, 1)[0];
}

// Cosmetic greeting only: this unverified host value is never an account ID,
// authentication claim, storage key or replacement for the learner profile.
export function telegramDisplayName(tg) {
  try {
    if (!tg?.platform || tg.platform === 'unknown') return '';
    const name = tg.initDataUnsafe?.user?.first_name;
    return typeof name === 'string' ? Array.from(name.trim().replace(/\s+/g, ' ')).slice(0, 80).join('') : '';
  } catch { return ''; }
}

// The host SDK downloads independently, so a slow Telegram connection cannot
// hold the first application render. Also covers an SDK loaded before this module.
export function whenTelegramReady(doc, host, onReady) {
  if (host?.Telegram?.WebApp) {
    onReady(host.Telegram.WebApp);
    return;
  }
  doc?.querySelector?.('#telegram-sdk')?.addEventListener('load', () => {
    if (host?.Telegram?.WebApp) onReady(host.Telegram.WebApp);
  }, { once: true });
}

export function createTelegramBridge(tg, doc) {
  const active = !!tg?.platform && tg.platform !== 'unknown';
  const optional = callback => {
    if (!active) return;
    try { callback(); } catch { /* Older hosts must not block the lesson UI. */ }
  };
  const supported = version => {
    try { return typeof tg?.isVersionAtLeast === 'function' && tg.isVersionAtLeast(version); }
    catch { return false; }
  };
  const colors = () => {
    // Keep Telegram's chrome aligned with Ahabito's light brand theme.
    if (supported('6.9')) optional(() => tg.setHeaderColor?.('#F2EAD7'));
    if (supported('6.1')) optional(() => tg.setBackgroundColor?.('#FBF9F3'));
    if (supported('7.10')) optional(() => tg.setBottomBarColor?.('#FBF9F3'));
  };
  return {
    init(onBack) {
      if (!active) return;
      doc?.documentElement?.classList?.add('telegram-mini-app');
      optional(() => tg.ready?.());
      optional(() => tg.expand?.());
      colors();
      optional(() => tg.onEvent?.('themeChanged', colors));
      optional(() => tg.BackButton?.onClick?.(onBack));
    },
    setBackVisible(visible) {
      optional(() => visible ? tg.BackButton?.show?.() : tg.BackButton?.hide?.());
    },
    haptic(type) {
      optional(() => tg.HapticFeedback?.notificationOccurred?.(type));
    },
  };
}
