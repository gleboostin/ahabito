import { generateQuestionVariant } from './exercise-variants.js';
import { reviewQuestions } from './review-content.js';
import { buildAlgebraPractice } from './practice-algebra.js';
import { buildGeometryPractice } from './practice-geometry.js';

// This generator is revisioned by the course engine. Legacy saved questions
// continue to use exercise-variants.js unchanged.
const hash = text => { let value = 2166136261; for (const char of String(text)) value = Math.imul(value ^ char.charCodeAt(0), 16777619); return value >>> 0; };
const formatNumber = value => String(Number(value.toFixed(8))).replace('.', ',');
function random(seed) {
  let value = hash(seed);
  return () => { value += 0x6D2B79F5; let t = value; t = Math.imul(t ^ t >>> 15, t | 1); t ^= t + Math.imul(t ^ t >>> 7, t | 61); return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
function convert(lesson, result, context, salt) {
  const numeric = typeof result.value === 'number';
  if (numeric && !Number.isFinite(result.value)) throw new Error(`Invalid practice answer: ${lesson.id}`);
  const answer = numeric ? formatNumber(result.value) : String(result.value);
  const options = [answer];
  const distractors = numeric
    ? [...(result.distractors || []), result.value + 1, result.value - 1, result.value + 2, -result.value]
    : (result.choices || []);
  for (const value of distractors) {
    if (numeric && !Number.isFinite(value)) continue;
    const option = numeric ? formatNumber(value) : String(value);
    if (!options.includes(option)) options.push(option);
    if (options.length === 4) break;
  }
  if (options.length < 2) throw new Error(`Missing practice alternatives: ${lesson.id}`);
  const correct = context.int(0, options.length - 1);
  [options[0], options[correct]] = [options[correct], options[0]];
  return {
    prompt: result.prompt, options, answer: correct,
    inputMode: context.hard ? 'text' : 'choice',
    expectedAnswer: String(result.value), acceptedAnswers: [...new Set([answer, String(result.value), ...(result.acceptedAnswers || [])])],
    answerSpec: { kind: numeric ? 'number' : 'short-answer', value: result.value, unit: result.unit || '' },
    inputHint: result.inputHint || (numeric ? 'Запиши итог. Деление: /, умножение: *, степень: ^, корень: sqrt(...).' : 'Запиши краткий ответ словами.'),
    explanation: result.explanation, hint: result.hint || 'Определи, что дано и что нужно найти. Примени правило этой темы.',
    solutionExample: (result.steps || [result.explanation]).join('\n'),
    practiceLabel: result.label || 'Примени правило',
    ...(result.diagram ? { practiceDiagram: result.diagram } : {}),
    ...(result.diagramPrompt ? { diagramPrompt: result.diagramPrompt } : {}),
    source: { book: lesson.source?.book, paragraphs: [...(lesson.source?.paragraphs || [])], generated: true, adaptation: 'Новая задача по учебному приёму темы; условие и числа адаптированы.' },
    variant: { id: `practice-r1:${lesson.id}:${hash(salt)}`, kind: 'parameterized', family: `practice:${result.format}`, format: result.format, revision: 1, seed: String(context.seed), facts: result.facts },
  };
}

export function generateDiverseQuestion(lesson, originalQuestion, seed, { difficulty = 'easy', index = 0, recipeIndex = index, retryAttempt = 0 } = {}) {
  const hard = difficulty === 'hard';
  const slot = ((recipeIndex % 4) + 4) % 4;
  const salt = `${lesson.id}:${seed}:${index}:${difficulty}:recipes1`;
  const rng = random(salt);
  const int = (min, max) => min + Math.floor(rng() * (max - min + 1));
  const context = { lesson, seed, a: int(2, 9), b: int(2, 9), x: int(2, 12), hard, index, recipeIndex: slot, int, pick: values => values[int(0, values.length - 1)] };
  // Retain genuine explanations/proofs from the textbook bank. A numeric
  // recipe must not replace a topic's only extended reasoning exercise.
  const authored = hard && slot === 3 ? generateQuestionVariant(lesson, originalQuestion, seed, { difficulty, index, preserveAuthored: true, retryAttempt }) : null;
  if (authored?.inputMode === 'written') return { ...authored, practiceLabel: 'Объясни и обоснуй', variant: { ...authored.variant, format: 'reasoning', revision: 1 } };
  const result = (lesson.subject === 'geometry' ? buildGeometryPractice : buildAlgebraPractice)(context);
  if (result) return convert(lesson, result, context, salt);

  // Other topics mix the authored subskills with generated practice. Never
  // invent an inverse problem by blindly swapping numbers in a statement.
  const bank = [...lesson.questions.slice(0, 3), ...(reviewQuestions[lesson.id] || []).slice(0, 3)];
  const authoredIndex = hard ? [null, 2, 4, 5][slot] : [null, 0, null, 1][slot];
  if (authoredIndex !== null) {
    const q = generateQuestionVariant(lesson, bank[authoredIndex] || originalQuestion, seed, { difficulty, index, preserveAuthored: true, retryAttempt });
    return { ...q, practiceLabel: q.inputMode === 'written' ? 'Объясни и обоснуй' : 'Примени правило', variant: { ...q.variant, format: 'authored-application', revision: 1 } };
  }
  const generated = generateQuestionVariant(lesson, originalQuestion, seed, { difficulty, index });
  if (!hard && slot === 2) {
    // A judgment about a proposed result requires solving/checking the stated
    // condition. The drawing receives only that original condition.
    const correct = int(0, 1) === 1;
    const wrongIndices = generated.options.map((_, i) => i).filter(i => i !== generated.answer);
    const proposedIndex = correct ? generated.answer : context.pick(wrongIndices);
    const q = convert(lesson, {
      prompt: `${generated.prompt}\nУченик получил ответ «${generated.options[proposedIndex]}». Верен ли этот ответ?`,
      value: correct ? 'Да' : 'Нет', choices: ['Да', 'Нет'],
      explanation: `${correct ? 'Да, ответ верен.' : 'Нет, этот ответ неверен.'} ${generated.explanation}`,
      hint: 'Реши задачу или проверь ответ подстановкой. Затем сравни результаты.',
      format: 'check-result', label: 'Проверь ответ', diagramPrompt: generated.prompt,
    }, context, salt);
    return { ...q, ...(generated.practiceDiagram ? { practiceDiagram: generated.practiceDiagram } : {}), variant: { ...q.variant, family: generated.variant?.family, facts: generated.variant?.facts } };
  }
  return { ...generated, practiceLabel: 'Найди значение', variant: { ...generated.variant, format: 'calculate', revision: 1 } };
}
