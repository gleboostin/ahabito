/* React Bits AnimatedContent + CountUp, adapted for Ahabito's DOM renderer.
   Copyright (c) 2026 David Haz. MIT + Commons Clause.
   Sources and adaptation details: ./vendor/react-bits/MOTION-SOURCE.txt
   No React, GSAP or Motion runtime is needed for this deliberately small subset. */
const EASE_OUT = 'cubic-bezier(.22,1,.36,1)';
const clamp01 = value => Math.min(1, Math.max(0, value));
// CountUp's normalized exponential easing reaches the exact final number.
const countEase = value => value >= 1 ? 1 : (1 - Math.pow(2, -10 * value)) / (1 - Math.pow(2, -10));

export function createSurfaceMotion(doc = document, host = window) {
  const preference = host.matchMedia?.('(prefers-reduced-motion: reduce)');
  const animations = new Set(), counters = new Set();
  const activeCounters = new WeakMap();
  let destroyed = false;
  const allowed = () => !destroyed && !preference?.matches && !doc.hidden;
  function stop() {
    for (const animation of animations) animation.cancel();
    animations.clear();
    for (const counter of [...counters]) counter.finish();
  }
  function play(element, frames, options = {}) {
    if (!allowed() || !element?.animate) return;
    const animation = element.animate(frames, {fill:'backwards', ...options});
    animations.add(animation);
    animation.finished?.then(() => animations.delete(animation), () => animations.delete(animation));
    return animation;
  }
  function reveal(elements, {distance = 14, duration = 360, stagger = 45, initialOpacity = 0.3} = {}) {
    // AnimatedContent's mount trigger, vertical from/to and child stagger.
    // No blur, scale, 3D tilt or disappearance: text remains readable.
    Array.from(elements || []).filter(Boolean).slice(0,8).forEach((element, index) => play(element, [
      {opacity:initialOpacity, transform:`translateY(${distance}px)`},
      {opacity:1, transform:'translateY(0)'},
    ], {duration, delay:Math.min(index * stagger, 180), easing:EASE_OUT}));
  }
  function countUp(elements, {duration = 520} = {}) {
    if (!allowed() || !host.requestAnimationFrame || !host.cancelAnimationFrame) return;
    for (const element of Array.from(elements || []).slice(0,8)) {
      if (!element || activeCounters.has(element)) continue;
      const to = Number(element.getAttribute?.('data-count-up'));
      if (!Number.isSafeInteger(to) || to <= 0) continue;
      const finalText = element.textContent;
      // Only animate a plain statistic. A label, percentage or mathematical
      // expression must remain intact rather than losing its units mid-frame.
      if (typeof finalText !== 'string' || finalText.replace(/[\s,]/g,'') !== String(to)) continue;
      const separator = finalText.match(/^\d{1,3}([\s,])\d{3}(?:\1\d{3})*$/)?.[1];
      const format = value => separator ? String(value).replace(/\B(?=(\d{3})+(?!\d))/g,separator) : String(value);
      const originalLabel = element.getAttribute?.('aria-label');
      let frame = null, start = null, active = true;
      // Expose the actual value while the visual digits move; do not announce
      // each intermediate value. Always restore server-derived text on exit.
      element.setAttribute?.('aria-label', originalLabel || finalText);
      const counter = {finish() {
        if (!active) return;
        active = false;
        if (frame !== null) host.cancelAnimationFrame(frame);
        element.textContent = finalText;
        if (originalLabel === null || originalLabel === undefined) element.removeAttribute?.('aria-label');
        else element.setAttribute?.('aria-label', originalLabel);
        counters.delete(counter);
        activeCounters.delete(element);
      }};
      function tick(time) {
        if (!active) return;
        if (!allowed() || element.isConnected === false) {counter.finish(); return;}
        start ??= time;
        const progress = clamp01((time - start) / Math.max(1,duration));
        element.textContent = format(Math.round(to * countEase(progress)));
        if (progress === 1) counter.finish();
        else frame = host.requestAnimationFrame(tick);
      }
      counters.add(counter);
      activeCounters.set(element,counter);
      // Set the starting visual value before the first paint; otherwise the
      // real value flashes once and then jumps backwards on the next frame.
      element.textContent = '0';
      frame = host.requestAnimationFrame(tick);
    }
  }
  const changedPreference = () => {if (preference?.matches) stop();};
  const changedVisibility = () => {if (doc.hidden) stop();};
  preference?.addEventListener?.('change',changedPreference);
  doc.addEventListener?.('visibilitychange',changedVisibility);
  return {play,reveal,countUp,stop,destroy() {
    if (destroyed) return;
    destroyed = true;stop();
    preference?.removeEventListener?.('change',changedPreference);
    doc.removeEventListener?.('visibilitychange',changedVisibility);
  }};
}

/** Animate state changes, not whole chat rerenders. IDs come from the local
 * conversation sequence; no selector is built from generated model text. */
export function createTutorMotion(root) {
  const doc = root?.ownerDocument || globalThis.document;
  const host = doc?.defaultView || globalThis.window || {};
  const motion = createSurfaceMotion(doc || {},host);
  let previous = null, destroyed = false;
  function afterRender({collapsed = false, messageIds = [], pending = false} = {}) {
    if (destroyed) return;
    const ids = new Set(messageIds.map(String));
    if (previous) {
      // The tutor replaces its DOM on each state update. Cancel animations
      // targeting the removed nodes before revealing anything in the new DOM.
      motion.stop();
      if (collapsed !== previous.collapsed) {
        const panel = root.querySelector?.('[data-tutor-transition]') || root.querySelector?.(collapsed ? '.tutor-progress' : '.tutor-chat');
        motion.reveal([panel],{distance:8,duration:260,stagger:0});
        if(collapsed)motion.countUp(root.querySelectorAll?.('[data-count-up]') || []);
      } else if (!collapsed) {
        const fresh = Array.from(root.querySelectorAll?.('[data-message-id]') || [])
          .filter(element=>ids.has(String(element.dataset?.messageId)) && !previous.ids.has(String(element.dataset?.messageId)));
        motion.reveal(fresh,{distance:8,duration:260,stagger:35});
        if (pending && !previous.pending) motion.reveal([root.querySelector?.('.tutor-pending')],{distance:4,duration:180,stagger:0});
        if (!ids.size && previous.ids.size) motion.reveal([root.querySelector?.('.tutor-welcome')],{distance:8,duration:260});
      }
    }
    // The first paint is handled by the route animation, so it is not doubled.
    previous = {collapsed,ids,pending};
  }
  return {afterRender,destroy() {destroyed=true;previous=null;motion.destroy();}};
}
