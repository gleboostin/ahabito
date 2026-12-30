// These earlier prompts are internal generation identities, never display copy.
// Keep saved exercise numbers, answer formats and retry choices stable when
// editing wording: existing transcripts store a seed and answers, not questions.
const previousPrompts = new Map([
  ['При каких x дробь 1/[x(x − 2)] не определена?', 'Какие x запрещены для 1/[x(x − 2)]?'],
  ['При каких x выражение 1/x : [(x − 2)/(x + 1)] не определено?', 'Для 1/x : [(x − 2)/(x + 1)] какие x запрещены?'],
  ['При каких x выражение (1 + 1/x) : (1 − 1/x) не определено?', 'Какие x запрещены в (1 + 1/x) : (1 − 1/x)?'],
  ['При каком значении x дробь 3/(x−4) не определена?', 'Какое значение запрещено для 3/(x−4)?'],
  ['При каких x выражение 1/x : (x−3)/2 не определено?', 'Какие x запрещены в 1/x : (x−3)/2?'],
  ['При каких x дробь 1/[x(x+2)] не определена?', 'Какие x запрещены для 1/[x(x+2)]?'],
  ['При каком x функция y = 4/(x + 6) − 1 не определена?', 'Какое x запрещено для y = 4/(x + 6) − 1?'],
  ['Какие значения x не входят в область допустимых значений уравнения 1/(x − 3) + 1/(x + 2) = 0?', 'Какие значения запрещены в 1/(x − 3) + 1/(x + 2) = 0?'],
]);

export const generationPrompt = question => previousPrompts.get(question?.prompt) ?? question?.prompt ?? '';

// Retain a previously accepted full answer in saved free-text submissions.
export const previousAcceptedAnswers = question => question?.prompt === 'Может ли точка (0;3) принадлежать y=5/x?'
  && question.options?.[question.answer] === 'Нет, при x=0 функция не определена' ? ['Нет, x=0 запрещено'] : [];
