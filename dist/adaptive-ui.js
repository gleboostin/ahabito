import { brandHeader, esc, copyEsc, icon } from './ui.js';
import { KNOWLEDGE_TEST, skills, getAdaptiveState, ADAPTIVE_MAX_QUESTIONS } from './adaptive.js';
import { buildPersonalPlan, buildSubjectPlans } from './personal-plan.js';
import { diagnosticQuestionDiagram } from './question-diagrams.js';
import { registrationFrame } from './account-auth-ui.js';

const subjectLabel = subject => subject === 'algebra' ? 'Алгебра' : 'Геометрия';
const statusLabels = {
  gap: 'Нужно повторить',
  uncertain: 'Нужно проверить',
  ready: 'Верно в тесте',
  unlearned: 'Ещё не изучал',
  unseen: 'Ещё не проверено',
  practiced: 'Решено без подсказок',
  retained: 'Повторение пройдено',
};
const statusOrder = ['gap', 'uncertain', 'unlearned', 'ready', 'practiced', 'retained', 'unseen'];
const safeStatus = value => Object.hasOwn(statusLabels, value) ? value : 'unseen';

function privacy(storageWorking) {
  return `<p class="onboarding-privacy">${storageWorking
    ? 'Ответы сохраняются в этом браузере на этом устройстве.'
    : 'Сохранение в браузере недоступно. Ответы останутся только до закрытия страницы.'}</p>`;
}

function knowledgeRows(items) {
  return items.map(item => {
    const status = safeStatus(item.status);
    const definition = skills.find(skill => skill.id === item.id);
    return `<li class="adaptive-skill adaptive-skill--${status}"><span class="adaptive-skill-dot" aria-hidden="true"></span><div><strong>${esc(item.title || definition?.title || 'Тема')}</strong><small>${subjectLabel(item.subject || definition?.subject)} · ${esc(item.grade || definition?.grade || '')} класс</small></div><span class="adaptive-skill-status">${statusLabels[status]}</span></li>`;
  }).join('');
}

function knowledgeMap(items) {
  if (!items.length) return '';
  const ordered = [...items].sort((a, b) => statusOrder.indexOf(safeStatus(a.status)) - statusOrder.indexOf(safeStatus(b.status)));
  const checked = ordered.filter(item => item.status !== 'unseen');
  const unseen = ordered.filter(item => item.status === 'unseen');
  return `<section class="adaptive-knowledge" aria-labelledby="adaptive-knowledge-title"><div class="adaptive-section-heading"><h2 id="adaptive-knowledge-title">Что показала проверка</h2><span>По отдельным навыкам</span></div><ul class="adaptive-skills">${knowledgeRows(checked.slice(0, 5))}</ul>${checked.length > 5 ? `<details class="adaptive-details"><summary>Ещё ${checked.length - 5} проверенных навыков ${icon('down')}</summary><ul class="adaptive-skills">${knowledgeRows(checked.slice(5))}</ul></details>` : ''}${unseen.length ? `<details class="adaptive-details adaptive-unseen"><summary>Ещё не проверено: ${unseen.length} ${icon('down')}</summary><p>Эти темы пока не проверены. Проверим их в заданиях урока.</p><ul class="adaptive-skills">${knowledgeRows(unseen)}</ul></details>` : ''}<p class="adaptive-small-note">Тест проверяет только несколько навыков. Остальные проверим в заданиях урока.</p></section>`;
}

function planStep(step, index, lessons, grade) {
  const lesson = lessons.find(item => item.id === step.lessonId);
  if (!lesson) return '';
  const foundation = step.kind === 'foundation' || (grade && lesson.grade < grade);
  const kindLabel = foundation ? 'Повторение' : step.kind === 'check' ? 'Проверка' : step.kind === 'practice' ? 'Практика' : 'Новая тема';
  return `<li class="personal-plan-step ${index === 0 ? 'is-next' : ''}" data-topic-choice><div class="personal-plan-step-content"><button type="button" class="personal-plan-select" data-action="select-topic" data-topic-id="${esc(lesson.id)}" aria-expanded="false" aria-label="Выбрать тему: ${copyEsc(lesson.title)}"><span class="personal-plan-meta"><span>${subjectLabel(lesson.subject)} · ${esc(lesson.grade)} класс</span><span>${kindLabel}</span></span><strong class="personal-plan-title">${copyEsc(lesson.title)}</strong><span class="personal-plan-reason">${esc(step.reason || (foundation ? 'Эта тема нужна для следующих уроков.' : 'Следующая тема по программе.'))}</span></button><div class="topic-choice-actions" data-topic-actions hidden><button type="button" class="button button-primary" data-lesson="${esc(lesson.id)}" aria-label="Начать урок: ${copyEsc(lesson.title)}">Начать урок</button></div></div></li>`;
}

/** Shared by the home screen and the diagnostic results. */
export function personalPlanView(plan, lessons) {
  if (!plan) return '';
  const steps = (plan.steps || []).filter(step => lessons.some(lesson => lesson.id === step.lessonId));
  if (!steps.length) {
    return `<section class="personal-plan personal-plan-empty"><span class="eyebrow">Учебный план</span><h2>Выбери тему</h2><p>Открой любой урок в списке тем.</p><a class="text-link" href="#classes">Открыть уроки ${icon('arrow')}</a></section>`;
  }
  const foundationCount = steps.filter(step => step.kind === 'foundation' || (plan.grade && lessons.find(lesson => lesson.id === step.lessonId)?.grade < plan.grade)).length;
  const previewCount = 4;
  return `<section class="personal-plan" aria-label="Персональная последовательность уроков"><div class="personal-plan-heading"><div><span class="eyebrow">Учебный план</span><h2>Порядок уроков</h2></div><a class="text-link" href="#assessment">Результат теста ${icon('chevron')}</a></div><p class="personal-plan-intro">${foundationCount ? 'Темы идут по главам. Если нужны знания из предыдущих классов, сначала повтори их.' : 'Начни с первого урока. Следующий появится после выполнения заданий текущего.'}</p><ol class="personal-plan-list">${steps.slice(0, previewCount).map((step, index) => planStep(step, index, lessons, plan.grade)).join('')}</ol>${steps.length > previewCount ? `<details class="adaptive-details personal-plan-more"><summary>Следующие уроки · ${steps.length - previewCount} ${icon('down')}</summary><ol class="personal-plan-list" start="${previewCount + 1}">${steps.slice(previewCount).map((step, index) => planStep(step, index + previewCount, lessons, plan.grade)).join('')}</ol></details>` : ''}<p class="adaptive-small-note">Любую тему можно открыть отдельно в разделе «Уроки».</p></section>`;
}

function answerReview(result) {
  const questions = new Map(skills.flatMap(skill => skill.questions.map(question => [question.id, { ...question, skillTitle: skill.title, grade: skill.grade, subject: skill.subject, lessonId: skill.lessonIds[0] }])));
  const answers = Array.isArray(result.answers) ? result.answers : [];
  const articles = answers.map((answer, index) => {
    const question = questions.get(answer.questionId);
    if (!question) return '';
    const choice = Number.isInteger(answer.choice) ? answer.choice : null;
    const correct = choice === question.answer;
    const ownAnswer = choice == null ? (answer.reason === 'not-studied' ? 'Ещё не изучал' : 'Пока не знаю') : (question.options[choice] ?? 'Ответ не сохранён');
    return `<article class="${correct ? 'diagnostic-explanation-correct' : ''}"><span class="adaptive-review-topic">${esc(question.skillTitle)} · ${esc(question.grade)} класс</span><h3>${index + 1}. ${copyEsc(question.prompt)}</h3>${diagnosticQuestionDiagram(question)}<p>Твой ответ: <strong>${esc(ownAnswer)}</strong></p><p>Верный ответ: <strong>${esc(question.options[question.answer])}</strong></p><p>${copyEsc(question.explanation || '')}</p></article>`;
  }).join('');
  return articles ? `<details class="diagnostic-explanations adaptive-answer-review"><summary>Разобрать все ответы ${icon('down')}</summary>${articles}</details>` : '';
}

function fallbackPlan(result, lessons) {
  return {
    grade: result.grade,
    steps: (result.recommendations || []).map(item => typeof item === 'string' ? item : item.lessonId).filter(id => lessons.some(lesson => lesson.id === id)).map(lessonId => ({ lessonId, kind: 'check', reason: 'Тема добавлена по результату теста.' })),
  };
}

function resultContent(learner, lessons, state) {
  const result = learner.assessment;
  const plan = state ? buildPersonalPlan(state, lessons, learner) : fallbackPlan(result, lessons);
  const subjectPlans = state ? buildSubjectPlans(state, lessons, learner) : Object.fromEntries(['algebra', 'geometry'].map(subject => [subject, {...plan, steps:plan.steps.filter(step => lessons.find(lesson => lesson.id === step.lessonId)?.subject === subject)}]));
  const routes = `<section class="adaptive-subject-routes"><h2>Программа по предметам</h2>${['algebra', 'geometry'].map(subject => `<details class="adaptive-details"><summary>${subjectLabel(subject)} · учебный план ${icon('down')}</summary>${personalPlanView(subjectPlans[subject], lessons)}<button class="button button-primary" data-action="choose-subject" data-subject="${subject}">Открыть ${subject === 'algebra' ? 'алгебру' : 'геометрию'} ${icon('arrow')}</button></details>`).join('')}</section>`;
  const knowledge = Array.isArray(plan.knowledge) && plan.knowledge.length ? plan.knowledge : (result.skills || []);
  const checked = Number(result.coverage?.checked ?? result.coverage?.assessed ?? knowledge.filter(skill => skill.status !== 'unseen').length);
  const total = Number(result.coverage?.total ?? knowledge.length);
  const hasGap = knowledge.some(skill => skill.status === 'gap');
  return `<section class="onboarding-card adaptive-result-card"><span class="eyebrow">Результат теста · ${esc(result.grade)} КЛАСС</span><h1>Результат теста</h1><p class="onboarding-lead">${hasGap ? 'Сначала повторим темы, в которых были ошибки, затем перейдём к новым.' : 'Первые уроки выбраны по ответам. Дальнейший порядок зависит от результатов занятий.'}</p><div class="adaptive-result-metrics"><div><strong>${checked}<span> / ${total}</span></strong><span>навыков проверено</span></div><div><strong>${esc(result.total ?? result.answers?.length ?? 0)}</strong><span>ответов сохранено</span></div></div><p class="adaptive-scope-note">Тест охватывает несколько тем, а не всю программу класса.</p>${knowledgeMap(knowledge)}</section>${routes}<section class="onboarding-card adaptive-result-actions">${answerReview(result)}<div class="onboarding-actions"><a class="button button-primary" href="#today">К занятиям ${icon('arrow')}</a><button class="button button-ghost" type="button" data-action="retake-assessment">Пройти заново</button></div></section>`;
}

function questionContent(draft, adaptive, profileGrade) {
  const question = adaptive.question;
  if (!question) return `<section class="onboarding-card"><span class="eyebrow">Ответы сохранены</span><h1>Проверка завершена</h1><p class="onboarding-lead">Можно переходить к урокам.</p><a class="button button-primary" href="#today">К занятиям ${icon('arrow')}</a></section>`;
  const id = esc(question.id);
  const grade = question.grade || skills.find(skill => skill.id === question.skillId)?.grade || profileGrade;
  const lowerGrade = grade < profileGrade;
  const answered = Number(adaptive.answered ?? draft.answers.length);
  const limit = Number(adaptive.maxQuestions || ADAPTIVE_MAX_QUESTIONS);
  const selected = Number.isInteger(draft.selected) ? draft.selected : null;
  return `<div class="adaptive-progress-meta"><span>${draft.version === 3 ? 'Тест знаний' : 'Короткий тест'}</span><span>Вопрос ${answered + 1} ${draft.version === 3 ? `из ~${limit}` : `из ${limit}`}</span></div><div class="onboarding-progress" role="progressbar" aria-label="Ответов сохранено в диагностике" aria-valuemin="0" aria-valuemax="${limit}" aria-valuenow="${Math.min(answered, limit)}" aria-valuetext="${answered} из ${limit} ответов сохранено"><span style="width:${Math.min(100, answered / limit * 100)}%"></span></div><section class="onboarding-card adaptive-question" aria-labelledby="adaptive-question-title" data-adaptive-question="${id}"><div class="adaptive-question-tags"><span>${subjectLabel(question.subject)} · ${esc(grade)} класс</span><span>${esc(question.topic || skills.find(skill => skill.id === question.skillId)?.title || 'Проверяем навык')}</span></div>${lowerGrade ? `<p class="adaptive-foundation-note">${icon('book')}<span>Тема из предыдущего класса.</span></p>` : ''}<h1 id="adaptive-question-title">${copyEsc(question.prompt)}</h1>${diagnosticQuestionDiagram(question, grade)}<div class="answer-options diagnostic-options adaptive-options" role="group" aria-label="Варианты ответа">${question.options.map((option, index) => `<button type="button" class="answer-option ${selected === index ? 'is-selected' : ''}" data-diagnostic-answer="${index}" data-question-id="${id}" aria-pressed="${selected === index}"><span class="answer-letter">${['А', 'Б', 'В', 'Г', 'Д', 'Е'][index] || index + 1}</span><span>${esc(option)}</span>${selected === index ? `<span class="adaptive-selected-mark">${icon('check')}</span>` : ''}</button>`).join('')}</div><div class="adaptive-next"><button class="button button-primary" type="button" data-action="diagnostic-next" data-question-id="${id}" ${selected == null ? 'disabled' : ''}>${answered + 1 === (draft.version === 3 ? KNOWLEDGE_TEST.max : limit) ? 'Завершить тест' : 'Продолжить'} ${icon('arrow')}</button></div><div class="adaptive-skip-options" aria-label="Если не можешь ответить"><button type="button" data-action="diagnostic-unknown" data-question-id="${id}"><strong>Не помню, как решать</strong></button><button type="button" data-action="diagnostic-unlearned" data-question-id="${id}"><strong>Ещё не изучал</strong></button></div></section>`;
}

export function adaptiveAssessmentView(learner, lessons, storageWorking = true, state = null) {
  const draft = learner.assessmentDraft;
  const result = learner.assessment;
  const grade = draft?.grade || result?.grade || learner.profile?.grade || 7;
  let content;
  if ([2, 3].includes(draft?.version)) {
    content = questionContent(draft, getAdaptiveState(draft), grade);
  } else if ([2, 3].includes(result?.version)) {
    content = resultContent(learner, lessons, state);
  } else {
    content = `<section class="onboarding-card adaptive-start"><h1>Мини-тест знаний</h1><p class="onboarding-lead">Тест покажет, какие темы ты уже знаешь, а где есть пробелы. По результату программа подстроится: добавит нужные основы и не будет заставлять проходить знакомое заново.</p><p class="quiz-test-details">10–15 вопросов · 5–7 минут</p><p class="adaptive-scope-note">Если тема незнакома, отвечай «Ещё не изучал» — это тоже учитывается.</p><div class="onboarding-actions"><button class="button button-primary" type="button" data-action="start-assessment">Пройти тест ${icon('arrow')}</button><a class="text-link adaptive-later" href="#today" data-action="assessment-later">Пройти позже</a></div></section>`;
  }
  if (draft || !result) return registrationFrame(`${content}${!storageWorking ? privacy(false) : ''}`, {className:'registration-diagnostic adaptive-page',toolbar:`<span></span><a class="text-link" href="#today">${draft ? 'Продолжить позже' : 'К занятиям'} ${icon('close')}</a>`});
  return `<div class="onboarding-page adaptive-page">${brandHeader()}<header class="onboarding-header"><a class="text-link" href="#today">К занятиям ${icon('close')}</a></header><main class="onboarding-main assessment-main adaptive-main" id="main-content" tabindex="-1">${content}${privacy(storageWorking)}</main></div>`;
}
