import { SOURCES } from './account-fields.js';
// This module renders server-authorized data. Authorization belongs to the API.
import { USERNAME_MIN_LENGTH, USERNAME_MAX_LENGTH } from './username.js';
const esc = value => String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));
const count = value => Number.isFinite(Number(value)) && Number(value) >= 0 ? Math.floor(Number(value)) : 0;
const number = value => count(value).toLocaleString('ru-RU');
const completionCount = (value, pending = false) => pending || value === null ? 'Ожидает обновления' : number(value);
const subjectName = value => ({ algebra: 'Алгебра', geometry: 'Геометрия' }[value] || value || 'Предмет');
const date = (value, withTime = false) => {
  if (!value) return '—';
  const timestamp = new Date(value);
  return Number.isNaN(timestamp.getTime()) ? '—' : timestamp.toLocaleString('ru-RU', { day: 'numeric', month: 'short', year: 'numeric', ...(withTime ? {hour:'2-digit',minute:'2-digit'} : {}) });
};
const options = (values, selected, disableEmpty = false) => values.map(([value, label]) => `<option value="${esc(value)}"${disableEmpty && value === '' ? ' disabled' : ''}${String(selected ?? '') === String(value) ? ' selected' : ''}>${esc(label)}</option>`).join('');
const gradeOptions = [["", 'Не указан'], ...[7, 8, 9, 10, 11].map(grade => [grade, `${grade} класс`])];
const timeZoneNote = () => `<p class="admin-note admin-timezone">Дата и время: ${esc(Intl.DateTimeFormat().resolvedOptions().timeZone || 'часовой пояс устройства')}.</p>`;
const button = (action, label, attributes = '', className = '') => `<button type="button" class="admin-button ${className}" data-admin-action="${action}" ${attributes}>${label}</button>`;
const empty = text => `<p class="admin-empty">${esc(text)}</p>`;
const loading = text => `<p class="admin-empty" role="status">${esc(text)}</p>`;
const statusBadge = user => `<span class="admin-badge${user.status === 'blocked' ? ' admin-badge--blocked' : ''}">${user.status === 'blocked' ? 'Заблокирован' : user.status === 'pending' ? 'Ожидает подтверждения' : user.role === 'admin' ? 'Администратор' : 'Активен'}</span>`;

export function adminAccessView(kind = 'checking', message = '') {
  const heading = kind === 'checking' ? 'Проверяем доступ' : kind === 'denied' ? 'Доступ только для администратора' : 'Не удалось открыть панель';
  const description = message || (kind === 'denied' ? 'Войди в аккаунт администратора, чтобы продолжить.' : kind === 'checking' ? 'Загружаем панель управления.' : 'Проверь подключение и попробуй ещё раз.');
  return `<section class="admin-page admin-access" aria-labelledby="admin-title"><span class="admin-eyebrow">Ahabito · управление</span><h1 id="admin-title">${heading}</h1><p ${kind === 'checking' ? 'role="status"' : 'role="alert"'}>${esc(description)}</p><div class="admin-actions">${kind === 'error' ? button('retry', 'Попробовать ещё раз', '', 'admin-button--primary') : ''}${button('back', 'В аккаунт')}</div></section>`;
}

function overviewView(state) {
  const overview = state.overview || {};
  const stats = overview.stats || overview;
  const pending = count(overview.progressSummariesPending ?? stats.progressSummariesPending);
  const completed = stats.completedLessons !== undefined ? stats.completedLessons : stats.totalCompleted;
  return `<div class="admin-metrics" aria-label="Общая статистика">${[
    [number(stats.totalUsers), 'Аккаунтов'], [number(stats.activeUsers), 'Активных аккаунтов'],
    [completed === null ? '—' : number(completed), pending ? 'Подтверждено завершённых уроков · данные неполные' : 'Завершённых уроков'], [number(stats.blockedUsers), 'Заблокировано'],
  ].map(([value, label]) => `<div class="admin-metric"><strong>${value}</strong><span>${label}</span></div>`).join('')}</div>${pending || state.summaryRebuilding ? `<section class="admin-panel" aria-label="Обновление статистики"><p role="status">Статистика ожидает обновления: ${number(pending)} аккаунтов.${state.summaryRebuilding ? ` Обработано за это обновление: ${number(state.summaryProcessed)}.` : ''}</p><div class="admin-actions">${button('rebuild-summaries',state.summaryRebuilding ? 'Обновляем статистику…' : 'Обновить статистику',state.saving || state.sensitiveAction ? 'disabled' : '', 'admin-button--primary')}${state.summaryRebuilding ? button('cancel-summary-rebuild',state.summaryCancelling ? 'Останавливаем…' : 'Остановить',state.summaryCancelling ? 'disabled' : '') : ''}</div><p class="admin-note">За одно обновление обрабатывается до 10 аккаунтов. Сохранённые занятия остаются без изменений.</p></section>` : ''}`;
}

function usersView(state) {
  const users = state.users || [];
  return `<section class="admin-panel" aria-labelledby="admin-users-title"><div class="admin-panel-heading"><div><h2 id="admin-users-title">Ученики и аккаунты</h2><p>Открой аккаунт, чтобы посмотреть учебный прогресс.</p></div>${state.usersTotal != null ? `<span class="admin-result-count">Всего: ${number(state.usersTotal)}</span>` : ''}</div>
    <form class="admin-filters" data-admin-form="users"><label class="admin-filter-query" for="admin-user-query">Поиск<input id="admin-user-query" name="q" type="search" autocomplete="off" maxlength="150" placeholder="Никнейм, имя или почта" value="${esc(state.usersQuery)}"></label><label>Статус<select name="status">${options([['','Все статусы'],['active','Активные'],['blocked','Заблокированные'],['pending','Ожидают подтверждения']],state.usersFilters?.status)}</select></label><label>Роль<select name="role">${options([['','Все роли'],['student','Ученики'],['admin','Администраторы']],state.usersFilters?.role)}</select></label><label>Класс<select name="grade">${options([['','Все классы'],['none','Не указан'],...[7,8,9,10,11].map(grade=>[grade,`${grade} класс`])],state.usersFilters?.grade)}</select></label><button class="admin-button admin-button--primary" type="submit" ${state.usersLoading || state.saving ? 'disabled' : ''}>Найти</button></form>
    ${state.usersLoading ? loading('Загружаем аккаунты…') : users.length ? `<div class="admin-table-scroll" role="region" aria-label="Список аккаунтов" tabindex="0"><table class="admin-table"><caption class="sr-only">Список аккаунтов</caption><thead><tr><th scope="col">Аккаунт</th><th scope="col">Класс</th><th scope="col">Уроков пройдено</th><th scope="col">Регистрация</th><th scope="col">Последняя активность</th><th scope="col">Статус</th><th scope="col"><span class="sr-only">Действие</span></th></tr></thead><tbody>${users.map(user => `<tr${state.selectedUserId === user.id ? ' class="is-selected"' : ''}><td><strong>${esc(user.username || user.name || 'Без имени')}</strong><span>${esc(user.username ? (user.name !== user.username ? user.name : '') : user.email)}</span></td><td>${user.grade ? `${esc(user.grade)} класс` : 'Не указан'}</td><td>${completionCount(user.completedCount !== undefined ? user.completedCount : user.progress?.completedCount, user.summaryPending || user.progress?.summaryPending)}</td><td class="admin-date">${esc(date(user.createdAt))}</td><td class="admin-date">${esc(date(user.lastSeenAt))}</td><td>${statusBadge(user)}</td><td>${button('user', 'Открыть', `data-admin-user="${esc(user.id)}" aria-label="Открыть аккаунт ${esc(user.username || user.name || user.email)}" ${state.saving ? 'disabled' : ''}`)}</td></tr>`).join('')}</tbody></table></div>` : empty('Аккаунтов не найдено. Попробуй изменить поиск или фильтры.')}
    <nav class="admin-pagination" aria-label="Страницы аккаунтов">${button('users-prev', '← Назад', state.pageIndex <= 0 || state.usersLoading ? 'disabled' : '')}<span>Страница ${number((state.pageIndex || 0) + 1)}</span>${button('users-next', 'Далее →', !state.nextCursor || state.usersLoading ? 'disabled' : '')}</nav>
  </section>${state.selectedUserId ? userDetailView(state) : ''}`;
}

function subjectProgressView(progress) {
  if (progress.summaryPending) return empty('Статистика по предметам ожидает обновления.');
  const subjects = Array.isArray(progress.subjects) ? progress.subjects : Object.entries(progress.subjects || {}).map(([subject, value]) => ({ subject, ...value }));
  if (!subjects.length) return empty('По предметам пока нет сохранённого прогресса.');
  return `<div class="admin-subjects">${subjects.map(item => {
    const rawCompleted = item.completedCount !== undefined ? item.completedCount : item.completed;
    const completed = count(rawCompleted);
    const total = count(item.totalLessons ?? item.total);
    return `<div><div class="admin-subject-label"><strong>${esc(subjectName(item.subject))}</strong><span>${completionCount(rawCompleted)}${total && rawCompleted !== null ? ` / ${number(total)}` : ''}</span></div>${total && rawCompleted !== null ? `<progress aria-label="Пройдено уроков: ${esc(subjectName(item.subject))}" max="${total}" value="${Math.min(completed, total)}">${number(completed)} / ${number(total)}</progress>` : ''}</div>`;
  }).join('')}</div>`;
}

export function userDetailView(state) {
  if (state.userLoading) return `<section class="admin-panel admin-detail">${loading('Загружаем прогресс ученика…')}</section>`;
  if (!state.userDetail?.user) return '';
  const { user, progress = {}, sessions = {}, capabilities = {} } = state.userDetail;
  const canEdit = user.role !== 'admin' && capabilities.canEdit !== false;
  const canChangeStatus = user.role !== 'admin' && capabilities.canChangeStatus !== false;
  const canRevokeSessions = user.role !== 'admin' && capabilities.canRevokeSessions !== false;
  const canResetPassword = user.role === 'student' && !!user.username && capabilities.canResetPassword === true;
  const needsResetUsername = user.role === 'student' && !user.username && capabilities.canEdit === true;
  const canDelete = user.role === 'student' && capabilities.canDelete === true;
  const draft = state.userDraft || {username:user.username ?? '',displayName:user.displayName ?? user.name ?? '',grade:progress.grade ?? user.grade ?? ''};
  const activeSessions = sessions.activeCount ?? user.activeSessionCount ?? 0;
  return `<section class="admin-panel admin-detail" aria-labelledby="admin-detail-title"><div class="admin-panel-heading"><div><span class="admin-eyebrow">Аккаунт</span><h2 id="admin-detail-title">${esc(user.username || user.name || 'Без имени')}</h2><p>${esc(user.username ? (user.name !== user.username ? user.name : '') : user.email)}</p></div>${button('close-user', 'Закрыть', 'aria-label="Закрыть карточку аккаунта"')}</div>
    <dl class="admin-user-meta"><div><dt>Статус</dt><dd>${statusBadge(user)}</dd></div><div><dt>Класс</dt><dd>${(progress.grade ?? user.grade) ? `${esc(progress.grade ?? user.grade)} класс` : 'Не указан'}</dd></div><div><dt>Регистрация</dt><dd>${esc(date(user.createdAt,true))}</dd></div><div><dt>Дата рождения</dt><dd>${esc(user.birthDate ? user.birthDate.split('-').reverse().join('.') : 'Не указана')}</dd></div><div><dt>Откуда узнал</dt><dd>${esc(SOURCES.find(item => item.id === user.referralSource)?.label || 'Не указано')}</dd></div><div><dt>Тест знаний</dt><dd>${progress.test ? `${number(progress.test.correct)} из ${number(progress.test.total)} · знает ${number(progress.test.known)} · пробелов ${number(progress.test.gaps)}` : progress.test === null ? 'Не пройден' : 'Нет данных'}</dd></div><div><dt>Последняя активность</dt><dd>${esc(date(user.lastSeenAt,true))}</dd></div><div><dt>ID аккаунта</dt><dd class="admin-monospace">${esc(user.id)}</dd></div><div><dt>Почта</dt><dd>${esc(user.email || 'Не указана')}</dd></div><div><dt>Прогресс сохранён</dt><dd>${esc(date(progress.updatedAt,true))}</dd></div><div><dt>Активных сессий</dt><dd>${number(activeSessions)}</dd></div>${user.telegramUsername ? `<div><dt>Telegram</dt><dd>@${esc(user.telegramUsername)}</dd></div>` : ''}</dl>${timeZoneNote()}
    ${canEdit ? `<form class="admin-user-editor" data-admin-form="user-profile"><fieldset ${state.saving ? 'disabled' : ''}><legend>Данные аккаунта</legend><div class="admin-profile-fields"><label class="admin-field">Никнейм<input name="username" autocomplete="off" autocapitalize="none" spellcheck="false" minlength="${USERNAME_MIN_LENGTH}" maxlength="${USERNAME_MAX_LENGTH}"${user.username ? ' required' : ''} value="${esc(draft.username)}"><small>${USERNAME_MIN_LENGTH}–${USERNAME_MAX_LENGTH} символа: латиница, кириллица, цифры, пробелы и знаки _ - . ${user.username ? 'Этот никнейм используется для входа.' : 'Пустое поле сохраняет отсутствие никнейма.'}</small></label><label class="admin-field">Имя<input name="displayName" maxlength="40" required value="${esc(draft.displayName)}"></label><label class="admin-field">Класс<select name="grade">${options(gradeOptions,draft.grade,!!(progress.grade ?? user.grade))}</select></label></div><p class="admin-note">Изменение класса не удаляет пройденные уроки.</p><div class="admin-actions"><button type="submit" class="admin-button admin-button--primary">${state.saving ? 'Сохраняем…' : 'Сохранить данные'}</button>${button('reload-user', 'Загрузить сохранённую версию', state.saving ? 'disabled' : '')}<span class="admin-draft-status" data-admin-user-dirty role="status">${state.userDirty ? 'Есть несохранённые изменения' : 'Данные сохранены'}</span></div></fieldset></form>` : '<p class="admin-note">Данные этого аккаунта защищены от изменения в панели.</p>'}
    <div class="admin-progress-heading"><h3>Учебный прогресс</h3><strong>${completionCount(progress.completedCount !== undefined ? progress.completedCount : user.completedCount, progress.summaryPending || user.summaryPending)}${progress.summaryPending || user.summaryPending || progress.completedCount === null ? '' : ' <span>уроков пройдено</span>'}</strong></div>${subjectProgressView(progress)}
    ${progressLessonsView(progress)}
    <div class="admin-account-action"><div><h3>Сессии аккаунта</h3><p>Активных сессий: ${number(activeSessions)}. Завершение сессий потребует нового входа на устройствах ученика.</p></div>${canRevokeSessions ? button('sessions', 'Завершить все сессии', state.saving || !activeSessions ? 'disabled' : '', 'admin-button--danger') : '<span class="admin-note">Завершение сессий этого аккаунта недоступно.</span>'}</div>
    ${state.confirmSessions ? `<div class="admin-confirm" role="alert"><h3>Завершить все сессии?</h3><p>Ученик выйдет из аккаунта на всех устройствах. Сохранённые занятия останутся в аккаунте.</p><div class="admin-actions">${button('confirm-sessions',state.saving?'Завершаем…':'Завершить сессии',state.saving?'disabled':'','admin-button--primary')}${button('cancel-sessions','Отмена',state.saving?'disabled':'')}</div></div>` : ''}
    ${canChangeStatus ? `<div class="admin-account-action"><div><h3>${user.status === 'blocked' ? 'Доступ к аккаунту закрыт' : 'Доступ к аккаунту'}</h3><p>${user.status === 'blocked' ? 'Разблокировка вернёт ученику доступ к сохранённому прогрессу.' : 'Блокировка закрывает вход. Учебный прогресс остаётся сохранённым.'}</p></div>${button('status', user.status === 'blocked' ? 'Разблокировать' : 'Заблокировать', state.saving ? 'disabled' : '', user.status === 'blocked' ? '' : 'admin-button--danger')}</div>` : '<p class="admin-note">Управление доступом этого аккаунта здесь недоступно.</p>'}
    ${state.confirmStatus ? `<div class="admin-confirm" role="alert"><h3>${state.confirmStatus === 'blocked' ? 'Заблокировать этот аккаунт?' : 'Разблокировать этот аккаунт?'}</h3><p>${esc(user.username ? (user.name !== user.username ? user.name : '') : user.email)}</p><div class="admin-actions">${button('confirm-status', state.saving ? 'Сохраняем…' : 'Подтвердить', state.saving ? 'disabled' : '', 'admin-button--primary')}${button('cancel-status', 'Отмена', state.saving ? 'disabled' : '')}</div></div>` : ''}
    ${canResetPassword || needsResetUsername ? `<div class="admin-account-action"><div><h3>Пароль для входа</h3><p>${needsResetUsername ? 'Сначала добавь никнейм в данные аккаунта и сохрани его. Без никнейма ученик не сможет войти по паролю.' : 'Задай новый пароль, если ученик не может войти. Все его сессии будут завершены.'}</p></div>${button('reset-password','Сменить пароль',state.saving || needsResetUsername?'disabled':'')}</div>` : ''}
    ${canDelete ? `<div class="admin-account-action admin-account-action--destructive"><div><h3>Удаление аккаунта</h3><p>Удаляет аккаунт и весь его учебный прогресс. Отменить удаление нельзя.</p></div>${button('delete-user','Удалить аккаунт',state.saving?'disabled':'','admin-button--danger')}</div>` : ''}
    ${state.sensitiveAction?.kind === 'password' && canResetPassword ? resetPasswordView(state) : state.sensitiveAction?.kind === 'delete' && canDelete ? deleteUserView(state) : ''}
  </section>`;
}

function resetPasswordView(state) {
  return `<section id="admin-sensitive-action" class="admin-confirm admin-sensitive" aria-labelledby="admin-reset-title"><h3 id="admin-reset-title">Сменить пароль ученика</h3><p>Старый пароль перестанет работать. Все устройства потребуется подключить заново.</p>${state.actionError ? `<p class="admin-message admin-message--error" role="alert">${esc(state.actionError)}</p>` : ''}<form data-admin-form="reset-password" autocomplete="off"><fieldset ${state.saving?'disabled':''}><legend class="sr-only">Новый пароль</legend><label class="admin-field" for="admin-new-password">Новый пароль<input id="admin-new-password" name="password" type="password" autocomplete="new-password" minlength="12" maxlength="128" required aria-describedby="admin-new-password-note"></label><p id="admin-new-password-note" class="admin-note">От 12 до 128 символов. Пароль не будет показан после сохранения.</p><label class="admin-check"><input name="confirmReset" type="checkbox" value="yes" required><span>Подтверждаю смену пароля и завершение всех сессий.</span></label><div class="admin-actions"><button type="submit" class="admin-button admin-button--primary">${state.saving?'Меняем пароль…':'Сменить пароль и завершить сессии'}</button>${button('cancel-sensitive','Отмена',state.saving?'disabled':'')}</div></fieldset></form></section>`;
}

function deleteUserView(state) {
  const confirmation = state.sensitiveAction.confirmation;
  return `<section id="admin-sensitive-action" class="admin-confirm admin-sensitive admin-sensitive--danger" aria-labelledby="admin-delete-title"><h3 id="admin-delete-title">Удалить аккаунт навсегда?</h3><p>Будут удалены аккаунт, учебный профиль, прогресс и сессии ученика. Восстановить их через Ahabito нельзя. Запись об удалении останется в истории действий.</p><p>Для подтверждения введи точно: <strong class="admin-confirm-target">${esc(confirmation)}</strong></p>${state.actionError ? `<p class="admin-message admin-message--error" role="alert">${esc(state.actionError)}</p>` : ''}<form data-admin-form="delete-user" autocomplete="off"><fieldset ${state.saving?'disabled':''}><legend class="sr-only">Подтверждение удаления</legend><label class="admin-field" for="admin-delete-confirmation">Никнейм или ID из строки выше<input id="admin-delete-confirmation" name="confirmation" type="text" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="150" required></label><label class="admin-check"><input name="confirmDelete" type="checkbox" value="yes" required><span>Подтверждаю окончательное удаление аккаунта и всего прогресса.</span></label><div class="admin-actions"><button type="submit" class="admin-button admin-button--danger-solid">${state.saving?'Удаляем…':'Удалить аккаунт и прогресс'}</button>${button('cancel-sensitive','Отмена',state.saving?'disabled':'')}</div></fieldset></form></section>`;
}

function progressLessonsView(progress) {
  if (progress.summaryPending) return empty('Список пройденных уроков будет доступен после обновления статистики.');
  const completed = (progress.lessons || []).filter(lesson=>lesson.status === 'completed');
  const drafts = (progress.lessons || []).filter(lesson=>lesson.status === 'in_progress');
  if (!completed.length && !drafts.length) return empty('Завершённых уроков и начатых занятий пока нет.');
  return `<details class="admin-progress-details"><summary>Уроки: завершено ${number(completed.length)}, в работе ${number(drafts.length)}</summary><div class="admin-table-scroll" role="region" aria-label="Учебные занятия" tabindex="0"><table class="admin-table"><thead><tr><th scope="col">Урок</th><th scope="col">Состояние</th><th scope="col">Последняя активность</th><th scope="col">Повторений</th><th scope="col">Следующее повторение</th></tr></thead><tbody>${[...drafts.map(lesson=>({...lesson,inProgress:true})),...completed].map(lesson=>`<tr><td><strong>${esc(lesson.title || lesson.id)}</strong><span>${esc(subjectName(lesson.subject))} · ${esc(lesson.grade)} класс</span></td><td>${lesson.inProgress?'В работе':'Завершён'}</td><td>${esc(date(lesson.updatedAt || lesson.completedAt,true))}</td><td>${lesson.inProgress?'—':number(lesson.reviewCount)}</td><td>${lesson.inProgress?'—':esc(date(lesson.dueAt))}</td></tr>`).join('')}</tbody></table></div></details>`;
}

const auditActions = {'user.active':'Доступ восстановлен','user.blocked':'Аккаунт заблокирован','user.profile_updated':'Данные аккаунта изменены','user.sessions_revoked':'Сессии завершены','guide.publish':'Объяснение опубликовано','password.reset':'Пароль изменён','account_credentials_updated':'Данные входа изменены','user.password_reset':'Пароль ученика изменён','user.deleted':'Аккаунт удалён'};
const auditFields = {username:'Никнейм',displayName:'Имя',name:'Имя',grade:'Класс',status:'Статус',version:'Версия',revokedCount:'Завершено сессий'};
const auditValue = (field, value) => field === 'status' ? ({active:'Активен',blocked:'Заблокирован',pending:'Ожидает подтверждения'}[value] || value || '—') : value ?? '—';
function auditChanges(changes) {
  if (!changes || typeof changes !== 'object') return '<span class="admin-muted">—</span>';
  return Object.entries(changes).filter(([key])=>Object.hasOwn(auditFields,key)).map(([key,value])=>`<div class="admin-audit-change"><strong>${esc(auditFields[key])}</strong> ${value && typeof value==='object' ? `${esc(auditValue(key,value.before ?? value.from))} → ${esc(auditValue(key,value.after ?? value.to))}` : esc(auditValue(key,value))}</div>`).join('') || '<span class="admin-muted">—</span>';
}
function auditView(state) {
  const entries = state.audit || [];
  return `<section class="admin-panel" aria-labelledby="admin-audit-title"><div class="admin-panel-heading"><div><h2 id="admin-audit-title">История действий</h2><p>Изменения аккаунтов и публикации объяснений, от новых к старым.</p></div>${button('audit-refresh','Обновить',state.auditLoading || state.saving?'disabled':'')}</div>${timeZoneNote()}${state.auditLoading ? loading('Загружаем историю…') : entries.length ? `<ol class="admin-audit-list">${entries.map(entry=>`<li><div class="admin-audit-event"><strong>${esc(auditActions[entry.action] || entry.action)}</strong><time>${esc(date(entry.createdAt,true))}</time></div><dl class="admin-audit-meta"><div><dt>Кто</dt><dd>${esc(entry.actor?.username || entry.actor?.name || entry.actorId || 'Система')}</dd></div><div><dt>Кого или что</dt><dd>${esc(entry.target?.username || entry.target?.name || entry.target?.title || entry.targetId || '—')}${entry.target?.deleted ? ' · удалён' : ''}</dd></div></dl><div>${auditChanges(entry.changes)}${entry.metadata?.revokedSessions != null ? `<p class="admin-muted">Завершено сессий: ${number(entry.metadata.revokedSessions)}</p>` : ''}${entry.metadata?.version != null ? `<p class="admin-muted">Версия объяснения: ${entry.metadata.previousVersion != null ? `${number(entry.metadata.previousVersion)} → ` : ''}${number(entry.metadata.version)}</p>` : ''}</div></li>`).join('')}</ol>` : empty('История действий пока пуста.')}<nav class="admin-pagination" aria-label="Страницы истории">${button('audit-prev','← Назад',!state.auditPageIndex || state.auditLoading?'disabled':'')}<span>Страница ${number((state.auditPageIndex || 0)+1)}</span>${button('audit-next','Далее →',!state.auditNextCursor || state.auditLoading?'disabled':'')}</nav></section>`;
}

function lessonsView(state) {
  if (state.editor) return editorView(state);
  return `<section class="admin-panel" aria-labelledby="admin-lessons-title"><div class="admin-panel-heading"><div><h2 id="admin-lessons-title">Объяснения к урокам</h2><p>Редактируй текст вступления и учебных разделов.</p></div></div>
    <form class="admin-search" data-admin-form="lessons"><label for="admin-lesson-query">Найти тему</label><div><input id="admin-lesson-query" name="q" type="search" maxlength="150" placeholder="Название урока" value="${esc(state.lessonsQuery)}"><button class="admin-button admin-button--primary" type="submit" ${state.lessonsLoading ? 'disabled' : ''}>Найти</button></div></form>
    ${state.lessonsLoading ? loading('Загружаем объяснения…') : state.lessons?.length ? `<ul class="admin-lesson-list">${state.lessons.map(lesson => `<li><div><strong>${esc(lesson.title)}</strong><span>${esc(subjectName(lesson.subject))} · ${esc(lesson.grade)} класс${lesson.updatedAt ? ` · Изменено ${esc(date(lesson.updatedAt))}` : ''}</span></div>${button('lesson', 'Редактировать', `data-admin-lesson="${esc(lesson.id)}"`)}</li>`).join('')}</ul>` : empty('По этому запросу уроков не найдено.')}
  </section>`;
}

function editorView(state) {
  const { lesson, guide } = state.editor;
  return `<section class="admin-panel admin-editor" aria-labelledby="admin-editor-title"><div class="admin-panel-heading"><div><span class="admin-eyebrow">${esc(subjectName(lesson.subject))} · ${esc(lesson.grade)} класс</span><h2 id="admin-editor-title">${esc(lesson.title)}</h2><p>Сохраняются только объяснения. Задания и правильные ответы остаются прежними.</p></div>${button('close-editor', 'К списку уроков', state.saving ? 'disabled' : '')}</div>
    <form data-admin-form="editor"><fieldset ${state.saving ? 'disabled' : ''}><legend class="sr-only">Текст объяснения</legend><label class="admin-field">Заголовок вступления<input name="heading" maxlength="240" required value="${esc(guide.heading)}"></label><label class="admin-field">Вступление<textarea name="paragraphs" rows="6" maxlength="30000" required aria-describedby="admin-paragraph-note">${esc(guide.paragraphs?.join('\n\n'))}</textarea><small id="admin-paragraph-note">Отделяй абзацы пустой строкой.</small></label>
    ${(guide.sections || []).map((section, index) => `<div class="admin-editor-section"><h3>Раздел ${index + 1}</h3><label class="admin-field">Заголовок раздела<input name="section-${index}-heading" maxlength="240" required value="${esc(section.heading)}"></label><label class="admin-field">Объяснение<textarea name="section-${index}-body" rows="5" maxlength="12000" required>${esc(section.body)}</textarea></label></div>`).join('')}
    <div class="admin-editor-footer"><span data-admin-dirty role="status">${state.dirty ? 'Есть несохранённые изменения' : 'Все изменения сохранены'}</span><button class="admin-button admin-button--primary" type="submit">${state.saving ? 'Сохраняем…' : 'Сохранить объяснение'}</button></div></fieldset></form>
  </section>`;
}

/** Pending teacher sign-ups. Hidden when the classroom service is unavailable. */
export function teacherRequestsView(state) {
  const requests = state.teacherRequests;
  if (!Array.isArray(requests)) return '';
  const busy = state.teacherBusy ? 'disabled' : '';
  return `<section class="admin-panel admin-teachers" aria-labelledby="admin-teachers-title"><div class="admin-panel-heading"><div><h2 id="admin-teachers-title">Заявки учителей</h2><p>${requests.length ? 'После подтверждения учитель сможет создавать классы.' : 'Новых заявок нет.'}</p></div></div>
    ${requests.length ? `<ul class="admin-teacher-list">${requests.map(person => `<li class="admin-teacher"><div><strong>${esc(person.display_name || person.username)}</strong><span>@${esc(person.username)}${person.school ? ` · ${esc(person.school)}` : ''} · ${esc(date(person.requested_at))}</span></div><div class="admin-actions">${button('teacher-approve', 'Одобрить', `data-admin-teacher="${esc(person.username)}" ${busy}`, 'admin-button--primary')}${button('teacher-reject', 'Отклонить', `data-admin-teacher="${esc(person.username)}" ${busy}`)}</div></li>`).join('')}</ul>` : ''}
  </section>`;
}

const REPORT_REASON_LABELS = { scam:'Мошенничество', personal_data:'Просит личные данные', harassment:'Оскорбления или травля',
  inappropriate:'Неприемлемый контент', spam:'Спам', other:'Другое' };
/** Learners' reports with the saved conversation. Hidden until the queue loads. */
export function reportsView(state) {
  const reports = state.reports;
  if (!Array.isArray(reports)) return '';
  const busy = state.reportBusy ? 'disabled' : '';
  const who = person => `${esc(person.displayName || person.username || 'удалён')}${person.username ? ` <span>@${esc(person.username)}</span>` : ''}`;
  return `<section class="admin-panel admin-reports" aria-labelledby="admin-reports-title"><div class="admin-panel-heading"><div><h2 id="admin-reports-title">Жалобы учеников</h2><p>${reports.length ? 'Проверь переписку и реши, нужно ли заблокировать аккаунт.' : 'Открытых жалоб нет.'}</p></div>${reports.length ? `<span class="admin-result-count">Открыто: ${number(reports.length)}</span>` : ''}</div>
    ${reports.length ? `<ul class="admin-report-list">${reports.map(report => `<li class="admin-report" data-report-id="${Number(report.id)}">
      <div class="admin-report__head"><strong>${esc(REPORT_REASON_LABELS[report.reason] || report.reason)}</strong><span>${esc(date(report.createdAt))} · ${report.source === 'chat' ? 'из чата' : 'из карточки'}</span></div>
      <p class="admin-report__people">От: ${who(report.reporter)} → На: ${who(report.target)}${report.target.status === 'blocked' ? ' · <b>уже заблокирован</b>' : ''}${report.target.openReports > 1 ? ` · жалоб на него: ${number(report.target.openReports)}` : ''}</p>
      ${report.details ? `<p class="admin-report__details">${esc(report.details)}</p>` : ''}
      <details class="admin-report__context"><summary>Переписка (${number(report.context.length)})</summary>${report.context.length ? `<ol>${report.context.map(item => `<li class="${item.from === 'target' ? 'is-target' : ''}${item.id === report.messageId ? ' is-reported' : ''}"><span>${item.from === 'target' ? esc(report.target.username || 'нарушитель') : esc(report.reporter.username || 'автор жалобы')} · ${esc(date(item.createdAt))}${item.deleted ? ' · удалено' : item.edited ? ' · изменено' : ''}</span><p>${esc(item.text)}${item.attachment ? ` <em>[файл: ${esc(item.attachment.name)}]</em>` : ''}</p></li>`).join('')}</ol>` : '<p>Переписки нет: жалоба из карточки.</p>'}</details>
      <div class="admin-actions">${report.target.status !== 'blocked' ? button('report-block', 'Заблокировать нарушителя', `data-admin-report="${Number(report.id)}" ${busy}`, 'admin-button--danger') : ''}${button('report-resolve', 'Решено', `data-admin-report="${Number(report.id)}" ${busy}`, 'admin-button--primary')}${button('report-dismiss', 'Отклонить', `data-admin-report="${Number(report.id)}" ${busy}`)}</div>
    </li>`).join('')}</ul>` : ''}
  </section>`;
}

export function adminView(state) {
  if (state.access !== 'granted') return adminAccessView(state.access, state.error);
  return `<section class="admin-page" aria-labelledby="admin-title"><header class="admin-heading"><div><span class="admin-eyebrow">Ahabito · управление</span><h1 id="admin-title">Панель администратора</h1><p>Аккаунты, учебный прогресс${state.enableLessonEditor ? ' и объяснения' : ''}.</p></div>${button('back', 'В аккаунт')}</header>${overviewView(state)}${reportsView(state)}${teacherRequestsView(state)}
    <nav class="admin-tabs" aria-label="Разделы управления">${button('tab-users', 'Аккаунты', `aria-current="${state.tab === 'users' ? 'page' : 'false'}"`)}${state.enableLessonEditor ? button('tab-lessons', 'Объяснения', `aria-current="${state.tab === 'lessons' ? 'page' : 'false'}"`) : ''}${button('tab-audit','История',`aria-current="${state.tab === 'audit' ? 'page' : 'false'}"`)}</nav>
    ${state.discardChanges ? `<div id="admin-discard-confirm" class="admin-confirm" role="alert"><h3>Есть несохранённые изменения</h3><p>Продолжить без сохранения введённых данных?</p><div class="admin-actions">${button('discard-changes','Выйти без сохранения')}${button('keep-changes','Продолжить редактирование','','admin-button--primary')}</div></div>` : ''}
    ${state.error ? `<p class="admin-message admin-message--error" role="alert">${esc(state.error)}</p>` : ''}${state.notice ? `<p class="admin-message" role="status">${esc(state.notice)}</p>` : ''}${state.tab === 'lessons' ? lessonsView(state) : state.tab === 'audit' ? auditView(state) : usersView(state)}
  </section>`;
}

/** Return only editable changes while retaining examples and other guide metadata. */
export function guideFromFields(original, fields) {
  const read = name => String(typeof fields.get === 'function' ? fields.get(name) ?? '' : fields[name] ?? '').trim();
  const heading = read('heading');
  const paragraphs = read('paragraphs').split(/\n\s*\n/).map(value => value.trim()).filter(Boolean);
  const sections = (original.sections || []).map((section, index) => ({ ...section, heading: read(`section-${index}-heading`), body: read(`section-${index}-body`) }));
  if (!heading || heading.length > 240) throw new Error('Укажи заголовок вступления длиной до 240 символов.');
  if (!paragraphs.length || paragraphs.length > 20 || paragraphs.some(value => value.length > 5000) || paragraphs.join('\n\n').length > 30000) throw new Error('Добавь от 1 до 20 абзацев вступления, не более 5000 символов в каждом.');
  if (sections.length > 40 || sections.some(section => !section.heading || section.heading.length > 240 || !section.body || section.body.length > 12000)) throw new Error('У каждого раздела должен быть заголовок до 240 символов и текст до 12 000 символов.');
  return { ...original, heading, paragraphs, sections };
}
