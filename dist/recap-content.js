import { reviewQuestions } from './review-content.js';
import { recapSelections } from './pack/index.js';

// Rule/definition rows live in the content pack: id|correct phrase|distractors.
const selections = new Map(
  recapSelections
    .flatMap(group => group.split('\n'))
    .map(row => { const [id, correct, ...distractors] = row.split('|'); return [id, { correct, distractors }]; })
);

function normaliseRound(round) {
  return Number.isSafeInteger(round) && round >= 0 ? round : 0;
}

function rotateQuestion(question, round) {
  const shift = round % question.options.length;
  return {
    ...question,
    options: [...question.options.slice(shift), ...question.options.slice(0, shift)],
    answer: (question.answer - shift + question.options.length) % question.options.length,
  };
}

function phraseIndex(text, phrase) {
  // Russian words must be matched whole: "число" is not "числовой", and
  // "равновозможны" is not "равновозможных". The same guard protects symbols
  // embedded in longer variable names and digits embedded in other numbers.
  const word = /[\p{L}\p{N}]/u;
  let index = text.indexOf(phrase);
  while (index >= 0) {
    const left = index > 0 ? text[index - 1] : '';
    const right = text[index + phrase.length] || '';
    if (!(word.test(phrase[0]) && word.test(left)) &&
        !(word.test(phrase.at(-1)) && word.test(right))) return index;
    index = text.indexOf(phrase, index + phrase.length);
  }
  return -1;
}

function theoryQuestion(lesson, round) {
  const selection = selections.get(lesson.id);
  if (!selection) throw new Error(`Recap theory is not authored for ${lesson.id}`);
  const sources = [
    { field: 'theory.body', text: lesson.theory?.body },
    ...(lesson.theory?.sections || []).map((section, index) => ({ field: `theory.sections.${index}.body`, text: section.body })),
  ];
  const source = sources.find(source => typeof source.text === 'string' && phraseIndex(source.text, selection.correct) >= 0);
  if (!source) throw new Error(`Recap rule needs review after theory changed: ${lesson.id} / ${selection.correct}`);
  // An exclamation mark may be a factorial ("k! размещениям"), not a sentence.
  const sentences = source.text.split(/(?<=[.?])\s+/u);
  const sentenceIndex = sentences.findIndex(sentence => phraseIndex(sentence, selection.correct) >= 0);
  // Retain the introduction and conditions, not just the final formula.
  // This also keeps pronouns ("их сумма") and variables (R, r, d) defined.
  // The first matching sentence is used, so the preceding text cannot contain
  // the exact answer phrase. Later sentences are omitted to avoid giving it away.
  const excerpt = sentences.slice(0, sentenceIndex + 1).join(' ');
  const gap = phraseIndex(excerpt, selection.correct);
  const options = [selection.correct, ...selection.distractors];
  const seed = [...lesson.id].reduce((sum, char) => sum + char.codePointAt(0), 0);
  return rotateQuestion({
    id: `recap:${lesson.id}:${round}:theory`,
    kind: 'theory',
    prompt: `Вспомни правило и заполни пропуск:\n${excerpt.slice(0, gap)}___${excerpt.slice(gap + selection.correct.length)}`,
    options,
    answer: 0,
    explanation: excerpt,
    hint: `Вспомни основное правило темы «${lesson.title}». Если оно пока не вспоминается, разберём его ещё раз.`,
    source: { lessonId: lesson.id, field: source.field, excerpt, answerText: selection.correct },
  }, (seed % options.length + round % options.length) % options.length);
}

/**
 * A short prerequisite retrieval check: one rule, then one application.
 * Round 0 starts with the first (introductory) review item, not the task just
 * answered in the lesson. Retries rotate through the review and base banks and
 * rotate option positions without changing the underlying correct answer.
 * This is a finite authored bank: after its unique items are exhausted, they
 * repeat. Two answers are a progression check, not a guarantee of mastery.
 * Future lessons must add an explicit rule selection instead of silently
 * receiving an unrelated generic question.
 */
export function getRecapQuestions(lesson, round = 0) {
  if (!lesson?.id) throw new TypeError('A lesson is required for recap questions');
  const attempt = normaliseRound(round);
  const review = reviewQuestions[lesson.id] || [];
  const base = lesson.questions || [];
  const bank = [];
  const seen = new Set();
  for (let index = 0; index < Math.max(review.length, base.length); index += 1) {
    for (const question of [review[index], base[index]]) {
      if (question && !seen.has(question.prompt)) {
        bank.push(question);
        seen.add(question.prompt);
      }
    }
  }
  if (!bank.length) throw new Error(`Recap practice is not authored for ${lesson.id}`);
  const practice = bank[attempt % bank.length];
  return [
    theoryQuestion(lesson, attempt),
    rotateQuestion({ ...practice, id: `recap:${lesson.id}:${attempt}:practice`, kind: 'practice' }, attempt),
  ];
}
