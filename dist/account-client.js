import { mergeGuestProgress } from './account-fields.js';
const copy = value => JSON.parse(JSON.stringify(value));
const validRevision = value => Number.isSafeInteger(value) && value >= 0;
const same = (left, right) => JSON.stringify(left) === JSON.stringify(right);
const meaningful = state => Boolean(state?.learner?.onboarded || Object.keys(state?.progress || {}).length || Object.keys(state?.drafts || {}).length || state?.xp > 0 || state?.activity?.length);
const clientError = (message, code, status = 0) => Object.assign(new Error(message), { code, status });

/** Progress belongs to a verified account ID; the original storage key remains guest-only. */
export function createAccountClient({
  fetchImpl = globalThis.fetch?.bind(globalThis), storage = globalThis.localStorage,
  storageKey = 'ahabito.progress.v1', normalizeState = value => value, freshState = () => ({}),
  onChange = () => {}, onState = () => {}, keepOnLogout = ['ahabito.theme'], debounceMs = 600, timeoutMs = 10000, authTimeoutMs = 25000, tutorTimeoutMs = 35000,
} = {}) {
  if (typeof fetchImpl !== 'function') throw new TypeError('A fetch implementation is required.');
  const normalized = value => copy(normalizeState(value == null ? freshState() : copy(value)) ?? freshState());
  const memory = new Map();
  const apiControllers = new Set();
  let destroyed = false, generation = 0, edits = 0, timer = null, flight = null, remoteLoad = null;
  let csrfToken = '', remoteKnown = false, remoteEmpty = false, remoteFresh = false, wroteRemote = false, conflictRemote = null, leaving = false;
  let storageError = false;
  const read = key => {
    if (memory.has(key)) return copy(memory.get(key));
    try { const text = storage?.getItem(key); return text ? JSON.parse(text) : null; } catch { return null; }
  };
  const write = (key, value) => {
    memory.set(key, copy(value));
    try { if (!storage) throw new Error('Storage unavailable'); storage.setItem(key, JSON.stringify(value)); storageError = false; return true; }
    catch { storageError = true; return false; }
  };
  const guest = () => normalized(read(storageKey));
  // A just-registered account holds only the profile entered at sign-up.
  const freshAccount = remote => {
    if (wroteRemote || remote?.state == null || remote.revision > 1) return false;
    const state = normalized(remote.state);
    return !Object.keys(state.progress || {}).length && !Object.keys(state.drafts || {}).length && !(state.xp > 0)
      && !state.activity?.length && !state.learner?.assessment;
  };
  // Guest lessons, XP and activity move into the account; the sign-up profile stays.
  const withAccountProfile = mergeGuestProgress;
  let current = { status: 'loading', user: null, providers: {}, googlePending: null, sync: 'idle', error: '', revision: 0, dirty: false, state: guest() };
  const accountKey = id => `${storageKey}:account:${id}`;
  const alive = token => !destroyed && generation === token;
  const snapshot = () => ({ ...current, user: current.user ? copy(current.user) : null, providers: { ...current.providers }, googlePending: current.googlePending ? copy(current.googlePending) : null,
    state: copy(current.state), csrfToken, storageError, busy: leaving,
    canImportGuest: current.status === 'authenticated' && remoteKnown && (remoteEmpty || remoteFresh) && !current.dirty && meaningful(guest()),
    hasGuestProgress: meaningful(guest()), remoteRevision: conflictRemote?.revision ?? null,
  });
  const notify = (stateChanged = false) => {
    if (destroyed) return;
    if (stateChanged) onState(copy(current.state));
    onChange(snapshot());
  };
  const persist = () => {
    if (!current.user) return write(storageKey, current.state);
    return write(accountKey(current.user.id), { version: 1, userId: current.user.id, state: current.state, revision: current.revision, dirty: current.dirty, updatedAt: Date.now() });
  };
  function cancelWork() {
    generation++; clearTimeout(timer); timer = null;
    for (const controller of apiControllers) controller.abort();
    remoteLoad?.controller.abort(); flight?.controller.abort();
    remoteLoad = null; flight = null; remoteKnown = false; remoteEmpty = false; remoteFresh = false; wroteRemote = false; conflictRemote = null; edits = 0;
  }

  /** Same-origin JSON API. Authentication tokens stay in memory and HTTP-only cookies. */
  async function api(path, { method = 'GET', body, signal, headers: providedHeaders, ...options } = {}) {
    if (destroyed) throw clientError('Клиент аккаунта закрыт.', 'client_destroyed');
    if (typeof path !== 'string' || !path.startsWith('/api/') || /[\\\r\n]/.test(path)) throw clientError('Недопустимый адрес API.', 'invalid_api_path');
    method = method.toUpperCase();
    const mutation = !['GET', 'HEAD', 'OPTIONS'].includes(method);
    const adaptiveIssuance = method === 'GET' && /^\/api\/adaptive\/(?:diagnostic|next-task)(?:\?|$)/.test(path);
    // Credential setup may verify the old password before deriving its replacement.
    const authMutation = mutation && (path.startsWith('/api/auth/') || path.split('?')[0] === '/api/account/credentials'
      || /^\/api\/admin\/users\/[^/]+\/reset-password$/.test(path.split('?')[0]));
    // Tutor inference has its own bounded deadline; account and progress reads stay fast.
    const tutorRequest = method === 'POST' && path.split('?')[0] === '/api/tutor/message';
    if (body !== undefined && (!body || typeof body !== 'object' || Array.isArray(body))) throw clientError('Тело запроса должно быть объектом.', 'invalid_request_body');
    if ((mutation || adaptiveIssuance) && !csrfToken) await api('/api/auth/session', { signal });
    const token = generation;
    const controller = new AbortController();
    apiControllers.add(controller);
    let timedOut = false;
    const cancel = () => controller.abort();
    if (signal?.aborted) controller.abort(); else signal?.addEventListener('abort', cancel, { once: true });
    const timeout = setTimeout(() => { timedOut = true; controller.abort(); }, tutorRequest ? tutorTimeoutMs : authMutation ? authTimeoutMs : timeoutMs);
    const headers = new Headers(providedHeaders);
    headers.set('Accept', 'application/json');
    if (body !== undefined) headers.set('Content-Type', 'application/json');
    if (mutation || adaptiveIssuance) headers.set('X-CSRF-Token', csrfToken);
    try {
      const response = await fetchImpl(path, { ...options, method, credentials: 'same-origin', cache: 'no-store', redirect: 'error', headers,
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}), signal: controller.signal });
      let data;
      try { data = response.status === 204 ? {} : await response.json(); }
      catch { throw clientError('Сервис аккаунтов временно недоступен.', 'invalid_response', response.status); }
      if (!response.ok) {
        const code = typeof data?.error === 'string' ? data.error : data?.error?.code || data?.code || 'request_failed';
        const message = data?.message || data?.error?.message || 'Не удалось выполнить запрос. Попробуй ещё раз.';
        throw Object.assign(clientError(message, code, response.status), { body: data, data, details: data?.details });
      }
      if (!data || typeof data !== 'object' || Array.isArray(data)) throw clientError('Сервис вернул некорректный ответ.', 'invalid_response', response.status);
      if (alive(token) && typeof data.csrfToken === 'string') csrfToken = data.csrfToken;
      return data;
    } catch (error) {
      if (timedOut) throw clientError(tutorRequest
        ? 'Ответ не успел загрузиться. Попробуй ещё раз.'
        : authMutation
        ? 'Сервис аккаунтов не ответил вовремя. Попробуй ещё раз.'
        : 'Сервер не ответил вовремя. Изменения остаются на этом устройстве.', 'request_timeout');
      throw error;
    } finally { clearTimeout(timeout); signal?.removeEventListener('abort', cancel); apiControllers.delete(controller); }
  }

  /** Multipart uploads use the same session and CSRF checks as JSON mutations. */
  async function uploadAttachment(path, formData, { signal } = {}) {
    if (destroyed) throw clientError('Клиент аккаунта закрыт.', 'client_destroyed');
    if (typeof path !== 'string' || path !== '/api/chat/attachments' || !formData || typeof formData.entries !== 'function') {
      throw clientError('Не удалось подготовить файл.', 'invalid_upload');
    }
    if (!csrfToken) await api('/api/auth/session', { signal });
    const token = generation, controller = new AbortController();
    apiControllers.add(controller);
    let timedOut = false;
    const cancel = () => controller.abort();
    if (signal?.aborted) controller.abort(); else signal?.addEventListener('abort', cancel, { once: true });
    const timeout = setTimeout(() => { timedOut = true; controller.abort(); }, 45000);
    try {
      const headers = new Headers({ Accept: 'application/json', 'X-CSRF-Token': csrfToken });
      const response = await fetchImpl(path, { method: 'POST', credentials: 'same-origin', cache: 'no-store', redirect: 'error',
        headers, body: formData, signal: controller.signal });
      let data;
      try { data = response.status === 204 ? {} : await response.json(); }
      catch { throw clientError('Сервис аккаунтов временно недоступен.', 'invalid_response', response.status); }
      if (!response.ok) {
        const code = typeof data?.error === 'string' ? data.error : data?.error?.code || data?.code || 'request_failed';
        throw Object.assign(clientError(data?.message || data?.error?.message || 'Файл не отправлен. Попробуй ещё раз.', code, response.status), { body: data, data });
      }
      if (!data || typeof data !== 'object' || Array.isArray(data)) throw clientError('Сервис вернул некорректный ответ.', 'invalid_response', response.status);
      if (alive(token) && typeof data.csrfToken === 'string') csrfToken = data.csrfToken;
      return data;
    } catch (error) {
      if (timedOut) throw clientError('Файл загружался слишком долго. Проверь соединение и попробуй ещё раз.', 'request_timeout');
      throw error;
    } finally { clearTimeout(timeout); signal?.removeEventListener('abort', cancel); apiControllers.delete(controller); }
  }

  function failed(error) {
    if (error?.code === 'account_changed' || error?.status === 401) {
      // Pending work remains in its original account cache, never in the guest key.
      useGuest(); csrfToken = ''; current.sync = 'error';
      current.error = 'Сессия завершилась или аккаунт изменился в другой вкладке. Войди в свой аккаунт ещё раз.';
      notify(); return;
    }
    current.sync = !error?.status || error.status >= 500 ? 'offline' : 'error';
    current.error = error?.message || 'Не удалось сохранить прогресс. Изменения остаются на этом устройстве.';
    notify();
  }
  function conflict(remote = null) {
    conflictRemote = remote;
    current.sync = 'conflict';
    current.error = 'На другом устройстве появился новый прогресс. Выбери, какую версию использовать.';
    notify();
  }
  function readCache(id) {
    const cached = read(accountKey(id));
    return cached?.version === 1 && cached.userId === id && validRevision(cached.revision) && cached.state
      ? { state: normalized(cached.state), revision: cached.revision, dirty: cached.dirty === true } : null;
  }
  function schedule() {
    clearTimeout(timer);
    if (destroyed || leaving || !current.user || !current.dirty || !remoteKnown || current.sync === 'conflict') return;
    timer = setTimeout(() => { timer = null; void synchronize(); }, Math.max(0, debounceMs));
  }

  // `preloaded` is the progress the server already sent with sign-in or the
  // session reply; it saves a second round trip before the app can render.
  async function loadRemote(preloaded = null) {
    if (!current.user || destroyed) return snapshot();
    if (remoteLoad) return remoteLoad.promise;
    const token = generation, userId = current.user.id, controller = new AbortController();
    const operation = { controller, promise: null };
    operation.promise = (async () => {
      try {
        const remote = preloaded ?? await api('/api/account/progress', { signal: controller.signal, headers: { 'X-Account-Id': userId } });
        if (!alive(token)) return snapshot();
        if (remote.userId !== userId) throw clientError('Аккаунт изменился. Войди снова.', 'account_changed', 409);
        if (!validRevision(remote.revision)) throw clientError('Сервис вернул некорректную версию прогресса.', 'invalid_response');
        const state = normalized(remote.state);
        remoteKnown = true; remoteEmpty = remote.state == null; remoteFresh = freshAccount(remote);
        if (current.dirty && current.revision !== remote.revision && !same(current.state, state)) {
          conflict({ state, revision: remote.revision });
        } else if (current.dirty && !same(current.state, state)) {
          current.sync = 'pending'; current.error = ''; conflictRemote = null; schedule(); notify();
        } else {
          const changed = !same(current.state, state);
          current.state = state; current.revision = remote.revision; current.dirty = false;
          current.sync = 'synced'; current.error = ''; conflictRemote = null; persist(); notify(changed);
        }
      } catch (error) { if (alive(token)) failed(error); }
      return snapshot();
    })().finally(() => { if (remoteLoad === operation) remoteLoad = null; });
    remoteLoad = operation;
    return operation.promise;
  }

  async function synchronize() {
    clearTimeout(timer); timer = null;
    if (destroyed || !current.user || !current.dirty || current.sync === 'conflict') return snapshot();
    if (flight) return flight.promise;
    const token = generation;
    if (!remoteKnown) { await loadRemote(); if (!alive(token) || !remoteKnown || current.sync === 'conflict' || !current.user || !current.dirty) return snapshot(); }
    const userId = current.user.id, controller = new AbortController();
    const operation = { controller, promise: null };
    operation.promise = (async () => {
      while (alive(token) && current.user && current.dirty && current.sync !== 'conflict') {
        const sentEdits = edits, state = copy(current.state), expectedRevision = current.revision;
        current.sync = 'syncing'; current.error = ''; notify();
        try {
          const result = await api('/api/account/progress', { method: 'PUT', body: { state, expectedRevision }, signal: controller.signal, headers: { 'X-Account-Id': userId } });
          if (!alive(token)) break;
          if (result.userId !== userId) throw clientError('Аккаунт изменился. Войди снова.', 'account_changed', 409);
          if (!validRevision(result.revision) || result.revision <= expectedRevision) throw clientError('Сервер не подтвердил сохранение прогресса.', 'invalid_response');
          current.revision = result.revision; current.dirty = edits !== sentEdits; remoteEmpty = false; remoteFresh = false; wroteRemote = true;
          current.sync = current.dirty ? 'pending' : 'synced'; current.error = ''; conflictRemote = null; persist(); notify();
        } catch (error) {
          if (!alive(token)) break;
          if (error?.status === 409 && error?.code !== 'account_changed') { conflict(); await loadRemote(); }
          else failed(error);
          break;
        }
      }
      return snapshot();
    })().finally(() => { if (flight === operation) flight = null; });
    flight = operation;
    return operation.promise;
  }

  async function adoptSession(result) {
    if (destroyed) return snapshot();
    cancelWork(); leaving = false;
    if (typeof result?.csrfToken === 'string') csrfToken = result.csrfToken;
    current.providers = result?.providers ? { ...result.providers } : current.providers;
    current.googlePending = result?.googlePending ?? null;
    if (!result?.user?.id) return useGuest();
    const cached = readCache(result.user.id);
    current = { ...current, status: 'authenticated', user: copy(result.user), sync: 'loading', error: '',
      state: cached?.state || normalized(null), revision: cached?.revision || 0, dirty: cached?.dirty || false };
    notify(true);
    const preloaded = result.progress && result.progress.userId === result.user.id ? result.progress : null;
    await loadRemote(preloaded);
    return snapshot();
  }
  async function init() {
    if (destroyed) return snapshot();
    const token = generation;
    current.status = 'loading'; current.error = ''; notify();
    try {
      const result = await api('/api/auth/session');
      if (alive(token)) return await adoptSession(result);
    } catch (error) {
      if (alive(token)) {
        useGuest(); current.sync = 'offline'; current.error = 'Аккаунты временно недоступны. Можно продолжить занятия в этом браузере.'; notify();
      }
    }
    return snapshot();
  }
  function saveState(state) {
    if (destroyed) return snapshot();
    current.state = copy(state); edits++;
    if (current.user) {
      current.dirty = true;
      if (current.sync !== 'conflict') { current.sync = 'pending'; current.error = ''; }
    }
    const saved = persist();
    if (!saved) current.error = 'Браузер не смог сохранить копию прогресса. Оставь страницу открытой до синхронизации.';
    if (!current.user) current.sync = saved ? 'idle' : 'error';
    notify(); schedule(); return snapshot();
  }
  async function retrySync() {
    if (!current.user || destroyed || current.sync === 'conflict') return snapshot();
    const token = generation;
    if (!remoteKnown || !current.dirty) await loadRemote();
    if (!alive(token)) return snapshot();
    return synchronize();
  }
  function useGuest() {
    if (destroyed) return snapshot();
    cancelWork(); leaving = false;
    current = { ...current, status: 'guest', user: null, sync: 'idle', error: '', revision: 0, dirty: false, state: guest() };
    notify(true); return snapshot();
  }
  async function importGuest() {
    if (!current.user || current.dirty) throw clientError('Сначала сохрани текущий прогресс аккаунта.', 'import_unavailable');
    const token = generation;
    await loadRemote();
    if (!alive(token)) return snapshot();
    if (!current.user || !remoteKnown || !(remoteEmpty || remoteFresh) || current.dirty || !meaningful(guest())) throw clientError('Перенос доступен только в пустой аккаунт.', 'import_unavailable');
    saveState(remoteEmpty ? guest() : withAccountProfile(guest(), current.state)); notify(true); return synchronize();
  }
  async function reloadRemote() {
    if (!current.user || destroyed) return snapshot();
    const token = generation;
    if (flight) await flight.promise;
    if (!alive(token) || !current.user) return snapshot();
    const version = edits, id = current.user.id;
    clearTimeout(timer); timer = null;
    if (current.dirty && !write(`${accountKey(id)}:backup`, { state: current.state, revision: current.revision, savedAt: Date.now() })) {
      notify(); throw clientError('Не удалось сохранить резервную копию в браузере. Твой прогресс оставлен без изменений.', 'backup_failed');
    }
    try {
      const remote = await api('/api/account/progress', { headers: { 'X-Account-Id': id } });
      if (!alive(token)) return snapshot();
      if (remote.userId !== id) throw clientError('Аккаунт изменился. Войди снова.', 'account_changed', 409);
      if (!validRevision(remote.revision)) throw clientError('Некорректная версия прогресса.', 'invalid_response');
      const state = normalized(remote.state);
      if (edits !== version) { conflict({ state, revision: remote.revision }); return snapshot(); }
      current.state = state; current.revision = remote.revision; current.dirty = false; current.sync = 'synced'; current.error = '';
      remoteKnown = true; remoteEmpty = remote.state == null; conflictRemote = null; persist(); notify(true);
    } catch (error) { if (alive(token)) failed(error); }
    return snapshot();
  }
  async function replaceRemote() {
    if (!current.user || destroyed || current.sync !== 'conflict') return snapshot();
    const token = generation;
    if (flight) await flight.promise;
    if (!alive(token) || current.sync !== 'conflict') return snapshot();
    if (!conflictRemote) await loadRemote();
    if (!alive(token) || !conflictRemote || current.sync !== 'conflict') return snapshot();
    // Keep both versions locally before an explicit, revision-checked replacement.
    if (!write(`${accountKey(current.user.id)}:remote-backup`, { ...conflictRemote, savedAt: Date.now() })) {
      notify(); throw clientError('Не удалось сохранить резервную копию в браузере. Прогресс в аккаунте оставлен без изменений.', 'backup_failed');
    }
    current.revision = conflictRemote.revision; current.dirty = true; current.sync = 'pending'; current.error = '';
    conflictRemote = null; persist(); notify(); return synchronize();
  }
  /** Signing out leaves nothing personal in this browser: progress copies,
   * backups and tutor history go; only settings like the theme stay. */
  function clearLocalData(userId) {
    memory.clear();
    const prefix = storageKey.split('.')[0] + '.';
    let keys = [];
    try { keys = typeof storage?.keys === 'function' ? storage.keys() : []; } catch { keys = []; }
    const known = [storageKey, ...(userId ? [accountKey(userId), `${accountKey(userId)}:backup`, `${accountKey(userId)}:remote-backup`] : [])];
    for (const key of new Set([...keys.filter(key => key.startsWith(prefix)), ...known])) {
      if (keepOnLogout.includes(key)) continue;
      try { storage?.removeItem?.(key); } catch { /* storage unavailable */ }
    }
  }
  async function logout() {
    if (destroyed) return snapshot();
    if (leaving) throw clientError('Выход уже выполняется.', 'logout_in_progress');
    const token = generation; leaving = true; notify();
    try {
      if (current.user && current.dirty) await synchronize();
      if (!alive(token)) return snapshot();
      if (current.dirty) throw clientError('Сначала сохрани прогресс или разреши конфликт. Выход пока отменён.', 'unsynced_progress');
      const userId = current.user?.id;
      await api('/api/auth/logout', { method: 'POST', body: {} });
      if (!alive(token)) return snapshot();
      csrfToken = ''; current.googlePending = null;
      clearLocalData(userId);
      return useGuest();
    } finally { if (alive(token)) { leaving = false; notify(); } }
  }
  const online = () => { if (!destroyed && current.user && current.sync !== 'conflict') void retrySync(); };
  const beforeUnload = event => { if (current.user && current.dirty) { event.preventDefault(); event.returnValue = ''; } };
  globalThis.addEventListener?.('online', online);
  globalThis.addEventListener?.('beforeunload', beforeUnload);
  return { init, api, uploadAttachment, adoptSession, saveState, retrySync, logout, importGuest, useGuest, reloadRemote, replaceRemote, snapshot,
    destroy() { if (destroyed) return; cancelWork(); destroyed = true; globalThis.removeEventListener?.('online', online); globalThis.removeEventListener?.('beforeunload', beforeUnload); },
  };
}
