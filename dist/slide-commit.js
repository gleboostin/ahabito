// Vanilla adaptation of the user-supplied React Bits SlideCommit interaction.
// Uses pointer capture and CSS transforms without adding React to the app.
export function slideCommitView() {
  return `<div class="slide-commit" data-slide-commit data-phase="idle"><div class="slide-commit__track"><span class="slide-commit__label" aria-hidden="true">Приступить к урокам</span><span class="slide-commit__fill" aria-hidden="true"></span><button class="slide-commit__handle" type="button" aria-label="Приступить к урокам" aria-describedby="slide-commit-hint"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12h16m-6-6 6 6-6 6"/></svg></button><span class="slide-commit__done" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12 4 4L19 6"/></svg>Готово</span></div><span class="slide-commit__status sr-only" role="status" aria-live="polite"></span></div><p class="slide-commit__hint" id="slide-commit-hint">Проведи стрелку вправо</p><button type="button" class="text-link slide-commit__fallback" data-action="ready-enter">Или нажми, чтобы начать</button>`;
}

export function createSlideCommit(host, { onConfirm = () => {}, onDone = () => {}, window: win = globalThis.window } = {}) {
  if (!host?.hasAttribute?.('data-slide-commit')) return null;
  const track = host.querySelector('.slide-commit__track');
  const handle = host.querySelector('.slide-commit__handle');
  const status = host.querySelector('.slide-commit__status');
  if (!track || !handle) return null;
  const reduce = !!win.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  let phase = 'idle', drag = null, destroyed = false, run = 0, x = 0;
  const timers = new Set();
  const listeners = [];
  const listen = (target, name, listener) => { target.addEventListener(name, listener); listeners.push(() => target.removeEventListener(name, listener)); };
  const later = (callback, ms) => {
    const id = win.setTimeout(() => { timers.delete(id); if (!destroyed) callback(); }, ms);
    timers.add(id);
  };
  const travel = () => Math.max(0, track.getBoundingClientRect().width - handle.getBoundingClientRect().width - 8);
  const setX = value => {
    x = Math.max(0, Math.min(travel(), value));
    host.style.setProperty('--sc-x', `${x}px`);
    host.style.setProperty('--sc-label-opacity', String(Math.max(0, 1 - x / Math.max(1, travel() * .6))));
  };
  const setPhase = value => {
    phase = value;
    host.dataset.phase = value;
    handle.disabled = value === 'pending' || value === 'done';
    handle.setAttribute('aria-busy', String(value === 'pending'));
  };
  const release = () => {
    if (!drag) return;
    const id = drag.id;
    drag = null;
    host.removeAttribute('data-held');
    try { track.releasePointerCapture?.(id); } catch { /* capture may already be lost */ }
  };
  const reset = () => { release(); setX(0); };
  const confirm = () => {
    if (destroyed || phase === 'pending' || phase === 'done') return;
    release();
    const current = ++run;
    setX(travel());
    setPhase('pending');
    if (status) status.textContent = 'Открываем уроки';
    const success = () => {
      if (destroyed || current !== run) return;
      setPhase('done');
      later(() => { if (current === run) onDone(); }, reduce ? 0 : 320);
    };
    const fail = () => {
      if (destroyed || current !== run) return;
      setPhase('error');
      reset();
      if (status) status.textContent = 'Не удалось открыть уроки. Попробуй ещё раз.';
    };
    try {
      const result = onConfirm();
      if (result && typeof result.then === 'function') result.then(success, fail);
      else success();
    } catch { fail(); }
  };
  listen(track, 'pointerdown', event => {
    if (destroyed || drag || phase === 'pending' || phase === 'done' || event.button !== 0 || event.isPrimary === false) return;
    // A tap elsewhere on the track is never a confirmation.
    if (!handle.contains(event.target)) return;
    if (!travel()) return;
    if (phase === 'error') setPhase('idle');
    drag = { id:event.pointerId, start:event.clientX - x, moved:false };
    host.setAttribute('data-held', '');
    try { track.setPointerCapture?.(event.pointerId); } catch { /* window listeners cover older webviews */ }
  });
  listen(win, 'pointermove', event => {
    if (!drag || drag.id !== event.pointerId) return;
    const next = event.clientX - drag.start;
    if (Math.abs(next - x) > 2) drag.moved = true;
    setX(next);
  });
  listen(win, 'pointerup', event => {
    if (!drag || drag.id !== event.pointerId) return;
    const shouldCommit = drag.moved && travel() > 0 && x >= travel() - 3;
    release();
    if (shouldCommit) confirm();
    else reset();
  });
  const cancel = event => { if (drag && (!event || drag.id === event.pointerId)) reset(); };
  listen(win, 'pointercancel', cancel);
  listen(track, 'lostpointercapture', cancel);
  listen(win, 'blur', () => { if (phase === 'idle' || phase === 'error') reset(); });
  listen(win, 'resize', () => { if (phase === 'idle' || phase === 'error') reset(); });
  listen(handle, 'keydown', event => {
    if (destroyed || phase === 'pending' || phase === 'done') return;
    if (event.key === 'Escape' || event.key === 'Home') { event.preventDefault(); reset(); return; }
    if (['Enter', ' ', 'End', 'ArrowRight'].includes(event.key)) {
      event.preventDefault();
      if (event.repeat) return;
      if (event.key === 'ArrowRight') { setX(x + travel() / 5); if (x < travel() - 1) return; }
      confirm();
    } else if (event.key === 'ArrowLeft') { event.preventDefault(); setX(x - travel() / 5); }
  });
  listen(handle, 'click', event => {
    // Keyboard and assistive-technology activation emits detail=0. Pointer taps
    // use the separate conventional fallback, keeping accidental handle taps safe.
    if (event.detail === 0) confirm();
  });
  return {
    confirm,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      run++;
      release();
      timers.forEach(id => win.clearTimeout(id));
      timers.clear();
      listeners.forEach(remove => remove());
    },
  };
}
