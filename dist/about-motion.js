/* Ahabito's DOM adaptation of React Bits FlexCarousel.
 * Edge easing and rolling digits adapted from David Haz's component.
 * See vendor/react-bits/SOURCE.txt and LICENSE.md. No WebGL or React runtime.
 */
const clamp = (value, min = 0, max = 1) => Math.min(Math.max(value, min), max);
// FlexCarousel's liquid lens uses this quintic ramp to soften its edge bend.
const liquidRamp = value => {
  const t = clamp(value);
  return t * t * t * (t * (t * 6 - 15) + 10);
};

function createCounter(element, count, doc) {
  if (!element) return () => {};
  const digits = String(count).length > 2 ? String(count).length : 2;
  const reels = [];
  element.replaceChildren();
  element.setAttribute('aria-hidden', 'true');
  const current = doc.createElement('span');
  current.className = 'about-carousel__digits';
  for (let i = 0; i < digits; i += 1) {
    const digit = doc.createElement('span');
    digit.className = 'about-carousel__digit';
    const reel = doc.createElement('span');
    reel.className = 'about-carousel__reel';
    for (let value = 0; value < 10; value += 1) {
      const row = doc.createElement('span');
      row.textContent = String(value);
      reel.append(row);
    }
    digit.append(reel);
    current.append(digit);
    reels.push(reel);
  }
  const total = doc.createElement('span');
  total.className = 'about-carousel__total';
  total.textContent = ` / ${String(count).padStart(digits, '0')}`;
  element.append(current, total);
  return index => {
    String(index + 1).padStart(digits, '0').split('').forEach((value, i) => {
      reels[i].style.transform = `translateY(${-Number(value) * 10}%)`;
    });
  };
}

function createCarousel(element, host, preference) {
  const viewport = element.querySelector('[data-carousel-viewport]');
  const cards = Array.from(element.querySelectorAll('[data-carousel-card]'));
  if (!viewport || !cards.length) return () => {};
  const previous = element.querySelector('[data-carousel-prev]');
  const next = element.querySelector('[data-carousel-next]');
  const live = element.querySelector('[data-carousel-live]');
  const updateCount = createCounter(element.querySelector('[data-carousel-count]'), cards.length, element.ownerDocument);
  const removeListeners = [];
  let frame = 0;
  let settleTimer = 0;
  let active = 0;
  let requested = null;
  let drag = null;
  let ignoreClick = false;
  let alive = true;
  let geometryDirty = true;
  let viewportWidth = 0;
  let geometry = [];
  let paintedActive = -1;
  const paintedEdges = new Array(cards.length);
  const doc = element.ownerDocument;
  const listen = (target, type, listener, options) => {
    if (!target?.addEventListener) return;
    target.addEventListener(type, listener, options);
    removeListeners.push(() => target.removeEventListener(type, listener, options));
  };
  const title = index => cards[index].dataset.carouselTitle || cards[index].querySelector('h2,h3,h4')?.textContent || '';
  cards.forEach((card, index) => {
    card.setAttribute('role', 'group');
    card.setAttribute('aria-roledescription', 'слайд');
    if (!card.hasAttribute('aria-label')) card.setAttribute('aria-label', `${index + 1} из ${cards.length}: ${title(index)}`);
  });
  element.dataset.carouselReady = 'true';

  function measure() {
    if (!geometryDirty) return;
    // Read the entire row before changing styles. These dimensions only change
    // on resize/font layout, not while the native scroll position advances.
    viewportWidth = viewport.clientWidth;
    geometry = cards.map(card => ({ left: card.offsetLeft, width: card.offsetWidth }));
    geometryDirty = false;
  }
  function render() {
    if (!alive || doc.hidden) return;
    measure();
    const middle = viewport.scrollLeft + viewportWidth / 2;
    let nearest = 0;
    let distance = Infinity;
    cards.forEach((card, index) => {
      const center = geometry[index].left + geometry[index].width / 2;
      const delta = center - middle;
      if (Math.abs(delta) < distance) { distance = Math.abs(delta); nearest = index; }
      // FlexCarousel bends the image at the lens edge. Here whole DOM cards
      // gently lift and turn, keeping every word selectable and readable.
      const edge = preference?.matches ? 0 : liquidRamp((Math.abs(delta) / Math.max(viewportWidth / 2, 1) - .3) / .8);
      const values = [`${(edge * 16).toFixed(2)}px`, `${(Math.sign(delta) * edge * 3).toFixed(2)}deg`, (1 - edge * .035).toFixed(4)];
      ['--carousel-lift', '--carousel-turn', '--carousel-scale'].forEach((property, i) => {
        if (paintedEdges[index]?.[i] !== values[i]) card.style.setProperty(property, values[i]);
      });
      paintedEdges[index] = values;
    });
    // The nearest card is only known after measuring the whole row.
    active = nearest;
    if (paintedActive !== active) {
      cards[paintedActive]?.removeAttribute('data-current');
      cards[active].setAttribute('data-current', '');
      updateCount(active);
      paintedActive = active;
    }
    const target = requested ?? active;
    if (previous && previous.disabled !== (target === 0)) previous.disabled = target === 0;
    if (next && next.disabled !== (target === cards.length - 1)) next.disabled = target === cards.length - 1;
  }
  function schedule() {
    if (!frame && alive && !doc.hidden) frame = host.requestAnimationFrame(() => { frame = 0; render(); });
  }
  function announce() {
    if (!alive || doc.hidden) return;
    requested = null;
    render();
    if (live) live.textContent = `${active + 1} из ${cards.length}. ${title(active)}`;
  }
  function onScroll() {
    if (doc.hidden) return;
    schedule();
    host.clearTimeout(settleTimer);
    settleTimer = host.setTimeout(announce, 160);
  }
  function goTo(index) {
    requested = clamp(index, 0, cards.length - 1);
    measure();
    const card = geometry[requested];
    viewport.scrollTo({
      left: card.left - (viewportWidth - card.width) / 2,
      behavior: preference?.matches ? 'auto' : 'smooth',
    });
    schedule();
    host.clearTimeout(settleTimer);
    settleTimer = host.setTimeout(announce, 200);
  }
  listen(previous, 'click', () => goTo((requested ?? active) - 1));
  listen(next, 'click', () => goTo((requested ?? active) + 1));
  listen(viewport, 'scroll', onScroll, { passive: true });
  listen(viewport, 'keydown', event => {
    if (event.target !== viewport || event.altKey || event.ctrlKey || event.metaKey) return;
    const target = { ArrowLeft: (requested ?? active) - 1, ArrowRight: (requested ?? active) + 1, Home: 0, End: cards.length - 1 }[event.key];
    if (target === undefined) return;
    event.preventDefault();
    goTo(target);
  });
  // Touch keeps native two-axis scrolling. Desktop also supports grab/drag.
  listen(viewport, 'pointerdown', event => {
    if (event.pointerType !== 'mouse' || event.button !== 0 || event.target.closest('a,button,input,textarea,select')) return;
    requested = null;
    ignoreClick = false;
    drag = { id: event.pointerId, x: event.clientX, left: viewport.scrollLeft, moving: false };
  });
  listen(viewport, 'pointermove', event => {
    if (!drag || drag.id !== event.pointerId) return;
    // A mouse can leave before capture starts and be released elsewhere.
    if ((event.buttons & 1) === 0) { release(event); return; }
    const distance = event.clientX - drag.x;
    if (!drag.moving && Math.abs(distance) < 5) return;
    if (!drag.moving) {
      drag.moving = true;
      viewport.setAttribute('data-dragging', '');
      viewport.setPointerCapture?.(event.pointerId);
    }
    event.preventDefault();
    viewport.scrollLeft = drag.left - distance;
  });
  function release(event) {
    if (!drag || event.pointerId !== drag.id) return;
    ignoreClick = drag.moving;
    const shouldSnap = drag.moving;
    drag = null;
    viewport.removeAttribute('data-dragging');
    if (viewport.hasPointerCapture?.(event.pointerId)) viewport.releasePointerCapture(event.pointerId);
    if (shouldSnap) { render(); goTo(active); }
  }
  listen(viewport, 'pointerup', release);
  listen(viewport, 'pointercancel', release);
  listen(viewport, 'lostpointercapture', release);
  listen(viewport, 'pointerleave', event => { if (drag && !drag.moving) release(event); });
  listen(host, 'pointerup', release);
  listen(viewport, 'click', event => {
    if (ignoreClick) { event.preventDefault(); event.stopPropagation(); ignoreClick = false; }
  }, true);
  listen(preference, 'change', schedule);
  const onResize = () => { geometryDirty = true; schedule(); };
  const resize = host.ResizeObserver ? new host.ResizeObserver(onResize) : null;
  if (resize) {
    resize.observe(viewport);
    cards.forEach(card => resize.observe(card));
  } else listen(host, 'resize', onResize, { passive: true });
  doc.fonts?.ready?.then(() => { if (alive) onResize(); }).catch?.(() => {});
  listen(doc, 'visibilitychange', () => {
    if (doc.hidden) {
      if (frame) host.cancelAnimationFrame(frame);
      frame = 0;
      host.clearTimeout(settleTimer);
    } else {
      requested = null;
      onResize();
    }
  });
  render();
  return () => {
    alive = false;
    if (frame) host.cancelAnimationFrame(frame);
    host.clearTimeout(settleTimer);
    resize?.disconnect();
    removeListeners.forEach(remove => remove());
    viewport.removeAttribute('data-dragging');
    if (drag && viewport.hasPointerCapture?.(drag.id)) viewport.releasePointerCapture(drag.id);
    delete element.dataset.carouselReady;
    cards.forEach(card => {
      card.style.removeProperty('--carousel-lift');
      card.style.removeProperty('--carousel-turn');
      card.style.removeProperty('--carousel-scale');
    });
  };
}

/** Route-scoped home animations. Destroy before replacing the page DOM. */
export function createAboutMotion(root, host = root?.ownerDocument?.defaultView) {
  if (!root?.querySelectorAll || !host) return { destroy() {} };
  const preference = host.matchMedia?.('(prefers-reduced-motion: reduce)');
  const doc = root.ownerDocument;
  const hero = root.querySelector?.('.mentor-hero-art img');
  const originalHeroPlayState = hero?.style.animationPlayState || '';
  let heroVisible = !host.IntersectionObserver;
  let disposed = false;
  const updateHero = () => {
    if (!hero || disposed) return;
    // Preserve the decorative float while visible; stop its compositor work
    // when the visitor scrolls down the long homepage or switches tabs.
    const playState = heroVisible && !doc?.hidden && !preference?.matches ? 'running' : 'paused';
    if (hero.style.animationPlayState !== playState) hero.style.animationPlayState = playState;
  };
  updateHero();
  const cleanups = Array.from(root.querySelectorAll('[data-about-carousel]'), element => createCarousel(element, host, preference));
  root.querySelectorAll('[data-about-scroll]').forEach(button => {
    const scrollToIntroduction = () => {
      const introduction = root.querySelector('#about-intro');
      if (!introduction) return;
      introduction.scrollIntoView?.({ behavior: preference?.matches ? 'auto' : 'smooth', block: 'start' });
      const heading = introduction.querySelector('h2') || introduction;
      if (!heading.hasAttribute('tabindex')) heading.setAttribute('tabindex', '-1');
      heading.focus?.({ preventScroll: true });
    };
    button.addEventListener('click', scrollToIntroduction);
    cleanups.push(() => button.removeEventListener('click', scrollToIntroduction));
  });
  const animations = new Set();
  const revealed = new WeakSet();
  const observer = host.IntersectionObserver ? new host.IntersectionObserver(entries => {
    if (disposed) return;
    entries.forEach(entry => {
      if (entry.target === hero) {
        heroVisible = entry.isIntersecting;
        updateHero();
        return;
      }
      if (!entry.isIntersecting || revealed.has(entry.target)) return;
      revealed.add(entry.target);
      observer.unobserve(entry.target);
      if (preference?.matches || !entry.target.animate) return;
      const animation = entry.target.animate([
        { opacity: 0, transform: 'translateY(24px) scale(.985)' },
        { opacity: 1, transform: 'translateY(0) scale(1)' },
      ], { duration: 700, easing: 'cubic-bezier(.22,1,.36,1)' });
      animations.add(animation);
      animation.finished?.then(() => animations.delete(animation), () => animations.delete(animation));
    });
  }, { threshold: .12, rootMargin: '0px 0px -24px 0px' }) : null;
  root.querySelectorAll('[data-about-reveal]').forEach(element => observer?.observe(element));
  if (hero) observer?.observe(hero);
  const stopAnimations = () => {
    updateHero();
    if (preference?.matches) animations.forEach(animation => animation.cancel());
  };
  doc?.addEventListener?.('visibilitychange', updateHero);
  preference?.addEventListener?.('change', stopAnimations);
  return { destroy() {
    if (disposed) return;
    disposed = true;
    observer?.disconnect();
    animations.forEach(animation => animation.cancel());
    animations.clear();
    cleanups.forEach(cleanup => cleanup());
    doc?.removeEventListener?.('visibilitychange', updateHero);
    preference?.removeEventListener?.('change', stopAnimations);
    if (hero) hero.style.animationPlayState = originalHeroPlayState;
  } };
}
