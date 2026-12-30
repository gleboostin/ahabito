// Page for an exam direction whose programme is not published yet. It only
// announces the direction; topics and lessons arrive later through
// directions.js (see docs/directions.md).
import { DIRECTIONS, STATUS_LABELS, directionById } from './directions.js';

const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const arrow = '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14m-6-6 6 6-6 6"/></svg>';
const chevron = '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>';

export function examView(id) {
  const direction = directionById(id);
  if (!direction) return '';
  const available = DIRECTIONS.filter(item => item.status === 'active');
  const hasSections = Array.isArray(direction.sections) && direction.sections.length > 0;
  return `<nav class="breadcrumbs" aria-label="Путь к странице"><a href="#today">Главная</a>${chevron}<span>Подготовка к экзаменам</span></nav>
  <section class="exam-space exam-space--${esc(direction.tone)}" aria-labelledby="exam-title" data-direction="${esc(direction.id)}">
    <header class="exam-space__head">
      <span class="exam-badge exam-badge--${esc(direction.status)}">${esc(STATUS_LABELS[direction.status] ?? '')}</span>
      <h1 id="exam-title">${esc(direction.title)}</h1>
      <p class="exam-space__full">${esc(direction.fullTitle ?? '')}</p>
    </header>
    ${hasSections ? '' : `<div class="exam-space__note">
      <h2>Программа в разработке</h2>
      <p>Темы, теория и задания для направления «${esc(direction.title)}» появятся здесь позже. Пока можно заниматься тем, что уже открыто.</p>
    </div>`}
    <div class="exam-space__available">
      <h2>Уже доступно</h2>
      <ul>${available.map(item => `<li><a href="${esc(item.href)}"><span><strong>${esc(item.title)}</strong>${item.summary ? `<small>${esc(item.summary)}</small>` : item.group === 'school' ? '<small>Школьная программа 7–11 классов</small>' : ''}</span>${arrow}</a></li>`).join('')}</ul>
    </div>
  </section>`;
}
