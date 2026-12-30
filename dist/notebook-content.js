import { learnerGuide } from './learner-guides.js';
import { notebookExamples as examples } from './pack/index.js';

// Split only complete sentences/newlines. Decimal dots and common abbreviations
// remain intact; coordinates and formula punctuation are never rewritten.
export function notebookLines(value) {
  const text = String(value ?? '').trim();
  if (!text) return [];
  const lines = []; let start = 0;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    const newline = char === '\n';
    const sentenceEnd = /[.!?]/.test(char) && (i === text.length - 1 || /\s/.test(text[i + 1]));
    if (!newline && !sentenceEnd) continue;
    if (char === '.') {
      const before = text.slice(start, i + 1);
      const next = text.slice(i + 1).trimStart();
      if (/(?:\b(?:e|i)\.g\.|(?:^|\s)(?:т|е|д|п|рис|см|мм|дм|м|км|с|мин|ч|руб|г|кг|им|др|стр)\.)$/iu.test(before) && next && !/^[А-ЯЁA-Z]/u.test(next)) continue;
    }
    const line = text.slice(start, newline ? i : i + 1).trim();
    if (line) lines.push(line);
    start = i + 1;
  }
  const tail = text.slice(start).trim();
  if (tail) lines.push(tail);
  return lines;
}

function geometryCondition(prompt) {
  const sentences = notebookLines(prompt);
  const task = /^(?:Найди|Вычисли|Определи|Докажи|Докажите|Сколько|Чему|Какой|Какая|Какие|Почему|Как(?:\s|$)|Каков|Является|Могут|Может|Что(?:\s|$)|Укажи|Вырази|Упрости|Реши|Построй|Верно)/u;
  const index = sentences.findIndex(sentence => task.test(sentence));
  const final = index < 0 ? sentences.length - 1 : index;
  return {
    given: sentences.slice(0, final),
    find: sentences.slice(final).join(' '),
    findLabel: /Докажи|Докажите/u.test(sentences[final] ?? '') ? 'Доказать'
      : /Почему/u.test(sentences[final] ?? '') ? 'Объяснить'
      : /^(?:Найди|Вычисли|Сколько|Чему|Каков)/u.test(sentences[final] ?? '') ? 'Найти' : 'Определить',
  };
}

/** A concrete notebook record, not an automatic mathematical solver. */
export function notebookExample(lesson) {
  if (!lesson || !Array.isArray(lesson.questions) || !lesson.questions.length) return null;
  const guide = learnerGuide(lesson)?.example;
  const previous = examples.get(lesson.id);
  const authored = guide ? { ...(previous?.questionIndex === guide.questionIndex || (previous && !previous.questionIndex && !guide.questionIndex) ? previous : {}), ...guide } : previous;
  const question = lesson.questions[authored?.questionIndex ?? 0];
  if (!question || typeof question.prompt !== 'string' || !question.prompt.trim() || !Array.isArray(question.options) || typeof question.explanation !== 'string' || !question.explanation.trim() || !Number.isInteger(question.answer) || question.answer < 0 || question.answer >= question.options.length) return null;
  const prompt = question.prompt;
  const geometry = lesson.subject === 'geometry' ? geometryCondition(prompt) : {};
  const { questionIndex: _index, ...presentation } = authored ?? {};
  // A recognition question needs its listed alternatives to remain self-contained.
  const needsChoices = /(?:Как(?:ой|ая|ое|ие)|Кто из|Что из|Выбери|Укажи|Среди)/iu.test(prompt);
  return {
    prompt,
    ...geometry,
    steps: notebookLines(question.explanation).map(write => ({ write })),
    answer: String(question.options[question.answer]),
    ...presentation,
    ...(presentation.steps ? { steps: presentation.steps.map(item => ({ ...item })) } : {}),
    ...(presentation.given ? { given: [...presentation.given] } : {}),
    ...(needsChoices ? { choices: [...question.options] } : {}),
    curated: !!authored,
    question,
  };
}
