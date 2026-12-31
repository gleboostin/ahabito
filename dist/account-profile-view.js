import { achievements as allAchievements, readStrengths, readAbout, strengthLabel, strongSubjects } from './achievements.js';

const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const nonnegative = value => Number.isSafeInteger(value) && value >= 0 ? value : 0;
const svg = body => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
const arrow = svg('<path d="m9 5 7 7-7 7"/>');
const icons = {
  edit: svg('<path d="M4 20h4L19 9l-4-4L4 16v4Z"/><path d="m13.5 6.5 4 4"/>'),
  flame: svg('<path d="M12 21c3.6 0 6-2.5 6-5.9 0-3.3-2.2-5.4-3.7-7.6-.4 1.8-1.4 2.9-2.6 3.4.2-2.6-.8-5.3-3.2-7.4.1 3.2-2.5 5.5-2.5 9.4C6 18.5 8.4 21 12 21Z"/>'),
  review: svg('<path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3"/><path d="M4 4.5v4h4"/><path d="M12 8.5V12l2.5 1.75"/>'),
  medal: svg('<circle cx="12" cy="14" r="5"/><path d="m9 9.5-2-6.5h4l1 3 1-3h4l-2 6.5"/>'),
};
const plural = (n, one, few, many) => n % 100 >= 11 && n % 100 <= 14 ? many : n % 10 === 1 ? one : n % 10 >= 2 && n % 10 <= 4 ? few : many;
const pad = n => String(n).padStart(2, '0');
const dayKey = date => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
const lessonsWord = n => plural(n, 'урок', 'урока', 'уроков');

/** Lessons finished or reviewed per calendar day, from saved progress only. */
function dailyCounts(state = {}) {
  const counts = new Map();
  for (const item of Object.values(state.progress || {})) {
    const days = new Set();
    if (Number.isFinite(item?.completedAt) && item.completedAt > 0) days.add(dayKey(new Date(item.completedAt)));
    if (typeof item?.lastAwardDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(item.lastAwardDate)) days.add(item.lastAwardDate);
    for (const day of days) counts.set(day, (counts.get(day) || 0) + 1);
  }
  return counts;
}

/** Bar chart of study activity: this week by day, or the last four weeks. */
export function accountPeriodView(state = {}, period = 7, now = new Date()) {
  const month = Number(period) === 30;
  const counts = dailyCounts(state), active = new Set(Array.isArray(state.activity) ? state.activity : []);
  const valueOf = date => { const key = dayKey(date); return { lessons: counts.get(key) || 0, active: active.has(key) || counts.has(key) }; };
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let bars;
  if (!month) {
    const monday = new Date(today); monday.setDate(today.getDate() - ((today.getDay() + 6) % 7));
    bars = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'].map((label, index) => {
      const date = new Date(monday); date.setDate(monday.getDate() + index);
      const value = valueOf(date);
      return { label, ...value, current: dayKey(date) === dayKey(today), future: date > today,
        title: new Intl.DateTimeFormat('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' }).format(date) };
    });
  } else {
    const fmt = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short' });
    bars = [3, 2, 1, 0].map(weeksAgo => {
      const end = new Date(today); end.setDate(today.getDate() - weeksAgo * 7);
      let lessons = 0, days = 0;
      for (let offset = 6; offset >= 0; offset--) {
        const date = new Date(end); date.setDate(end.getDate() - offset);
        const value = valueOf(date); lessons += value.lessons; days += value.active ? 1 : 0;
      }
      const start = new Date(end); start.setDate(end.getDate() - 6);
      return { label: weeksAgo ? fmt.format(start).replace('.', '') : 'Сейчас', lessons, active: days > 0, days, current: weeksAgo === 0, future: false,
        title: `${fmt.format(start)} – ${fmt.format(end)}` };
    });
  }
  const max = Math.max(1, ...bars.map(bar => bar.lessons));
  const peak = bars.reduce((best, bar, index) => bar.lessons > (bars[best]?.lessons ?? -1) ? index : best, -1);
  const marked = bars[peak]?.lessons > 0 ? peak : -1;
  const activeDays = month ? bars.reduce((sum, bar) => sum + bar.days, 0) : bars.filter(bar => bar.active).length;
  const total = bars.reduce((sum, bar) => sum + bar.lessons, 0);
  return `<section class="acc-chart" aria-labelledby="account-period-title">
    <div class="acc-chart__head"><div><h2 id="account-period-title">Активность</h2><p>${total} ${lessonsWord(total)} · ${activeDays} ${plural(activeDays, 'день', 'дня', 'дней')} с занятиями</p></div>
      <div class="acc-chart__switch" role="group" aria-label="Период">${[[7, 'Неделя'], [30, 'Месяц']].map(([value, label]) => `<button type="button" data-account-period="${value}" aria-pressed="${(month ? 30 : 7) === value}">${label}</button>`).join('')}</div></div>
    <ol class="acc-chart__bars" aria-label="${month ? 'Занятия по неделям' : 'Занятия по дням недели'}">${bars.map((bar, index) => {
      const height = bar.lessons ? Math.max(18, Math.round(bar.lessons / max * 100)) : bar.active ? 12 : 0;
      const tip = index === marked ? `<span class="acc-chart__tip">${bar.lessons} ${lessonsWord(bar.lessons)}</span>` : '';
      return `<li class="${bar.current ? 'is-current' : ''}${bar.future ? ' is-future' : ''}${index === marked ? ' is-marked' : ''}" aria-label="${esc(bar.title)}: ${bar.lessons} ${lessonsWord(bar.lessons)}${bar.active && !bar.lessons ? ', были занятия' : ''}">
        <span class="acc-chart__track"><i style="height:${height}%">${tip}</i></span><small>${esc(bar.label)}</small></li>`;
    }).join('')}</ol>
  </section>`;
}

const syncLabels = {
  idle: 'Аккаунт подключён', syncing: 'Сохраняем прогресс…', synced: 'Прогресс сохранён в аккаунте',
  offline: 'Нет связи — изменения на устройстве', error: 'Не удалось сохранить изменения',
  pending: 'Отправляем изменения…', loading: 'Загружаем прогресс…', conflict: 'Нужно выбрать версию прогресса',
};

/** Header identity (avatar, name, status). Re-rendered when the session changes. */
export function accountHeroIdentity({ user = null, profile = null, grade = null, sync = 'idle' } = {}) {
  // The nickname is canonical; its display form keeps the casing typed at sign-up.
  const nick = String(user?.username || '').trim(), shown = String(user?.displayName || '').trim();
  const name = (nick && shown && shown.toLowerCase().normalize('NFKC') === nick ? shown : nick || shown) || String(profile?.name || '').trim() || 'Ученик';
  const status = user ? (Object.hasOwn(syncLabels, sync) ? sync : 'idle') : '';
  const retry = ['error', 'offline'].includes(status);
  const sub = [[7, 8, 9, 10, 11].includes(grade) ? `${grade} класс` : '', user ? '' : 'без аккаунта'].filter(Boolean).join(' · ');
  return `<span class="acc-avatar" aria-hidden="true">${esc(Array.from(name)[0].toLocaleUpperCase('ru'))}</span>
    <div class="acc-who"><h2 id="account-identity-title">${esc(name)}</h2><p>${esc(sub)}${status ? `<span class="acc-sync acc-sync--${status}" role="status" aria-live="polite"><i aria-hidden="true"></i>${syncLabels[status]}${retry ? ' <button type="button" data-action="auth-sync-retry">Повторить</button>' : ''}</span>` : ''}</p></div>`;
}

const row = ({ tag = 'a', attrs = '', title, hint = '', tone = '', end = arrow }) =>
  `<${tag} class="acc-row ${tone}" ${attrs}><span class="acc-row__copy"><strong>${title}</strong>${hint ? `<small>${hint}</small>` : ''}</span><span class="acc-row__end" aria-hidden="true">${end}</span></${tag}>`;

/** Rows that depend on the session: sign in, admin panel, sign out. */
export function accountSessionRows({ user = null } = {}) {
  if (!user) return row({ attrs: 'href="#auth"', title: 'Войти или создать аккаунт', hint: 'Чтобы прогресс был на всех устройствах', tone: 'is-accent' });
  return (user.role === 'admin' ? row({ attrs: 'href="#admin"', title: 'Панель администратора' }) : '')
    + row({ tag: 'button', attrs: 'type="button" data-action="auth-logout"', title: 'Выйти из аккаунта', tone: 'is-danger', end: '' });
}

function currentStudy(state, lessons) {
  const pending = lessons.filter(lesson => state.drafts?.[lesson.id] && !state.drafts[lesson.id].resultSaved)
    .sort((a, b) => (Number(state.drafts[b.id].updatedAt) || 0) - (Number(state.drafts[a.id].updatedAt) || 0))[0];
  if (!pending) return '';
  return `<section class="acc-continue" aria-label="Незавершённый урок"><div><span>${pending.subject === 'geometry' ? 'Геометрия' : 'Алгебра'} · ${esc(pending.grade)} класс</span><h3>${esc(pending.title)}</h3></div><button type="button" class="button button-primary" data-lesson="${esc(pending.id)}">Продолжить</button></section>`;
}

/** Achievements as cards: earned ones first, the rest with their real progress. */
export function achievementsView(state = {}, lessons = [], stats = {}) {
  const items = allAchievements(state, lessons, stats);
  const earned = items.filter(item => item.earned);
  const ordered = [...earned, ...items.filter(item => !item.earned)];
  return `<section class="acc-section" aria-labelledby="account-achievements-title" data-motion-item>
      <div class="acc-section__heading"><h2 id="account-achievements-title">Достижения</h2><span>${earned.length} из ${items.length}</span></div>
      <ul class="acc-badges">${ordered.map(item => `<li class="acc-badge ${item.earned ? 'is-earned' : 'is-locked'}" data-achievement="${esc(item.id)}"><span class="acc-badge__mark" aria-hidden="true">${item.earned ? '✓' : ''}</span><span class="acc-badge__copy"><strong>${esc(item.name)}</strong><small>${item.earned ? 'Получено' : item.target > 1 ? `${item.value} из ${item.target} · ${esc(item.detail)}` : esc(item.detail)}</small></span>${!item.earned && item.target > 1 ? `<span class="acc-badge__bar" aria-hidden="true"><i style="width:${Math.round(item.value / item.target * 100)}%"></i></span>` : ''}</li>`).join('')}</ul>
    </section>`;
}

/** «В чём я хорош»: the learner's own tags and note, plus strengths shown by progress. */
export function strengthsView(profile = null, state = {}, lessons = [], { editable = true } = {}) {
  const tags = readStrengths(profile?.strengths), about = readAbout(profile?.about);
  const proven = strongSubjects(state, lessons).map(subject => subject === 'algebra' ? 'Алгебра' : 'Геометрия');
  const empty = !tags.length && !about && !proven.length;
  return `<section class="acc-section acc-strengths" aria-labelledby="account-strengths-title" data-motion-item>
      <div class="acc-section__heading"><h2 id="account-strengths-title">В чём я хорош</h2>${editable && profile ? '<a href="#settings">Изменить</a>' : ''}</div>
      <div class="acc-strengths__card">
        ${about ? `<p class="acc-strengths__about">${esc(about)}</p>` : ''}
        ${tags.length ? `<ul class="acc-tags" aria-label="Сильные темы">${tags.map(id => `<li>${esc(strengthLabel(id))}</li>`).join('')}</ul>` : ''}
        ${proven.length ? `<p class="acc-strengths__proven"><span>Подтверждено уроками:</span> ${proven.map(esc).join(', ')}</p>` : ''}
        ${empty ? `<p class="acc-strengths__empty">Отметь темы, которые даются легко, и добавь пару слов о себе.</p>${editable && profile ? '<a class="button button-ghost" href="#settings">Заполнить</a>' : ''}` : ''}
      </div>
    </section>`;
}

function subjectRows(state, lessons, grade) {
  const done = lesson => Number.isFinite(state.progress?.[lesson.id]?.completedAt) && state.progress[lesson.id].completedAt > 0;
  return ['algebra', 'geometry'].map(subject => {
    const pool = lessons.filter(lesson => lesson.subject === subject && (!grade || lesson.grade === grade));
    const count = pool.filter(done).length, total = pool.length, pct = total ? Math.round(count / total * 100) : 0;
    const name = subject === 'algebra' ? 'Алгебра' : 'Геометрия';
    return `<a class="acc-subject acc-subject--${subject}" href="#subject/${subject}"><span class="acc-subject__mark" aria-hidden="true">${name[0]}</span><span class="acc-subject__copy"><strong>${name}</strong><small>${count} из ${total} тем${grade ? ` · ${grade} класс` : ''}</small><span class="acc-subject__bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" aria-label="${name}: ${pct}%"><i style="width:${pct}%"></i></span></span><b>${pct}%</b></a>`;
  }).join('');
}

/** Account page: header, activity chart, key numbers, streak, subjects and settings. */
export function renderAccountProfile(state, stats = {}, lessons = [], { signedIn = false, user = null, sync = 'idle', period = 7 } = {}) {
  const completed = lessons.filter(lesson => Number.isFinite(state.progress?.[lesson.id]?.completedAt) && state.progress[lesson.id].completedAt > 0).length;
  const rawGrade = Number(state.learner?.profile?.grade ?? state.grade);
  const grade = [7, 8, 9, 10, 11].includes(rawGrade) ? rawGrade : null;
  const course = grade ? lessons.filter(lesson => lesson.grade === grade) : lessons;
  const courseDone = course.filter(lesson => Number.isFinite(state.progress?.[lesson.id]?.completedAt) && state.progress[lesson.id].completedAt > 0).length;
  const profile = state.learner?.profile || null;
  const due = Array.isArray(stats.due) ? stats.due.length : 0;
  const streak = nonnegative(stats.streak), xp = nonnegative(state.xp);
  return `<div class="account-profile acc">
    <header class="acc-top" data-motion-item>
      <div id="account-identity-root" class="acc-top__who">${accountHeroIdentity({ user, profile, grade, sync })}</div>
      ${state.learner?.onboarded ? `<button type="button" class="acc-top__edit" data-action="edit-profile" aria-label="Изменить учебный профиль" title="Изменить профиль">${icons.edit}</button>` : ''}
    </header>
    <div class="acc-title" data-motion-item><h1>Мой аккаунт</h1></div>
    <div id="account-notices-root"></div>
    ${!state.learner?.onboarded ? '<a class="button button-primary acc-setup" href="#onboarding">Настроить учебный профиль</a>' : ''}
    <div id="account-period-root" data-motion-item>${accountPeriodView(state, period)}</div>
    <div class="acc-tiles" data-motion-item>
      <a class="acc-tile acc-tile--blue" href="#progress"><span>Уроков пройдено</span><strong data-count-up="${completed}">${completed}</strong><small>${grade ? `${courseDone} из ${course.length} тем ${grade} класса` : 'по всем классам'}</small></a>
      <a class="acc-tile acc-tile--orange" href="#rating"><span>Очков опыта</span><strong data-count-up="${xp}">${xp}</strong><small>20 за каждую тему</small></a>
    </div>
    <a class="acc-streak" href="#progress" data-motion-item><span class="acc-streak__icon" aria-hidden="true">${icons.flame}</span><span class="acc-streak__copy"><small>Серия занятий</small><strong>${streak ? `${streak} ${plural(streak, 'день', 'дня', 'дней')} подряд` : 'Начни серию сегодня'}</strong></span><span class="acc-row__end" aria-hidden="true">${arrow}</span></a>
    ${due ? `<a class="acc-streak acc-streak--review" href="#review"><span class="acc-streak__icon" aria-hidden="true">${icons.review}</span><span class="acc-streak__copy"><small>Повторение</small><strong>Тем к повторению: ${due}</strong></span><span class="acc-row__end" aria-hidden="true">${arrow}</span></a>` : ''}
    ${currentStudy(state, lessons)}
    <section class="acc-section" aria-labelledby="account-subjects-title" data-motion-item>
      <div class="acc-section__heading"><h2 id="account-subjects-title">Предметы</h2><a href="#classes">Все уроки</a></div>
      <div class="acc-subjects">${subjectRows(state, lessons, grade)}</div>
    </section>
    ${state.learner?.onboarded ? strengthsView(profile, state, lessons) : ''}
    ${achievementsView(state, lessons, stats)}
    <section class="acc-section" aria-labelledby="account-settings-title" data-motion-item>
      <div class="acc-section__heading"><h2 id="account-settings-title">Настройки</h2></div>
      <nav class="acc-list" aria-label="Настройки аккаунта">
        ${profile ? row({ tag: 'button', attrs: 'type="button" data-action="edit-profile"', title: 'Учебный профиль', hint: [grade ? `${grade} класс` : '', profile.country ? esc(profile.country) : ''].filter(Boolean).join(' · ') }) : ''}
        ${row({ tag: 'button', attrs: 'type="button" data-theme-toggle aria-pressed="false"', title: 'Тёмная тема', end: '<span class="acc-switch"><i></i></span>' })}
        <div id="account-session-root" class="acc-list__group">${accountSessionRows({ user })}</div>
      </nav>
    </section>
    <div id="account-credentials-root"></div>
    <p class="storage-note">${signedIn ? 'Прогресс сохраняется в аккаунте и на этом устройстве.' : 'Профиль и прогресс сохраняются в этом браузере.'}</p>
  </div>`;
}
