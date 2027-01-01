// A single moving pill keeps native links and keyboard navigation intact.
// The existing public name is retained for the persistent app navigation.
const DURATION = 280;
const noop = () => {};
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const mix = (a, b, t) => a + (b - a) * t;
const ease = t => 1 - (1 - t) ** 3;

// Index of the primary section that owns a route, or -1 for pages reached from
// the header's account menu (tutor, rating, account, progress, review).
export function activeNavIndex(route) {
  const key = String(route ?? '').replace(/^#\/?/, '').replace(/^\//, '');
  if (key === '' || key === 'today') return 0;
  if (key === 'courses' || key.startsWith('courses/') || key === 'topics' || key === 'plan' || key.startsWith('lesson/') || key.startsWith('class/') || key.startsWith('theory/') || key.startsWith('subject/') || key.startsWith('exam/')) return 1;
  if (key === 'adaptive' || key.startsWith('adaptive/') || key === 'learning' || key.startsWith('learning/')) return 2;
  if (key === 'classroom') return 3;
  if (key === 'assistant' || key === 'chat' || key.startsWith('chat/')) return 4;
  return -1;
}

export function createGooeyNav(nav) {
  const stage = nav?.querySelector?.('.gooey-nav__stage');
  const pill = nav?.querySelector?.('.gooey-nav__fallback');
  const links = nav?.querySelector?.('.gooey-nav__links');
  const doc = nav?.ownerDocument;
  const win = doc?.defaultView;
  if (!stage || !pill || !links || !win || !nav.classList) {
    return { setActive: noop, refresh: noop, suspend: noop, destroy: noop };
  }
  const media = win.matchMedia?.('(prefers-reduced-motion: reduce)');
  let reduced = !!media?.matches, disposed = false, paused = false;
  let raf = 0, active = 0, rects = [], current = null, motion = null;
  let hasLayout = false, paintedWidth = null, paintedHeight = null;
  const clock = () => win.performance?.now?.() ?? Date.now();
  const stop = () => { if (raf) win.cancelAnimationFrame?.(raf); raf = 0; motion = null; };
  const paint = rect => {
    const opacity = rect ? '1' : '0';
    if (pill.style.opacity !== opacity) pill.style.opacity = opacity;
    if (!rect) return;
    pill.style.transform = `translate(${rect.x}px, ${rect.y}px)`;
    // Links normally share a size. Avoid invalidating layout on every frame
    // while the pill only needs a compositor transform to move between them.
    if (paintedWidth !== rect.w) { pill.style.width = `${rect.w}px`; paintedWidth = rect.w; }
    if (paintedHeight !== rect.h) { pill.style.height = `${rect.h}px`; paintedHeight = rect.h; }
  };
  const measure = () => {
    const box = stage.getBoundingClientRect();
    rects = Array.from(links.querySelectorAll('a[data-nav-key]')).map(link => {
      const rect = link.getBoundingClientRect();
      return { x: rect.left - box.left - (stage.clientLeft || 0), y: rect.top - box.top - (stage.clientTop || 0), w: rect.width, h: rect.height };
    });
    hasLayout = box.width > 0 && box.height > 0 && rects.length > 0;
    return hasLayout;
  };
  // Route updates and ResizeObserver refresh geometry. A frame must not force
  // another synchronous layout immediately after painting the moving pill.
  const visible = () => !doc.hidden && !nav.hidden && hasLayout;
  const settle = () => { stop(); current = rects[active] ? { ...rects[active] } : null; paint(current); };
  const frame = time => {
    raf = 0;
    if (disposed || paused || !motion) return;
    if (!visible()) { stop(); paint(null); return; }
    if (reduced) { settle(); return; }
    const t = clamp((time - motion.start) / DURATION, 0, 1), e = ease(t);
    current = Object.fromEntries(['x','y','w','h'].map(key => [key, mix(motion.from[key], motion.to[key], e)]));
    paint(current);
    if (t >= 1) { settle(); return; }
    raf = win.requestAnimationFrame(frame);
  };
  const refresh = () => {
    if (disposed) return;
    paused = false;
    if (!measure() || !visible()) { stop(); paint(null); return; }
    active = clamp(active, 0, rects.length - 1);
    settle();
  };
  const setActive = (index, { animate = true } = {}) => {
    if (disposed || !Number.isInteger(index)) return;
    const previous = active;
    paused = false;
    const measured = measure();
    active = clamp(index, 0, Math.max(0, rects.length - 1));
    if (!measured || !visible()) { stop(); paint(null); return; }
    if (!current || !animate || reduced || !win.requestAnimationFrame) { settle(); return; }
    if (active === previous) { if (!motion) settle(); return; }
    const from = { ...current };
    stop();
    motion = { from, to: { ...rects[active] }, start: clock() };
    raf = win.requestAnimationFrame(frame);
  };
  const suspend = () => { paused = true; stop(); };
  const onVisibility = () => { if (doc.hidden) suspend(); else refresh(); };
  const onReduced = event => { reduced = event.matches; if (!paused) refresh(); else stop(); };
  const onResize = () => { if (!paused) refresh(); };
  nav.classList.toggle('has-gooey-canvas', false);
  nav.classList.toggle('has-gooey-fallback', true);
  doc.addEventListener('visibilitychange', onVisibility);
  if (media?.addEventListener) media.addEventListener('change', onReduced);
  else media?.addListener?.(onReduced);
  const observer = win.ResizeObserver ? new win.ResizeObserver(onResize) : null;
  if (observer) { observer.observe(stage); observer.observe(links); }
  else win.addEventListener('resize', onResize);
  doc.fonts?.ready?.then(() => { if (!disposed && !paused) refresh(); }).catch?.(noop);
  refresh();
  return {
    setActive, refresh, suspend,
    destroy() {
      if (disposed) return;
      disposed = true; stop(); observer?.disconnect();
      doc.removeEventListener('visibilitychange', onVisibility);
      win.removeEventListener('resize', onResize);
      if (media?.removeEventListener) media.removeEventListener('change', onReduced);
      else media?.removeListener?.(onReduced);
      nav.classList.remove('has-gooey-canvas', 'has-gooey-fallback');
      paint(null);
    },
  };
}
