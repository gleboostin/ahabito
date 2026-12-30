import {createSurfaceMotion} from './reactbits-motion.js';

// Motion follows real state transitions; selecting an answer does not replay a page entrance.
export function createInterfaceMotion(doc = document, host = window) {
  const motion = createSurfaceMotion(doc,host);
  let lastKey = null;
  function capture() {
    return Array.from(doc.querySelectorAll('[role="progressbar"]')).map(bar => ({
      label:bar.getAttribute('aria-label'),
      max:Number(bar.getAttribute('aria-valuemax')),
      value:Number(bar.getAttribute('aria-valuenow')),
    }));
  }
  function enter(key, { previous = [], animate = true, target = '#main-content' } = {}) {
    const changed = key !== lastKey;
    lastKey = key;
    motion.stop();
    if (!animate) return;
    if (changed) {
      const main = doc.querySelector(target);
      const marked = Array.from(main?.querySelectorAll?.('[data-motion-item]') || []);
      // Do not animate a marked child a second time through a marked ancestor.
      const sections = marked.filter(element=>!marked.some(parent=>parent!==element && parent.contains?.(element)));
      motion.reveal(sections.length ? sections : [main]);
      motion.countUp(main?.querySelectorAll?.('[data-count-up]') || []);
    }
    for (const bar of doc.querySelectorAll('[role="progressbar"]')) {
      const before = previous.find(item => item.label === bar.getAttribute('aria-label'));
      const max = Number(bar.getAttribute('aria-valuemax'));
      const value = Number(bar.getAttribute('aria-valuenow'));
      if (!before || before.max !== max || max <= 0 || before.value === value) continue;
      const from = Math.max(0, Math.min(max, before.value));
      const to = Math.max(0, Math.min(max, value));
      if (!Number.isFinite(from) || !Number.isFinite(to) || to === 0) continue;
      // The new DOM already has the correct final width. Animate its visual
      // scale so each frame can be composited without laying out the lesson.
      motion.play(bar.querySelector('span'), [
        {transform:`scaleX(${from / to})`,transformOrigin:'left center'},
        {transform:'scaleX(1)',transformOrigin:'left center'},
      ], {duration:380,easing:'cubic-bezier(.22,1,.36,1)'});
    }
  }
  return {capture,enter,destroy:motion.destroy};
}
