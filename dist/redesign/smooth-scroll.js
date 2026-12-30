import Lenis from 'lenis';

// Smooth wheel scrolling for long reading/browsing pages only. Task surfaces
// with their own scroll areas (lessons, chats, admin, practice) keep native scroll,
// as do touch devices, reduced motion and the Telegram Mini App.
const nativeRoutes = /^(lesson\/|chat|assistant|classes|adaptive|admin|auth|onboarding|settings|assessment|ready)/;

let lenis = null;
let frame = 0;

function wanted(route, host = window) {
  if (nativeRoutes.test(route)) return false;
  if (host.Telegram?.WebApp?.initData) return false;
  const query = media => host.matchMedia?.(media).matches;
  return Boolean(query('(pointer: fine)')) && !query('(prefers-reduced-motion: reduce)');
}

function loop(time) {
  lenis?.raf(time);
  frame = lenis ? requestAnimationFrame(loop) : 0;
}

/** Called after every route render; scroll position is reset by the app. */
export function syncSmoothScroll(route = '') {
  try {
    if (wanted(route)) {
      if (!lenis) {
        lenis = new Lenis({ lerp: 0.14, wheelMultiplier: 1, smoothWheel: true, syncTouch: false });
        frame = requestAnimationFrame(loop);
      }
      lenis.scrollTo(0, { immediate: true, force: true });
    } else if (lenis) {
      lenis.destroy();
      lenis = null;
      cancelAnimationFrame(frame);
      frame = 0;
    }
  } catch {
    // Smoothing is an enhancement; native scrolling always remains.
    lenis = null;
  }
}
