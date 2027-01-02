// «Пожаловаться»: a modal dialog opened from the chat or a classmate's card. It
// sends the report to the server (which saves the conversation for the
// moderator) and can block the account in the same step.
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const closeIcon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>';

export const REPORT_REASONS = [
  ['scam', 'Мошенничество или просьба о деньгах'],
  ['personal_data', 'Просит телефон, пароль, код или фото'],
  ['harassment', 'Оскорбления, угрозы или травля'],
  ['inappropriate', 'Неприемлемые сообщения или картинки'],
  ['spam', 'Спам или реклама'],
  ['other', 'Другое'],
];

export function reportFormMarkup({ name = '' } = {}) {
  return `<form class="report-dialog__form" data-report-form>
    <h2 id="report-dialog-title">Пожаловаться${name ? ` на ${esc(name)}` : ''}</h2>
    <p class="report-dialog__lead">Жалобу увидит только администратор. Вместе с ней сохранится ваша переписка, чтобы он понял, что произошло.</p>
    <fieldset class="report-dialog__reasons"><legend>Что случилось?</legend>
      ${REPORT_REASONS.map(([value, label], index) => `<label><input type="radio" name="reason" value="${value}"${index === 0 ? ' required' : ''}><span>${esc(label)}</span></label>`).join('')}
    </fieldset>
    <label class="report-dialog__details"><span>Подробности (необязательно)</span><textarea name="details" maxlength="1000" rows="3"></textarea></label>
    <label class="report-dialog__block"><input type="checkbox" name="block" checked><span>Заблокировать: этот пользователь не сможет писать мне и открывать мою карточку</span></label>
    <p class="report-dialog__status" role="status" aria-live="polite"></p>
    <div class="report-dialog__actions"><button type="button" class="button" data-report-cancel>Отмена</button><button type="submit" class="button button-primary">Отправить жалобу</button></div>
  </form>`;
}

/** Opens the dialog. `onDone({blocked})` runs after a report is accepted. */
export function openReportDialog({ api, targetId, name = '', messageId = null, source = messageId ? 'chat' : 'profile', opener = null, doc = globalThis.document, onDone = () => {} }) {
  if (!doc?.createElement || typeof api !== 'function' || typeof targetId !== 'string' || !targetId) return () => {};
  doc.querySelector('dialog.report-dialog')?.close();
  const returnTo = opener || doc.activeElement;
  const dialog = doc.createElement('dialog');
  dialog.className = 'student-card report-dialog';
  dialog.setAttribute('aria-labelledby', 'report-dialog-title');
  dialog.innerHTML = `<div class="student-card__panel"><button type="button" class="student-card__close" data-report-cancel aria-label="Закрыть">${closeIcon}</button>${reportFormMarkup({ name })}</div>`;
  const close = () => { if (dialog.open) dialog.close(); };
  dialog.addEventListener('close', () => { dialog.remove(); if (returnTo?.isConnected) returnTo.focus?.({ preventScroll: true }); });
  dialog.addEventListener('click', event => { if (event.target === dialog || event.target.closest?.('[data-report-cancel]')) close(); });
  dialog.addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.target, data = new FormData(form), status = form.querySelector('.report-dialog__status'), button = form.querySelector('[type="submit"]');
    const reason = data.get('reason');
    if (!reason) { status.textContent = 'Выбери причину жалобы.'; return; }
    button.disabled = true; status.textContent = 'Отправляем…';
    try {
      const result = await api('/api/reports', { method: 'POST', body: { targetId, reason, details: String(data.get('details') || '').trim(), source,
        ...(messageId ? { messageId: Number(messageId) } : {}), block: data.get('block') === 'on' } });
      form.innerHTML = `<h2 id="report-dialog-title">Жалоба отправлена</h2><p class="report-dialog__lead">Спасибо. Администратор проверит переписку.${result?.blocked ? ' Пользователь заблокирован.' : ''} Если тебе угрожают или просят что-то сделать, расскажи об этом родителям или учителю.</p><div class="report-dialog__actions"><button type="button" class="button button-primary" data-report-cancel>Закрыть</button></div>`;
      form.querySelector('[data-report-cancel]')?.focus?.();
      onDone({ blocked: !!result?.blocked });
    } catch (error) {
      button.disabled = false;
      status.textContent = error?.status === 429 ? 'Слишком много жалоб подряд. Попробуй позже.' : error?.message && error?.status < 500 ? error.message : 'Не удалось отправить жалобу. Попробуй ещё раз.';
    }
  });
  doc.body.append(dialog);
  dialog.showModal?.();
  dialog.querySelector('input[name="reason"]')?.focus?.();
  return close;
}
