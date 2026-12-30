import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAboutMotion } from '../dist/about-motion.js';

class Element {
  constructor() {
    this.listeners = new Map();
    this.attributes = new Map();
    this.dataset = {};
    this.children = [];
    this.styles = new Map();
    this.style = { setProperty: (key, value) => this.styles.set(key, value), removeProperty: key => this.styles.delete(key) };
    this.selectors = new Map();
    this.scrollLeft = 0;
  }
  addEventListener(type, listener) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type).add(listener);
  }
  removeEventListener(type, listener) { this.listeners.get(type)?.delete(listener); }
  emit(type, fields = {}) {
    const event = { target: this, preventDefault() { this.defaultPrevented = true; }, stopPropagation() {}, ...fields };
    [...(this.listeners.get(type) || [])].forEach(listener => listener(event));
    return event;
  }
  setAttribute(name, value) { this.attributes.set(name, value); }
  removeAttribute(name) { this.attributes.delete(name); }
  hasAttribute(name) { return this.attributes.has(name); }
  toggleAttribute(name, enabled) { if (enabled) this.setAttribute(name, ''); else this.removeAttribute(name); }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
  querySelector(selector) { return this.selectors.get(selector) || null; }
  querySelectorAll(selector) { return this.selectors.get(selector) || []; }
  closest() { return null; }
  scrollTo(options) { this.lastScroll = options; this.scrollLeft = options.left; this.emit('scroll'); }
  scrollIntoView(options) { this.lastIntoView = options; }
  focus(options) { this.lastFocus = options; }
}

function fixture(reducedMotion = false) {
  const frames = new Map(), timers = new Map();
  const intersections = [], resizes = [];
  let nextId = 0;
  let layoutReads = 0, styleWrites = 0;
  const preference = new Element();
  preference.matches = reducedMotion;
  const host = new Element();
  Object.assign(host, {
    matchMedia: () => preference,
    requestAnimationFrame(fn) { const id = ++nextId; frames.set(id, fn); return id; },
    cancelAnimationFrame: id => frames.delete(id),
    setTimeout(fn) { const id = ++nextId; timers.set(id, fn); return id; },
    clearTimeout: id => timers.delete(id),
    IntersectionObserver: class {
      constructor(callback) { this.callback = callback; this.observed = new Set(); intersections.push(this); }
      observe(element) { this.observed.add(element); }
      unobserve(element) { this.observed.delete(element); }
      disconnect() { this.disconnected = true; this.observed.clear(); }
    },
    ResizeObserver: class {
      constructor(callback) { this.callback = callback; resizes.push(this); }
      observe() {}
      disconnect() { this.disconnected = true; }
    },
  });
  const root = new Element(), carousel = new Element(), viewport = new Element();
  const doc = new Element();
  doc.hidden = false;
  doc.createElement = () => new Element();
  root.ownerDocument = doc;
  const previous = new Element(), next = new Element(), count = new Element(), live = new Element();
  const scrollButton = new Element(), introduction = new Element(), heading = new Element();
  const reveal = new Element();
  const hero = new Element();
  hero.style.animationPlayState = '';
  const animations = [];
  reveal.animate = (frames, options) => {
    const animation = { frames, options, cancel() { this.cancelled = true; } };
    animations.push(animation);
    return animation;
  };
  const cards = ['Теория', 'Практика', 'Повторение', 'Прогресс'].map((title, index) => {
    const card = new Element();
    card.dataset.carouselTitle = title;
    card.layout = { left: 150 + index * 330, width: 300 };
    Object.defineProperties(card, {
      offsetLeft: { get() { layoutReads += 1; return card.layout.left; } },
      offsetWidth: { get() { layoutReads += 1; return card.layout.width; } },
    });
    card.style.setProperty = (key, value) => { styleWrites += 1; card.styles.set(key, value); };
    return card;
  });
  carousel.ownerDocument = doc;
  viewport.clientWidth = 600;
  for (const [selector, element] of [
    ['[data-carousel-viewport]', viewport], ['[data-carousel-card]', cards],
    ['[data-carousel-prev]', previous], ['[data-carousel-next]', next],
    ['[data-carousel-count]', count], ['[data-carousel-live]', live],
  ]) carousel.selectors.set(selector, element);
  root.selectors.set('[data-about-carousel]', [carousel]);
  root.selectors.set('[data-about-scroll]', [scrollButton]);
  root.selectors.set('[data-about-reveal]', [reveal]);
  root.selectors.set('.mentor-hero-art img', hero);
  root.selectors.set('#about-intro', introduction);
  introduction.selectors.set('h2', heading);
  const flushFrames = () => { const pending = [...frames.values()]; frames.clear(); pending.forEach(fn => fn()); };
  const flushTimers = () => { const pending = [...timers.values()]; timers.clear(); pending.forEach(fn => fn()); };
  return { root, host, doc, preference, carousel, viewport, previous, next, count, live, cards, scrollButton, introduction, heading, reveal, hero, animations, frames, timers, intersections, resizes, flushFrames, flushTimers, get layoutReads() { return layoutReads; }, get styleWrites() { return styleWrites; } };
}

test('hero float only runs onscreen in a visible tab and restores its inline style on teardown', () => {
  const f = fixture();
  const motion = createAboutMotion(f.root, f.host);
  const observer = f.intersections[0];
  assert.equal(f.hero.style.animationPlayState, 'paused');
  observer.callback([{ target: f.hero, isIntersecting: true }]);
  assert.equal(f.hero.style.animationPlayState, 'running');
  assert.ok(observer.observed.has(f.hero), 'hero observation must persist after its first appearance');
  observer.callback([{ target: f.hero, isIntersecting: false }]);
  assert.equal(f.hero.style.animationPlayState, 'paused');
  f.doc.hidden = true;
  f.doc.emit('visibilitychange');
  observer.callback([{ target: f.hero, isIntersecting: true }]);
  assert.equal(f.hero.style.animationPlayState, 'paused', 'intersection must not resume a hidden tab');
  f.doc.hidden = false;
  f.doc.emit('visibilitychange');
  assert.equal(f.hero.style.animationPlayState, 'running');
  f.preference.matches = true;
  f.preference.emit('change');
  assert.equal(f.hero.style.animationPlayState, 'paused');
  motion.destroy();
  assert.equal(f.hero.style.animationPlayState, '');
  observer.callback([{ target: f.hero, isIntersecting: true }]);
  assert.equal(f.hero.style.animationPlayState, '', 'queued observer work cannot modify a destroyed route');
  assert.ok([...f.doc.listeners.values()].every(listeners => listeners.size === 0));
});

test('scroll animation reuses geometry and settled frames avoid repeated style work', () => {
  const f = fixture();
  const motion = createAboutMotion(f.root, f.host);
  const measured = f.layoutReads;
  assert.equal(measured, 8);
  for (const left of [30, 60, 90, 120]) {
    f.viewport.scrollLeft = left;
    f.viewport.emit('scroll');
    f.flushFrames();
  }
  assert.equal(f.layoutReads, measured, 'scrolling must not remeasure card layout');
  const painted = f.styleWrites;
  f.flushTimers();
  assert.equal(f.styleWrites, painted, 'settling an unchanged position must not repaint edge transforms');
  f.cards[1].layout.left = 500;
  f.resizes[0].callback();
  f.flushFrames();
  assert.equal(f.layoutReads, measured + 8, 'resize invalidates the cached row');
  f.next.emit('click');
  assert.equal(f.viewport.lastScroll.left, 350, 'navigation uses the resized geometry');
  motion.destroy();
});

test('a hidden page cancels carousel work and refreshes on return', () => {
  const f = fixture();
  const motion = createAboutMotion(f.root, f.host);
  f.next.emit('click');
  assert.ok(f.frames.size > 0 && f.timers.size > 0);
  f.doc.hidden = true;
  f.doc.emit('visibilitychange');
  assert.equal(f.frames.size, 0);
  assert.equal(f.timers.size, 0);
  f.viewport.emit('scroll');
  assert.equal(f.frames.size, 0);
  assert.equal(f.timers.size, 0);
  f.doc.hidden = false;
  f.doc.emit('visibilitychange');
  f.flushFrames();
  assert.equal(f.cards[1].hasAttribute('data-current'), true);
  motion.destroy();
  assert.ok([...f.doc.listeners.values()].every(listeners => listeners.size === 0));
});

test('manual carousel advances in order, announces the settled card and respects its ends', () => {
  const f = fixture();
  const motion = createAboutMotion(f.root, f.host);
  assert.equal(f.previous.disabled, true);
  f.next.emit('click');
  assert.deepEqual(f.viewport.lastScroll, { left: 330, behavior: 'smooth' });
  f.flushFrames(); f.flushTimers();
  assert.equal(f.live.textContent, '2 из 4. Практика');
  assert.equal(f.cards[1].hasAttribute('data-current'), true);
  assert.equal(f.previous.disabled, false);
  const end = f.viewport.emit('keydown', { key: 'End' });
  assert.equal(end.defaultPrevented, true);
  f.flushFrames(); f.flushTimers();
  assert.equal(f.viewport.scrollLeft, 990);
  assert.equal(f.next.disabled, true);
  assert.equal(f.live.textContent, '4 из 4. Прогресс');
  assert.equal(f.cards.every(card => !card.hasAttribute('aria-hidden')), true);
  motion.destroy();
});

test('reduced motion keeps navigation instant and removes edge and entrance movement', () => {
  const f = fixture(true);
  const motion = createAboutMotion(f.root, f.host);
  f.next.emit('click');
  assert.equal(f.viewport.lastScroll.behavior, 'auto');
  assert.ok(f.cards.every(card => card.styles.get('--carousel-lift') === '0.00px'));
  f.intersections[0].callback([{ target: f.reveal, isIntersecting: true }]);
  assert.equal(f.animations.length, 0);
  f.scrollButton.emit('click');
  assert.deepEqual(f.introduction.lastIntoView, { behavior: 'auto', block: 'start' });
  assert.deepEqual(f.heading.lastFocus, { preventScroll: true });
  motion.destroy();
});

test('keyboard navigation does not capture vertical scrolling or keys from card controls', () => {
  const f = fixture();
  const motion = createAboutMotion(f.root, f.host);
  assert.equal(f.viewport.emit('keydown', { key: 'ArrowDown' }).defaultPrevented, undefined);
  assert.equal(f.viewport.emit('keydown', { key: 'ArrowRight', target: new Element() }).defaultPrevented, undefined);
  assert.equal(f.viewport.lastScroll, undefined);
  f.viewport.emit('keydown', { key: 'ArrowRight' });
  assert.equal(f.viewport.lastScroll.left, 330);
  assert.equal(f.viewport.listeners.has('wheel'), false);
  motion.destroy();
});

test('a mouse released outside the carousel cannot leave a phantom drag on re-entry', () => {
  const f = fixture();
  const motion = createAboutMotion(f.root, f.host);
  const down = { pointerType: 'mouse', button: 0, buttons: 1, pointerId: 7, clientX: 3 };
  f.viewport.emit('pointerdown', down);
  f.viewport.emit('pointerleave', { pointerId: 7 });
  f.host.emit('pointerup', { pointerId: 7, buttons: 0 });
  f.viewport.emit('pointermove', { pointerId: 7, clientX: 100, buttons: 0 });
  assert.equal(f.viewport.scrollLeft, 0);
  assert.equal(f.viewport.hasAttribute('data-dragging'), false);

  // Even if leaving or release events were missed, buttons=0 ends the gesture.
  f.viewport.emit('pointerdown', down);
  f.viewport.emit('pointermove', { pointerId: 7, clientX: 100, buttons: 0 });
  assert.equal(f.viewport.scrollLeft, 0);
  assert.equal(f.viewport.hasAttribute('data-dragging'), false);
  motion.destroy();
  assert.ok([...f.host.listeners.values()].every(listeners => listeners.size === 0));
});

test('route destruction cancels pending work, observers, listeners and entrance animations', () => {
  const f = fixture();
  const motion = createAboutMotion(f.root, f.host);
  f.intersections[0].callback([{ target: f.reveal, isIntersecting: true }]);
  assert.equal(f.animations.length, 1);
  f.next.emit('click');
  assert.ok(f.frames.size > 0 && f.timers.size > 0);
  // Timers may fire before a paused background tab receives its next frame.
  f.flushTimers();
  assert.ok(f.frames.size > 0);
  motion.destroy();
  assert.equal(f.frames.size, 0);
  assert.equal(f.timers.size, 0);
  assert.ok(f.intersections.every(observer => observer.disconnected));
  assert.ok(f.resizes.every(observer => observer.disconnected));
  assert.ok(f.animations.every(animation => animation.cancelled));
  for (const element of [f.viewport, f.next, f.previous, f.scrollButton, f.preference]) {
    assert.ok([...element.listeners.values()].every(listeners => listeners.size === 0));
  }
  assert.equal(f.carousel.dataset.carouselReady, undefined);
  assert.ok(f.cards.every(card => card.styles.size === 0));
  motion.destroy();
});

test('motion preference changes cancel running reveals and the controller tolerates unavailable DOM', () => {
  const f = fixture();
  const motion = createAboutMotion(f.root, f.host);
  f.intersections[0].callback([{ target: f.reveal, isIntersecting: true }]);
  f.preference.matches = true;
  f.preference.emit('change');
  f.flushFrames();
  assert.equal(f.animations[0].cancelled, true);
  assert.ok(f.cards.every(card => card.styles.get('--carousel-lift') === '0.00px'));
  motion.destroy();
  assert.doesNotThrow(() => createAboutMotion(null).destroy());
  assert.doesNotThrow(() => createAboutMotion({}, f.host).destroy());
});
