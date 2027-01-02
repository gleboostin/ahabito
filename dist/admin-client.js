import { adminView, guideFromFields } from './admin-ui.js';
import { normalizeUsername } from './username.js';

/** Abort superseded reads and ignore late replies even when an API ignores abort. */
export function createAdminRequests(api) {
  const pending = new Map();
  let destroyed = false;
  return {
    async run(key, path, options = {}) {
      if (destroyed) return { stale: true };
      pending.get(key)?.abort();
      const controller = new AbortController();
      pending.set(key, controller);
      try {
        const data = await api(path, { ...options, signal: controller.signal });
        return destroyed || pending.get(key) !== controller || controller.signal.aborted ? { stale: true } : { data, stale: false };
      } catch (error) {
        if (destroyed || pending.get(key) !== controller || controller.signal.aborted || error?.name === 'AbortError') return { stale: true };
        throw error;
      } finally { if (pending.get(key) === controller) pending.delete(key); }
    },
    cancel(key) { pending.get(key)?.abort(); pending.delete(key); },
    cancelAll() { for (const controller of pending.values()) controller.abort(); pending.clear(); },
    destroy() { destroyed = true; this.cancelAll(); },
  };
}

const profileDraft = detail => ({ username: detail.user.username ?? '', displayName: detail.user.displayName ?? detail.user.name ?? '', grade: String(detail.progress?.grade ?? detail.user.grade ?? '') });
export function profileFromFields(fields) {
  const get = key => String(typeof fields.get === 'function' ? fields.get(key) ?? '' : fields[key] ?? '');
  const rawUsername = get('username');
  const username = rawUsername.trim() ? normalizeUsername(rawUsername) : null;
  const displayName = get('displayName').trim();
  const grade = get('grade');
  if (rawUsername.trim() && !username) throw new Error('Никнейм: 2–32 символа. Можно использовать латиницу, кириллицу, цифры, пробелы и знаки _ - .');
  if (!displayName || displayName.length > 40 || /[\u0000-\u001f\u007f]/.test(displayName)) throw new Error('Укажи имя длиной до 40 символов.');
  if (grade && !['7','8','9','10','11'].includes(grade)) throw new Error('Выбери класс от 7 до 11.');
  return { username: username || null, displayName, grade: grade ? Number(grade) : null };
}

/** api accepts JSON objects; the server alone authorizes every read and mutation. */
export function mountAdmin(root, { api, onNavigate = () => { globalThis.location.hash = '#account'; }, enableLessonEditor = true } = {}) {
  if (!root || typeof api !== 'function') throw new TypeError('mountAdmin requires a root and an API function.');
  const requests = createAdminRequests(api);
  let disposed = false, pendingTransition = null, summaryRun = null;
  let state = {
    access:'checking', enableLessonEditor, tab:'users', overview:null, error:'', notice:'', saving:false,
    users:[], usersQuery:'', usersFilters:{status:'',role:'',grade:''}, usersTotal:null, usersLoading:false, nextCursor:null, cursors:[null], pageIndex:0,
    selectedUserId:null, userDetail:null, userDraft:null, userBase:null, userDirty:false, userLoading:false, confirmStatus:null, confirmSessions:false, sensitiveAction:null, actionError:'',
    lessons:[], lessonsQuery:'', lessonsLoading:false, editor:null, dirty:false, discardChanges:false,
    audit:[], auditLoading:false, auditPageIndex:0, auditCursors:[null], auditNextCursor:null,
    summaryRebuilding:false, summaryCancelling:false, summaryProcessed:0,
    teacherRequests:null, teacherBusy:false, reports:null, reportBusy:false,
  };
  function clearPassword(form = root.querySelector('[data-admin-form="reset-password"]')) {
    const input = form?.querySelector?.('input[name="password"]');
    if (input) input.value = '';
  }
  const render = () => { if (!disposed) { clearPassword(); root.innerHTML = adminView(state); } };
  const isDirty = () => state.dirty === true || state.userDirty === true;
  const clearFeedback = () => { state.error = ''; state.notice = ''; };
  function fail(error, fallback) {
    if (disposed) return;
    if ([401,403].includes(Number(error?.status)) && !['admin_protected','self_protected'].includes(error?.code)) {
      requests.cancelAll(); pendingTransition = null;
      state = { access:'denied', error:Number(error.status) === 401 ? 'Сессия завершилась. Войди в аккаунт администратора ещё раз.' : '', enableLessonEditor };
    } else state.error = error?.message || fallback;
    render();
  }
  function captureUser(form) {
    if (!state.userDetail || !form) return;
    const fields = new FormData(form);
    state.userDraft = Object.fromEntries(['username','displayName','grade'].map(key=>[key,String(fields.get(key) ?? '')]));
    state.userDirty = JSON.stringify(state.userDraft) !== JSON.stringify(profileDraft(state.userDetail));
    return fields;
  }
  function captureEditor(form) {
    if (!state.editor || !form) return;
    const fields = new FormData(form);
    const guide = { ...state.editor.guide, heading:String(fields.get('heading') ?? ''), paragraphs:String(fields.get('paragraphs') ?? '').split(/\n\s*\n/),
      sections:state.editor.guide.sections.map((section,index)=>({...section,heading:String(fields.get(`section-${index}-heading`) ?? ''),body:String(fields.get(`section-${index}-body`) ?? '')})) };
    if (JSON.stringify(guide) !== JSON.stringify(state.editor.guide)) state.dirty = true;
    state.editor = {...state.editor,guide};
    return fields;
  }
  function captureDrafts() {
    captureUser(root.querySelector('[data-admin-form="user-profile"]'));
    captureEditor(root.querySelector('[data-admin-form="editor"]'));
  }
  function transition(action) {
    if (state.saving) return;
    captureDrafts();
    if (isDirty()) {
      pendingTransition = action; state.discardChanges = true; render();
      root.querySelector('#admin-discard-confirm')?.scrollIntoView?.({block:'nearest',behavior:'smooth'});
      root.querySelector('[data-admin-action="keep-changes"]')?.focus?.({preventScroll:true});
    }
    else action();
  }
  function clearUser() {
    closeSensitiveAction();
    requests.cancel('user'); state.selectedUserId = null; state.userDetail = null; state.userDraft = null; state.userBase = null;
    state.userDirty = false; state.userLoading = false; state.confirmStatus = null; state.confirmSessions = false;
  }
  function usersPath(pageIndex = state.pageIndex) {
    const query = new URLSearchParams({q:state.usersQuery});
    for (const [key,value] of Object.entries(state.usersFilters)) if (value) query.set(key,value);
    if (state.cursors[pageIndex] != null) query.set('cursor',state.cursors[pageIndex]);
    return `/api/admin/users?${query}`;
  }
  async function loadUsers(pageIndex = 0) {
    if (state.access !== 'granted') return;
    clearUser(); state.usersLoading = true; clearFeedback(); state.pageIndex = pageIndex;
    render();
    try {
      const result = await requests.run('users',usersPath(pageIndex));
      if (result.stale) return;
      state.users = result.data.users || []; state.nextCursor = result.data.nextCursor ?? null; state.usersTotal = result.data.total ?? null; state.usersLoading = false; render();
    } catch (error) { state.users = []; state.usersLoading = false; state.nextCursor = null; fail(error,'Не удалось загрузить аккаунты.'); }
  }
  async function initialize() {
    state.access = 'checking'; clearFeedback(); render();
    try {
      const result = await requests.run('overview','/api/admin/overview');
      if (result.stale) return;
      state.overview = result.data; state.access = 'granted'; await loadUsers();
      void loadTeacherRequests();
      void loadReports();
    } catch (error) { state.access = 'error'; fail(error,'Не удалось загрузить панель.'); }
  }
  // Teacher sign-ups wait here for a decision. Without the classroom service
  // (for example on a host without it) the block stays hidden.
  async function loadTeacherRequests() {
    if (state.access !== 'granted') return;
    try {
      const result = await requests.run('teachers','/api/adaptive/classroom/classes');
      if (result.stale || state.access !== 'granted') return;
      captureDrafts();
      state.teacherRequests = Array.isArray(result.data?.pendingTeachers) ? result.data.pendingTeachers : null; render();
    } catch { if (!disposed && state.access === 'granted' && state.teacherRequests !== null) { captureDrafts(); state.teacherRequests = null; render(); } }
  }
  async function loadReports() {
    if (state.access !== 'granted') return;
    try {
      const result = await requests.run('reports','/api/admin/reports?status=open');
      if (result.stale || state.access !== 'granted') return;
      captureDrafts(); state.reports = Array.isArray(result.data?.reports) ? result.data.reports : null; render();
    } catch { if (!disposed && state.access === 'granted' && state.reports !== null) { captureDrafts(); state.reports = null; render(); } }
  }
  async function reviewReport(id, action) {
    if (state.reportBusy || state.saving || !id) return;
    if (action === 'block' && !root.ownerDocument?.defaultView?.confirm?.('Заблокировать этот аккаунт? Все его сессии завершатся, войти он не сможет.')) return;
    captureDrafts(); clearFeedback(); state.reportBusy = true; render();
    try {
      await api(`/api/admin/reports/${encodeURIComponent(id)}`, { method:'POST', body:{ action } });
      if (disposed) return;
      state.notice = action === 'block' ? 'Аккаунт заблокирован, жалобы на него закрыты.' : action === 'dismiss' ? 'Жалоба отклонена.' : 'Жалоба закрыта.';
    } catch (error) { if (!disposed) state.error = error?.message || 'Не удалось обработать жалобу.'; }
    finally { if (!disposed) { state.reportBusy = false; render(); void loadReports(); } }
  }
  async function decideTeacher(username, approve) {
    if (state.teacherBusy || state.saving || !username) return;
    captureDrafts(); clearFeedback(); state.teacherBusy = true; render();
    try {
      await api('/api/adaptive/classroom/teacher', { method:'POST', body:{ username, action: approve ? 'grant' : 'revoke' } });
      if (disposed) return;
      state.teacherRequests = (state.teacherRequests || []).filter(person => person.username !== username);
      state.notice = approve ? `Учитель @${username} подтверждён. Теперь он может создавать классы.` : `Заявка @${username} отклонена.`;
    } catch (error) { if (!disposed) state.error = error?.message || 'Не удалось обработать заявку.'; }
    finally { if (!disposed) { state.teacherBusy = false; render(); void loadTeacherRequests(); } }
  }
  async function rebuildSummaries() {
    if (state.saving || state.access !== 'granted' || state.sensitiveAction) return;
    const run = {};
    const active = () => !disposed && summaryRun === run && state.access === 'granted';
    summaryRun = run;
    captureDrafts(); clearFeedback();
    state.saving = true; state.summaryRebuilding = true; state.summaryCancelling = false; state.summaryProcessed = 0;
    render();
    let afterId = '', rebuildError = null, changedDuringRebuild = false;
    const cursors = new Set();
    try {
      // Each request verifies at most one account; another batch always needs a click.
      for (let index = 0; index < 10 && active() && !run.cancelled; index++) {
        const result = await requests.run('summary-rebuild','/api/admin/progress-summaries/rebuild',{
          method:'POST',body:afterId ? {afterId} : {},
        });
        if (!active() || result.stale || run.cancelled) break;
        const {processed,nextCursor,userId} = result.data;
        if (![0,1].includes(processed) || !(nextCursor === null || (typeof nextCursor === 'string' && nextCursor.length <= 150))) {
          throw new Error('Сервис не подтвердил обновление статистики. Попробуй ещё раз.');
        }
        if (!processed) { changedDuringRebuild = nextCursor !== null; break; }
        if (!nextCursor || nextCursor !== userId || cursors.has(nextCursor)) throw new Error('Сервис не подтвердил обновление статистики. Попробуй ещё раз.');
        cursors.add(nextCursor); afterId = nextCursor;
        state.summaryProcessed += processed; render();
      }
    } catch (error) { rebuildError = error; }
    if (!active()) return;
    // Keep the selected account and any unsaved edits while replacing only server data.
    if (![401,403].includes(Number(rebuildError?.status))) {
      try {
        const overview = await requests.run('overview','/api/admin/overview');
        if (!active() || overview.stale) return;
        state.overview = overview.data;
        if (state.tab === 'users') {
          const users = await requests.run('users',usersPath());
          if (!active() || users.stale) return;
          state.users = users.data.users || []; state.nextCursor = users.data.nextCursor ?? null;
          state.usersTotal = users.data.total ?? null; state.usersLoading = false;
          if (state.selectedUserId) {
            const detail = await requests.run('user',`/api/admin/users/${encodeURIComponent(state.selectedUserId)}`);
            if (!active() || detail.stale) return;
            applyUser(detail.data,state.userDirty); state.userLoading = false;
          }
        }
      } catch (error) { if ([401,403].includes(Number(error?.status)) || !rebuildError) rebuildError = error; }
    }
    if (!active()) return;
    summaryRun = null; state.saving = false; state.summaryRebuilding = false; state.summaryCancelling = false;
    if (rebuildError) {
      const message = rebuildError.code === 'progress_too_complex'
        ? 'История занятий одного из аккаунтов слишком велика для автоматического обновления статистики. Обратись к разработчику. Сохранённые занятия не изменены.'
        : rebuildError.code === 'rate_limited' ? 'Слишком много обновлений статистики. Подожди немного и попробуй снова.' : rebuildError.message;
      fail({status:rebuildError.status,code:rebuildError.code,message},'Не удалось обновить статистику. Попробуй ещё раз.');
      return;
    }
    state.notice = run.cancelled ? 'Обновление статистики остановлено. Уже обработанные данные сохранены.'
      : changedDuringRebuild ? 'Данные аккаунта изменились во время обновления. Нажми «Обновить статистику», чтобы продолжить.'
        : `Обновлена статистика аккаунтов: ${state.summaryProcessed}.`;
    render();
  }
  async function loadUser(id) {
    if (state.access !== 'granted' || state.saving) return;
    clearUser(); state.selectedUserId = id; state.userLoading = true; clearFeedback(); render();
    try {
      const result = await requests.run('user',`/api/admin/users/${encodeURIComponent(id)}`);
      if (result.stale) return;
      state.userDetail = result.data; resetUserDraft(); state.userLoading = false; render();
      root.querySelector('#admin-detail-title')?.scrollIntoView?.({block:'nearest',behavior:'smooth'});
    } catch (error) { state.userLoading = false; fail(error,'Не удалось загрузить аккаунт.'); }
  }
  function resetUserDraft() {
    state.userDraft = profileDraft(state.userDetail); state.userDirty = false;
    state.userBase = {expectedProfileVersion:state.userDetail.user.profileVersion,expectedProgressRevision:state.userDetail.progress?.revision ?? 0};
  }
  function applyUser(data, preserveDraft = false) {
    const previous = state.userDetail;
    state.userDetail = {...state.userDetail,...data};
    const user = state.userDetail.user;
    state.users = state.users.map(item=>item.id === user.id ? {...item,...user,grade:state.userDetail.progress?.grade ?? null,
      ...(state.userDetail.progress ? {completedCount:state.userDetail.progress.completedCount,summaryPending:state.userDetail.progress.summaryPending === true} : {})} : item);
    if (!preserveDraft) resetUserDraft();
    else if (previous.user.profileVersion === state.userBase.expectedProfileVersion
      && state.userDetail.progress?.revision === state.userBase.expectedProgressRevision
      && JSON.stringify(profileDraft(previous)) === JSON.stringify(profileDraft(state.userDetail))) {
      // Our access/session action may advance the profile version. Only carry
      // it forward when neither the editable values nor learning revision changed.
      state.userBase.expectedProfileVersion = user.profileVersion;
    }
  }
  async function saveProfile(form) {
    if (state.saving || !state.userDetail || state.userDetail.capabilities?.canEdit === false || state.userDetail.user.role === 'admin') return;
    const fields = captureUser(form); let profile;
    try {
      profile = profileFromFields(fields);
      if (state.userDetail.user.username && !profile.username) throw new Error('Существующий никнейм нельзя удалить. Укажи новый никнейм.');
      if (state.userDetail.progress?.grade && profile.grade === null) throw new Error('Сохрани текущий класс или выбери новый.');
    }
    catch (error) { state.error = error.message; render(); return; }
    const detail = state.userDetail;
    closeSensitiveAction();
    state.saving = true; clearFeedback(); render();
    try {
      const result = await requests.run('mutation',`/api/admin/users/${encodeURIComponent(detail.user.id)}/profile`,{method:'PATCH',body:{...profile,...state.userBase}});
      if (result.stale) return;
      applyUser(result.data); state.saving = false; state.discardChanges = false; pendingTransition = null; state.notice = 'Данные аккаунта сохранены.'; render();
    } catch (error) {
      state.saving = false;
      if (Number(error?.status) === 409 && !['username_taken'].includes(error?.code)) {
        state.error = 'Данные аккаунта изменились в другой сессии. Введённые значения остались в форме. Скопируй их перед загрузкой сохранённой версии.'; render();
      } else fail(error,'Не удалось сохранить данные. Введённые значения остались в форме.');
    }
  }
  async function saveStatus() {
    const user = state.userDetail?.user;
    if (state.saving || !user || user.role === 'admin' || state.userDetail.capabilities?.canChangeStatus === false || !['active','blocked'].includes(state.confirmStatus)) return;
    captureDrafts(); closeSensitiveAction(); const status = state.confirmStatus;
    state.saving = true; clearFeedback(); render();
    try {
      const result = await requests.run('mutation',`/api/admin/users/${encodeURIComponent(user.id)}`,{method:'PATCH',body:{status}});
      if (result.stale) return;
      applyUser(result.data.user ? result.data : {user:{...user,status}},state.userDirty);
      state.confirmStatus = null; state.saving = false; state.notice = status === 'blocked' ? 'Аккаунт заблокирован.' : 'Доступ к аккаунту восстановлен.'; render();
      const overview = await requests.run('overview','/api/admin/overview');
      if (!overview.stale) { state.overview = overview.data; if (!state.sensitiveAction) render(); }
    } catch (error) { state.saving = false; fail(error,'Не удалось изменить доступ.'); }
  }
  async function revokeSessions() {
    const user = state.userDetail?.user;
    if (state.saving || !state.confirmSessions || !user || user.role === 'admin' || state.userDetail.capabilities?.canRevokeSessions === false) return;
    captureDrafts(); closeSensitiveAction(); state.saving = true; clearFeedback(); render();
    try {
      const result = await requests.run('mutation',`/api/admin/users/${encodeURIComponent(user.id)}/revoke-sessions`,{method:'POST',body:{}});
      if (result.stale) return;
      applyUser(result.data,state.userDirty);
      state.confirmSessions = false; state.saving = false; state.notice = 'Все сессии ученика завершены.'; render();
    } catch (error) { state.saving = false; fail(error,'Не удалось завершить сессии.'); }
  }
  function closeSensitiveAction() {
    clearPassword(); state.sensitiveAction = null; state.actionError = '';
  }
  function actionAllowed(kind) {
    const detail = state.userDetail;
    const capability = kind === 'password' ? 'canResetPassword' : 'canDelete';
    return state.access === 'granted' && detail?.user.role === 'student' && detail.capabilities?.[capability] === true
      && (kind !== 'password' || !!detail.user.username);
  }
  function openSensitiveAction(kind) {
    if (state.saving || !actionAllowed(kind)) return;
    captureDrafts(); closeSensitiveAction(); clearFeedback();
    state.confirmStatus = null; state.confirmSessions = false;
    const user = state.userDetail.user;
    state.sensitiveAction = {kind,userId:user.id,expectedProfileVersion:user.profileVersion,confirmation:user.username || user.id};
    render();
    root.querySelector('#admin-sensitive-action')?.scrollIntoView?.({block:'nearest',behavior:'smooth'});
    root.querySelector(kind === 'password' ? '#admin-new-password' : '#admin-delete-confirmation')?.focus?.({preventScroll:true});
  }
  function sensitiveFailure(error, kind) {
    state.saving = false;
    const messages = {
      user_changed:'Аккаунт изменился. Загрузи сохранённую версию карточки и подтверди действие снова.',
      confirmation_required:'Подтверждение не совпало. Введи никнейм или ID, указанный в карточке.',
      invalid_password:'Новый пароль должен содержать от 12 до 128 символов.',
      passwords_unavailable:'Сервис паролей временно недоступен. Попробуй позже.',
      rate_limited:'Слишком много попыток. Подожди немного и попробуй снова.',
      admin_protected:'Этот аккаунт защищён от изменения.',
      username_required:'Сначала добавь никнейм в данные аккаунта и сохрани его.',
    };
    // Password-related provider errors never enter rendered or persistent state.
    const message = messages[error?.code] || (kind === 'password'
      ? 'Результат смены пароля не подтверждён. Введи новый пароль и попробуй снова.'
      : 'Удаление не подтверждено. Обнови карточку перед повторной попыткой.');
    if ([401,403].includes(Number(error?.status)) && error?.code !== 'admin_protected') {
      fail({status:error.status,code:error.code,message},message); return;
    }
    state.actionError = message; render();
  }
  async function resetPassword(form) {
    const action = state.sensitiveAction;
    if (state.saving || action?.kind !== 'password' || !actionAllowed('password') || action.userId !== state.userDetail.user.id) { clearPassword(form); return; }
    captureDrafts();
    const fields = new FormData(form);
    let password = fields.get('password');
    fields.delete('password');
    const confirmed = fields.get('confirmReset') === 'yes';
    clearPassword(form);
    if (!confirmed || typeof password !== 'string' || password.length < 12 || password.length > 128) {
      password = null;
      state.actionError = !confirmed ? 'Подтверди смену пароля и завершение всех сессий.' : 'Новый пароль должен содержать от 12 до 128 символов.';
      render(); return;
    }
    state.saving = true; state.actionError = ''; clearFeedback(); render();
    try {
      const pending = requests.run('mutation',`/api/admin/users/${encodeURIComponent(action.userId)}/reset-password`,{method:'POST',body:{password,expectedProfileVersion:action.expectedProfileVersion}});
      password = null;
      const result = await pending;
      if (result.stale) return;
      if (result.data.user?.id !== action.userId) throw new Error('Unexpected account response');
      applyUser(result.data,state.userDirty); state.saving = false; closeSensitiveAction();
      const revoked = Number.isSafeInteger(result.data.revokedSessions) && result.data.revokedSessions >= 0 ? result.data.revokedSessions : 0;
      state.notice = `Пароль изменён. Завершено сессий: ${revoked}. ${state.userDetail.user.status === 'blocked' ? 'Аккаунт остаётся заблокированным. Доступ можно восстановить отдельно.' : 'Для следующего входа ученику нужен новый пароль.'}`; render();
    } catch (error) { sensitiveFailure(error,'password'); }
    finally { password = null; clearPassword(form); }
  }
  async function deleteUser(form) {
    const action = state.sensitiveAction;
    if (state.saving || action?.kind !== 'delete' || !actionAllowed('delete') || action.userId !== state.userDetail.user.id) return;
    captureDrafts(); const fields = new FormData(form);
    const confirmation = fields.get('confirmation');
    if (confirmation !== action.confirmation || fields.get('confirmDelete') !== 'yes') {
      state.actionError = 'Введи указанное значение точно и подтверди удаление аккаунта с прогрессом.'; render(); return;
    }
    state.saving = true; state.actionError = ''; clearFeedback(); render();
    let deleted = false;
    try {
      const result = await requests.run('mutation',`/api/admin/users/${encodeURIComponent(action.userId)}/delete`,{method:'POST',body:{confirmation,expectedProfileVersion:action.expectedProfileVersion}});
      if (result.stale) return;
      if (result.data.deleted !== true || result.data.userId !== action.userId) throw new Error('Unexpected deletion response');
      deleted = true;
      state.saving = false; closeSensitiveAction(); state.userDirty = false; state.discardChanges = false; pendingTransition = null;
      state.users = state.users.filter(user=>user.id !== action.userId); state.cursors = [null]; state.auditCursors = [null]; state.auditPageIndex = 0;
      await loadUsers(0);
      if (disposed || state.access !== 'granted') return;
      state.notice = 'Аккаунт и учебный прогресс удалены. Запись о действии сохранена в истории.'; render();
      const overview = await requests.run('overview','/api/admin/overview');
      if (!overview.stale) {state.overview=overview.data;if(!state.sensitiveAction)render();}
    } catch (error) {
      if (!deleted) sensitiveFailure(error,'delete');
      else fail({status:error?.status,code:error?.code,message:'Аккаунт удалён, но общую статистику не удалось обновить. Открой панель заново.'},'Не удалось обновить статистику.');
    }
  }
  async function loadAudit(pageIndex = 0) {
    state.auditLoading = true; state.auditPageIndex = pageIndex; clearFeedback(); render();
    const query = new URLSearchParams();
    if (state.auditCursors[pageIndex] != null) query.set('cursor',state.auditCursors[pageIndex]);
    try {
      const result = await requests.run('audit',`/api/admin/audit${query.size ? `?${query}` : ''}`);
      if (result.stale) return;
      state.audit = result.data.entries || []; state.auditNextCursor = result.data.nextCursor ?? null; state.auditLoading = false; render();
    } catch (error) { state.audit = []; state.auditNextCursor = null; state.auditLoading = false; fail(error,'Не удалось загрузить историю.'); }
  }
  async function loadLessons() {
    if (state.access !== 'granted' || !enableLessonEditor) return;
    state.lessonsLoading = true; clearFeedback(); render();
    try {
      const result = await requests.run('lessons',`/api/admin/lessons?${new URLSearchParams({q:state.lessonsQuery})}`);
      if (result.stale) return;
      state.lessons = result.data.lessons || []; state.lessonsLoading = false; render();
    } catch (error) { state.lessonsLoading = false; fail(error,'Не удалось загрузить объяснения.'); }
  }
  async function loadLesson(id) {
    if (state.access !== 'granted' || !enableLessonEditor || state.saving) return;
    state.lessonsLoading = true; clearFeedback(); render();
    try {
      const result = await requests.run('lesson',`/api/admin/lessons/${encodeURIComponent(id)}`);
      if (result.stale) return;
      state.editor = result.data; state.dirty = false; state.lessonsLoading = false; render();
    } catch (error) { state.lessonsLoading = false; fail(error,'Не удалось открыть объяснение.'); }
  }
  async function saveGuide(form) {
    if (state.saving || !state.editor || state.access !== 'granted') return;
    const fields = captureEditor(form); let guide;
    try { guide = guideFromFields(state.editor.guide,fields); }
    catch (error) { state.error = error.message; render(); return; }
    state.saving = true; clearFeedback(); render();
    try {
      const result = await requests.run('mutation',`/api/admin/lessons/${encodeURIComponent(state.editor.lesson.id)}`,{method:'PUT',body:{guide,expectedVersion:state.editor.version}});
      if (result.stale) return;
      state.editor = {...state.editor,...result.data,guide:result.data.guide || guide}; state.saving = false; state.dirty = false;
      state.discardChanges = false; pendingTransition = null; state.notice = 'Объяснение сохранено.'; render();
    } catch (error) {
      state.saving = false;
      if (Number(error?.status) === 409) { state.error = 'Этот урок уже изменён в другой сессии. Твой текст остался в форме. Скопируй его перед повторным открытием урока.'; render(); }
      else fail(error,'Не удалось сохранить объяснение. Твой текст остался в форме.');
    }
  }
  function tab(tabName) {
    if (tabName === 'lessons' && !enableLessonEditor) return;
    for (const key of ['user','users','lesson','lessons','audit']) requests.cancel(key);
    clearUser(); state.editor = null; state.dirty = false; state.tab = tabName; clearFeedback();
    if (tabName === 'lessons') void loadLessons(); else if (tabName === 'audit') void loadAudit(state.auditPageIndex); else void loadUsers(state.pageIndex);
  }
  function click(event) {
    const target = event.target.closest?.('[data-admin-action]');
    if (!target || !root.contains(target) || target.disabled) return;
    const action = target.dataset.adminAction;
    if (action === 'back') { transition(()=>onNavigate('account')); return; }
    if (action === 'retry') { void initialize(); return; }
    if (action === 'cancel-summary-rebuild' && summaryRun) {
      summaryRun.cancelled = true; requests.cancel('summary-rebuild'); state.summaryCancelling = true; render(); return;
    }
    if (state.access !== 'granted' || state.saving) return;
    if (action === 'teacher-approve' || action === 'teacher-reject') { void decideTeacher(target.dataset.adminTeacher, action === 'teacher-approve'); return; }
    if (action.startsWith('report-')) { void reviewReport(target.dataset.adminReport, action.slice(7)); return; }
    if (action === 'rebuild-summaries') { void rebuildSummaries(); }
    else if (action === 'discard-changes') {
      const next = pendingTransition; pendingTransition = null; state.discardChanges = false; state.dirty = false; state.userDirty = false;
      if (next) next(); else render();
    } else if (action === 'keep-changes') { pendingTransition = null; state.discardChanges = false; render(); }
    else if (action === 'user') transition(()=>void loadUser(target.dataset.adminUser));
    else if (action === 'reload-user') transition(()=>void loadUser(state.selectedUserId));
    else if (action === 'close-user') transition(()=>{clearUser();render();});
    else if (action === 'reset-password') openSensitiveAction('password');
    else if (action === 'delete-user') openSensitiveAction('delete');
    else if (action === 'cancel-sensitive') {captureDrafts();closeSensitiveAction();render();}
    else if (action === 'status') { captureDrafts(); closeSensitiveAction(); state.confirmStatus = state.userDetail?.user.status === 'blocked' ? 'active' : 'blocked'; state.confirmSessions = false; render(); }
    else if (action === 'cancel-status') { captureDrafts(); state.confirmStatus = null; render(); }
    else if (action === 'confirm-status') void saveStatus();
    else if (action === 'sessions') { captureDrafts(); closeSensitiveAction(); state.confirmSessions = true; state.confirmStatus = null; render(); }
    else if (action === 'cancel-sessions') { captureDrafts(); state.confirmSessions = false; render(); }
    else if (action === 'confirm-sessions') void revokeSessions();
    else if (action === 'users-next' && state.nextCursor && !state.usersLoading) transition(()=>{state.cursors[state.pageIndex+1]=state.nextCursor;void loadUsers(state.pageIndex+1);});
    else if (action === 'users-prev' && state.pageIndex>0 && !state.usersLoading) transition(()=>void loadUsers(state.pageIndex-1));
    else if (['tab-users','tab-lessons','tab-audit'].includes(action)) transition(()=>tab(action.slice(4)));
    else if (action === 'audit-next' && state.auditNextCursor && !state.auditLoading) { state.auditCursors[state.auditPageIndex+1]=state.auditNextCursor; void loadAudit(state.auditPageIndex+1); }
    else if (action === 'audit-prev' && state.auditPageIndex>0 && !state.auditLoading) void loadAudit(state.auditPageIndex-1);
    else if (action === 'audit-refresh') {state.auditCursors=[null];void loadAudit(0);}
    else if (action === 'lesson') transition(()=>void loadLesson(target.dataset.adminLesson));
    else if (action === 'close-editor') transition(()=>{requests.cancel('lesson');state.editor=null;state.dirty=false;clearFeedback();void loadLessons();});
  }
  function submit(event) {
    const form = event.target;
    if (!form.dataset.adminForm || state.access !== 'granted') return;
    event.preventDefault();
    if (state.saving) return;
    if (form.dataset.adminForm === 'reset-password') {void resetPassword(form);return;}
    if (form.dataset.adminForm === 'delete-user') {void deleteUser(form);return;}
    if (form.dataset.adminForm === 'editor') { void saveGuide(form); return; }
    if (form.dataset.adminForm === 'user-profile') { void saveProfile(form); return; }
    const fields = new FormData(form); const query = String(fields.get('q') || '').trim().slice(0,150);
    if (form.dataset.adminForm === 'users') transition(()=>{
      state.usersQuery=query; state.usersFilters=Object.fromEntries(['status','role','grade'].map(key=>[key,String(fields.get(key) || '')])); state.cursors=[null]; void loadUsers(0);
    });
    else if (form.dataset.adminForm === 'lessons') { state.lessonsQuery=query; void loadLessons(); }
  }
  function input(event) {
    const form = event.target.closest?.('[data-admin-form]');
    if (!form || state.saving) return;
    if (form.dataset.adminForm === 'editor') captureEditor(form);
    else if (form.dataset.adminForm === 'user-profile') captureUser(form);
    else return;
    const status = root.querySelector(form.dataset.adminForm === 'editor' ? '[data-admin-dirty]' : '[data-admin-user-dirty]');
    if (status) status.textContent = isDirty() ? 'Есть несохранённые изменения' : 'Данные сохранены';
  }
  function beforeUnload(event) { if (isDirty()) {event.preventDefault();event.returnValue='';} }
  root.addEventListener('click',click); root.addEventListener('submit',submit); root.addEventListener('input',input); root.addEventListener('change',input);
  globalThis.addEventListener?.('beforeunload',beforeUnload);
  const ready = initialize();
  return {ready,isDirty,destroy() {
    clearPassword();
    disposed=true; pendingTransition=null; summaryRun=null; requests.destroy();
    root.removeEventListener('click',click);root.removeEventListener('submit',submit);root.removeEventListener('input',input);root.removeEventListener('change',input);
    globalThis.removeEventListener?.('beforeunload',beforeUnload);state={access:'denied'};
  }};
}
