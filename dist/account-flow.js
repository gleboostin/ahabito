import {normalizeUsername,formatUsername} from './username.js';
import {profileFieldErrors} from './account-fields.js';
// Passwords stay in the submitted request and are never copied into view state.
const messages = {
  invalid_credentials: 'Никнейм или пароль не подошли. Попробуй ещё раз.',
  invalid_username: 'Укажи имя от 2 до 32 символов. Можно писать по-русски, использовать латиницу, цифры, пробелы, точку, _ и -.',
  username_taken: 'Такое имя уже занято. Добавь к нему фамилию или несколько цифр.',
  invalid_password: 'В пароле должно быть от 12 до 128 символов.',
  invalid_profile: 'Проверь класс, дату рождения, цель и ответ «откуда узнал».',
  current_password_required: 'Введи текущий пароль аккаунта.',
  credentials_changed: 'Данные входа изменились. Войди ещё раз.',
  account_changed: 'Аккаунт изменился в другой вкладке. Войди ещё раз.',
  rate_limited: 'Слишком много попыток. Подожди немного и попробуй снова.',
  account_blocked: 'Доступ к аккаунту ограничен. Обратись к администратору.',
  accounts_unavailable: 'Сервис аккаунтов пока недоступен. Можно заниматься без аккаунта.',
  passwords_unavailable: 'Вход с паролем пока недоступен. Попробуй позже.',
  provider_unavailable: 'Теперь вход доступен по никнейму и паролю.',
  csrf_rejected: 'Страница входа устарела. Обнови её и попробуй снова.',
  unauthorized: 'Войди в аккаунт ещё раз.',
  unsynced_progress: 'Сначала сохрани прогресс или выбери версию при конфликте.',
  request_timeout: 'Сервис аккаунтов не ответил вовремя. Попробуй ещё раз.',
};
// Errors about one field are shown under that field instead of above the form.
const fieldOf = { invalid_username: 'username', username_taken: 'username', invalid_password: 'password', current_password_required: 'password' };
const errorFieldOf = error => fieldOf[typeof error === 'string' ? error : error?.code || error?.error] || '';
export const accountError = error => typeof error === 'string' ? error : messages[error?.code || error?.error] || 'Не удалось выполнить действие. Проверь соединение и попробуй снова.';
const failure = code => Object.assign(new Error(code), { code });
const validPassword = (value, minimum = 12) => typeof value === 'string' && value.length >= minimum && value.length <= 128;

export function createAccountFlow({ client, onChange, onAuthenticated, onCredentialsSaved, onGuest } = {}) {
  let view = { mode: 'login', busy: false, error: '', errorField: '', info: '', username: '' };
  let generation = 0, controller = null, disposed = false;
  const publish = patch => { if (Object.hasOwn(patch, 'error') && !Object.hasOwn(patch, 'errorField')) patch = { ...patch, errorField: '' }; view = { ...view, ...patch }; if (!disposed) onChange?.({ ...view }); };
  function cancel() { generation++; controller?.abort(); controller = null; }
  const alive = token => token === generation && !disposed;
  async function accept(result, token, mode, expectedUserId) {
    if (!alive(token)) return;
    if (!result?.user?.id || (expectedUserId && result.user.id !== expectedUserId)) throw failure('unauthorized');
    const adopted = await client.adoptSession(result);
    if (!alive(token)) return;
    if (adopted?.user?.id !== result.user.id) throw failure('unauthorized');
    publish({ busy: false, error: '', info: mode === 'credentials' ? 'Никнейм и пароль сохранены.' : '' });
    if (mode === 'credentials') onCredentialsSaved?.();
    else onAuthenticated?.({mode,user:result.user});
  }
  return {
    snapshot: () => ({ ...view }),
    show(mode = 'login', extra = {}) {
      cancel(); publish({ mode: mode === 'register' ? 'register' : 'login', busy: false, error: '', info: '',
        ...(typeof extra.error === 'string' ? { error: extra.error } : {}) });
    },
    cancel() { cancel(); publish({ busy: false, error: '', info: '', mode: 'login' }); },
    leave() { cancel(); publish({ busy: false, error: '', info: '', mode: 'login' }); },
    async submit(mode, data = {}) {
      if (view.busy || disposed || !['login', 'register', 'credentials'].includes(mode)) return;
      const username = normalizeUsername(data.username);
      const enteredName = formatUsername(data.username) || (typeof data.username === 'string' ? data.username.trim() : '');
      const accountType = mode === 'register' && data.accountType === 'teacher' ? 'teacher' : 'student';
      const profile = mode === 'register' ? (accountType === 'teacher' ? { accountType } : { grade: Number(data.grade) || '', birthDate: typeof data.birthDate === 'string' ? data.birthDate : '', goal: data.goal || '', source: data.source || '', accountType }) : undefined;
      publish({ mode, username:enteredName, error: '', info: '', ...(profile ? { profile } : {}) });
      if (!username) { publish({ error: messages.invalid_username, errorField: 'username' }); return; }
      if (!validPassword(data.password, mode === 'login' ? 1 : 12)) {
        publish(mode === 'login' ? { error: messages.invalid_credentials } : { error: messages.invalid_password, errorField: 'password' }); return;
      }
      if (profile && accountType === 'student') {
        const errors = profileFieldErrors(profile);
        const field = ['grade', 'birthDate', 'goal', 'source'].find(name => errors[name]);
        if (field) { publish({ error: errors[field], errorField: field }); return; }
      }
      const owner = mode === 'credentials' ? client.snapshot().user : null;
      if (mode === 'credentials' && !owner?.id) { publish({ error: messages.unauthorized }); return; }
      if (owner?.hasPassword && !validPassword(data.currentPassword, 1)) { publish({ error: messages.current_password_required }); return; }
      cancel(); const token = generation;
      controller = new AbortController(); const signal = controller.signal;
      publish({ busy: true });
      try {
        if (owner && client.snapshot().dirty) {
          await client.retrySync();
          if (!alive(token)) return;
          if (client.snapshot().user?.id !== owner.id) throw failure('unauthorized');
          if (client.snapshot().dirty) throw failure('unsynced_progress');
        }
        const body = { username:mode === 'register' ? enteredName : username, password: data.password, ...(profile || {}),
          ...(owner?.hasPassword ? { currentPassword: data.currentPassword } : {}) };
        const path = owner ? '/api/account/credentials' : `/api/auth/username/${mode}`;
        const result = await client.api(path, { method: 'POST', body, signal,
          ...(owner ? { headers: { 'X-Account-Id': owner.id } } : {}) });
        await accept(result, token, mode, owner?.id);
      } catch (error) { if (alive(token)) publish({ error: accountError(error), errorField: errorFieldOf(error) }); }
      finally { if (alive(token)) { controller = null; publish({ busy: false }); } }
    },
    guest() { cancel(); client.useGuest(); onGuest?.(); },
    destroy() { disposed = true; cancel(); },
  };
}
