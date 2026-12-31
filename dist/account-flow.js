import {normalizeUsername,formatUsername} from './username.js';
// Passwords stay in the submitted request and are never copied into view state.
const messages = {
  invalid_credentials: 'Никнейм или пароль не подошли. Проверь и попробуй ещё раз.',
  already_signed_in: 'Ты уже вошёл в аккаунт. Выйди из него, чтобы создать новый.',
  invalid_progress: 'Не удалось перенести занятия. Обнови страницу и попробуй снова.',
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

/** Credential setup for an account that has no nickname or password yet.
 * Sign-in and registration live in auth-screen.js. */
export function createAccountFlow({ client, onChange, onCredentialsSaved } = {}) {
  let view = { mode: 'credentials', busy: false, error: '', errorField: '', info: '', username: undefined };
  let generation = 0, controller = null, disposed = false;
  const publish = patch => { if (Object.hasOwn(patch, 'error') && !Object.hasOwn(patch, 'errorField')) patch = { ...patch, errorField: '' }; view = { ...view, ...patch }; if (!disposed) onChange?.({ ...view }); };
  function cancel() { generation++; controller?.abort(); controller = null; }
  const alive = token => token === generation && !disposed;
  return {
    snapshot: () => ({ ...view }),
    cancel() { cancel(); publish({ busy: false, error: '', info: '' }); },
    leave() { cancel(); publish({ busy: false, error: '', info: '', username: undefined }); },
    async submit(mode, data = {}) {
      if (view.busy || disposed || mode !== 'credentials') return;
      const username = normalizeUsername(data.username);
      const enteredName = formatUsername(data.username) || (typeof data.username === 'string' ? data.username.trim() : '');
      publish({ username: enteredName, error: '', info: '' });
      if (!username) { publish({ error: messages.invalid_username, errorField: 'username' }); return; }
      if (!validPassword(data.password, 12)) { publish({ error: messages.invalid_password, errorField: 'password' }); return; }
      const owner = client.snapshot().user;
      if (!owner?.id) { publish({ error: messages.unauthorized }); return; }
      if (owner.hasPassword && !validPassword(data.currentPassword, 1)) { publish({ error: messages.current_password_required }); return; }
      cancel(); const token = generation;
      controller = new AbortController(); const signal = controller.signal;
      publish({ busy: true });
      try {
        if (client.snapshot().dirty) {
          await client.retrySync();
          if (!alive(token)) return;
          if (client.snapshot().user?.id !== owner.id) throw failure('unauthorized');
          if (client.snapshot().dirty) throw failure('unsynced_progress');
        }
        const body = { username, password: data.password, ...(owner.hasPassword ? { currentPassword: data.currentPassword } : {}) };
        const result = await client.api('/api/account/credentials', { method: 'POST', body, signal, headers: { 'X-Account-Id': owner.id } });
        if (!alive(token)) return;
        if (!result?.user?.id || result.user.id !== owner.id) throw failure('unauthorized');
        const adopted = await client.adoptSession(result);
        if (!alive(token)) return;
        if (adopted?.user?.id !== result.user.id) throw failure('unauthorized');
        publish({ busy: false, error: '', info: 'Никнейм и пароль сохранены.' });
        onCredentialsSaved?.();
      } catch (error) { if (alive(token)) publish({ error: accountError(error), errorField: errorFieldOf(error) }); }
      finally { if (alive(token)) { controller = null; publish({ busy: false }); } }
    },
    destroy() { disposed = true; cancel(); },
  };
}
