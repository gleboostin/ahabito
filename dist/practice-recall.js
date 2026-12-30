import { reviewQuestions } from './review-content.js';
import { getRecapQuestions } from './recap-content.js';
import { generationPrompt } from './question-wording.js';

// These additional checks are reviewed against explicit passages. They are not
// made by negating arbitrary sentences (which can change a theorem's scope).
const extensions = {
  'algebra-7-linear-equations': [
    {
      excerpt: 'Меняется знак переносимого слагаемого, а не всей стороны.',
      prompt: 'Что меняется при переносе слагаемого в другую часть уравнения?',
      options: ['Знак только переносимого слагаемого', 'Знаки всех слагаемых в обеих частях', 'Только знак неизвестного x'],
      answer: 0,
      explanation: 'Перенос — это прибавление противоположного слагаемого к обеим частям. Поэтому меняется знак переносимого слагаемого; остальные слагаемые сохраняют свои знаки.',
    },
    {
      excerpt: 'Если b ≠ 0, решений нет; если b = 0, подходят все действительные числа.',
      prompt: 'После верных преобразований получилось 0x = 0. Что это означает?',
      options: ['Подходит любое действительное число', 'Подходит только x = 0', 'Решений нет'],
      answer: 0,
      explanation: 'Равенство 0 · x = 0 выполняется при любом действительном x. Делить обе части на ноль нельзя.',
    },
    {
      excerpt: 'Для дробей с числовыми знаменателями умножь обе части на общий знаменатель, причём умножается каждое слагаемое.',
      prompt: 'Чтобы убрать числовые знаменатели, обе части уравнения умножают на общий ненулевой знаменатель. Какие слагаемые нужно умножить?',
      options: ['Каждое слагаемое обеих частей', 'Только слагаемые, записанные дробью', 'Только слагаемые с неизвестным'],
      answer: 0,
      explanation: 'На общий знаменатель умножают обе части целиком. По распределительному закону множитель получает каждое слагаемое, в том числе целые числа.',
    },
  ],
  'algebra-8-square-roots': [
    {
      excerpt: 'Поэтому √(b²) — модуль b.',
      prompt: 'Как записать √(b²), чтобы равенство было верным для любого действительного b?',
      options: ['|b|', 'b', '−b'],
      answer: 0,
      explanation: '√(b²) = |b|. При отрицательном b результат равен −b, при неотрицательном — b. Модуль учитывает оба случая.',
    },
    {
      excerpt: 'Для суммы √a+√b корни извлекают отдельно; объединять её в √(a+b) в общем случае нельзя.',
      prompt: 'Можно ли для любых неотрицательных a и b заменить √a + √b на √(a + b)?',
      options: ['Нет, такого общего правила нет', 'Да, для любых a и b', 'Да, если a и b положительные'],
      answer: 0,
      explanation: 'В общем случае корни из суммы и сумма корней различаются. Например, √1 + √1 = 2, а √(1 + 1) = √2.',
    },
  ],
};

const hash = text => {
  let value = 2166136261;
  for (const letter of String(text)) value = Math.imul(value ^ letter.charCodeAt(0), 16777619);
  return value >>> 0;
};
const normalized = text => String(text).normalize('NFKC').toLowerCase().replace(/[−–—]/gu, '-').replace(/\s+/gu, ' ').trim();
const fingerprint = question => normalized(generationPrompt(question)).replace(/\d+(?:[.,]\d+)?/gu, '#');
const validQuestion = question => typeof question?.prompt === 'string' && typeof question.explanation === 'string'
  && Array.isArray(question.options) && question.options.length >= 2 && question.options.length <= 4
  && question.options.every(option => typeof option === 'string' && option.trim())
  && new Set(question.options).size === question.options.length
  && Number.isInteger(question.answer) && question.answer >= 0 && question.answer < question.options.length;

function conceptual(question) {
  if (!validQuestion(question)) return false;
  const identity = generationPrompt(question);
  // Existing authored questions remain authoritative. Include applying a
  // definition to a described configuration, not only sentences beginning with
  // "Что такое". Numerical calculations stay in the practice blocks.
  if (!/(?:что|как(?:ой|ое|ая|ие| называется| формулируется)|почему|верно ли|обязательно ли|в каком случае|когда|сколько)/iu.test(identity)) return false;
  const answer = question.options[question.answer].trim();
  const bareNumber = /^[−+\-]?\d+(?:[.,]\d+)?\s*(?:°|см(?:²|³)?|м(?:²|³)?|%)?$/u.test(answer);
  return !bareNumber || (/^Сколько\s/u.test(identity) && !/\d/u.test(identity));
}

function theorySources(lesson) {
  return [
    { field: 'theory.body', text: lesson.theory?.body },
    ...(lesson.theory?.sections || []).map((section, index) => ({ field: `theory.sections.${index}.body`, text: section.body })),
  ];
}

function additionalConcepts(lesson) {
  const sources = theorySources(lesson);
  return (extensions[lesson.id] || []).flatMap((question, index) => {
    const passage = sources.find(source => typeof source.text === 'string' && source.text.includes(question.excerpt));
    if (!passage) return [];
    const { excerpt, ...content } = question;
    return [{ ...content, recallFocus: 'reviewed-concept', source: { lessonId: lesson.id, field: passage.field, excerpt, answerText: content.options[content.answer], derivedFrom: 'reviewed-concept' }, conceptId: `extension:${index}` }];
  });
}

/**
 * Return three checks of different authored concepts when enough are available.
 * A null result deliberately asks the caller to retain its reviewed fallback;
 * we do not invent additional facts or claim three formats are three concepts.
 * This bank is used only by new recipe revisions, never by legacy transcripts.
 */
export function buildRecallPractice(lesson, seed = 0) {
  if (!lesson?.id) return null;
  let rule;
  try { rule = getRecapQuestions(lesson, 0)[0]; } catch { return null; }
  if (!validQuestion(rule)) return null;
  const ruleAnswer = normalized(rule.options[rule.answer]);
  const authored = [
    ...(lesson.questions || []).map((question, index) => ({ question, bank: 'base', index })),
    ...(reviewQuestions[lesson.id] || []).map((question, index) => ({ question, bank: 'review', index })),
  ].filter(({ question }) => conceptual(question)).map(({ question, bank, index }) => ({
    ...question, recallFocus: 'authored-concept', conceptId: `${bank}:${index}`,
    source: { ...question.source, lessonId: lesson.id, authoredBank: bank, authoredIndex: index, derivedFrom: 'authored-concept' },
  }));
  const candidates = [...additionalConcepts(lesson), ...authored]
    .filter(question => normalized(question.options[question.answer]) !== ruleAnswer)
    .sort((a, b) => {
      // Reviewed definitions come before contextual applications. The seed
      // rotates alternatives within each group on a new session.
      const priority = (question => question.recallFocus === 'reviewed-concept' ? 0 : /\d/u.test(generationPrompt(question)) ? 2 : 1);
      return priority(a) - priority(b) || hash(`${seed}:${a.conceptId}`) - hash(`${seed}:${b.conceptId}`);
    });
  const chosen = [], seen = new Set([fingerprint(rule)]);
  for (const candidate of candidates) {
    const key = fingerprint(candidate);
    if (seen.has(key)) continue;
    seen.add(key); chosen.push(candidate);
    if (chosen.length === 2) break;
  }
  if (chosen.length < 2) return null;
  return [{ ...rule, recallFocus: 'rule-gap' }, ...chosen].map((question, index) => {
    const shift = hash(`${seed}:${lesson.id}:${index}:options`) % question.options.length;
    return {
      ...question,
      options: [...question.options.slice(shift), ...question.options.slice(0, shift)],
      answer: (question.answer - shift + question.options.length) % question.options.length,
      inputMode: 'choice', kind: 'theory', bank: 'rule', recallIndex: index,
    };
  });
}
