import { reviewQuestions } from './review-content.js';
import { getRecapQuestions } from './recap-content.js';
import { generateQuestionVariant } from './exercise-variants.js';
import { evaluateAnswer } from './answer-check.js';
import { generateDiverseQuestion } from './practice-variety.js';
import { buildRecallPractice } from './practice-recall.js';

const LEGACY_VERSION = 1;
const MAX_EVENTS = 20000;
const choiceIsValid = (choice, question) => Number.isInteger(choice) && choice >= 0 && choice < question.options.length;
const cleanText = text => String(text || '').replace(/\s+/g, ' ').trim();

// A reader owns its reconstructed answers. Keep replay indexes outside the
// course so saved fields cannot supply them and public transitions stay immutable.
const replayContext = () => ({ attempts: new Map(), failedRounds: new Set() });
function appendAnswer(course, answer, replay) {
  if (!replay) return [...course.answers, answer];
  course.answers.push(answer);
  replay.attempts.set(answer.baseQuestionId, (replay.attempts.get(answer.baseQuestionId) || 0) + 1);
  if (answer.reinforcing && (!answer.correct || answer.helped)) replay.failedRounds.add(answer.round);
  return course.answers;
}

/** The six existing examples stay distinct; the seventh question recalls the rule. */
function legacyCoursePlan(lesson) {
  if (!lesson?.id || !lesson.theory || !Array.isArray(lesson.questions)) return null;
  const base = lesson.questions.slice(0, 3), review = reviewQuestions[lesson.id]?.slice(0, 3);
  let rule;
  try { rule = getRecapQuestions(lesson, 0)?.[0]; } catch { return null; }
  const questionBank = [...base, ...(review || []), rule];
  if (base.length !== 3 || review?.length !== 3 || !rule
      || questionBank.some(question => !question || !cleanText(question.prompt)
        || !Array.isArray(question.options) || question.options.length < 2
        || new Set(question.options).size !== question.options.length
        || !choiceIsValid(question.answer, question) || !cleanText(question.explanation))
      || new Set(questionBank.map(question => cleanText(question.prompt))).size !== 7) return null;

  const theory = lesson.theory;
  const sections = (theory.sections || []).map(section => ({ ...section }));
  // Introduce the first detailed rule before the first exercise. Every authored
  // section appears once, in order; the final stage includes the worked example.
  const stageSections = [
    [{ heading: theory.heading || lesson.title, body: theory.body }, ...sections.slice(0, 1)],
    sections.slice(1, 2),
    sections.slice(2),
  ];
  const titles = ['Основное правило', 'Разберём подробнее', 'Применяем и проверяем'];
  const blocks = titles.map((title, index) => ({
    id: `${lesson.id}:block:${index}`, index, title,
    sections: stageSections[index],
    formula: index === 0 ? theory.formula || '' : '',
    example: index === 2 ? theory.example || '' : '',
    mistakes: index === 2 ? [...(lesson.mistakes || [])] : [],
    questionCount: 2,
  }));
  const steps = [];
  for (let index = 0; index < 3; index++) {
    steps.push({ id: `${lesson.id}:theory:${index}`, type: 'theory', blockIndex: index });
    for (const [bank, question] of [['base', base[index]], ['review', review[index]]]) {
      const id = `${lesson.id}:course:${bank}:${index}`;
      steps.push({ id, type: 'question', blockIndex: index, question: {
        ...question, options: [...question.options], id, kind: 'practice', bank,
      } });
    }
  }
  const id = `${lesson.id}:course:rule`;
  steps.push({ id, type: 'question', blockIndex: 2,
    question: { ...rule, options: [...rule.options], id, kind: 'theory', bank: 'rule' } });
  return { version: LEGACY_VERSION, lessonId: lesson.id, blocks, steps, questionCount: 7, totalQuestions: 7, distinctQuestions: 7 };
}



function legacyInitialCourse(lessonId) {
  return {
    version: LEGACY_VERSION, lessonId, events: [], phase: 'theory', stepIndex: 0,
    round: 0, reinforcing: false, selected: null, checked: false, helped: false,
    answers: [], errors: 0, helpRequests: 0,
  };
}

function legacyCreateCourse(lesson) {
  return legacyCoursePlan(lesson) ? legacyInitialCourse(lesson.id) : null;
}

function legacyStepsFor(course, plan) {
  if (!course.reinforcing) return plan.steps;
  return [plan.steps.at(-1), ...plan.steps.filter(step => step.question?.bank === 'review')];
}

function legacyStepFor(course, plan, replay) {
  const steps = legacyStepsFor(course, plan);
  const step = steps[Math.min(course.stepIndex, steps.length - 1)];
  if (!step) return null;
  const block = plan.blocks[step.blockIndex];
  const completedAttempt = course.phase !== 'question' && course.answers.at(-1)?.baseQuestionId === step.question?.id;
  const attempts = step.question ? replay ? replay.attempts.get(step.question.id) || 0
    : course.answers.filter(answer => answer.baseQuestionId === step.question.id).length : 0;
  const attempt = Math.max(0, attempts - (completedAttempt ? 1 : 0));
  let question = null;
  if (step.question) {
    const offset = attempt % step.question.options.length;
    question = {
      ...step.question, id: `${step.question.id}:attempt:${attempt}`,
      options: [...step.question.options.slice(offset), ...step.question.options.slice(0, offset)],
      answer: (step.question.answer - offset + step.question.options.length) % step.question.options.length,
    };
  }
  return {
    ...block, ...step, id: question?.id || step.id, question,
    blockTitle: block.title, blockIndex: step.blockIndex, blocks: plan.blocks,
    title: step.type === 'theory' ? block.title : question.kind === 'theory' ? 'Вспомни главное правило' : 'Задание',
    questionNumber: step.type === 'question' ? steps.slice(0, course.stepIndex + 1).filter(item => item.type === 'question').length : 0,
    totalQuestions: course.reinforcing ? 4 : 7, distinctQuestions: 7,
    totalSteps: steps.length, repeated: attempt > 0 || course.reinforcing,
    reinforcing: course.reinforcing, attempt,
  };
}

function legacyCurrentCourseStep(course, lesson) {
  const plan = legacyCoursePlan(lesson);
  return plan && course?.lessonId === lesson.id ? legacyStepFor(course, plan) : null;
}

/** Replay one legal action; correctness is always computed from the actual bank. */
function legacyTransition(course, event, plan, replay) {
  if (!event || typeof event.type !== 'string') return null;
  const current = legacyStepFor(course, plan, replay);
  if (!current || event.stepId !== current.id) return null;
  if (event.type === 'theory') {
    if (course.phase !== 'theory' || current.type !== 'theory') return null;
    return { ...course, phase: 'question', stepIndex: course.stepIndex + 1, selected: null, checked: false, helped: false };
  }
  if (event.type === 'answer' || event.type === 'help') {
    if (course.phase !== 'question' || !current.question) return null;
    const helped = event.type === 'help';
    if (!helped && !choiceIsValid(event.choice, current.question)) return null;
    const choice = helped ? null : event.choice;
    const correct = !helped && choice === current.question.answer;
    const answer = {
      questionId: current.question.id, baseQuestionId: legacyStepsFor(course, plan)[course.stepIndex].question.id,
      choice, correct, helped, round: course.round, reinforcing: course.reinforcing,
    };
    return {
      ...course, phase: correct ? 'feedback' : 'repair', selected: choice, checked: true, helped,
      answers: appendAnswer(course, answer, replay), errors: course.errors + (!correct && !helped ? 1 : 0),
      helpRequests: course.helpRequests + (helped ? 1 : 0),
    };
  }
  if (event.type === 'next') {
    if (course.phase !== 'feedback' || !course.answers.at(-1)?.correct) return null;
    const sequence = legacyStepsFor(course, plan);
    if (course.stepIndex + 1 < sequence.length) {
      const stepIndex = course.stepIndex + 1;
      return { ...course, stepIndex, phase: sequence[stepIndex].type, selected: null, checked: false, helped: false };
    }
    const needsReinforcement = course.reinforcing
      ? replay ? replay.failedRounds.has(course.round)
        : course.answers.some(answer => answer.reinforcing && answer.round === course.round && (!answer.correct || answer.helped))
      : course.errors + course.helpRequests > 0;
    return { ...course, phase: needsReinforcement ? 'reinforcement' : 'ready', selected: null, checked: false, helped: false };
  }
  if (event.type === 'retry') {
    if (course.phase === 'repair') return { ...course, phase: 'question', selected: null, checked: false, helped: false };
    if (course.phase === 'reinforcement') return {
      ...course, phase: 'question', stepIndex: 0, round: course.round + 1,
      reinforcing: true, selected: null, checked: false, helped: false,
    };
    return null;
  }
  if (event.type === 'resolve' && course.phase === 'reinforcement' && plan.steps.filter(step => step.question).every(step => course.answers.some(answer => answer.baseQuestionId === step.question.id && answer.correct && !answer.helped))) return { ...course, phase: 'ready' };
  if (event.type === 'complete' && course.phase === 'ready') return { ...course, phase: 'complete' };
  return null;
}

/** Saved phase, scores and mastery flags are not evidence; replay the transcript. */
function legacyReadCourse(raw, lesson) {
  const plan = legacyCoursePlan(lesson);
  if (!plan || !raw || raw.version !== LEGACY_VERSION || raw.lessonId !== lesson.id
      || !Array.isArray(raw.events) || raw.events.length > MAX_EVENTS) return null;
  let course = legacyInitialCourse(lesson.id);
  const events = [], replay = replayContext();
  for (const rawEvent of raw.events) {
    const next = legacyTransition(course, rawEvent, plan, replay);
    if (!next) return null;
    const event = { type: rawEvent.type, stepId: rawEvent.stepId };
    if (event.type === 'answer') event.choice = rawEvent.choice;
    events.push(event);
    course = next;
  }
  course.events = events;
  if (course.phase === 'question') {
    const question = legacyStepFor(course, plan, replay).question;
    course.selected = choiceIsValid(raw.selected, question) ? raw.selected : null;
  }
  return course;
}

function legacyApply(course, lesson, type, questionId, choice) {
  const valid = legacyReadCourse(course, lesson);
  if (!valid || valid.events.length >= MAX_EVENTS) return course;
  const plan = legacyCoursePlan(lesson), current = legacyStepFor(valid, plan);
  if (questionId !== undefined && questionId !== current.id) return course;
  const event = { type, stepId: current.id };
  if (type === 'answer') event.choice = choice === undefined ? valid.selected : choice;
  const next = legacyTransition(valid, event, plan);
  return next ? { ...next, events: [...valid.events, event] } : course;
}

function legacyContinueCourseTheory(course, lesson) { return legacyApply(course, lesson, 'theory'); }
function legacySelectCourseAnswer(course, choice, lesson, questionId) {
  const valid = legacyReadCourse(course, lesson);
  if (!valid || valid.phase !== 'question') return course;
  const question = legacyCurrentCourseStep(valid, lesson).question;
  return question.id === questionId && choiceIsValid(choice, question) ? { ...valid, selected: choice } : course;
}
function legacyCheckCourse(course, lesson, questionId) { return legacyApply(course, lesson, 'answer', questionId); }
function legacyHelpCourse(course, lesson, questionId) { return legacyApply(course, lesson, 'help', questionId); }
function legacyAdvanceCourse(course, lesson, questionId) { return legacyApply(course, lesson, 'next', questionId); }
function legacyRetryCourse(course, lesson) { const valid = legacyReadCourse(course, lesson); return legacyApply(course, lesson, valid?.phase === 'reinforcement' ? 'resolve' : 'retry'); }
function legacyCompleteCourse(course, lesson) { return legacyApply(course, lesson, 'complete'); }

/** A complete transcript provides seven independent checks, not a retention claim. */
function legacyCourseEvidence(course, lesson) {
  const valid = legacyReadCourse(course, lesson);
  if (!valid || valid.phase !== 'complete') return null;
  const plan = legacyCoursePlan(lesson);
  const questionIds = plan.steps.filter(step => step.question).map(step => step.question.id);
  const answers = questionIds.map(questionId => {
    const attempt = valid.answers.findLast(answer => answer.baseQuestionId === questionId && answer.correct && !answer.helped);
    return attempt ? { questionId, correct: true, helped: false } : null;
  });
  if (answers.some(answer => !answer)) return null;
  return {
    version: LEGACY_VERSION, answers, firstAttemptCorrect: questionIds.filter(questionId => {
      const attempt = valid.answers.find(answer => answer.baseQuestionId === questionId);
      return attempt?.correct && !attempt.helped;
    }).length,
    totalQuestions: 7, distinctQuestions: 7, errors: valid.errors, helpRequests: valid.helpRequests,
    reinforcementRounds: valid.round, mastered: true,
  };
}

const VERSION = 2;
const cleanSeed = seed => (Number.isSafeInteger(seed) && seed >= 0 ? seed >>> 0 : 0);
function randomSeed() {
  if (globalThis.crypto?.getRandomValues) return globalThis.crypto.getRandomValues(new Uint32Array(1))[0];
  return Math.floor(Math.random() * 0x100000000);
}
const newChoiceValid = (choice, question) => ['text', 'written'].includes(question.inputMode)
  ? typeof choice === 'string' && choice.length <= (question.inputMode === 'written' ? 2000 : 240)
  : choiceIsValid(choice, question);
function rotate(question, count) {
  const shift = cleanSeed(count) % question.options.length;
  return { ...question, options: [...question.options.slice(shift), ...question.options.slice(0,shift)], answer: (question.answer-shift+question.options.length)%question.options.length };
}
function recallBank(lesson, seed) {
  const rule = getRecapQuestions(lesson, 0)[0];
  // Supplement the reviewed rule with authored conceptual questions when they
  // exist. Do not turn an arbitrary sentence or instruction into a truth claim.
  const conceptPrompt = /^(?:Что (?:такое|означает)|Как (?:называется|формулируется)|Как(?:ое|ие) (?:услови|правил|свойств|утвержден)|Какой признак|Какая формула|Почему|Верно ли|Обязательно ли|В каком случае|Когда(?:\s|[,:?]))/u;
  const base = lesson.questions || [], review = reviewQuestions[lesson.id] || [];
  const ordered = [base[1], review[1], base[0], review[0], base[2], review[2]];
  const concepts = [];
  const seen = new Set([rule.prompt]);
  for (const candidate of ordered) {
    if (!candidate || !conceptPrompt.test(candidate.prompt) || seen.has(candidate.prompt)) continue;
    // A numerical answer can be a legitimate formula, but a bare calculation
    // does not become a theory question just by appearing at the final stage.
    const answer = cleanText(candidate.options?.[candidate.answer]);
    if (!answer || /^[−+\-]?\d+(?:[.,]\d+)?\s*(?:°|см(?:²|³)?|м(?:²|³)?|%)?$/.test(answer)) continue;
    concepts.push({ ...candidate, options: [...candidate.options], inputMode: 'choice', recallFocus: 'authored-concept' });
    seen.add(candidate.prompt);
    if (concepts.length === 2) break;
  }
  const correct = rule.source?.answerText;
  const gapExcerpt = rule.prompt.slice(rule.prompt.indexOf('\n') + 1);
  if (!correct || !gapExcerpt.includes('___') || !rule.options.includes(correct)) throw new Error(`Missing reviewed recall rule: ${lesson.id}`);
  const distractors = rule.options.filter(option => option !== correct);
  const wrong = distractors[cleanSeed(seed) % distractors.length];
  const wrongExcerpt = gapExcerpt.replace('___', wrong);
  const excerpt = gapExcerpt.replace('___', correct);
  const repair = {
    prompt: `В записи правила есть ошибка:\n${wrongExcerpt}\nЧем нужно заменить фрагмент «${wrong}», чтобы исправить правило?`,
    options: [...rule.options], answer: rule.options.indexOf(correct),
    explanation: `Замени «${wrong}» на «${correct}». Правильная запись: ${excerpt}`,
    hint: 'Вспомни условие или определение из теории и проверь выделенный фрагмент.',
    source: { ...rule.source, derivedFrom: 'reviewed-rule', recallFormat: 'error-correction' },
    recallFocus: 'repair-rule',
  };
  const statement = {
    prompt: `Выбери правильную формулировку правила темы «${lesson.title}». Сохрани все условия.`,
    options: rule.options.map(option => gapExcerpt.replace('___', option)),
    answer: rule.options.indexOf(correct), explanation: excerpt,
    hint: 'Сравни различающийся фрагмент. Остальные условия в записях одинаковы.',
    source: { ...rule.source, derivedFrom: 'reviewed-rule', recallFormat: 'rule-recognition' },
    recallFocus: 'recognize-rule',
  };
  const supplements = [...concepts, repair, statement].slice(0, 2);
  return [{ ...rule, recallFocus: 'rule-gap' }, ...supplements].map((question, index) => ({
    ...rotate(question, seed + index), inputMode: 'choice', kind: 'theory', bank: 'rule', recallIndex: index,
  }));
}
/** Six stages retain the source theory and use deterministic question variants. */
export function coursePlan(lesson, seed=0, version=VERSION, recipeRevision=1, legacyStepCount=0) {
  if(version===LEGACY_VERSION) return legacyCoursePlan(lesson);
  if (![0, 1].includes(recipeRevision) || !Number.isInteger(legacyStepCount) || legacyStepCount < 0 || legacyStepCount > 14 || (!recipeRevision && legacyStepCount)) return null;
  if(!lesson?.id||!lesson.theory||!Array.isArray(lesson.questions)||lesson.questions.length<3||!reviewQuestions[lesson.id]?.length) return null;
  seed=cleanSeed(seed);
  const theory=lesson.theory, sections=(theory.sections||[]).map(section=>({...section}));
  const notebook=lesson.subject==='geometry'
    ? 'В тетради: сделай чертёж, запиши «Дано» и «Найти». Затем укажи правило, подставь значения и запиши ответ с единицами. В доказательстве объясняй каждый переход.'
    : 'В тетради: перепиши выражение или условие, укажи нужное правило и выполняй преобразования по одному на строке. Проверь допустимые значения и запиши итоговый ответ.';
  const blocks=[
    {title:'Основные правила',kind:'foundation',sections:[{heading:theory.heading||lesson.title,body:theory.body},...sections],formula:theory.formula||'',example:theory.example||'',notebook,questionCount:0},
    {title:'Простые задачи',kind:'easy',sections:[],questionCount:4},
    {title:'Примеры и частые ошибки',kind:'deeper',sections,formula:'',example:theory.example||'',mistakes:[...(lesson.mistakes||[])],notebook,questionCount:0},
    {title:'Самостоятельная работа',kind:'hard',sections:[],questionCount:4},
    {title:'Проверка теории',kind:'recall',sections:[],questionCount:3},
    {title:'Результат',kind:'result',sections:[],questionCount:0},
  ].map((block,index)=>({id:`${lesson.id}:stage:${index}`,index,formula:'',example:'',mistakes:[],...block}));
  const steps=[{id:`${lesson.id}:theory:foundation`,type:'theory',blockIndex:0}];
  const bank=[...lesson.questions.slice(0,3),...reviewQuestions[lesson.id].slice(0,3)];
  const authoredPrompts=new Set([bank[0],bank[3],bank[2],bank[5]].map(question=>question.prompt));
  const addPractice=(blockIndex,difficulty,index,original)=>{
    const id=`${lesson.id}:course:${difficulty}:${index}`;
    const preserveAuthored=difficulty==='easy'?index===1:index%2===1;
    const generate = recipeRevision ? generateDiverseQuestion : generateQuestionVariant;
    let variantIndex=index,question=generate(lesson,original,seed,{difficulty,index:variantIndex,recipeIndex:index,preserveAuthored});
    // Avoid accidental duplicate numerical examples within one session. Authored
    // fallback items remain honest finite content, rather than fake variants.
    for(let retry=1;retry<=24 && question.variant?.kind==='parameterized' && (authoredPrompts.has(question.prompt)||steps.some(step=>step.question?.prompt===question.prompt));retry++) {
      variantIndex=index+retry*4;
      question=generate(lesson,original,seed,{difficulty,index:variantIndex,recipeIndex:index,preserveAuthored});
    }
    steps.push({id,type:'question',blockIndex,originalQuestion:original,difficulty,variantIndex,...(recipeRevision ? {recipeIndex:index} : {}),preserveAuthored,question:{...question,id,kind:'practice',bank:difficulty,solutionRequested:difficulty==='hard'&&index%2===1}});
  };
  // Easier work begins with the first authored examples; advanced work follows the deeper theory.
  // Review-bank examples can require the later rules. Introduce those only after
  // the deeper explanation; initial practice stays with the introductory skill.
  for(let i=0;i<4;i++)addPractice(1,'easy',i,bank[0]);
  steps.push({id:`${lesson.id}:theory:deeper`,type:'theory',blockIndex:2});
  for(let i=0;i<4;i++)addPractice(3,'hard',i,bank[[2,2,5,5][i]]);
  let rules;
  try{rules=(recipeRevision ? buildRecallPractice(lesson,seed) : null)||recallBank(lesson,seed);}catch{return null;}
  for(let i=0;i<rules.length;i++) {
    const id=`${lesson.id}:course:rule:${i}`;
    steps.push({id,type:'question',blockIndex:4,question:{...rules[i],id}});
  }
  steps.push({id:`${lesson.id}:result`,type:'result',blockIndex:5});
  if (recipeRevision && legacyStepCount) {
    const previous = coursePlan(lesson, seed, VERSION, 0);
    if (!previous || legacyStepCount > previous.steps.length) return null;
    steps.splice(0, legacyStepCount, ...previous.steps.slice(0, legacyStepCount));
  }
  const questionCount=steps.filter(step=>step.question).length;
  return {version:VERSION,...(recipeRevision ? {recipeRevision, ...(legacyStepCount ? {legacyStepCount} : {})} : {}),lessonId:lesson.id,seed,blocks,steps,questionCount,totalQuestions:questionCount,distinctQuestions:new Set(steps.filter(step=>step.question).map(step=>step.question.prompt)).size};
}
export const getCourseContent=coursePlan;
export { legacyCoursePlan };

// A lesson's question recipes depend on its seed, not on the answer being typed.
// Keep only the most recent plans in memory. Public coursePlan() stays uncached
// and returns fresh data; saved events are still replayed and checked each time.
const recentCoursePlans = [];
const MAX_CACHED_PLANS = 24;
function cachedCoursePlan(lesson, seed, recipeRevision = 1, legacyStepCount = 0) {
  if (!lesson || typeof lesson !== 'object') return null;
  seed = cleanSeed(seed);
  const review = reviewQuestions[lesson.id];
  const index = recentCoursePlans.findIndex(entry => entry.lesson === lesson && entry.seed === seed
    && entry.recipeRevision === recipeRevision && entry.legacyStepCount === legacyStepCount
    && entry.theory === lesson.theory && entry.questions === lesson.questions
    && entry.mistakes === lesson.mistakes && entry.review === review);
  if (index !== -1) {
    const [entry] = recentCoursePlans.splice(index, 1);
    recentCoursePlans.push(entry);
    return entry.plan;
  }
  const plan = coursePlan(lesson, seed, VERSION, recipeRevision, legacyStepCount);
  if (!plan) return null;
  recentCoursePlans.push({ lesson, seed, recipeRevision, legacyStepCount, theory: lesson.theory,
    questions: lesson.questions, mistakes: lesson.mistakes, review, plan });
  if (recentCoursePlans.length > MAX_CACHED_PLANS) recentCoursePlans.shift();
  return plan;
}
function copyStep(value) {
  if (Array.isArray(value)) return value.map(copyStep);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, copyStep(item)]));
  return value;
}
function initialCourse(lessonId,seed,recipeRevision=1,legacyStepCount=0) {
  return {version:VERSION,...(recipeRevision ? {recipeRevision, ...(legacyStepCount ? {legacyStepCount} : {})} : {}),lessonId,seed:cleanSeed(seed),events:[],phase:'theory',stepIndex:0,round:0,reinforcing:false,selected:null,checked:false,helped:false,answers:[],errors:0,helpRequests:0};
}
export function createCourse(lesson, seed=randomSeed()) {return cachedCoursePlan(lesson,seed)?initialCourse(lesson.id,seed):null;}
function stepFor(course,plan,lesson,replay) {
  const step=plan.steps[Math.min(course.stepIndex,plan.steps.length-1)];if(!step)return null;
  const block=plan.blocks[step.blockIndex];
  const completedAttempt=['feedback','repair'].includes(course.phase)&&course.answers.at(-1)?.baseQuestionId===step.question?.id;
  const attempts=step.question?(replay?replay.attempts.get(step.question.id)||0:course.answers.filter(answer=>answer.baseQuestionId===step.question.id).length):0;
  const attempt=Math.max(0,attempts-(completedAttempt?1:0));
  let question=null;
  if(step.question) {
    if(step.originalQuestion && attempt>0) {
      const attemptSeed=cleanSeed(course.seed+attempt*104729);
      let index=step.variantIndex+attempt*4;
      const generate = course.recipeRevision && step.recipeIndex !== undefined ? generateDiverseQuestion : generateQuestionVariant;
      let generated=generate(lesson,step.originalQuestion,attemptSeed,{difficulty:step.difficulty,index,recipeIndex:step.recipeIndex,preserveAuthored:step.preserveAuthored,retryAttempt:attempt});
      for(let retry=1;retry<=24 && generated.variant?.kind==='parameterized' && generated.prompt===step.question.prompt;retry++) {
        index=step.variantIndex+attempt*4+retry*4;
        generated=generate(lesson,step.originalQuestion,attemptSeed,{difficulty:step.difficulty,index,recipeIndex:step.recipeIndex,preserveAuthored:step.preserveAuthored,retryAttempt:attempt});
      }
      question={...generated,id:step.question.id,kind:step.question.kind,bank:step.question.bank,solutionRequested:step.question.solutionRequested};
    } else question={...step.question,options:[...step.question.options]};
    if(attempt>0)question=rotate(question,attempt);
    question.id=`${step.question.id}:attempt:${attempt}`;
  }
  return {...block,...step,id:question?.id||step.id,question,blockTitle:block.title,blockIndex:step.blockIndex,blocks:plan.blocks,
    title:step.type==='theory'?block.title:step.type==='result'?'Результат урока':question.kind==='theory'?'Вопрос по теории':step.difficulty==='hard'?'Реши самостоятельно':'Задание',
    questionNumber:step.type==='question'?plan.steps.slice(0,course.stepIndex+1).filter(item=>item.question).length:0,
    totalQuestions:plan.questionCount,distinctQuestions:plan.distinctQuestions,totalSteps:plan.steps.length,repeated:attempt>0,reinforcing:false,attempt};
}
export function currentCourseStep(course,lesson) {
  if(course?.version===LEGACY_VERSION)return legacyCurrentCourseStep(course,lesson);
  const plan=cachedCoursePlan(lesson,course?.seed,course?.recipeRevision ?? 0,course?.legacyStepCount ?? 0);return plan&&course?.lessonId===lesson.id?copyStep(stepFor(course,plan,lesson)):null;
}
function transition(course,event,plan,lesson,replay) {
  if(!event||typeof event.type!=='string')return null;
  const current=stepFor(course,plan,lesson,replay);
  if(!current||event.stepId!==current.id)return null;
  if(event.type==='theory') {
    if(course.phase!=='theory'||current.type!=='theory')return null;
    return {...course,phase:'question',stepIndex:course.stepIndex+1,selected:null,checked:false,helped:false};
  }
  if(event.type==='answer'||event.type==='help') {
    if(course.phase!=='question'||!current.question)return null;
    if(current.question.inputMode==='written') {
      if(event.type!=='answer'||!newChoiceValid(event.choice,current.question)||event.choice.trim().length<10)return null;
      return {...course,phase:'self-check',selected:event.choice,checked:false};
    }
    const helped=event.type==='help';
    const evaluation=helped?{valid:true,correct:false}:evaluateAnswer(current.question,event.choice);
    if(!evaluation.valid)return null;
    const choice=helped?null:event.choice,correct=!helped&&evaluation.correct;
    const answer={questionId:current.question.id,baseQuestionId:plan.steps[course.stepIndex].question.id,choice,correct,helped,round:0,reinforcing:false};
    return {...course,phase:correct?'feedback':'repair',selected:choice,checked:true,helped,answers:appendAnswer(course,answer,replay),errors:course.errors+(!correct&&!helped?1:0),helpRequests:course.helpRequests+(helped?1:0)};
  }
  if(event.type==='written-revise') {
    if(course.phase!=='self-check'||current.question?.inputMode!=='written')return null;
    return {...course,phase:'question',checked:false};
  }
  if(event.type==='written-confirm') {
    if(course.phase!=='self-check'||current.question?.inputMode!=='written')return null;
    const answer={questionId:current.question.id,baseQuestionId:plan.steps[course.stepIndex].question.id,choice:course.selected,correct:false,helped:false,selfChecked:true,round:0,reinforcing:false};
    return {...course,phase:'feedback',checked:true,answers:appendAnswer(course,answer,replay)};
  }
  if(event.type==='next') {
    if(course.phase!=='feedback'||!(course.answers.at(-1)?.correct||course.answers.at(-1)?.selfChecked))return null;
    const stepIndex=course.stepIndex+1,next=plan.steps[stepIndex];
    if(!next)return null;
    return {...course,stepIndex,phase:next.type==='result'?'ready':next.type,selected:null,checked:false,helped:false};
  }
  if(event.type==='retry'&&course.phase==='repair')return {...course,phase:'question',selected:null,checked:false,helped:false};
  if(event.type==='complete'&&course.phase==='ready')return {...course,phase:'complete'};
  return null;
}
export function readCourse(raw,lesson) {
  if(raw?.version===LEGACY_VERSION)return legacyReadCourse(raw,lesson);
  const plan=cachedCoursePlan(lesson,raw?.seed,raw?.recipeRevision ?? 0,raw?.legacyStepCount ?? 0);
  if(!plan||!raw||raw.version!==VERSION||raw.lessonId!==lesson.id||!Number.isSafeInteger(raw.seed)||raw.seed<0||raw.seed>0xffffffff||!Array.isArray(raw.events)||raw.events.length>MAX_EVENTS)return null;
  let course=initialCourse(lesson.id,raw.seed,raw.recipeRevision ?? 0,raw.legacyStepCount ?? 0);const events=[],replay=replayContext();
  for(const rawEvent of raw.events) {
    const next=transition(course,rawEvent,plan,lesson,replay);if(!next)return null;
    const event={type:rawEvent.type,stepId:rawEvent.stepId};if(event.type==='answer')event.choice=rawEvent.choice;
    events.push(event);course=next;
  }
  course.events=events;
  if(course.phase==='question') {
    const question=stepFor(course,plan,lesson,replay).question;
    course.selected=newChoiceValid(raw.selected,question)?raw.selected:null;
  }
  return course;
}
/** Adopt new recipes only after the already displayed question. Saved answers,
 * selected input, mistakes, notes and the current repair task keep their meaning. */
export function upgradeCourseRecipes(raw, lesson) {
  const course = readCourse(raw, lesson);
  if (!course || course.version !== VERSION || course.recipeRevision || ['ready', 'complete'].includes(course.phase)) return course;
  const current = currentCourseStep(course, lesson);
  const legacyStepCount = course.stepIndex + (current?.type === 'question' ? 1 : 0);
  return readCourse({ ...course, recipeRevision: 1, legacyStepCount }, lesson) || course;
}
function apply(course,lesson,type,questionId) {
  const valid=readCourse(course,lesson);if(!valid||valid.events.length>=MAX_EVENTS)return course;
  const plan=cachedCoursePlan(lesson,valid.seed,valid.recipeRevision ?? 0,valid.legacyStepCount ?? 0),current=stepFor(valid,plan,lesson);
  if(questionId!==undefined&&questionId!==current.id)return course;
  const event={type,stepId:current.id};if(type==='answer')event.choice=valid.selected;
  const next=transition(valid,event,plan,lesson);return next?{...next,events:[...valid.events,event]}:course;
}
export function continueCourseTheory(course,lesson) {return course?.version===1?legacyContinueCourseTheory(course,lesson):apply(course,lesson,'theory');}
export function selectCourseAnswer(course,choice,lesson,questionId) {
  if(course?.version===1)return legacySelectCourseAnswer(course,choice,lesson,questionId);
  const valid=readCourse(course,lesson);if(!valid||valid.phase!=='question')return course;
  const plan=cachedCoursePlan(lesson,valid.seed,valid.recipeRevision ?? 0,valid.legacyStepCount ?? 0);
  const question=stepFor(valid,plan,lesson).question;
  return question.id===questionId&&newChoiceValid(choice,question)?{...valid,selected:choice}:course;
}
export function checkCourse(course,lesson,questionId) {return course?.version===1?legacyCheckCourse(course,lesson,questionId):apply(course,lesson,'answer',questionId);}
export function confirmCourseWritten(course,lesson,questionId) {return course?.version===2?apply(course,lesson,'written-confirm',questionId):course;}
export function reviseCourseWritten(course,lesson,questionId) {return course?.version===2?apply(course,lesson,'written-revise',questionId):course;}
export function helpCourse(course,lesson,questionId) {return course?.version===1?legacyHelpCourse(course,lesson,questionId):apply(course,lesson,'help',questionId);}
export function advanceCourse(course,lesson,questionId) {return course?.version===1?legacyAdvanceCourse(course,lesson,questionId):apply(course,lesson,'next',questionId);}
export function retryCourse(course,lesson) {return course?.version===1?legacyRetryCourse(course,lesson):apply(course,lesson,'retry');}
export function completeCourse(course,lesson) {return course?.version===1?legacyCompleteCourse(course,lesson):apply(course,lesson,'complete');}
export function courseEvidence(course,lesson) {
  if(course?.version===1)return legacyCourseEvidence(course,lesson);
  const valid=readCourse(course,lesson);if(!valid||valid.phase!=='complete')return null;
  const plan=cachedCoursePlan(lesson,valid.seed,valid.recipeRevision ?? 0,valid.legacyStepCount ?? 0),questionIds=plan.steps.filter(step=>step.question).map(step=>step.question.id);
  const completed=questionIds.map(questionId=>valid.answers.findLast(answer=>answer.baseQuestionId===questionId&&((answer.correct&&!answer.helped)||answer.selfChecked)));
  if(completed.some(answer=>!answer))return null;
  // A self-checked proof is completed work, not an automatically verified answer.
  const independent=completed.filter(answer=>!answer.selfChecked);
  const answers=independent.map(answer=>({questionId:answer.baseQuestionId,correct:true,helped:false}));
  return {version:VERSION,...(valid.recipeRevision ? {recipeRevision:valid.recipeRevision, ...(valid.legacyStepCount ? {legacyStepCount:valid.legacyStepCount} : {})} : {}),seed:valid.seed,answers,writtenCount:completed.length-independent.length,firstAttemptCorrect:independent.filter(item=>{const answer=valid.answers.find(value=>value.baseQuestionId===item.baseQuestionId);return answer?.correct&&!answer.helped;}).length,
    totalQuestions:plan.questionCount,distinctQuestions:independent.length,errors:valid.errors,helpRequests:valid.helpRequests,reinforcementRounds:0,mastered:true};
}
