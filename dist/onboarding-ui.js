import { brandHeader, esc, copyEsc, icon } from './ui.js';
import { GOALS, FOCUSES, getDiagnostic, birthDateBounds } from './learner.js';
import { authBrand, authBackdrop, legalLinks, registrationProgress, registrationFrame } from './account-auth-ui.js';
import { LESSON_DURATION_LABEL } from './learning-format.js';
import { adaptiveAssessmentView } from './adaptive-ui.js';
import { ADAPTIVE_MAX_QUESTIONS } from './adaptive.js';
import { diagnosticQuestionDiagram } from './question-diagrams.js';
import { slideCommitView } from './slide-commit.js';
import { sectionArtwork } from './section-art.js';

function quizAnswer(field, value, label, description, selected) {
  const active = String(value) === String(selected);
  return `<button type="button" class="quiz-answer ${active ? 'is-selected' : ''}" data-setup-field="${field}" data-setup-value="${esc(value)}" aria-pressed="${active}"><span class="quiz-answer-copy"><strong>${esc(label)}</strong>${description ? `<small>${esc(description)}</small>` : ''}</span><span class="quiz-answer-status" aria-hidden="true">${icon('check')}</span></button>`;
}
function privacy(storageWorking) {
  return `<p class="onboarding-privacy">${storageWorking ? 'Прогресс сохраняется в этом браузере на этом устройстве.' : 'Сохранение в браузере недоступно. Ответы и прогресс останутся только до закрытия страницы.'}</p>`;
}
export function onboardingView(learner, editing = false, storageWorking = true) {
  const s = learner.setup;
  // Subjects are chosen only in #settings; a saved step 3 moves on.
  const raw = Math.min(editing ? 4 : 5, s.step), step = !editing && raw === 3 ? 4 : raw;
  const position = editing || step < 3 ? step : step - 1;
  const accountSetup = s.accountSetup === true && !editing;
  const birthday = accountSetup && s.birthDatePending;
  const titles = ['Как тебя называть?', 'Выбери свой класс', 'Какая у тебя цель?', 'Что хочешь изучать?', 'Где ты учишься?', 'Пройдём небольшой тест?'];
  const leads = ['Можно указать имя или никнейм.', '', '', '', 'Необязательно. Можно пропустить.', 'Ответы помогут выбрать первые уроки.'];
  const textStep = step === 0 || step === 4;
  const bounds = birthDateBounds();
  let content = '';
  if (birthday) {
    content = `<form id="onboarding-form" class="quiz-text-form account-auth-form" novalidate><label class="account-auth-field" for="quiz-input"><span>Дата рождения</span><input class="quiz-input" id="quiz-input" name="birthDate" type="date" autocomplete="bday" min="${bounds.min}" max="${bounds.max}" required value="${esc(s.birthDate || '')}" aria-describedby="onboarding-error"></label><div id="onboarding-error" class="form-error" role="alert"></div><div class="quiz-actions"><button class="button button-primary" type="submit">Продолжить ${icon('arrow')}</button></div></form>`;
  } else if (textStep) {
    const isName = step === 0;
    const name = isName ? 'name' : 'country';
    content = `<form id="onboarding-form" class="quiz-text-form account-auth-form" novalidate><label class="account-auth-field" for="quiz-input"><span>${isName ? 'Имя' : 'Страна или школьная программа'}</span><input class="quiz-input" id="quiz-input" name="${name}" type="text" autocomplete="${isName ? 'given-name' : 'country-name'}" maxlength="${isName ? 40 : 60}" ${isName ? 'required' : ''} value="${esc(s[name])}" placeholder="${isName ? 'Твоё имя' : 'Например, Кыргызстан'}" aria-describedby="onboarding-error"></label>${editing && isName ? `<label class="account-auth-field" for="profile-birth-date"><span>Дата рождения <small>необязательно</small></span><input id="profile-birth-date" name="birthDate" type="date" autocomplete="bday" min="${bounds.min}" max="${bounds.max}" value="${esc(s.birthDate || '')}"></label>` : ''}<div id="onboarding-error" class="form-error" role="alert"></div><div class="quiz-actions"><button class="button button-primary" type="submit">${editing && step === 4 ? 'Сохранить' : 'Продолжить'} ${icon('arrow')}</button>${!isName ? '<button class="text-link" type="button" data-action="setup-country-skip">Пропустить</button>' : ''}</div></form>`;
  } else if (step === 1) {
    content = `<div class="quiz-answers quiz-grades" role="group" aria-label="Выбери класс">${[7,8,9,10,11].map(g=>quizAnswer('grade',g,String(g),'класс',s.grade)).join('')}</div>`;
  } else if (step === 2) {
    content = `<div class="quiz-answers" role="group" aria-label="Выбери цель">${GOALS.map(g=>quizAnswer('goal',g.id,g.label,'',s.goal)).join('')}</div>`;
  } else if (step === 3) {
    content = `<div class="quiz-answers" role="group" aria-label="Выбери предметы">${FOCUSES.map(f=>quizAnswer('focus',f.id,f.label,'',s.focus)).join('')}</div>`;
  } else {
    content = `<p class="quiz-test-details">${ADAPTIVE_MAX_QUESTIONS} вопросов · примерно 3–5 минут</p><div class="quiz-actions"><button type="button" class="button button-primary" data-action="setup-test">Пройти тест ${icon('arrow')}</button><button type="button" class="button button-ghost" data-action="setup-skip">Пропустить тест</button></div>`;
  }
  if (!birthday && step >= 1 && step <= 3) {
    const valid = step === 1 ? [7,8,9,10,11].includes(s.grade) : step === 2 ? GOALS.some(g=>g.id===s.goal) : FOCUSES.some(f=>f.id===s.focus);
    content += `<div class="quiz-actions"><button type="button" class="button button-primary" data-action="setup-next" data-setup-step="${step}" ${valid ? '' : 'disabled'}>Продолжить ${icon('arrow')}</button></div>`;
  }
  const progressStep = birthday ? 2 : accountSetup ? Math.min(position+2,editing ? 6 : 5) : Math.min(position+1,editing ? 5 : 4);
  const canBack = !birthday && step > 0;
  return `<div class="account-auth-page registration-quiz setup-quiz">${authBackdrop()}<main class="account-auth-main quiz-main" id="main-content" tabindex="-1"><section class="account-auth-card registration-card">${authBrand()}<div class="registration-toolbar">${canBack ? '<button type="button" class="icon-button" data-action="setup-back" aria-label="Предыдущий вопрос">'+icon('back')+'</button>' : '<span></span>'}${editing ? '<a class="text-link" href="#account">Закрыть '+icon('close')+'</a>' : '<span class="registration-caption">'+(accountSetup ? 'Регистрация' : 'Учебный профиль')+'</span>'}</div>${registrationProgress(progressStep,editing ? (accountSetup ? 6 : 5) : (accountSetup ? 5 : 4))}<section class="quiz-stage" aria-labelledby="quiz-title"><h1 id="quiz-title">${birthday ? 'Когда у тебя день рождения?' : titles[step]}</h1>${birthday ? '<p class="quiz-lead">Дата останется в твоём профиле.</p>' : leads[step] ? `<p class="quiz-lead">${esc(leads[step])}</p>` : ''}${content}</section>${!storageWorking ? `<div class="quiz-privacy">${privacy(storageWorking)}</div>` : ''}</section>${legalLinks()}</main></div>`;
}

export const ASSESSMENT_LOADING_STAGES = [
  'Проверяем ответы',
  'Выбираем темы для повторения',
  'Составляем порядок уроков',
];

export function assessmentLoadingView(stage = 0, storageWorking = true) {
  const current = Math.max(0, Math.min(ASSESSMENT_LOADING_STAGES.length - 1, Number.isInteger(stage) ? stage : 0));
  return registrationFrame(`<div class="assessment-preparation-card" aria-labelledby="assessment-preparation-title"><div class="assessment-loader" aria-hidden="true">${icon('book')}</div><h1 id="assessment-preparation-title">Готовим результат</h1><p class="assessment-loading-status" role="status" aria-live="polite" aria-atomic="true">${ASSESSMENT_LOADING_STAGES[current]}</p><div class="assessment-preparation-steps" aria-hidden="true">${ASSESSMENT_LOADING_STAGES.map((_,index)=>`<span data-preparation-step="${index}" class="${index <= current ? 'is-active' : ''}"></span>`).join('')}</div><a class="text-link" href="#today">На главную ${icon('arrow')}</a></div>${!storageWorking ? privacy(false) : ''}`, {className:'assessment-preparation-page',cardClass:'registration-complete'});
}

export function onboardingReadyView(learner, storageWorking = true) {
  return registrationFrame(`<div class="ready-screen__art">${sectionArtwork('study')}</div><h1>Можно начинать</h1><p class="account-auth-lead">Программа ${learner.profile.grade} класса готова.</p>${slideCommitView()}${!storageWorking ? privacy(false) : ''}`, {className:'onboarding-ready-page',cardClass:'registration-complete ready-screen'});
}

export function assessmentView(learner, lessons, storageWorking = true, state = null) {
  if ([2, 3].includes(learner.assessmentDraft?.version) || (!learner.assessmentDraft && (!learner.assessment || [2, 3].includes(learner.assessment.version)))) {
    return adaptiveAssessmentView(learner, lessons, storageWorking, state);
  }
  const draft = learner.assessmentDraft;
  const result = learner.assessment;
  const grade = draft?.grade || result?.grade || learner.profile.grade;
  const questions = getDiagnostic(grade);
  const index = draft?.answers.length || 0;
  let content;
  if (draft) {
    const q = questions[index];
    content = `<span class="eyebrow">${q.subject === 'algebra' ? 'АЛГЕБРА' : 'ГЕОМЕТРИЯ'} · ${grade} КЛАСС</span><h1>${copyEsc(q.prompt)}</h1>${diagnosticQuestionDiagram(q, grade)}<div class="answer-options diagnostic-options" role="group" aria-label="Варианты ответа">${q.options.map((o,i)=>`<button class="answer-option ${draft.selected === i ? 'is-selected' : ''}" data-diagnostic-answer="${i}" aria-pressed="${draft.selected === i}"><span class="answer-letter">${['А','Б','В','Г'][i]}</span><span>${esc(o)}</span></button>`).join('')}</div><div class="onboarding-actions"><button class="button button-ghost diagnostic-skip" data-action="diagnostic-unknown">Пока не знаю</button><button class="button button-primary" data-action="diagnostic-next" ${draft.selected == null ? 'disabled' : ''}>${index === questions.length-1 ? 'Завершить тест' : 'Продолжить'}${icon('arrow')}</button></div>`;
  } else if (result) {
    const suggested = result.recommendations.length
      ? result.recommendations.map(id=>lessons.find(l=>l.id===id)).filter(Boolean)
      : lessons.filter(l=>l.grade === grade);
    content = `<div class="assessment-summary"><span class="eyebrow">РЕЗУЛЬТАТ ТЕСТА · ${grade} КЛАСС</span><h1>${result.correct === result.total ? 'Все ответы верны' : 'Есть темы для повторения'}</h1><p class="onboarding-lead">${result.correct === result.total ? 'Все ответы верны. Можно переходить к урокам.' : 'Начни с тем, в которых были ошибки или ответ «Пока не знаю».'}</p><div class="assessment-score"><strong>${result.correct}<span> / ${result.total}</span></strong><span>верных ответов</span></div><div class="subject-scores">${result.subjects.map(s=>`<div><strong>${s.correct} из ${s.total}</strong><span>${esc(s.label)}</span></div>`).join('')}</div></div><p class="assessment-note">Это результат прежнего теста по двум темам. Новый тест также проверяет знания из предыдущих классов. Все уроки доступны и без теста.</p><div class="diagnostic-recommendations"><h2>Первые уроки</h2>${suggested.map(l=>`<a href="#lesson/${l.id}"><strong>${copyEsc(l.title)}</strong><span>${l.subject==='algebra'?'Алгебра':'Геометрия'} · ${LESSON_DURATION_LABEL} ${icon('arrow')}</span></a>`).join('')}</div><details class="diagnostic-explanations"><summary>Разобрать все ответы</summary>${questions.map((q,i)=>`<article class="${result.answers[i]===q.answer?'diagnostic-explanation-correct':''}"><h3>${i+1}. ${copyEsc(q.prompt)}</h3>${diagnosticQuestionDiagram(q, grade)}<p>Твой ответ: <strong>${result.answers[i] == null ? 'Пока не знаю' : esc(q.options[result.answers[i]])}</strong></p><p>Верный ответ: <strong>${esc(q.options[q.answer])}</strong>. ${copyEsc(q.explanation)}</p></article>`).join('')}</details><div class="onboarding-actions"><a class="button button-primary" href="#today">К занятиям ${icon('arrow')}</a><button class="button button-ghost" data-action="retake-assessment">Пройти заново</button></div>`;
  } else {
    content = `<h1>С каких тем начать?</h1><p class="onboarding-lead">${ADAPTIVE_MAX_QUESTIONS} вопросов по выбранным предметам. По ответам выберем первые уроки. Остальные темы проверим в заданиях.</p><div class="onboarding-actions"><button class="button button-primary" data-action="start-assessment">Подобрать программу ${icon('arrow')}</button><a class="button button-ghost" href="#today">Позже</a></div>`;
  }
  if (draft) return registrationFrame(`<div class="assessment-meta"><span>Короткий тест</span><span>Вопрос ${index+1} из ${questions.length}</span></div><div class="onboarding-progress" role="progressbar" aria-label="Ответов сохранено" aria-valuemin="0" aria-valuemax="${questions.length}" aria-valuenow="${index}"><span style="width:${index/questions.length*100}%"></span></div><section class="onboarding-card adaptive-question">${content}</section>${!storageWorking ? privacy(false) : ''}`, {className:'registration-diagnostic',toolbar:`<span></span><a class="text-link" href="#today">Продолжить позже ${icon('close')}</a>`});
  return `<div class="onboarding-page">${brandHeader()}<header class="onboarding-header"><a class="text-link" href="#today">К занятиям ${icon('close')}</a></header><main class="onboarding-main assessment-main" id="main-content" tabindex="-1"><section class="onboarding-card">${content}</section>${privacy(storageWorking)}</main></div>`;
}
