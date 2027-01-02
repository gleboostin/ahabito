// A classmate's public card: name, class, what they are good at and earned
// achievements. Opened from the chat header and the rating, in a modal dialog
// that closes by its cross, a click outside or Escape, and gives focus back.
import { strengthLabel } from './achievements.js';
import { openReportDialog } from './report-dialog.js';

const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const initials = value => Array.from(String(value || '?').trim()).slice(0, 2).join('').toUpperCase();
const SUBJECTS = { algebra: 'Алгебра', geometry: 'Геометрия' };
const closeIcon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>';

/** Markup of a loaded card. Reads only the public fields the server sends. */
export function studentCardMarkup(card, { self = false } = {}) {
  const name = card.displayName || card.username;
  const tags = (Array.isArray(card.strengths) ? card.strengths : []).map(strengthLabel).filter(Boolean);
  const proven = (Array.isArray(card.confirmedSubjects) ? card.confirmedSubjects : []).map(id => SUBJECTS[id]).filter(Boolean);
  const earned = Array.isArray(card.achievements) ? card.achievements : [];
  return `<header class="student-card__head">
      <span class="student-card__avatar" aria-hidden="true">${esc(initials(name))}</span>
      <span class="student-card__who"><strong id="student-card-title">${esc(name)}</strong><small>${name !== card.username ? `@${esc(card.username)} · ` : ''}${Number.isInteger(card.grade) ? `${card.grade} класс` : 'Класс не указан'}</small></span>
    </header>
    <section class="student-card__section" aria-labelledby="student-card-strengths">
      <h3 id="student-card-strengths">В чём хорош</h3>
      ${tags.length ? `<ul class="acc-tags">${tags.map(tag => `<li>${esc(tag)}</li>`).join('')}</ul>` : '<p class="student-card__empty">Пока не отметил сильные темы.</p>'}
      ${proven.length ? `<p class="student-card__proven"><span aria-hidden="true">✓</span> Подтверждено уроками: ${proven.map(esc).join(', ')}</p>` : ''}
    </section>
    <section class="student-card__section" aria-labelledby="student-card-achievements">
      <h3 id="student-card-achievements">Достижения${earned.length ? ` · ${earned.length}` : ''}</h3>
      ${earned.length ? `<ul class="student-card__badges">${earned.map(item => `<li data-achievement="${esc(item.id)}"><span aria-hidden="true">✓</span><span><strong>${esc(item.name)}</strong><small>${esc(item.detail)}</small></span></li>`).join('')}</ul>` : '<p class="student-card__empty">Достижений пока нет.</p>'}
    </section>
    ${!self ? `<div class="student-card__actions">${card.canMessage ? '<button type="button" class="button button-primary student-card__message" data-student-card-message>Написать сообщение</button>' : ''}<button type="button" class="button student-card__report" data-student-card-report>Пожаловаться</button></div>` : ''}`;
}

/**
 * Opens the card for `id`. `onMessage(id)` runs for «Написать сообщение».
 * Returns a close function; the dialog removes itself when closed.
 */
export function openStudentCard({ api, id, self = false, onMessage = () => {}, onReported = () => {}, opener = null, doc = globalThis.document }) {
  if (!doc?.createElement || typeof api !== 'function' || typeof id !== 'string' || !id) return () => {};
  doc.querySelector('dialog.student-card')?.close();
  const returnTo = opener || doc.activeElement;
  const dialog = doc.createElement('dialog');
  dialog.className = 'student-card';
  dialog.setAttribute('aria-labelledby', 'student-card-title');
  dialog.innerHTML = `<div class="student-card__panel"><button type="button" class="student-card__close" data-student-card-close aria-label="Закрыть карточку">${closeIcon}</button><div class="student-card__body" aria-live="polite"><p class="social-loading" role="status" id="student-card-title">Загружаем профиль…</p></div></div>`;
  const controller = new AbortController();
  const close = () => { if (dialog.open) dialog.close(); };
  dialog.addEventListener('close', () => {
    controller.abort(); dialog.remove();
    if (returnTo?.isConnected) returnTo.focus?.({ preventScroll: true });
  });
  dialog.addEventListener('click', event => {
    // The dialog itself is only hit outside the panel, on the backdrop.
    if (event.target === dialog || event.target.closest?.('[data-student-card-close]')) { close(); return; }
    if (event.target.closest?.('[data-student-card-message]')) { close(); onMessage(id); return; }
    if (event.target.closest?.('[data-student-card-report]')) {
      const name = dialog.querySelector('#student-card-title')?.textContent || '';
      close();
      openReportDialog({ api, targetId: id, name, source: 'profile', opener: returnTo, doc, onDone: onReported });
    }
  });
  doc.body.append(dialog);
  dialog.showModal?.();
  dialog.querySelector('[data-student-card-close]')?.focus?.();
  Promise.resolve(api(`/api/students/${encodeURIComponent(id)}/public`, { signal: controller.signal })).then(card => {
    if (!dialog.isConnected) return;
    dialog.querySelector('.student-card__body').innerHTML = studentCardMarkup(card, { self });
  }).catch(error => {
    if (!dialog.isConnected || error?.name === 'AbortError') return;
    dialog.querySelector('.student-card__body').innerHTML = `<p class="chat-message-state is-error" role="alert" id="student-card-title">${error?.status === 404 ? 'Профиль недоступен.' : error?.status === 401 ? 'Войди в аккаунт, чтобы открыть профиль.' : 'Не удалось загрузить профиль. Попробуй ещё раз.'}</p>`;
  });
  return close;
}
