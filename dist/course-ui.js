import { LESSON_DURATION_LABEL } from './learning-format.js';
import { brandHeader, esc, copyEsc, icon, subjectName, sourceView } from './ui.js';
import { geometryDiagram } from './geometry-visuals.js';
import { geometryQuestionDiagram } from './question-diagrams.js';
import { coursePlan, currentCourseStep } from './course.js';
import { currentTheoryPage } from './theory-pages.js';
import { theoryPageView } from './theory-ui.js';
import { sectionArtwork } from './section-art.js';
import { learnerSections } from './learner-guides.js';
import { LESSON_STAGES } from './lesson-stages.js';
import { skyIcon } from './sky-icons.js';

const questionIdentity = question => `data-course-question="${esc(question.id)}"`;
const primary = (action, label, attrs = '') => `<button class="button button-primary button-wide" data-action="${action}" ${attrs}>${label} ${icon('arrow')}</button>`;
const pause = () => '<button class="text-link course-pause" data-action="leave-lesson">Продолжу позже</button>';
const finished = course => ['reinforcement', 'ready', 'complete'].includes(course.phase) || course.reinforcing;

function outline(course, step, plan) {
  const current = finished(course) ? plan.blocks.length - 1 : step.blockIndex;
  return `<details class="course-outline"><summary><span>План урока</span><span class="course-outline-position">${current + 1} / ${plan.blocks.length}</span>${icon('down')}</summary><ol aria-label="Этапы урока по порядку">${plan.blocks.map((block, index) => {
    const done = index < current || course.phase === 'complete';
    const active = !done && index === current;
    return `<li class="${done ? 'is-done' : active ? 'is-current' : ''}" ${active ? 'aria-current="step"' : ''}><span class="course-block-number">${done ? icon('check') : index + 1}</span><div><strong>${copyEsc(block.title)}</strong>${done ? '<small>Пройдено</small>' : active ? '<small>Сейчас</small>' : ''}</div></li>`;
  }).join('')}</ol><p class="course-outline-note">Около ${LESSON_DURATION_LABEL}. Можно прерваться — место в уроке и записи сохраняются.</p></details>`;
}

function theoryContent(step, lesson, { repair = false } = {}) {
  const raw = learnerSections(lesson, step.sections);
  const sections = [...raw.reduce((unique, section) => unique.set(section.body, { ...unique.get(section.body), ...section }), new Map()).values()];
  const foundation = step.kind === "foundation" && !repair;
  const deeper = step.kind === "deeper" && !repair;
  return `<div class="course-theory-sections">${sections.map(section => `<section class="course-theory-section">${section.heading && section.heading !== step.title && section.heading !== step.blockTitle ? `<h2>${copyEsc(section.heading)}</h2>` : ''}${deeper && (section.proof || section.example) ? `<details class="course-proof"><summary>Вспомнить правило</summary><p>${copyEsc(section.body ?? '')}</p></details>` : `<p>${copyEsc(section.body ?? '')}</p>`}${section.formula ? `<div class="formula">${esc(section.formula)}</div>` : ''}${section.example && !foundation ? `<article class="course-example"><h2>Пример с объяснением</h2><p>${copyEsc(section.example)}</p></article>` : ''}${section.proof && !foundation ? `<section class="course-proof-explanation"><h3>Доказательство</h3><p>${copyEsc(section.proof)}</p></section>` : ''}</section>`).join('')}</div>
    ${step.formula && !sections.some(section => section.formula === step.formula) ? `<div class="formula">${esc(step.formula)}</div>` : ''}
    ${lesson.diagram && (step.blockIndex === 0 || repair) ? geometryDiagram(lesson.diagram) : ''}
    ${step.example && (foundation || !sections.some(section => section.example === step.example)) ? `<article class="course-example"><h2>Разбор примера</h2><p>${copyEsc(step.example)}</p></article>` : ''}
    ${step.mistakes?.length ? `<aside class="course-notes course-mistakes"><h2>Частые ошибки</h2><ul>${step.mistakes.map(mistake => `<li>${copyEsc(mistake)}</li>`).join('')}</ul></aside>` : ''}`;
}

function notationGuide(written = false) {
  return `<details class="course-notation"><summary>Как записать формулы</summary><dl><div><dt>Умножение</dt><dd><code>3*4</code></dd></div><div><dt>Деление и дробь</dt><dd><code>3/4</code></dd></div><div><dt>Скобки</dt><dd><code>(2+3)/5</code></dd></div><div><dt>Степень</dt><dd><code>2^3</code></dd></div><div><dt>Квадратный корень</dt><dd><code>sqrt(5)</code> или <code>√5</code></dd></div><div><dt>Десятичная дробь</dt><dd><code>0,5</code> или <code>0.5</code></dd></div></dl><p>${written ? "Формулы записывай этими символами, пояснения — обычным текстом." : "В поле ответа записывай только итог. Несколько чисел разделяй точкой с запятой."}</p></details>`;
}

function theory(course, step, lesson, session, plan) {
  const {pages,index,page} = currentTheoryPage(session,step,lesson);
  const last = index === pages.length - 1;
  const identity = `data-theory-step="${esc(step.id)}" data-theory-page="${index}"`;
  const pageLabel = {rule:'Теория',example:'Разбор примера',proof:'Доказательство',notebook:'Образец решения',mistakes:'Проверка ошибок'}[page.kind] || 'Теория';
  return `<section class="course-theory theory-paged"><div class="course-stage-label"><span class="eyebrow">${pageLabel}</span><span class="theory-page-count" aria-live="polite">Страница ${index + 1} из ${pages.length}</span></div>
    <div class="theory-page-track" aria-hidden="true">${pages.map((_,i)=>`<span class="${i <= index ? 'is-read' : ''}"></span>`).join('')}</div>
    <article class="theory-page" data-theory-panel aria-labelledby="theory-page-title"><h1 id="theory-page-title">${copyEsc(page.title)}</h1>${page.part ? `<p class="subtle-text">${page.part}</p>` : ''}${theoryPageView(page,lesson,{esc,icon})}</article>
    ${page.kind === 'notebook' ? notationGuide() : ''}
    <div class="theory-page-actions">${index ? `<button class="button button-ghost" data-action="course-theory-back" ${identity}>${icon('back')} Назад</button>` : ''}${primary('course-theory-next', last ? (step.kind === 'deeper' ? 'Перейти к самостоятельной работе' : 'К простым задачам') : pages[index + 1].kind === 'notebook' ? 'Разобрать пример' : 'Далее',identity)}</div>
    ${pause()}${sourceView(lesson)}</section>`;
}

function questionSource(question) {
  const source = question.source;
  if (!source || source.kind === 'original') return '';
  const generated = source.generated || question.variant?.kind === 'parameterized' || source.kind === 'generated' || source.kind === 'adapted-generated';
  if (generated) return '<p class="question-source">Задание по теме учебника</p>';
  if (!source.page) return '';
  return `<p class="question-source">${generated ? 'Новый вариант по теме учебника' : source.exercise ? `Адаптация № ${esc(source.exercise)}` : `По пункту ${esc(source.paragraph ?? '')}`} · с. ${esc(source.page)}</p>`;
}

function writingArea(question, session, checked) {
  if (!question.solutionRequested) return '';
  return `<div class="course-writing"><label for="course-solution">Запиши ход решения</label><p id="course-solution-help">Каждое действие — с новой строки. Проверяется только ответ; запись можно сверить с образцом.</p><textarea id="course-solution" data-course-notes ${questionIdentity(question)} rows="5" maxlength="4000" aria-describedby="course-solution-help" placeholder="Запиши формулу, вычисления и ответ." ${checked ? 'readonly' : ''}>${esc(session.solutionNotes?.[question.id] || '')}</textarea></div>`;
}

function writtenQuestionView(course, step, lesson) {
  const question = step.question;
  const submitted = course.phase === 'self-check' || course.phase === 'feedback';
  const confirmed = course.phase === 'feedback';
  const selected = typeof course.selected === 'string' ? course.selected : '';
  return `<section class="course-question course-written-question"><div class="course-question-heading"><span class="eyebrow">Решение с объяснением</span><span class="course-practice-counter">${step.questionNumber} из ${step.totalQuestions}</span></div><h1>${copyEsc(question.prompt)}</h1>${geometryQuestionDiagram(lesson, question)}<p class="question-instruction">Запиши ответ и объясни решение. Затем сравни его с образцом.</p><div class="course-writing"><label for="course-answer">Ход решения</label><textarea id="course-answer" data-course-input ${questionIdentity(question)} rows="6" maxlength="2000" aria-describedby="course-answer-help course-input-error" placeholder="Запиши решение и поясни действия." ${submitted ? 'readonly' : ''}>${esc(selected)}</textarea><p id="course-answer-help">Укажи правило, которое используешь, и запиши, что из него следует.</p><p class="course-input-error" id="course-input-error" role="status"></p></div>${notationGuide(true)}${submitted ? `<div class="course-feedback course-self-check" role="status">${icon('book')}<div><h2>Образец для самопроверки</h2><p><strong>${esc(question.options[question.answer])}</strong></p><p>${copyEsc(question.explanation)}</p>${questionSource(question)}</div></div><div class="course-notes"><h2>Проверь решение</h2><ul><li>Выбрано подходящее правило и проверены его условия.</li><li>Объяснён переход от условия к выводу.</li><li>Итог соответствует вопросу задачи.</li></ul><p>Запись сохранится. Оценить ход решения нужно самостоятельно.</p></div>${confirmed ? primary('course-next', 'Продолжить', questionIdentity(question)) : `${primary('course-confirm-written', 'Сверил решение — продолжить', questionIdentity(question))}<button class="text-link course-help" data-action="course-retry-written" ${questionIdentity(question)}>Доработать свою запись</button>`}` : `${primary('course-check', 'Сравнить с образцом', `${questionIdentity(question)} ${selected.trim().length < 10 ? 'disabled' : ''}`)}`}${pause()}</section>`;
}

function questionView(course, step, session, lesson) {
  const question = step.question;
  if (!question) return unavailable();
  if (question.inputMode === 'written') return writtenQuestionView(course, step, lesson);
  const checked = course.phase === 'feedback';
  const textInput = question.inputMode === 'text';
  const label = question.kind === 'theory' ? 'Вопрос по теории' : step.repeated ? 'Повторная попытка' : question.practiceLabel || (step.blockIndex === 3 ? 'Самостоятельная работа' : 'Практика');
  const selected = typeof course.selected === 'string' ? course.selected : '';
  const answered = textInput ? selected.trim().length > 0 : course.selected != null;
  const answerControl = textInput ? `<div class="course-answer-field"><label for="course-answer">Ответ</label><input id="course-answer" name="answer" type="text" inputmode="text" enterkeyhint="done" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="240" data-course-input ${questionIdentity(question)} value="${esc(selected)}" aria-describedby="course-answer-help course-input-error" ${checked ? 'readonly' : ''}><p id="course-answer-help">${copyEsc(question.inputHint || 'Введи итоговый ответ. Дроби записывай через /, умножение — через *.')}</p>${checked ? '' : `<div class="course-math-keys" aria-label="Математические символы">${['*', '/', '(', ')', '^', 'sqrt()'].map(symbol => `<button type="button" data-math-insert="${symbol}" aria-label="Вставить ${symbol === 'sqrt()' ? 'корень' : symbol}">${symbol === 'sqrt()' ? '√' : symbol}</button>`).join('')}</div>`}<p class="course-input-error" id="course-input-error" role="status"></p></div>${notationGuide()}${writingArea(question, session, checked)}`
    : `<div class="answer-options course-options" role="group" aria-label="Варианты ответа">${question.options.map((option, index) => `<button class="answer-option ${course.selected === index ? 'is-selected' : ''} ${checked && index === question.answer ? 'is-correct' : ''}" data-course-answer="${index}" ${questionIdentity(question)} aria-pressed="${course.selected === index}" ${checked ? 'disabled' : ''}><span class="answer-letter">${['А', 'Б', 'В', 'Г', 'Д'][index] ?? index + 1}</span><span>${esc(option)}</span><span class="answer-indicator">${checked && index === question.answer ? icon('check') : ''}</span></button>`).join('')}</div>`;
  return `<section class="course-question"><div class="course-question-heading"><span class="eyebrow">${copyEsc(label)}</span><span class="course-practice-counter">${step.questionNumber} из ${step.totalQuestions}</span></div><h1>${copyEsc(question.prompt)}</h1>${geometryQuestionDiagram(lesson, question)}${textInput ? '' : `<p class="question-instruction">${question.kind === 'theory' ? 'Выбери верное утверждение.' : 'Выбери один ответ.'}</p>`}${answerControl}
    ${checked ? `<div class="course-feedback" role="status">${icon('check')}<div><h2>Верно</h2><p>${copyEsc(question.explanation)}</p>${question.solutionRequested ? '<p>Сверь ход решения с разбором.</p>' : ''}${questionSource(question)}</div></div>${primary('course-next', 'Продолжить', questionIdentity(question))}` : `${primary('course-check', 'Проверить', `${questionIdentity(question)} ${answered ? '' : 'disabled'}`)}<button class="text-link course-help" data-action="course-help" ${questionIdentity(question)}>Показать разбор</button>`}${pause()}
  </section>`;
}

function repair(course, step, lesson, session, plan) {
  const question = step.question;
  const repairBlock = step.blockIndex === 4 ? {
    ...plan.blocks[0], sections:[...plan.blocks[0].sections, ...plan.blocks[2].sections], mistakes:plan.blocks[2].mistakes,
  } : plan.blocks[step.blockIndex === 1 ? 0 : step.blockIndex === 3 ? 2 : step.blockIndex];
  return `<section class="course-repair"><h1>${course.helped ? 'Решение с пояснениями' : 'В ответе есть ошибка'}</h1><p class="course-lead">Прочитай разбор, затем реши похожее задание.</p>
    ${question ? `<p class="course-repair-question">${copyEsc(question.prompt)}</p>${geometryQuestionDiagram(lesson, question)}${typeof course.selected === 'string' ? `<p class="course-own-answer">Твой ответ: <strong>${esc(course.selected)}</strong></p>` : ''}<div class="course-feedback" role="status">${icon('bulb')}<div><h2>Как решить</h2><p>${copyEsc(question.explanation)}</p>${questionSource(question)}</div></div>${writingArea(question, session, true)}` : ''}
    <details class="course-repair-theory"><summary>Вернуться к объяснению темы</summary>${theoryContent({ ...repairBlock, blockIndex:step.blockIndex }, lesson, { repair:true })}</details>
    <div class="course-continue">${primary('course-retry', 'Попробовать самостоятельно')}</div>${pause()}</section>`;
}

function reinforcement() {
  return `<section class="course-reinforcement"><span class="course-result-icon">${icon('check')}</span><h1>Работа над ошибками завершена</h1><p class="course-lead">Можно посмотреть результат урока.</p><div class="course-continue">${primary('course-retry', 'Перейти к результату')}</div>${pause()}</section>`;
}

function achievementArt() {
  return sectionArtwork('progress');
}


function subjectReminder(lesson) {
  if (!['algebra', 'geometry'].includes(lesson.subject)) return '';
  const nextSubject = lesson.subject === 'algebra' ? 'geometry' : 'algebra';
  return `<aside class="course-subject-reminder" aria-labelledby="subject-reminder-title"><h2 id="subject-reminder-title">${subjectName(nextSubject)}</h2><p>Если хочешь сменить предмет, можно перейти к ${nextSubject === 'geometry' ? 'геометрии' : 'алгебре'}.</p><button class="text-link" data-action="choose-subject" data-subject="${nextSubject}">Открыть раздел «${subjectName(nextSubject)}» ${icon('arrow')}</button></aside>`;
}

function result(course, plan, session, lesson, candidate, continuationSubject) {
  const saved = course.phase === 'complete' && session.resultSaved;
  const bridge = ['algebra', 'geometry'].includes(continuationSubject) && continuationSubject !== lesson.subject;
  const nextLesson = candidate && (candidate.subject === lesson.subject || (bridge && candidate.subject === continuationSubject)) ? candidate : null;
  const returnLabel = bridge && nextLesson?.subject === continuationSubject ? `Вернуться к ${continuationSubject === 'geometry' ? 'геометрии' : 'алгебре'}` : 'Следующая тема';
  return `<section class="course-result">${achievementArt()}<h1>${saved ? 'Урок завершён' : 'Задания выполнены'}</h1>${saved ? '<p class="course-lead">Результат сохранён.</p>' : ''}<div class="course-result-details"><div><strong>${plan.blocks.length}</strong><span>этапов урока</span></div><div><strong>${plan.questionCount}</strong><span>заданий пройдено</span></div></div>
    ${saved ? `<div class="course-notes"><h2>${esc(session.nextReviewLabel || 'Следующее повторение')}</h2>${session.earned > 0 ? `<p>+${session.earned} XP за урок</p>` : ''}</div>${nextLesson ? `<p class="course-lead">Дальше по программе: <strong>${copyEsc(nextLesson.title)}</strong></p><div class="course-continue"><button class="button button-primary button-wide" data-lesson="${esc(nextLesson.id)}">${returnLabel} ${icon('arrow')}</button></div><a class="text-link course-pause" href="#classes">К урокам</a>` : '<div class="course-continue"><a class="button button-primary button-wide" href="#classes">К урокам</a></div>'}${bridge ? '' : subjectReminder(lesson)}` : `<div class="course-continue">${primary('course-complete', 'Сохранить результат')}</div>`}
  </section>`;
}

function unavailable() {
  return '<section><h1>Не удалось открыть этот шаг</h1><p class="course-lead">Вернись к урокам и попробуй ещё раз. Сохранённые результаты останутся на месте.</p><div class="course-continue"><button class="button button-primary" data-action="leave-lesson">К урокам</button></div></section>';
}

const themeToggle = () => `<button type="button" class="app-theme-toggle sky-icon-button" data-theme-toggle aria-pressed="false" aria-label="Включить тёмную тему" title="Тёмная тема"><svg class="app-theme-toggle__moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10Z"/></svg><svg class="app-theme-toggle__sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/></svg></button>`;

/** Six stage tabs of the lesson. They show the position; the course engine
 * decides the order, so they are not links. */
function stepper(course, step, plan) {
  const current = finished(course) ? plan.blocks.length - 1 : step.blockIndex;
  const complete = course.phase === 'complete';
  return `<nav class="sky-stepper" aria-label="Этапы урока"><ol style="--stage:${current};--stages:${plan.blocks.length}">${plan.blocks.map((block, index) => {
    const done = complete || index < current;
    const active = !complete && index === current;
    return `<li class="sky-stepper__step${done ? ' is-done' : active ? ' is-current' : ''}"${active ? ' aria-current="step"' : ''}><span class="sky-stepper__mark" aria-hidden="true">${done ? skyIcon('check') : index + 1}</span><span class="sky-stepper__name">${LESSON_STAGES[index] ?? copyEsc(block.title)}</span><span class="sr-only">${done ? ' — пройдено' : active ? ' — сейчас' : ''}</span></li>`;
  }).join('')}</ol><span class="sky-stepper__fill" aria-hidden="true" style="--value:${(complete ? plan.blocks.length : current + (finished(course) ? 1 : .5)) / plan.blocks.length}"></span></nav>`;
}

/** The pinned summary beside a task: the rule, its formulas, the diagram and
 * the usual mistakes, all from the lesson of the active pack. */
export function lessonNotesView(lesson) {
  const theory = lesson.theory ?? {};
  const formulas = [...new Set([theory.formula, ...(theory.sections ?? []).map(section => section.formula)].filter(Boolean))];
  const mistakes = (lesson.mistakes ?? []).slice(0, 3);
  return `<aside class="sky-notes" aria-labelledby="lesson-notes-title">
      <p class="sky-notes__label">${skyIcon('book')}<span id="lesson-notes-title">Конспект</span></p>
      <h2 class="sky-notes__title">${copyEsc(theory.heading || lesson.title)}</h2>
      ${theory.body ? `<p class="sky-notes__body">${copyEsc(theory.body)}</p>` : ''}
      ${formulas.map(formula => `<div class="sky-notes__formula formula">${esc(formula)}</div>`).join('')}
      ${lesson.diagram ? `<div class="sky-notes__figure">${geometryDiagram(lesson.diagram)}</div>` : ''}
      ${theory.example ? `<div class="sky-notes__example"><strong>Пример</strong><p>${copyEsc(theory.example)}</p></div>` : ''}
      ${mistakes.length ? `<div class="sky-notes__mistakes"><strong>Частые ошибки</strong><ul>${mistakes.map(item => `<li>${copyEsc(item)}</li>`).join('')}</ul></div>` : ''}
    </aside>`;
}

export function courseView(session, lesson, state, nextLesson = null, continuationSubject = lesson.subject) {
  const course = session.course;
  const plan = coursePlan(lesson, course.seed, course.version, course.recipeRevision ?? 0, course.legacyStepCount ?? 0);
  const step = currentCourseStep(course, lesson);
  if (!plan || !step) return unavailable();
  const completedSteps = finished(course) ? plan.steps.length : Math.min(plan.steps.length, course.stepIndex + (course.phase === 'feedback' ? 1 : 0));
  const content = course.phase === 'theory' ? theory(course, step, lesson, session, plan)
    : ['question', 'feedback', 'self-check'].includes(course.phase) ? questionView(course, step, session, lesson)
      : course.phase === 'repair' ? repair(course, step, lesson, session, plan)
        : course.phase === 'reinforcement' ? reinforcement()
          : ['ready', 'complete'].includes(course.phase) ? result(course, plan, session, lesson, nextLesson, continuationSubject) : unavailable();
  const stageLabel = finished(course) ? 'Итог урока' : `Этап ${step.blockIndex + 1} из ${plan.blocks.length}`;
  // Stages 2–5 keep the summary beside the task; theory and the result read full width.
  const split = !finished(course) && step.blockIndex >= 1 && step.blockIndex <= 4 && ['question', 'feedback', 'self-check', 'repair'].includes(course.phase);
  const stageName = finished(course) ? LESSON_STAGES.at(-1) : LESSON_STAGES[step.blockIndex] ?? '';
  return `<div class="lesson-page course-page sky-lesson${split ? ' is-split' : ''}" data-course-phase="${esc(course.phase)}" data-stage="${finished(course) ? plan.blocks.length : step.blockIndex + 1}">
    <header class="sky-lesson__top lesson-top">
      <button type="button" class="sky-btn sky-btn--ghost sky-btn--sm sky-lesson__back" data-action="leave-lesson" aria-label="Выйти и сохранить урок">${skyIcon('back')}<span>Назад</span></button>
      <div class="sky-lesson__title"><small>${subjectName(lesson.subject)} · ${lesson.grade} класс</small><strong>${copyEsc(lesson.title)}</strong></div>
      <div class="sky-lesson__tools"><button type="button" class="sky-btn sky-btn--ghost sky-btn--sm sky-lesson__tutor" data-action="lesson-tutor" aria-haspopup="dialog">${skyIcon('tutor')}<span>ИИ-репетитор</span></button>${themeToggle()}</div>
    </header>
    ${stepper(course, step, plan)}
    <main class="lesson-main course-main sky-lesson__main" id="main-content" tabindex="-1">
      ${split ? lessonNotesView(lesson) : ''}
      <div class="sky-lesson__work">
        <div class="sky-lesson__status"><span class="lesson-step-label">${stageLabel}${stageName ? ` · ${stageName}` : ''}</span><div class="lesson-progress-row"><div class="lesson-progress" role="progressbar" aria-label="Пройденные шаги основного урока" aria-valuemin="0" aria-valuemax="${plan.steps.length}" aria-valuenow="${completedSteps}"><span style="--value:${completedSteps / plan.steps.length};width:${completedSteps / plan.steps.length * 100}%"></span></div><span>${completedSteps} / ${plan.steps.length}</span></div></div>
        <div class="course-content">${content}</div>
        ${outline(course, step, plan)}
      </div>
    </main>
  </div>`;
}

