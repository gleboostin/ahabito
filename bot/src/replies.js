export const APP_URL = 'https://ahabito-math.pages.dev/';

export const BOT_COMMANDS = [
  { command: 'start', description: 'Открыть меню Ahabito' },
  { command: 'learn', description: 'Продолжить обучение' },
  { command: 'lessons', description: 'Выбрать урок' },
  { command: 'review', description: 'Повторить изученное' },
  { command: 'progress', description: 'Посмотреть свой прогресс' },
  { command: 'help', description: 'Как заниматься в Ahabito' },
];

const webAppButton = (text, route, appUrl = APP_URL) => ({ text, web_app: { url: `${appUrl}#${route}` } });

export function mainKeyboard(appUrl = APP_URL) {
  return { inline_keyboard: [
    [webAppButton('Главная', 'today', appUrl), webAppButton('Уроки', 'classes', appUrl)],
    [webAppButton('Прогресс', 'progress', appUrl), webAppButton('Мой аккаунт', 'account', appUrl)],
    [{ text: 'Как заниматься', callback_data: 'how' }, { text: 'О приложении', callback_data: 'about' }],
  ] };
}

const WELCOME = 'Ahabito — алгебра и геометрия для 7–11 классов.\n\nВ приложении есть теория, примеры решений и задачи. Выбери раздел ниже, чтобы начать.';
const HELP = 'Как заниматься в Ahabito\n\n1. Выбери алгебру или геометрию и нужную тему.\n2. Изучи объяснение и пример оформления в тетради.\n3. Реши задания: от простых к более сложным.\n4. Повтори пройденные темы в разделе «Прогресс».\n\nУрок занимает примерно 30–45 минут. Можно сделать паузу и продолжить позже на том же устройстве.\n\nЭтот чат помогает открыть разделы приложения. Ответы на задания вводи в самом Ahabito.';
const ABOUT = 'Ahabito — приложение по алгебре и геометрии для 7–11 классов.\n\nУроки включают теорию, примеры решений, чертежи и задачи. Можно идти по порядку или открыть нужную тему через поиск.\n\nДля аккаунта нужны никнейм и пароль. После входа прогресс сохраняется в аккаунте, и занятия можно продолжить на другом устройстве.';

export function buildReply(command, appUrl = APP_URL) {
  if (command === 'start') return { text: WELCOME, reply_markup: mainKeyboard(appUrl) };
  if (command === 'help' || command === 'how') return { text: HELP, reply_markup: mainKeyboard(appUrl) };
  if (command === 'about') return { text: ABOUT, reply_markup: mainKeyboard(appUrl) };
  const routes = {
    learn: ['Продолжи обучение с того места, где остановился.', 'Продолжить обучение', 'today'],
    lessons: ['Выбери класс, предмет и тему в разделе «Уроки».', 'Выбрать урок', 'classes'],
    review: ['Открой задания по пройденным темам.', 'Начать повторение', 'review'],
    progress: ['Посмотри пройденные темы и результаты в приложении.', 'Прогресс', 'progress'],
  };
  const item = Object.hasOwn(routes, command) ? routes[command] : null;
  if (item) return { text: item[0], reply_markup: { inline_keyboard: [[webAppButton(item[1], item[2], appUrl)], [{ text: 'Как заниматься', callback_data: 'how' }]] } };
  return { text: 'Уроки, задания и твой прогресс находятся в приложении. Выбери раздел ниже.', reply_markup: mainKeyboard(appUrl) };
}

const validId = value => Number.isSafeInteger(value) && value > 0;

// A pure update-to-actions mapping: no I/O, personal data interpolation or storage.
export function actionsForUpdate(update, appUrl = APP_URL) {
  const callback = update?.callback_query;
  if (callback) {
    const message = callback.message;
    if (message?.chat?.type !== 'private' || !validId(message.chat.id) ||
        !validId(message.message_id) || callback.from?.id !== message.chat.id ||
        typeof callback.id !== 'string' || callback.id.length > 256) return [];
    const actions = [{ method: 'answerCallbackQuery', body: { callback_query_id: callback.id } }];
    if (callback.data === 'how' || callback.data === 'about') actions.push({
      method: 'editMessageText',
      body: { chat_id: message.chat.id, message_id: message.message_id, ...buildReply(callback.data, appUrl) },
    });
    return actions;
  }
  const message = update?.message;
  if (message?.chat?.type !== 'private' || !validId(message.chat.id) ||
      message.from?.is_bot || typeof message.text !== 'string') return [];
  const match = /^\/([a-z]+)(?:@[a-z\d_]+)?(?:\s|$)/i.exec(message.text.trim());
  return [{ method: 'sendMessage', body: { chat_id: message.chat.id, ...buildReply(match?.[1]?.toLowerCase(), appUrl) } }];
}
