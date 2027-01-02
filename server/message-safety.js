// Checks a private message before it is stored. Learners are 7th–11th graders,
// so links that move a conversation off the platform or towards a payment are
// refused, and personal data gets a warning the sender has to confirm.
//
// `blocked` means the message is not sent at all. `warnings` lists what the
// sender must confirm; the same text sent with `confirmed: true` goes through.

const SHORTENERS = ['bit.ly', 'bitly.com', 'tinyurl.com', 't.co', 'goo.gl', 'is.gd', 'ow.ly', 'cutt.ly', 'clck.ru', 'vk.cc',
  'rb.gy', 'shorturl.at', 'tiny.cc', 's.id', 'rebrand.ly', 'u.to', 'lnkd.in', 'bl.ink', 'qps.ru', 'surl.li', 'v.gd', 'shorturl.me', 'gg.gg'];
const MESSENGERS = ['t.me', 'telegram.me', 'telegram.dog', 'telegram.org', 'wa.me', 'whatsapp.com', 'discord.gg', 'discord.com', 'discordapp.com',
  'vk.me', 'signal.me', 'signal.group', 'viber.com', 'viber.me', 'snapchat.com', 'kik.me', 'line.me', 'icq.im', 'icq.com', 'max.ru'];
const PAYMENTS = ['paypal.me', 'paypal.com', 'qiwi.com', 'yoomoney.ru', 'money.yandex.ru', 'donationalerts.com', 'tinkoff.ru', 'tbank.ru',
  'sberbank.ru', 'boosty.to', 'patreon.com', 'payeer.com', 'webmoney.ru', 'binance.com', 'bybit.com', 'steamcommunity.com', 'cloudtips.ru'];
// Study resources a classmate may share without a warning.
const TRUSTED = ['ahabito.cc', 'wikipedia.org', 'wikimedia.org', 'youtube.com', 'youtu.be', 'khanacademy.org', 'desmos.com', 'geogebra.org',
  'wolframalpha.com', 'mathway.com', 'resh.edu.ru', 'uchi.ru', 'yaklass.ru', 'foxford.ru', 'problems.ru'];

const TLDS = 'ru|com|me|gg|ly|cc|io|org|net|link|su|kz|kg|uz|by|ua|to|xyz|site|online|app|info|biz|club|top|pro|shop|store|live|fun|icu|co|us|tk|ml|ga|cf|gq|рф';
const LINK = new RegExp(`(?:https?:\\/\\/|www\\.)[^\\s<>"'«»]+|(?<![\\p{L}\\d@.-])(?:[\\p{L}\\d-]+\\.)+(?:${TLDS})(?![\\p{L}\\d-])(?:[/?#][^\\s<>"'«»]*)?`, 'giu');
const SCAM = /(?:free|бесплатн\p{L}*|халяв\p{L}*|раздач\p{L}*|получи\p{L}*)[\s\p{P}]{0,12}(?:robux|робукс\p{L}*|v-?bucks|вбакс\p{L}*|nitro|нитро|скин\p{L}*|skins?|гемы|gems|донат\p{L}*)/iu;
const PHONE = /(?:\+\d{1,3}|(?<!\d)8)[\s(-]{0,3}\d{3}[\s)-]{0,3}\d{2,3}[\s-]?\d{2}[\s-]?\d{2,3}(?!\d)/u;
const SMS_CODE = /(?:код|code|смс|sms|пин|pin)[^\d\n]{0,24}\d{4,8}(?!\d)/iu;
const ASKS_SECRET = /(?:скинь|пришли|отправь|напиши|назови|скажи|дай|сообщи)\p{L}*\s+(?:мне\s+|свой\s+|свою\s+|твой\s+)*(?:код\p{L}*|пароль|логин|pin|пин|cvv|cvc|данные\s+карт\p{L}*)/iu;
const PASSWORD = /(?:пароль|password|passwd|pass)\s*(?:[:=—-]|это|от\s+\p{L}+\s*[:=—-]?)\s*\S{4,}/iu;

const hostOf = link => {
  let value = link.toLocaleLowerCase('en');
  if (!/^https?:\/\//.test(value)) value = `http://${value}`;
  try { return new URL(value).hostname.replace(/^www\./, '').replace(/\.$/, ''); } catch { return ''; }
};
const matches = (host, list) => list.some(domain => host === domain || host.endsWith(`.${domain}`));

function luhn(digits) {
  let sum = 0;
  for (let index = 0; index < digits.length; index++) {
    let value = Number(digits[digits.length - 1 - index]);
    if (index % 2 === 1) { value *= 2; if (value > 9) value -= 9; }
    sum += value;
  }
  return sum % 10 === 0;
}
/** A bank card number: 13–19 digits, optionally grouped, that passes the Luhn check. */
export function containsCardNumber(text) {
  for (const match of String(text).matchAll(/(?<!\d)\d(?:[ -]?\d){12,18}(?!\d)/gu)) {
    const digits = match[0].replace(/\D/g, '');
    if (digits.length >= 13 && digits.length <= 19 && !/^(\d)\1+$/.test(digits) && luhn(digits)) return true;
  }
  return false;
}

const BLOCK_MESSAGES = {
  shortener: 'Сокращённые ссылки в личных сообщениях запрещены: по ним не видно, куда они ведут.',
  messenger: 'Ссылки на другие мессенджеры и приглашения в чаты отправить нельзя. Общайтесь здесь — так безопаснее.',
  payment: 'Ссылки на оплату, переводы и обмен отправить нельзя.',
  suspicious_link: 'Эта ссылка похожа на поддельный адрес, её нельзя отправить.',
  card_number: 'Похоже на номер банковской карты. Не отправляй его никому — даже знакомым.',
  scam: 'Похоже на мошенническое предложение «бесплатных» подарков. Такое сообщение отправить нельзя.',
};
export const WARNING_LABELS = {
  phone: 'номер телефона',
  sms_code: 'код из SMS',
  secret_request: 'просьбу прислать код или пароль',
  password: 'пароль',
  external_link: 'ссылку на сторонний сайт',
};

/** Returns `{ blocked: {code, message} | null, warnings: string[] }`. */
export function inspectMessage(value) {
  const text = String(value ?? '').normalize('NFKC');
  const warnings = new Set();
  let blocked = null;
  const block = reason => { blocked ||= { code: reason, message: BLOCK_MESSAGES[reason] }; };
  for (const [link] of text.matchAll(LINK)) {
    const host = hostOf(link);
    if (!host) continue;
    if (matches(host, SHORTENERS)) block('shortener');
    else if (matches(host, MESSENGERS)) block('messenger');
    else if (matches(host, PAYMENTS)) block('payment');
    else if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host) || /(?:^|\.)xn--/.test(host) || /[^\x00-\x7f]/.test(host) || link.includes('@')) block('suspicious_link');
    else if (!matches(host, TRUSTED)) warnings.add('external_link');
  }
  if (SCAM.test(text)) block('scam');
  if (containsCardNumber(text)) block('card_number');
  if (PHONE.test(text)) warnings.add('phone');
  if (SMS_CODE.test(text)) warnings.add('sms_code');
  if (ASKS_SECRET.test(text)) warnings.add('secret_request');
  if (PASSWORD.test(text)) warnings.add('password');
  return { blocked, warnings: [...warnings] };
}

/** The sentence shown to a sender whose message needs confirmation. */
export function warningMessage(warnings) {
  const labels = warnings.map(key => WARNING_LABELS[key]).filter(Boolean);
  return `Сообщение похоже на ${labels.join(', ')}. Никогда не отправляй пароли, коды из SMS, номера телефонов и карт людям, которых не знаешь лично. Всё равно отправить?`;
}
