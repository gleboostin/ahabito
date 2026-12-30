import { learnerTheory } from './learner-guides.js';
import { brandHeader, esc, copyEsc, icon, subjectName, detailedTheory } from './ui.js';
import { geometryDiagram } from './geometry-visuals.js';
import { geometryQuestionDiagram } from './question-diagrams.js';
import { recapQuestion } from './recap.js';

const questionId = question => `data-recap-question="${esc(question.id)}"`;

function lessonIdentity(lesson) {
  return `${subjectName(lesson.subject)} · ${lesson.grade} класс`;
}

function intro(source, target) {
  return `<section class="recap-intro">
    <h1>Повторение прошлого урока</h1>
    <p class="recap-lead">Ответь на вопрос по теории и реши одну задачу.</p>
    <div class="recap-topic"><div><h2>${copyEsc(source.title)}</h2><p>${lessonIdentity(source)}</p></div></div>
    <button class="button button-primary button-wide" data-action="recap-begin">Начать повторение ${icon('arrow')}</button>
    <p class="recap-upcoming">Затем: <strong>${copyEsc(target.title)}</strong></p>
  </section>`;
}

function questionView(gate, source, question) {
  if (!question) return '<section class="recap-unavailable"><h1>Повторение пока недоступно</h1><p class="recap-lead">Вернись к урокам и открой тему ещё раз. Твой прогресс сохранён.</p><button class="button button-primary" data-action="leave-lesson">К урокам</button></section>';
  const checked = gate.checked === true;
  const correct = checked && gate.selected === question.answer;
  return `<section class="recap-question">
    <div class="recap-question-heading"><span class="eyebrow">${gate.step === 0 ? 'Вопрос по теории' : 'Задача'}</span><span>${gate.step + 1} из 2</span></div>
    <p class="recap-source-title">${copyEsc(source.title)}</p>
    <h1>${copyEsc(question.prompt)}</h1>${geometryQuestionDiagram(source, question)}<p class="question-instruction">${gate.step === 1 && gate.round > 0 ? 'Ответ по теории сохранён. Осталась задача. ' : ''}Выбери один ответ.</p>
    <div class="answer-options recap-options" role="group" aria-label="Варианты ответа">${question.options.map((option, index) => `<button class="answer-option ${gate.selected === index ? 'is-selected' : ''} ${checked && index === question.answer ? 'is-correct' : ''} ${checked && gate.selected === index && !correct ? 'is-wrong' : ''}" data-recap-answer="${index}" ${questionId(question)} aria-pressed="${gate.selected === index}" ${checked ? 'disabled' : ''}><span class="answer-letter">${['А', 'Б', 'В', 'Г', 'Д'][index] ?? index + 1}</span><span>${esc(option)}</span><span class="answer-indicator">${checked && index === question.answer ? icon('check') : checked && gate.selected === index ? icon('close') : ''}</span></button>`).join('')}</div>
    ${checked ? `<div class="recap-feedback" role="status"><span>${icon(correct ? 'check' : 'book')}</span><div><strong>${correct ? 'Верно' : 'Разбор решения'}</strong><p>${copyEsc(question.explanation)}</p></div></div><button class="button button-primary button-wide" data-action="recap-next" ${questionId(question)}>${gate.step === 0 ? 'К задаче' : 'Завершить повторение'} ${icon('arrow')}</button>` : `<div class="recap-question-actions"><button class="button button-primary button-wide" data-action="recap-check" ${questionId(question)} ${gate.selected == null ? 'disabled' : ''}>Проверить ${icon('arrow')}</button><button class="text-link recap-help" data-action="recap-help" ${questionId(question)}>Показать объяснение</button></div>`}
  </section>`;
}

function repair(gate, source, question) {
  const theory = learnerTheory(source);
  // A rule check may come from a deeper subsection, rather than the summary.
  // Bring that exact explanation forward instead of hiding it in the details.
  const sectionIndex = question?.kind === 'theory'
    ? question.source?.field?.match(/^theory\.sections\.(\d+)\.body$/)?.[1]
    : null;
  const focus = sectionIndex == null ? theory : theory.sections?.[Number(sectionIndex)] ?? theory;
  const example = focus.example ?? theory.example;
  return `<section class="recap-repair">
    <h1>${gate.step === 1 ? 'Решение задачи' : 'Повторим правило'}</h1>
    <p class="recap-lead">${gate.step === 1 ? 'Ответ по теории сохранён. Прочитай решение, затем реши другую задачу.' : 'Прочитай объяснение, затем ответь на вопрос ещё раз.'}</p>
    <p class="recap-source-title">${copyEsc(source.title)} · ${lessonIdentity(source)}</p>
    ${question?.explanation ? `<aside class="recap-repair-note" role="status"><div><p>${copyEsc(question.explanation)}</p></div></aside>` : ''}
    <article class="recap-theory"><h2>${copyEsc(focus.heading ?? source.title)}</h2>${focus.body ? `<p>${copyEsc(focus.body)}</p>` : ''}${focus.formula ? `<div class="formula">${esc(focus.formula)}</div>` : ''}</article>
    ${geometryQuestionDiagram(source, question)}
    ${geometryDiagram(source.diagram)}
    ${example ? `<article class="recap-example"><span class="eyebrow">${focus === theory || focus.example ? 'Пример' : 'Пример из прошлого урока'}</span><p>${copyEsc(example)}</p></article>` : ''}
    ${theory.sections?.length || source.mistakes?.length ? `<details class="theory-deeper recap-details"><summary>Вся теория по теме ${icon('down')}</summary>${detailedTheory(source)}</details>` : ''}
    <button class="button button-primary button-wide" data-action="recap-retry">${gate.step === 1 ? 'Решить другой пример' : 'Проверить правило ещё раз'} ${icon('arrow')}</button>
    <button class="text-link recap-pause" data-action="leave-lesson">Продолжу позже</button>
  </section>`;
}

function ready(source, target) {
  return `<section class="recap-ready"><h1>Повторение завершено</h1><p class="recap-lead">Оба задания решены верно.</p><div class="recap-topic"><div><span>Следующий урок</span><h2>${copyEsc(target.title)}</h2><p>${lessonIdentity(target)}</p></div></div><button class="button button-primary button-wide" data-action="recap-continue">Начать новый урок ${icon('arrow')}</button></section>`;
}

export function recapView(gate, sourceLesson, targetLesson, lessons) {
  const question = recapQuestion(gate, lessons);
  const completed = gate.phase === 'ready' || gate.phase === 'complete';
  const progress = completed ? 2 : gate.answers?.filter(answer => answer.correct).length || 0;
  const content = gate.phase === 'intro' ? intro(sourceLesson, targetLesson)
    : gate.phase === 'question' ? questionView(gate, sourceLesson, question)
      : gate.phase === 'repair' ? repair(gate, sourceLesson, question)
        : completed ? ready(sourceLesson, targetLesson) : intro(sourceLesson, targetLesson);
  return `<div class="lesson-page recap-page">${brandHeader()}<header class="lesson-top"><button class="icon-button" data-action="leave-lesson" aria-label="Выйти и сохранить повторение">${icon('close')}</button><span class="lesson-step-label">Повторение</span></header><div class="lesson-progress-row"><div class="lesson-progress" role="progressbar" aria-label="Самостоятельные ответы в повторении" aria-valuemin="0" aria-valuemax="2" aria-valuenow="${progress}"><span style="width:${progress / 2 * 100}%"></span></div><span>${gate.phase === 'repair' ? 'Разбор темы' : `${progress} / 2`}</span></div><main class="lesson-main recap-main" id="main-content" tabindex="-1">${content}</main></div>`;
}
