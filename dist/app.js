import { lessonText } from './content-copy.js';
import { lessons } from './content.js';
import { reviewQuestions } from './review-content.js';
import { STORAGE_KEY, freshState, readState, getStats, finishSession, finishCourse, storeDraft, clearFinishedDrafts, markAnswerChecked } from './model.js';
import { esc, shell, bottomNavigationView, todayView, homeSearchPrompt, learningPlanView, classView, topicsView, topicResults, reviewView, progressView, accountView, ratingView, lessonView, theoryView } from './ui.js';
import { searchLessons, lessonReady } from './curriculum.js';
import { freshLearner, GOALS, FOCUSES, getDiagnostic, evaluateDiagnostic, getLearningPlan, prepareAccountSetup, validBirthDate } from './learner.js';
import { onboardingView, assessmentView, assessmentLoadingView, onboardingReadyView, ASSESSMENT_LOADING_STAGES } from './onboarding-ui.js';
import { createSlideCommit } from './slide-commit.js';
import { activeNavIndex } from './gooey-nav.js';
import { createPillNav } from './pill-nav.js';
import { createAdaptiveDraft, createKnowledgeDraft, getAdaptiveState, answerAdaptive, evaluateAdaptive } from './adaptive.js';
import { createRecap, readRecap, recapQuestion, beginRecap, selectRecapAnswer, checkRecap, failRecap, advanceRecap, retryRecap, completeRecap, isRecapBlocking, resolveRecap, rememberRecapPass } from './recap.js';
import { recapView } from './recap-ui.js';
import { createCourse, currentCourseStep, continueCourseTheory, selectCourseAnswer, checkCourse, confirmCourseWritten, reviseCourseWritten, helpCourse, advanceCourse, retryCourse, completeCourse } from './course.js';
import { courseView } from './course-ui.js';
import { currentTheoryPage } from './theory-pages.js';
import { createInterfaceMotion } from './interface-motion.js';
import { studySubject, selectStudySubject, validStudySubject } from './subject-study.js';
import { appRouteFromHash, createTelegramBridge, whenTelegramReady, telegramDisplayName } from './telegram.js';
import { subjectSpaceView } from './subject-space.js';
import { createAboutMotion } from './about-motion.js';
import { toggleTopicChoice } from './topic-choice.js';
import { createAccountClient } from './account-client.js';
import { createAccountFlow, accountError } from './account-flow.js';
import { togglePasswordVisibility } from './password-visibility.js';
import { sidebarProfileView } from './card-nav-view.js';
import { createAuthScreen } from './auth-screen.js';
import { profileSettingsView, profileFromSettings } from './profile-settings.js';
import { examRoute, directionById } from './directions.js';
import { examView } from './exam-space.js';
import { renderAuthLoading, updateAuthLiveHints, accountIdentityView, accountCredentialsView, registrationTransferView } from './account-auth-ui.js';
import { setGuideOverrides } from './learner-guides.js';
import { createTutorConversation, mountTutorChat } from './tutor-chat.js';
import { mountStudentChat } from './chat-client.js';
import { mountRating } from './rating-client.js';
import { accountPeriodView, accountHeroIdentity, accountSessionRows } from './account-profile-view.js';
import { createHomeData } from './redesign/home-data.js';
import { syncSmoothScroll } from './redesign/smooth-scroll.js';
import { bindThemeToggle } from './theme.js';
import { createSkyHeader } from './sky-header.js';
import { writeCourseFilter } from './course-filter.js';

const root = document.querySelector('#app');
const dialog = document.querySelector('#leave-dialog');
const interfaceMotion = createInterfaceMotion(document,window);
let bottomNavTapAt = -Infinity, deferredRouteFrame = 0;
function cancelDeferredRoute() {
  if (deferredRouteFrame) cancelAnimationFrame(deferredRouteFrame);
  deferredRouteFrame = 0;
}
let state;
let storageWorking = true;
try { state = readState(localStorage.getItem(STORAGE_KEY), lessons); }
catch { state = freshState(); storageWorking = false; }
let route = '';
const themeControls = bindThemeToggle();
// Header menus, ⌘K search and the tab indicator; bound once, they survive re-renders.
const skyHeader = createSkyHeader({
  lessons,
  onCourse: value => { writeCourseFilter(value); renderRoute(route, false); },
  onAsk: query => { if (!query) return; pendingTutorQuery = query.slice(0, 2000); requestRoute('classes'); },
});
let session = null;
let pendingRoute = null;
let toastTimer;
let assessmentPreparation = null;
let readyCommit = null;
let bottomNavEngine = null;
let bottomNavVisible = false;
let aboutMotion = null;
let homeController = null;
let homeRenderGeneration = 0;
let tutorController = null;
let chatController = null;
let ratingController = null;
let adaptiveController = null;
let tutorConversation = createTutorConversation();
let pendingTutorQuery = '';
let pendingTutorGuestTransfer = false;
let filters = { query: '', grade: 'all', subject: 'all' };
let telegram = createTelegramBridge(undefined, document);
let accountDisplayName = '';
let telegramPreviewName = '';
let accountsReady = false;
let accountStateChanged = false;
let authState = {user:null,providers:{username:false},sync:'idle'};
let authScreen = {mode:'credentials'};
let authMode = 'login';
let registrationTransferSkippedFor = null;
let registrationTransferBusyFor = null;
let registrationTransferError = '';
let adminController = null;
let accountPeriod = 7;
let adminGeneration = 0;
const credentialHosts = new WeakMap();
const accounts = createAccountClient({
  storage: { getItem:key=>localStorage.getItem(key), setItem:(key,value)=>localStorage.setItem(key,value), removeItem:key=>localStorage.removeItem(key), keys:()=>Object.keys(localStorage) },
  storageKey:STORAGE_KEY, freshState,
  normalizeState:value=>readState(value ? JSON.stringify(value) : null,lessons),
  onState:value=>{ state = value; session = null; accountStateChanged = true; },
  onChange:value=>{
    const stateChanged = accountStateChanged;
    accountStateChanged = false;
    const ownerChanged = String(authState.user?.id || 'guest') !== String(value.user?.id || 'guest');
    if (ownerChanged) {
      // Only the question explicitly carried through the guest login action may
      // cross into an account. No existing conversation crosses owners.
      if (!(pendingTutorGuestTransfer && !authState.user && value.user)) pendingTutorQuery = '';
      pendingTutorGuestTransfer = false;
      tutorConversation = createTutorConversation(value.user?.id || 'guest');
    }
    authState = value;
    refreshSidebarProfile();
    if (accountsReady && ownerChanged && (route === 'adaptive' || route === 'adaptive/map' || route === 'learning' || route.startsWith('learning/') || route === 'classroom')) renderRoute(route, false);
    if (accountsReady && route === 'classes') tutorController?.refresh({state,stats:getStats(state,lessons),user:value.user,tutorAvailable:value.providers?.tutor !== false,conversation:tutorConversation});
    storageWorking = !value.storageError;
    accountDisplayName = accountName(value.user) || telegramPreviewName;
    if (accountsReady && route === 'today' && (stateChanged || ownerChanged)) {
      homeController?.update({
        prompt: homeSearchPrompt(state, accountDisplayName),
        homeData: createHomeData(state, lessons, { name: accountDisplayName }),
        ...(ownerChanged ? { initialQuery: '', adaptiveUserId: value.user?.id } : {}),
      });
    }
    if (accountsReady && stateChanged && route.startsWith('lesson/')) {
      // Rebind the visible controls to the replacement draft after a cloud refresh.
      pendingRoute = null;
      if (dialog.open) dialog.close();
      renderRoute(state.drafts[route.slice(7)] ? route : 'today', false);
    }
    if (accountsReady && route === 'account') updateAccountIdentity();
    if (accountsReady && route === 'admin' && !value.user) requestRoute('auth');
  },
});
// Credential setup for older accounts lives on the account page.
const accountFlow = createAccountFlow({client:accounts,
  onChange:value=>{authScreen=value;if(accountsReady && route==='account')updateAccountCredentials(true);},
  onCredentialsSaved:()=>{if(route==='account')updateAccountIdentity();notify('Никнейм и пароль сохранены.');},
});
// Sign-in and registration screen. After success: the operator goes to the
// panel, a teacher to the home with the approval banner, a learner without the
// knowledge test is asked to take it (unless they chose «Пройти позже»).
const authController = createAuthScreen({client:accounts,
  getGuestState:()=>authState.user ? null : state,
  onAuthenticated:afterAuthentication,
});
function afterAuthentication({mode,user}={}) {
  session=null; authMode='login';
  // The registration form already asked whether to move guest lessons.
  if(mode==='register' && user?.id)registrationTransferSkippedFor=user.id;
  if(user?.role==='admin' && mode!=='register'){requestRoute('admin');return;}
  if(user?.accountType==='teacher'){requestRoute(user.teacherStatus==='approved' && mode!=='register' ? 'classroom' : 'today');return;}
  if(!state.learner.onboarded){requestRoute((mode!=='register' && authState.canImportGuest) ? 'account' : 'onboarding');return;}
  // A question typed before signing in is answered first; the test waits.
  if(pendingTutorQuery){requestRoute('classes');return;}
  if(!state.learner.assessment && !state.learner.assessmentDeferredAt){requestRoute('assessment');return;}
  requestRoute('today');
}
// A teacher waiting for approval sees why classes are not available yet.
function teacherBanner(main) {
  const status=authState.user?.accountType==='teacher' ? authState.user.teacherStatus : null;
  if(!status || status==='approved' || !main)return;
  main.insertAdjacentHTML('beforebegin',status==='revoked'
    ? '<aside class="teacher-banner teacher-banner--revoked" role="status"><strong>Доступ учителя не подтверждён</strong><span>Администратор отклонил заявку или отозвал доступ. Если это ошибка, напиши ему.</span></aside>'
    : '<aside class="teacher-banner" role="status"><strong>Заявка учителя на проверке</strong><span>Как только администратор её подтвердит, в разделе «Мои классы» появится создание классов. Пока можно пользоваться Ahabito как обычно.</span><a class="text-link" href="#classroom">Мои классы</a></aside>');
}
function openAuth(mode='login'){authMode=mode==='register'?'register':'login';requestRoute('auth');}

// The nickname is canonical (lower case); show the casing typed at sign-up.
function accountName(user) {
  const nick=String(user?.username||'').trim(), shown=String(user?.displayName||'').trim();
  return nick && shown && shown.toLowerCase().normalize('NFKC')===nick ? shown : nick || shown;
}
function refreshSidebarProfile() {
  const card=document.querySelector?.('.app-sidebar__profile');
  if(!card)return;
  const profile=state.learner?.profile;
  card.outerHTML=sidebarProfileView({name:profile?.name,grade:profile?.grade ?? state.grade},authState.user);
}
function paintAuth() {
  authController.mount(root,{mode:authMode,available:authState.providers?.username!==false});
}
function updateAccountIdentity() {
  const host=document.querySelector('#account-identity-root');
  if(!host)return;
  const profile=state.learner?.profile, grade=Number(profile?.grade ?? state.grade);
  host.innerHTML=accountHeroIdentity({user:authState.user,profile,grade,sync:authState.sync});
  const session=document.querySelector('#account-session-root');
  if(session)session.innerHTML=accountSessionRows({user:authState.user});
  const notices=document.querySelector('#account-notices-root');
  if(notices)notices.innerHTML=(authState.error?`<p class="account-auth-error" role="alert">${esc(accountError(authState.error))}</p>`:'')
    +(authState.canImportGuest?'<section class="account-transfer"><p>На этом устройстве есть занятия без аккаунта.</p><button class="button button-ghost" data-action="auth-import">Перенести их в аккаунт</button></section>':'')
    +(authState.sync==='conflict'?'<section class="account-transfer" role="alert"><p>На другом устройстве уже есть новая версия прогресса. Перед выбором сохраним резервную копию этой версии в браузере.</p><button class="button button-primary" data-action="auth-remote">Загрузить из аккаунта</button><button class="button button-ghost" data-action="auth-local">Оставить версию с этого устройства</button></section>':'');
  updateAccountCredentials();
}
function updateAccountCredentials(force = false) {
  const host=document.querySelector('#account-credentials-root');
  if(!host)return;
  const identity=JSON.stringify([authState.user?.id,authState.user?.username,authState.user?.hasPassword]);
  if(!force && credentialHosts.get(host)===identity)return;
  credentialHosts.set(host,identity);
  host.innerHTML=accountCredentialsView({user:authState.user,...(authScreen.mode==='credentials'?authScreen:{})});
}
async function refreshGuides() {
  try {
    const result=await accounts.api('/api/content/guides');
    setGuideOverrides(result.overrides);
  } catch { /* Bundled explanations remain available offline. */ }
}
async function accountAction(button) {
  const action=button.dataset.action;
  if(!action?.startsWith('auth-'))return false;
  if(action==='auth-setup-import' || action==='auth-setup-fresh') {
    const owner=authState.user?.id;
    if(route!=='onboarding' || !owner || !authState.canImportGuest || registrationTransferBusyFor)return true;
    registrationTransferError='';
    const afterTransfer=()=>requestRoute(!state.learner.onboarded ? 'onboarding' : state.learner.assessment ? 'today' : 'assessment');
    if(action==='auth-setup-fresh'){
      registrationTransferSkippedFor=owner;
      if(state.learner.onboarded)afterTransfer();else renderRoute('onboarding');
      return true;
    }
    registrationTransferBusyFor=owner;renderRoute('onboarding',false);
    try{
      await accounts.importGuest();
      if(authState.user?.id===owner)afterTransfer();
    }catch(error){
      if(authState.user?.id===owner){registrationTransferError=accountError(error);renderRoute('onboarding',false);}
    }finally{
      registrationTransferBusyFor=null;
      if(authState.user?.id===owner && route==='onboarding' && authState.canImportGuest)renderRoute('onboarding',false);
    }
    return true;
  }
  try {
    if(action==='auth-toggle-password')togglePasswordVisibility(button);
    else if(action==='auth-mode')openAuth(button.dataset.mode);
    else if(action==='auth-cancel')accountFlow.cancel();
    else if(action==='auth-guest'){accounts.useGuest();requestRoute(state.learner.onboarded?'today':'onboarding');}
    else if(action==='auth-sync-retry')await accounts.retrySync();
    else if(action==='auth-import'){await accounts.importGuest();renderRoute('account',false);}
    else if(action==='auth-remote'){await accounts.reloadRemote();renderRoute('account',false);}
    else if(action==='auth-local' && window.confirm('Заменить прогресс в аккаунте версией с этого устройства?')){await accounts.replaceRemote();renderRoute('account',false);}
    else if(action==='auth-logout'){
      await accounts.logout();accountDisplayName='';registrationTransferSkippedFor=null;openAuth('login');
    }
  }catch(error){notify(error.code==='unsynced_progress'?'Сначала сохрани изменения в аккаунте или выбери версию прогресса. Выход отменён.':accountError(error));}
  return true;
}

function notify(message) {
  const toast = document.querySelector('#toast');
  toast.textContent = message;
  toast.classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('visible'), 4200);
}
function save() {
  try {
    accounts.saveState(state);
    storageWorking = !accounts.snapshot().storageError;
  } catch {
    if (storageWorking) notify('Браузер не смог сохранить прогресс. Он останется доступен до закрытия страницы.');
    storageWorking = false;
  }
}
function persistSession() {
  state = storeDraft(state, session);
  session = state.drafts[session.lessonId];
  save();
}
function resolvedLesson() {
  const lesson = lessons.find(l => l.id === session?.lessonId);
  return lesson && session.bank === 'review' ? { ...lesson, questions: reviewQuestions[lesson.id] || lesson.questions } : lesson;
}
function recapBlocking() {
  return !!session && isRecapBlocking(session.recap, lessons);
}
function prepareCourse() {
  if (!session || session.resultSaved || session.mode !== 'learn' || session.course) return;
  session = { ...session, course:createCourse(lessons.find(l => l.id === session.lessonId)), courseMigrated:session.step >= 0 };
  persistSession();
}
function updateCourseInput(element) {
  if (!session?.course || session.course.phase !== 'question' || session.resultSaved || recapBlocking()) return;
  const lesson = lessons.find(item => item.id === session.lessonId);
  const question = currentCourseStep(session.course, lesson)?.question;
  if (!question || element.dataset.courseQuestion !== question.id) return;
  if (element.dataset.courseNotes != null) {
    session = { ...session, solutionNotes:{...session.solutionNotes, [question.id]:element.value.slice(0,4000)} };
  } else if (element.dataset.courseInput != null && ['text', 'written'].includes(question.inputMode)) {
    const limit = question.inputMode === 'written' ? 2000 : 240;
    if (element.value.length > limit) element.value = element.value.slice(0,limit);
    const course = selectCourseAnswer(session.course, element.value, lesson, question.id);
    session = {...session, course};
    const check = document.querySelector('[data-action="course-check"]');
    if (check) check.disabled = question.inputMode === 'written' ? element.value.trim().length < 10 : !element.value.trim();
    const error = document.querySelector('#course-input-error');
    if (error) error.textContent = '';
  } else return;
  persistSession();
}
function insertMathSymbol(symbol) {
  const input = document.querySelector('#course-answer');
  if (!input || input.readOnly || !session?.course || session.course.phase !== 'question') return;
  const position = input.selectionStart ?? input.value.length;
  const end = input.selectionEnd ?? position;
  if (input.value.length - (end - position) + symbol.length > 240) return;
  input.setRangeText(symbol, position, end, 'end');
  if (symbol === 'sqrt()') input.setSelectionRange(position + 5, position + 5);
  input.focus({preventScroll:true});
  updateCourseInput(input);
}
function handleCourse(button) {
  if (!route.startsWith('lesson/') || !session?.course || session.resultSaved || recapBlocking()) return;
  const lesson = lessons.find(l => l.id === session.lessonId);
  const course = session.course;
  const questionId = button.dataset.courseQuestion;
  const action = button.dataset.action;
  let next = course;
  if (action === 'course-theory-next' || action === 'course-theory-back') {
    if (course.phase !== 'theory') return;
    const step = currentCourseStep(course,lesson);
    const {pages,index} = currentTheoryPage(session,step,lesson);
    if (button.dataset.theoryStep !== step.id || button.dataset.theoryPage !== String(index)) return;
    const target = index + (action === 'course-theory-back' ? -1 : 1);
    if (target < 0) return;
    if (target < pages.length) {
      session = {...session,theoryPage:{stepId:step.id,index:target}};
      persistSession();
      renderLesson(true);
      window.scrollTo({top:0,behavior:'instant'});
      return;
    }
  }
  if (button.dataset.courseAnswer != null) next = selectCourseAnswer(course, Number(button.dataset.courseAnswer), lesson, questionId);
  else if (action === 'course-theory-next') next = continueCourseTheory(course, lesson);
  else if (action === 'course-check') next = checkCourse(course, lesson, questionId);
  else if (action === 'course-confirm-written') next = confirmCourseWritten(course, lesson, questionId);
  else if (action === 'course-retry-written') next = reviseCourseWritten(course, lesson, questionId);
  else if (action === 'course-help') next = helpCourse(course, lesson, questionId);
  else if (action === 'course-next') next = advanceCourse(course, lesson, questionId);
  else if (action === 'course-retry') next = retryCourse(course, lesson);
  else if (action === 'course-complete') next = completeCourse(course, lesson);
  if (next === course) {
    if (action === 'course-check' && ['text', 'written'].includes(currentCourseStep(course, lesson)?.question.inputMode)) {
      const error = document.querySelector('#course-input-error');
      if (error) error.textContent = currentCourseStep(course, lesson).question.inputMode === 'written' ? 'Запиши своё рассуждение: не меньше 10 символов.' : 'Запиши ответ перед проверкой.';
    }
    return;
  }
  session = { ...session, course:next };
  if (next.phase === 'complete') state = finishCourse(state, session, lesson);
  persistSession();
  const selecting = button.dataset.courseAnswer != null;
  renderLesson(!selecting);
  if (selecting) document.querySelector(`[data-course-answer="${next.selected}"]`)?.focus({preventScroll:true});
  else window.scrollTo({top:0,behavior:'instant'});
  if (action === 'course-check' && next.phase !== 'self-check') haptic(next.phase === 'repair' ? 'warning' : 'success');
}
function prepareRecap() {
  if (!session) return;
  const recap = session.mode === 'review' || session.resultSaved ? null
    : resolveRecap(state, session.lessonId, session.recap, lessons);
  if (recap?.phase === 'complete') state = rememberRecapPass(state, recap, lessons);
  if (recap || session.recap) {
    session = { ...session, recap };
    persistSession();
  }
}
function handleRecap(button) {
  if (!route.startsWith('lesson/') || !session || !recapBlocking()) return;
  const gate = session.recap;
  const questionId = button.dataset.recapQuestion;
  const action = button.dataset.action;
  let next = gate;
  if (button.dataset.recapAnswer != null) next = selectRecapAnswer(gate, Number(button.dataset.recapAnswer), lessons, questionId);
  else if (action === 'recap-begin') next = beginRecap(gate);
  else if (action === 'recap-check') next = checkRecap(gate, lessons, questionId);
  else if (action === 'recap-help') next = failRecap(gate, lessons, questionId);
  else if (action === 'recap-next' && questionId === recapQuestion(gate, lessons)?.id) next = advanceRecap(gate, lessons);
  else if (action === 'recap-retry') next = retryRecap(gate, lessons);
  else if (action === 'recap-continue') next = completeRecap(gate, lessons);
  if (next === gate) return;
  // The entry check does not complete either lesson or change XP / review intervals.
  session = { ...session, recap: next };
  if (next.phase === 'complete') state = rememberRecapPass(state, next, lessons);
  persistSession();
  const selecting = button.dataset.recapAnswer != null;
  renderLesson(!selecting);
  if (selecting) document.querySelector(`[data-recap-answer="${next.selected}"]`)?.focus({preventScroll:true});
  else {
    window.scrollTo({top:0,behavior:'instant'});
    if (action === 'recap-check') haptic(next.phase === 'repair' ? 'warning' : 'success');
  }
}
function normalizeRoute(hash) {
  const value = appRouteFromHash(hash) || 'today';
  if (value === 'profile') return 'account';
  if (value === 'assistant') return 'chat';
  if (['today','courses','plan','classes','topics','review','progress','chat','rating','account','onboarding','settings','assessment','ready','auth','admin'].includes(value)) return value;
  if (/^chat\/[A-Za-z0-9_-]{8,150}$/.test(value)) return value;
  // The former SAT section is now the sat-math course of the adaptive practice.
  if (value === 'sat' || value.startsWith('sat/')) return 'adaptive';
  if (['adaptive','adaptive/map','learning','classroom'].includes(value)) return value;
  if (/^learning\/(school|sat|ielts|state-exams)$/.test(value)) return value;
  if (/^class\/(7|8|9|10|11)$/.test(value)) return value;
  if (/^subject\/(algebra|geometry)$/.test(value)) return value;
  // Exam directions: announced ones open a stub, active ones their own module.
  if (value.startsWith('exam/')) return examRoute(value.slice(5)) ?? 'today';
  if (value.startsWith('lesson/') && lessons.some(l => l.id === value.slice(7))) return value;
  if (value.startsWith('theory/') && lessons.some(l => l.id === value.slice(7))) return value;
  return 'today';
}
function unfinished() {
  return session && !session.resultSaved && (recapBlocking() || !!session.course || session.step < resolvedLesson().questions.length);
}
function requestRoute(next) {
  if(adminController?.isDirty() && next!==route && !window.confirm('Есть несохранённые изменения. Выйти без сохранения?'))return;
  if (unfinished() && next !== route) {
    pendingRoute = next;
    if (!dialog.open) dialog.showModal();
    return;
  }
  if (location.hash === `#${next}`) renderRoute(next);
  else location.hash = next;
}
function rememberLessonSubject(lesson) {
  const chosen = studySubject(state, lessons);
  const bridge = chosen && chosen !== lesson.subject && getLearningPlan(state, lessons, chosen).steps.some(step => step.lessonId === lesson.id && ['foundation', 'check'].includes(step.kind));
  state = selectStudySubject(state, bridge ? chosen : lesson.subject);
}
function startLesson(id, mode, skipIntro = false) {
  const lesson = lessons.find(l => l.id === id);
  if (!lesson) return;
  rememberLessonSubject(lesson);
  if (state.drafts[id] && !state.drafts[id].resultSaved) {
    session = state.drafts[id];
  } else {
    const assigned = getLearningPlan(state,lessons,lesson.subject).steps.some(step => step.lessonId === id);
    const learned = lessonReady(state.progress[id], lesson) && !assigned;
    session = {
      lessonId:id, mode: mode || (learned ? 'review' : 'learn'), bank: learned || mode === 'review' ? 'review' : 'base',
      step: mode === 'review' || learned ? 0 : -1,
      answers:[], selected:null, hint:false, checked:false, checkedHelped:false, showTheory:false, resultSaved:false,
    };
  }
  // Reading the reference does not skip the teaching blocks of a full lesson.
  if (skipIntro && session.mode === 'review' && session.step === -1) session.step = 0;
  prepareCourse();
  prepareRecap();
  persistSession();
  if (location.hash === `#lesson/${id}`) renderRoute(`lesson/${id}`);
  else location.hash = `lesson/${id}`;
}
function setupTelegram() {
  whenTelegramReady(document, window, api => {
    telegramPreviewName = telegramDisplayName(api);
    accountDisplayName = accountName(authState.user) || telegramPreviewName;
    if (route === 'today') {
      if (homeController) homeController.update({
        prompt: homeSearchPrompt(state, accountDisplayName),
        homeData: createHomeData(state, lessons, { name: accountDisplayName }),
      });
      else {
        const prompt = document.querySelector('.home-search-prompt');
        if (prompt) prompt.textContent = homeSearchPrompt(state, accountDisplayName);
      }
    }
    telegram = createTelegramBridge(api, document);
    telegram.init(() => {
      if (route === 'onboarding' || route === 'settings') {
        if (state.learner.setup.step > 0) setupBack();
        else if (state.learner.onboarded) requestRoute('account');
      } else requestRoute(route === 'review' ? 'progress' : 'today');
    });
    updateTelegramBack();
  });
}
function updateTelegramBack() {
  telegram.setBackVisible(route !== 'today' && !(route === 'onboarding' && (state.learner.setup.step === 0 || state.learner.setup.birthDatePending)));
}
function haptic(type) {
  telegram.haptic(type);
}
function updateBottomNavigation(page) {
  const host = document.querySelector('#bottom-nav-root');
  if (!host?.querySelector) return;
  const hidden = page.startsWith('lesson/') || ['onboarding','settings','assessment','ready','auth','admin'].includes(page);
  host.hidden = hidden;
  if (hidden) {
    bottomNavVisible = false;
    bottomNavEngine?.suspend();
    return;
  }
  if (!bottomNavEngine) {
    host.innerHTML = bottomNavigationView();
    bottomNavEngine = createPillNav(host.querySelector('.pill-nav'));
  }
  const index = activeNavIndex(page);
  host.querySelectorAll('.pill-nav__item').forEach((link,i)=>{
    link.classList.toggle('active',i === index);
    if (i === index) link.setAttribute('aria-current','page');
    else link.removeAttribute('aria-current');
  });
  bottomNavEngine.setActive(index,{animate:bottomNavVisible});
  bottomNavVisible = true;
}
function renderRoute(next, focus = true) {
  cancelDeferredRoute();
  const previousRoute = route;
  homeRenderGeneration++;
  homeController?.destroy(); homeController = null;
  tutorController?.destroy(); tutorController = null;
  chatController?.destroy(); chatController = null;
  ratingController?.destroy(); ratingController = null;
  adaptiveController?.destroy(); adaptiveController = null;
  adminGeneration++;
  adminController?.destroy();adminController=null;
  if(route==='account' && next!==route)accountFlow.leave();
  if(route==='auth' && next!==route)authController.unmount();
  readyCommit?.destroy();
  readyCommit = null;
  aboutMotion?.destroy();
  aboutMotion = null;
  const motionBefore = interfaceMotion.capture();
  if(next==='admin' && !authState.user)next='auth';
  if(next==='auth' && authState.user)next=authState.user.accountType==='teacher' ? 'classroom' : state.learner.onboarded || authState.canImportGuest?'account':'onboarding';
  // Teachers and the operator use the app without a learner questionnaire.
  const needsProfile=authState.user?.accountType!=='teacher' && authState.user?.role!=='admin';
  if (!state.learner.onboarded && !['auth','admin'].includes(next) && !(next==='account' && authState.user) && needsProfile) next = 'onboarding';
  // A finished profile skips the questionnaire, except to offer moving guest lessons in.
  else if (next === 'onboarding' && !(authState.canImportGuest && registrationTransferSkippedFor!==authState.user?.id)) next = 'today';
  const transferBeforeSetup=next==='onboarding' && authState.canImportGuest && registrationTransferSkippedFor!==authState.user?.id;
  if(next==='onboarding' && authState.user && !transferBeforeSetup) {
    const learner=prepareAccountSetup(state.learner,authState.user);
    if(learner!==state.learner){state.learner=learner;save();}
  }
  if (next !== 'assessment') stopAssessmentPreparation();
  if (location.hash !== `#${next}`) history.replaceState(null, '', `#${next}`);
  route = next;
  syncSmoothScroll(next);
  document.body.classList.toggle('is-today', next === 'today');
  document.body.classList.toggle('is-assistant', next === 'assistant');
  document.body.classList.toggle('is-chat', next === 'chat' || next.startsWith('chat/'));
  document.body.classList.toggle('is-tutor', next === 'classes');
  document.body.classList.toggle('is-lesson', next.startsWith('lesson/'));
  document.body.classList.toggle('is-onboarding', ['onboarding','settings','assessment','ready','auth'].includes(next));
  if(next==='auth'){
    session=null;updateBottomNavigation(next);paintAuth();updateTelegramBack();
    if(focus)focusMain();
    window.scrollTo({top:0,behavior:'instant'});return;
  }
  if(next==='admin'){
    session=null;updateBottomNavigation(next);
    root.innerHTML=shell(next,state,getStats(state,lessons),authState.user);
    const main=document.querySelector('#main-content');
    main.innerHTML='<p role="status">Открываем панель администратора…</p>';
    themeControls.refresh();
    document.title='Администратор · Ahabito';
    const generation=adminGeneration;
    import('./admin-client.js').then(({mountAdmin})=>{
      if(generation!==adminGeneration || route!=='admin')return;
      adminController=mountAdmin(main,{api:async(path,options)=>{
        const result=await accounts.api(path,options);
        if(options?.method==='PUT' && path.startsWith('/api/admin/lessons/'))await refreshGuides();
        return result;
      },onNavigate:requestRoute,enableLessonEditor:true});
    }).catch(()=>{if(generation===adminGeneration)main.innerHTML='<p>Не удалось открыть панель. Обнови страницу.</p>';});
    updateTelegramBack();if(focus)focusMain();return;
  }
  if (['onboarding','settings','assessment','ready'].includes(next)) {
    updateBottomNavigation(next);
    session = null;
    if (next === 'settings' && state.learner.setup.step > 4) state.learner.setup.step = 0;
    // A profile saved mid-way on the old subject question continues after it.
    if (next === 'onboarding' && state.learner.setup.step === 3) state.learner.setup.step = 4;
    root.innerHTML = transferBeforeSetup ? registrationTransferView({busy:registrationTransferBusyFor===authState.user?.id,error:registrationTransferError}) : next === 'ready' ? onboardingReadyView(state.learner, storageWorking) : next === 'assessment'
      ? assessmentPreparation
        ? assessmentLoadingView(assessmentPreparation.stage, storageWorking)
        : assessmentView(state.learner, lessons, storageWorking, state)
      : next === 'settings' ? profileSettingsView(state.learner)
      : onboardingView(state.learner, false, storageWorking);
    const privacyNote=document.querySelector('.onboarding-privacy');
    if(authState.user && privacyNote && storageWorking)privacyNote.textContent='Ответы сохраняются в аккаунте. Можно продолжить на другом устройстве.';
    if(next==='onboarding' && !authState.user)document.querySelector('#main-content')?.insertAdjacentHTML('beforeend','<p class="onboarding-account-link"><a href="#auth">Уже есть аккаунт? Войти</a></p>');
    document.title = `${next === 'ready' ? 'Можно начинать' : next === 'assessment' ? 'Диагностика знаний' : next === 'settings' ? 'Мой учебный профиль' : 'Знакомство'} · Ahabito`;
    if (next === 'ready') readyCommit = createSlideCommit(document.querySelector('[data-slide-commit]'), {
      onDone: () => { if (route === 'ready') { haptic('success'); requestRoute('classes'); } },
    });
    if (focus) focusMain();
    interfaceMotion.enter(`${next}:${state.learner.setup.step}:${state.learner.assessmentDraft?.answers.length ?? 0}`, {previous:motionBefore,animate:focus});
    updateTelegramBack();
    window.scrollTo({top:0,behavior:'instant'});
    return;
  }
  if (next.startsWith('lesson/')) {
    updateBottomNavigation(next);
    const id = next.slice(7);
    if (!session || session.lessonId !== id) {
      if (state.drafts[id]) {
        session = state.drafts[id];
        if (!session.resultSaved) {
          rememberLessonSubject(lessons.find(lesson => lesson.id === id));
          save();
        }
      }
      else { startLesson(id); return; }
    }
    prepareCourse();
    prepareRecap();
    renderLesson(focus);
  } else {
    session = null;
    if (next.startsWith('class/')) {
      state.grade = Number(next.slice(6));
      save();
    }
    if (next.startsWith('subject/')) {
      state = selectStudySubject(state, next.slice(8));
      save();
    }
    if (Object.values(state.drafts).some(draft => draft.resultSaved)) {
      state = clearFinishedDrafts(state);
      save();
    }
    const stats = getStats(state, lessons);
    root.innerHTML = shell(next, state, stats, authState.user);
    const main = document.querySelector('#main-content');
    main.innerHTML = next === 'today' ? todayView(state,stats,lessons,accountDisplayName)
      : next === 'adaptive' || next === 'adaptive/map' || next === 'learning' || next.startsWith('learning/') || next === 'classroom' ? '<p role="status">Открываем учебные материалы…</p>'
      : next === 'assistant' ? ''
      : next === 'rating' ? ratingView()
      : next === 'chat' || next.startsWith('chat/') ? ''
      : next === 'plan' || next === 'courses' ? learningPlanView(state,lessons)
      : next === 'classes' ? ''
      : next.startsWith('subject/') ? subjectSpaceView(state,stats,lessons,next.slice(8))
      : next.startsWith('exam/') ? examView(next.slice(5))
      : next.startsWith('class/') ? classView(state.grade,state,lessons)
      : next.startsWith('theory/') ? theoryView(lessons.find(l=>l.id === next.slice(7)))
      : next === 'topics' ? topicsView(state,filters)
      : next === 'review' ? reviewView(state,stats,lessons)
      : next === 'progress' ? progressView(state,stats,lessons)
      : accountView(state,stats,lessons,!!authState.user,accountPeriod,authState.user,authState.sync);
    if(next==='classes') {
      if(previousRoute !== 'classes') tutorConversation.collapsed = false;
      const initialQuery = pendingTutorQuery;
      pendingTutorQuery = ''; pendingTutorGuestTransfer = false;
      tutorController = mountTutorChat(main, {
        api:accounts.api, state, stats, lessons, user:authState.user, tutorAvailable:authState.providers?.tutor !== false,
        conversation:tutorConversation, initialQuery,
        onStartLesson:id=>startLesson(id),
        onNavigate:destination=>{
          if(destination==='auth') {
            if(authState.user) {
              // A tutor 401 can outlive the visible account session. Clear that
              // owner before routing, keeping its separately keyed local cache.
              accounts.useGuest();
            } else {
              pendingTutorQuery=tutorConversation.draft;
              pendingTutorGuestTransfer=!!pendingTutorQuery;
            }
          }
          requestRoute(destination);
        },
      });
    }
    if(next==='chat' || next.startsWith('chat/')){
      // Moving between threads is the chat's own state: record it in the address
      // without remounting, which would load everything twice and move focus.
      const chatRoute=value=>value==='chat'||value.startsWith('chat/');
      chatController=mountStudentChat(main,{api:accounts.api,uploadAttachment:accounts.uploadAttachment,user:authState.user,route:next,onNavigate:value=>{
        if(chatRoute(value)&&chatRoute(route)&&normalizeRoute(`#${value}`)===value){if(value!==route){history.pushState(null,'',`#${value}`);route=value;}return;}
        requestRoute(value);
      }});
    }
    if(next==='rating')ratingController=mountRating(main,{api:accounts.api,user:authState.user,state,stats,lessons,onNavigate:requestRoute});
    if (next === 'adaptive' || next === 'adaptive/map') {
      const generation = homeRenderGeneration;
      void import('./adaptive/App.jsx').then(({ mountAdaptive }) => {
        if (generation !== homeRenderGeneration || route !== next || document.querySelector('#main-content') !== main) return;
        adaptiveController = mountAdaptive(main, { route: next, api: accounts.api, user: authState.user });
      }).catch(() => {
        if (generation === homeRenderGeneration) main.innerHTML = '<p role="alert">Не удалось открыть тренировку. Обнови страницу.</p>';
      });
    }
    if (next === 'learning' || next.startsWith('learning/')) {
      const generation = homeRenderGeneration;
      void import('./adaptive/Learning.jsx').then(({ mountLearning }) => {
        if (generation !== homeRenderGeneration || route !== next || document.querySelector('#main-content') !== main) return;
        adaptiveController = mountLearning(main, { api: accounts.api, user: authState.user, route: next });
      }).catch(() => {
        if (generation === homeRenderGeneration) main.innerHTML = '<p role="alert">Не удалось открыть материалы. Обнови страницу.</p>';
      });
    }
    if (next === 'classroom') {
      const generation = homeRenderGeneration;
      void import('./adaptive/Classroom.jsx').then(({ mountClassroom }) => {
        if (generation !== homeRenderGeneration || route !== next || document.querySelector('#main-content') !== main) return;
        adaptiveController = mountClassroom(main, { api: accounts.api, user: authState.user });
      }).catch(() => {
        if (generation === homeRenderGeneration) main.innerHTML = '<p role="alert">Не удалось открыть классы. Обнови страницу.</p>';
      });
    }
    if(next==='today')teacherBanner(main);
    if(next==='assistant')main.setAttribute('aria-label','Помощник');
    if(next==='account')updateAccountIdentity();
    if (next === 'topics') updateResults();
    if (next === 'account' && !storageWorking) {
      const note = main.querySelector('.storage-note');
      note.textContent = 'Сохранение в браузере недоступно. Прогресс хранится только до закрытия страницы.';
    }
    document.title = `${next.startsWith('subject/') ? (next.slice(8) === 'algebra' ? 'Алгебра' : 'Геометрия') : next.startsWith('exam/') ? (directionById(next.slice(5))?.title ?? 'Экзамены') : next.startsWith('theory/') ? `${lessonText(lessons.find(l=>l.id === next.slice(7)).title)} — теория` : next.startsWith('class/') ? `${state.grade} класс` : next.startsWith('chat/') ? 'Чат' : ({today:'Сегодня',courses:'Курсы',plan:'Учебный план',classes:'ИИ-репетитор',topics:'Поиск тем',review:'Повторение',progress:'Прогресс',assistant:'Чат',chat:'Чат',rating:'Рейтинг',account:'Мой аккаунт'})[next]} · Ahabito`;
    if (next==='adaptive' || next==='adaptive/map') document.title='Адаптивная практика · Ahabito';
    if (next==='learning' || next.startsWith('learning/')) document.title='Учебные материалы · Ahabito';
    if (next==='classroom') document.title='Мои классы · Ahabito';
    if (focus) focusMain();
    interfaceMotion.enter(next,{previous:motionBefore,animate:focus});
  }
  if (!next.startsWith('lesson/')) updateBottomNavigation(next);
  themeControls.refresh();
  skyHeader.sync();
  updateTelegramBack();
  window.scrollTo({top:0,behavior:'instant'});
  if (next === 'today') {
    const main = document.querySelector('#main-content');
    const generation = homeRenderGeneration;
    aboutMotion = createAboutMotion(main, window);
    // The existing home stays usable while React loads, and remains available
    // if the optional visual bundle fails or the visitor leaves the route.
    void import('./redesign/home.jsx').then(({ mountHome }) => {
      if (generation !== homeRenderGeneration || route !== 'today' || document.querySelector('#main-content') !== main) return;
      const field = main.querySelector('#home-search-input');
      let query = field?.value || '';
      const selectorForFocus = focused => focused?.id === 'home-search-input' ? '#home-search-input'
        : focused?.id === 'about-title' ? '#about-title'
        : focused?.matches?.('[data-about-scroll]') ? '[data-about-scroll]'
        : focused?.matches?.('#home-search-form button[type="submit"]') ? '#home-search-form button[type="submit"]'
        : ['#topics', '#classes', '#review'].includes(focused?.getAttribute?.('href')) ? `a[href="${focused.getAttribute('href')}"]` : null;
      let focusSelector = selectorForFocus(document.activeElement);
      let selectionStart = field?.selectionStart, selectionEnd = field?.selectionEnd;
      const fallback = main.innerHTML;
      const trackInput = event => {
        if (event.target?.id !== 'home-search-input') return;
        query = event.target.value;
        selectionStart = event.target.selectionStart; selectionEnd = event.target.selectionEnd;
      };
      const trackFocus = event => { focusSelector = main.contains(event.target) ? selectorForFocus(event.target) : null; };
      const removeTracking = () => { main.removeEventListener('input', trackInput); document.removeEventListener('focusin', trackFocus); };
      const restoreSearch = () => {
        const prompt = main.querySelector('.home-search-prompt');
        if (prompt) prompt.textContent = homeSearchPrompt(state, accountDisplayName);
        const nextField = main.querySelector('#home-search-input');
        if (!nextField) return;
        nextField.value = query;
        if (focusSelector) {
          main.querySelector(focusSelector)?.focus({ preventScroll: true });
        }
        if (focusSelector === '#home-search-input') {
          if (Number.isInteger(selectionStart) && Number.isInteger(selectionEnd)) {
            try { nextField.setSelectionRange(selectionStart, selectionEnd); } catch {}
          }
        }
      };
      let recoveryPending = false;
      const recoverHome = () => {
        if (recoveryPending) return;
        recoveryPending = true;
        queueMicrotask(() => {
          if (generation !== homeRenderGeneration || route !== 'today' || document.querySelector('#main-content') !== main) return;
          aboutMotion?.destroy(); aboutMotion = null;
          homeController?.destroy(); homeController = null;
          removeTracking();
          main.innerHTML = fallback;
          aboutMotion = createAboutMotion(main, window);
          restoreSearch();
        });
      };
      aboutMotion?.destroy(); aboutMotion = null;
      try {
        main.addEventListener('input', trackInput);
        document.addEventListener('focusin', trackFocus);
        const mounted = mountHome(main, {
          prompt: homeSearchPrompt(state, accountDisplayName), initialQuery: query, onError: recoverHome,
          homeData: createHomeData(state, lessons, { name: accountDisplayName }),
          adaptiveApi: accounts.api, adaptiveUserId: authState.user?.id,
        });
        homeController = {
          update(options) {
            if (Object.hasOwn(options, 'initialQuery')) {
              query = String(options.initialQuery ?? '');
              selectionStart = selectionEnd = null;
            }
            try { mounted.update(options); } catch { recoverHome(); }
          },
          destroy() { removeTracking(); mounted.destroy(); },
        };
        aboutMotion = createAboutMotion(main, window);
        restoreSearch();
      } catch {
        homeController?.destroy(); homeController = null;
        removeTracking();
        main.innerHTML = fallback;
        aboutMotion = createAboutMotion(main, window);
        restoreSearch();
      }
    }).catch(() => {});
  }
}
function focusMain() {
  document.querySelector('#main-content')?.focus({preventScroll:true});
}
function captureSetup(form = document.querySelector('#onboarding-form')) {
  if (!form) return;
  const data = new FormData(form);
  const s = state.learner.setup;
  const field = s.birthDatePending && route==='onboarding' ? 'birthDate' : s.step === 0 ? 'name' : s.step === 4 ? 'country' : null;
  if (field && data.has(field)) s[field] = String(data.get(field));
  if (route==='settings' && s.step===0 && data.has('birthDate'))s.birthDate=String(data.get('birthDate'));
}
function advanceSetup() {
  if (!['onboarding','settings'].includes(route)) return;
  if(route==='onboarding' && state.learner.setup.birthDatePending){
    if(!validBirthDate(state.learner.setup.birthDate))return;
    state.learner.setup.birthDatePending=false;save();renderRoute(route);return;
  }
  if (route === 'settings' && state.learner.setup.step === 4) {
    if (completeSetup()) { requestRoute('account'); notify('Учебный профиль обновлён.'); }
    return;
  }
  // Sign-up never asks which subjects: step 3 is only part of editing.
  const next = Math.min(5,state.learner.setup.step+1);
  state.learner.setup.step = route === 'onboarding' && next === 3 ? 4 : next;
  save();
  renderRoute(route);
}
function chooseSetupAnswer(button) {
  if (!['onboarding','settings'].includes(route)) return;
  if(route==='onboarding' && state.learner.setup.birthDatePending)return;
  const fields = {1:'grade',2:'goal',3:'focus'};
  const field = button.dataset.setupField;
  if (field !== fields[state.learner.setup.step]) return;
  const value = field === 'grade' ? Number(button.dataset.setupValue) : button.dataset.setupValue;
  const allowed = field === 'grade' ? [7,8,9,10,11] : (field === 'goal' ? GOALS : FOCUSES).map(v=>v.id);
  if (!allowed.includes(value)) return;
  state.learner.setup[field] = value;
  save();
  document.querySelectorAll('[data-setup-field]').forEach(el=>{
    const selected = el.dataset.setupValue === String(value);
    el.classList.toggle('is-selected', selected);
    el.setAttribute('aria-pressed',String(selected));
  });
  const next = document.querySelector('[data-action="setup-next"]');
  if (next) next.disabled = false;
}
function confirmSetupAnswer(button) {
  if (!['onboarding','settings'].includes(route)) return;
  if(route==='onboarding' && state.learner.setup.birthDatePending)return;
  const s = state.learner.setup;
  // A delayed/double click on the previous screen must not confirm the next one.
  if (button.dataset.setupStep !== String(s.step)) return;
  const valid = s.step === 1 ? [7,8,9,10,11].includes(s.grade)
    : s.step === 2 ? GOALS.some(goal => goal.id === s.goal)
    : s.step === 3 ? FOCUSES.some(focus => focus.id === s.focus) : false;
  if (valid) advanceSetup();
}
function setupBack() {
  if (!['onboarding','settings'].includes(route)) return;
  captureSetup();
  const s=state.learner.setup;
  if(route==='onboarding' && s.accountSetup){
    if(s.birthDatePending)return;
    if(s.step===1)s.birthDatePending=true;
    else s.step=Math.max(1,s.step-1);
  } else s.step = Math.max(0,s.step-1);
  if(route==='onboarding' && s.step===3)s.step=2;
  save();
  renderRoute(route);
  document.querySelector('.quiz-stage')?.classList.add('is-back');
}
function completeSetup() {
  const s = state.learner.setup;
  const name = s.name.trim();
  // The subject is not asked on sign-up: keep an earlier choice, else both.
  if (!FOCUSES.some(f=>f.id===s.focus)) s.focus = FOCUSES.some(f=>f.id===state.learner.profile?.focus) ? state.learner.profile.focus : 'both';
  if(route === 'onboarding' && s.accountSetup && !validBirthDate(s.birthDate)){
    s.birthDatePending=true;save();renderRoute(route);return false;
  }
  if (!name || ![7,8,9,10,11].includes(s.grade) || !GOALS.some(g=>g.id===s.goal) || !FOCUSES.some(f=>f.id===s.focus)) {
    s.step=0;
    save();
    renderRoute(route);
    return false;
  }
  const changedGrade = state.learner.profile?.grade !== s.grade;
  const changedFocus = state.learner.profile?.focus !== s.focus;
  state.learner.profile = { name:name.slice(0,40), grade:s.grade, country:s.country.trim().slice(0,60), goal:s.goal, focus:s.focus,
    ...(validBirthDate(s.birthDate)?{birthDate:s.birthDate}:{}) };
  state.learner.onboarded = true;
  state.grade = s.grade;
  if (changedGrade || changedFocus) {
    state.learner.assessment = null;
    state.learner.assessmentDraft = null;
  }
  save();
  return true;
}
function startAssessment(restart = false) {
  if (!state.learner.profile) return;
  if (restart || !state.learner.assessmentDraft || state.learner.assessmentDraft.grade !== state.learner.profile.grade) {
    state.learner.assessmentDraft = createKnowledgeDraft(state.learner.profile.grade, state.learner.profile.focus);
  }
  save();
  // The invitation already lives on the assessment route; redraw it in place.
  if (route === 'assessment') renderRoute('assessment');
  else requestRoute('assessment');
}
function stopAssessmentPreparation() {
  if (!assessmentPreparation) return;
  assessmentPreparation.timers.forEach(timer => window.clearTimeout(timer));
  assessmentPreparation = null;
}
function showAssessmentPreparation() {
  stopAssessmentPreparation();
  // Results are already saved. Keep the loading presentation transient: reloading
  // opens home, while the saved assessment remains accessible from the account.
  const preparation = { stage:0, timers:[] };
  assessmentPreparation = preparation;
  renderRoute('assessment');
  history.replaceState(null, '', '#today');
  ASSESSMENT_LOADING_STAGES.slice(1).forEach((message, offset) => {
    preparation.timers.push(window.setTimeout(() => {
      if (assessmentPreparation !== preparation || route !== 'assessment') return;
      preparation.stage = offset + 1;
      const status = document.querySelector('.assessment-loading-status');
      if (status) status.textContent = message;
      document.querySelectorAll('[data-preparation-step]').forEach(mark => {
        mark.classList.toggle('is-active', Number(mark.dataset.preparationStep) <= preparation.stage);
      });
    }, (offset + 1) * 700));
  });
  preparation.timers.push(window.setTimeout(() => {
    if (assessmentPreparation !== preparation || route !== 'assessment') return;
    stopAssessmentPreparation();
    renderRoute('ready');
  }, ASSESSMENT_LOADING_STAGES.length * 700));
}
function submitDiagnostic(reason = null, questionId = null) {
  const draft = state.learner.assessmentDraft;
  if (route !== 'assessment' || !draft || (!reason && draft.selected == null)) return;
  if ([2, 3].includes(draft.version)) {
    const current = getAdaptiveState(draft);
    // An old button event must not submit an answer to the next adaptive question.
    if (!current.question || questionId !== current.question.id) return;
    const updated = answerAdaptive(draft, reason ? null : draft.selected, reason);
    if (getAdaptiveState(updated).complete) {
      state.learner.assessment = evaluateAdaptive(updated);
      state.learner.assessmentDraft = null;
    } else state.learner.assessmentDraft = updated;
    save();
    if (state.learner.assessmentDraft) renderRoute('assessment');
    else showAssessmentPreparation();
    return;
  }
  draft.answers.push(reason ? null : draft.selected);
  draft.selected = null;
  if (draft.answers.length === getDiagnostic(draft.grade).length) {
    state.learner.assessment = evaluateDiagnostic(draft.grade,draft.answers);
    state.learner.assessmentDraft = null;
    state.grade = draft.grade;
  }
  save();
  if (state.learner.assessmentDraft) renderRoute('assessment');
  else showAssessmentPreparation();
}
function renderLesson(focus = false) {
  const motionBefore = interfaceMotion.capture();
  const lesson = resolvedLesson();
  const repeating = recapBlocking();
  root.innerHTML = repeating
    ? recapView(session.recap, lessons.find(l => l.id === session.recap.sourceLessonId), lesson, lessons)
    : session.course ? courseView(session,lesson,state,session.resultSaved ? getLearningPlan(state,lessons,studySubject(state,lessons) || lesson.subject).recommended[0] : null, studySubject(state,lessons) || lesson.subject)
      : lessonView(session,lesson,state);
  document.title = `${repeating ? 'Повторение' : lessonText(lesson.title)} · Ahabito`;
  if (focus) focusMain();
  const stage = repeating ? session.recap : session.course;
  const motionKey = stage ? `${route}:${stage.phase}:${stage.stepIndex ?? stage.step ?? 0}:${stage.round ?? 0}` : `${route}:${session.step}:${session.checked}`;
  interfaceMotion.enter(motionKey,{previous:motionBefore,animate:focus,target:session.course && !repeating ? '.course-content' : '#main-content'});
}
function updateResults() {
  const filtered = searchLessons(lessons, filters);
  document.querySelector('#topic-results').innerHTML = topicResults(state,filtered);
}
// A tap on the bottom navigation starts the pill's slide at once. The route
// then renders one frame later, so the slide is already on the compositor and
// building the next page cannot freeze it at the old tab.
document.querySelector('#bottom-nav-root')?.addEventListener?.('click', event => {
  if (event.target.closest?.('.pill-nav__item')) bottomNavTapAt = performance.now();
});
function renderRouteSoon(next) {
  if (performance.now() - bottomNavTapAt > 400 || typeof requestAnimationFrame !== 'function') { renderRoute(next); return; }
  bottomNavTapAt = -Infinity;
  cancelDeferredRoute();
  deferredRouteFrame = requestAnimationFrame(() => {
    deferredRouteFrame = requestAnimationFrame(() => {
      deferredRouteFrame = 0;
      // A later hash change wins over the one this frame was scheduled for.
      renderRoute(normalizeRoute(location.hash));
    });
  });
}
window.addEventListener('hashchange', () => {
  const next = normalizeRoute(location.hash);
  if(!accountsReady)return;
  if(adminController?.isDirty() && next!==route){history.replaceState(null,'',`#${route}`);requestRoute(next);return;}
  if (unfinished() && next !== route && next !== `lesson/${session.lessonId}`) {
    history.replaceState(null, '', `#${route}`);
    requestRoute(next);
  } else renderRouteSoon(next);
});
document.addEventListener('click', (event) => {
  const link = event.target.closest('a[href^="#"]');
  if (link?.getAttribute('href') === '#main-content') {
    event.preventDefault();
    focusMain();
    document.querySelector('#main-content')?.scrollIntoView({block:'start'});
    return;
  }
  if (link?.dataset.action === 'assessment-later') {
    // Remember the choice with the account so the test is not offered at every sign-in.
    event.preventDefault();
    state.learner.assessmentDeferredAt = Date.now(); save(); requestRoute('today');
    return;
  }
  if (link && link.getAttribute('href') !== '#main-content') {
    event.preventDefault();
    requestRoute(normalizeRoute(link.getAttribute('href')));
    return;
  }
  const button = event.target.closest('button');
  if (!button || button.disabled) return;
  if(button.dataset.accountPeriod){
    accountPeriod=Number(button.dataset.accountPeriod);
    const host=document.querySelector('#account-period-root');
    if(host)host.innerHTML=accountPeriodView(state,accountPeriod);
    return;
  }
  if(button.dataset.action?.startsWith('auth-')){void accountAction(button);return;}
  if (route === 'assessment' && assessmentPreparation) return;
  if (button.dataset.mathInsert != null) { insertMathSymbol(button.dataset.mathInsert); return; }
  if (button.dataset.recapAnswer != null || button.dataset.action?.startsWith('recap-')) {
    handleRecap(button);
    return;
  }
  // Stale controls from the new lesson cannot advance it while the entry check is open.
  if (recapBlocking() && !['leave-lesson','stay','confirm-leave'].includes(button.dataset.action)) return;
  if (button.dataset.courseAnswer != null || button.dataset.action?.startsWith('course-')) {
    handleCourse(button);
    return;
  }
  if (session?.course && !session.resultSaved && !['leave-lesson','stay','confirm-leave'].includes(button.dataset.action)) return;
  if (button.dataset.setupField) { chooseSetupAnswer(button); return; }
  if (button.dataset.diagnosticAnswer != null && state.learner.assessmentDraft) {
    if (route !== 'assessment') return;
    const draft = state.learner.assessmentDraft;
    const current = [2, 3].includes(draft.version) ? getAdaptiveState(draft).question : getDiagnostic(draft.grade)[draft.answers.length];
    const choice = Number(button.dataset.diagnosticAnswer);
    if (!current || ([2, 3].includes(draft.version) && button.dataset.questionId !== current.id)
      || !Number.isInteger(choice) || choice < 0 || choice >= current.options.length) return;
    draft.selected = choice;
    save();
    document.querySelectorAll('[data-diagnostic-answer]').forEach(el=>{
      const active = Number(el.dataset.diagnosticAnswer) === state.learner.assessmentDraft.selected;
      el.classList.toggle('is-selected',active);
      el.setAttribute('aria-pressed',String(active));
    });
    document.querySelector('[data-action="diagnostic-next"]').disabled=false;
    if ([2, 3].includes(draft.version)) {
      const selectionNote = document.querySelector('.adaptive-next > span');
      if (selectionNote) selectionNote.textContent = 'Ответ выбран. Можно перейти дальше.';
    }
    return;
  }
  const onboardingAction = button.dataset.action;
  if (onboardingAction === 'ready-enter') {
    if (route === 'ready') {
      if (readyCommit) readyCommit.confirm();
      else requestRoute('classes');
    }
    return;
  }
  if (onboardingAction === 'choose-subject' && validStudySubject(button.dataset.subject)) {
    state = selectStudySubject(state, button.dataset.subject);
    save();
    if (route === 'classes' || route === 'plan') {
      renderRoute(route, false);
      document.querySelector(`[data-action="choose-subject"][data-subject="${state.studySubject}"]`)?.focus({preventScroll:true});
      if (route === 'classes') {
        document.querySelector('.study-session .home-lesson-continue, .study-empty .button')?.focus({preventScroll:true});
        document.querySelector('.study-session, .study-empty')?.scrollIntoView({block:'start', behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'});
      }
    } else requestRoute('classes');
    return;
  }
  if (onboardingAction === 'edit-profile') {
    state.learner.setup = { ...(state.learner.profile || freshLearner(state.grade).setup), step:0, flowVersion:3 };
    save();
    requestRoute('settings');
    return;
  }
  if (onboardingAction === 'setup-back') { setupBack(); return; }
  if (onboardingAction === 'setup-next') { confirmSetupAnswer(button); return; }
  if (onboardingAction === 'setup-country-skip' && state.learner.setup.step === 4) {
    state.learner.setup.country = '';
    advanceSetup();
    return;
  }
  if (onboardingAction === 'setup-test' || onboardingAction === 'setup-skip') {
    if (completeSetup()) {
      if (onboardingAction === 'setup-test') startAssessment();
      else { state.learner.assessmentDeferredAt = Date.now(); save(); requestRoute('ready'); }
    }
    return;
  }
  if (onboardingAction === 'start-assessment' || onboardingAction === 'retake-assessment') { startAssessment(onboardingAction === 'retake-assessment'); return; }
  if (['diagnostic-next','diagnostic-unknown','diagnostic-unlearned'].includes(onboardingAction)) {
    submitDiagnostic(onboardingAction === 'diagnostic-next' ? null : onboardingAction === 'diagnostic-unlearned' ? 'not-studied' : 'unknown', button.dataset.questionId);
    return;
  }
  if (button.dataset.grade) {
    state.grade = Number(button.dataset.grade);
    save();
    renderRoute(route,false);
    document.querySelector(`[data-grade="${state.grade}"]`)?.focus({preventScroll:true});
    return;
  }
  if (button.dataset.action === 'select-topic') { toggleTopicChoice(button, root); return; }
  if (button.dataset.practice) { startLesson(button.dataset.practice, undefined, true); return; }
  if (button.dataset.lesson) { startLesson(button.dataset.lesson); return; }
  if (button.dataset.review) { startLesson(button.dataset.review,'review'); return; }
  if (button.dataset.subject) {
    filters.subject = button.dataset.subject;
    document.querySelectorAll('[data-subject]').forEach(el=>{
      const active=el.dataset.subject === filters.subject;
      el.classList.toggle('selected',active);
      el.setAttribute('aria-pressed',String(active));
    });
    updateResults();
    return;
  }
  if (button.dataset.answer != null && session && !session.checked) {
    session.selected = Number(button.dataset.answer);
    persistSession();
    // Preserve focus while updating selection without replacing the buttons.
    document.querySelectorAll('[data-answer]').forEach(el=>{
      const active=Number(el.dataset.answer) === session.selected;
      el.classList.toggle('is-selected',active);
      el.setAttribute('aria-pressed',String(active));
    });
    document.querySelector('[data-action="check-answer"]').disabled = false;
    return;
  }
  const action = button.dataset.action;
  if (action === 'clear-filters') {
    filters = {query:'',grade:'all',subject:'all'};
    renderRoute('topics');
  } else if (action === 'stay') {
    pendingRoute=null;
    dialog.close();
  } else if (action === 'confirm-leave') {
    const destination = pendingRoute || 'today';
    pendingRoute=null;
    dialog.close();
    persistSession();
    session=null;
    requestRoute(destination);
  } else if (action === 'leave-lesson') {
    requestRoute('today');
  } else if (session && !session.resultSaved) {
    if (action === 'start-questions') {
      session.step=0;
      persistSession();
      renderLesson(true);
      window.scrollTo({top:0,behavior:'instant'});
    } else if (action === 'hint') {
      session.hint=true;
      persistSession();
      renderLesson();
      document.querySelector('[data-action="hint"]')?.focus({preventScroll:true});
      document.querySelector('.hint-text')?.scrollIntoView({block:'nearest',behavior:'smooth'});
    } else if (action === 'toggle-theory') {
      session.showTheory=!session.showTheory;
      // Reading after the answer was checked does not change how it was solved.
      if (session.showTheory && !session.checked) session.hint=true;
      persistSession();
      renderLesson();
      document.querySelector('[data-action="toggle-theory"]')?.focus({preventScroll:true});
    } else if (action === 'check-answer' && session.selected != null && !session.checked) {
      session=markAnswerChecked(session);
      persistSession();
      renderLesson();
      haptic(session.selected === resolvedLesson().questions[session.step].answer ? 'success' : 'warning');
      document.querySelector('[data-action="next-question"]')?.focus({preventScroll:true});
      document.querySelector('.answer-feedback')?.scrollIntoView({block:'nearest',behavior:'smooth'});
    } else if (action === 'next-question' && session.checked) {
      session.answers.push({correct:session.selected === resolvedLesson().questions[session.step].answer,helped:session.checkedHelped});
      session.step++;
      session.selected=null;
      session.checked=false;
      session.checkedHelped=false;
      session.hint=false;
      session.showTheory=false;
      if (session.step >= resolvedLesson().questions.length) {
        state=finishSession(state,session);
        haptic('success');
      }
      persistSession();
      renderLesson(true);
      window.scrollTo({top:0,behavior:'instant'});
    }
  }
});
function saveProfileSettings(form) {
  const result=profileFromSettings(new FormData(form),state.learner.profile||{});
  if(result.error){
    const typed={...Object.fromEntries(new FormData(form)),strengths:new FormData(form).getAll('strengths')};
    root.innerHTML=profileSettingsView({...state.learner,profile:{...state.learner.profile,...typed,grade:Number(typed.grade)||null}},result);
    root.querySelector(`[name="${result.field}"]`)?.focus();
    return;
  }
  const previous=state.learner.profile||{};
  const changedGrade=previous.grade!==result.profile.grade, changedFocus=previous.focus!==result.profile.focus;
  state.learner.profile=result.profile;
  state.learner.setup={...state.learner.setup,step:0,name:result.profile.name,grade:result.profile.grade,goal:result.profile.goal,focus:result.profile.focus,country:result.profile.country,birthDate:result.profile.birthDate||''};
  state.learner.onboarded=true;
  state.grade=result.profile.grade;
  if(changedGrade || changedFocus){state.learner.assessment=null;state.learner.assessmentDraft=null;}
  save();
  requestRoute('account');
  notify('Учебный профиль обновлён.');
}
document.addEventListener('submit', event => {
  if(event.target.id==='profile-settings-form'){event.preventDefault();saveProfileSettings(event.target);return;}
  if(event.target.dataset?.authForm){
    event.preventDefault();
    // Sign-in and registration forms handle their own submit; this is credential setup.
    if(event.target.dataset.authForm==='credentials')void accountFlow.submit('credentials',Object.fromEntries(new FormData(event.target)));
    return;
  }
  if (event.target.id === 'home-search-form') {
    event.preventDefault();
    const query=String(new FormData(event.target).get('query') || '').trim().slice(0,2000);
    if(!query){document.querySelector('#home-search-input')?.focus();return;}
    pendingTutorQuery=query;
    requestRoute('classes');
    return;
  }
  if (event.target.id !== 'onboarding-form') return;
  event.preventDefault();
  captureSetup(event.target);
  const s = state.learner.setup;
  if((route==='onboarding' && s.birthDatePending) || (route==='settings' && s.step===0 && s.birthDate)){
    if(!validBirthDate(s.birthDate)){
      document.querySelector('#onboarding-error').textContent='Укажи настоящую дату рождения, не позднее сегодняшнего дня.';
      return;
    }
    if(route==='onboarding'){advanceSetup();return;}
  }
  if (s.step === 0 && !s.name.trim()) {
    document.querySelector('#onboarding-error').textContent = 'Напиши имя или никнейм, чтобы продолжить.';
    event.target.elements.name.focus();
    return;
  }
  if (s.step === 0 || s.step === 4) advanceSetup();
});
document.addEventListener('change', event => {
  if (event.target.closest('#onboarding-form')) { captureSetup(); save(); return; }
  if (event.target.id === 'grade-select') {
    state.grade=Number(event.target.value);
    save();
    renderRoute(route,false);
  } else if (event.target.id === 'library-grade') {
    filters.grade=event.target.value;
    updateResults();
  }
});
document.addEventListener('input', event => {
  if (event.target.matches?.('form[data-auth-form="credentials"] input')) { updateAuthLiveHints(event.target.form, event.target); return; }
  if (event.target.closest?.('[data-auth-screen]')) return;
  if (event.target.matches?.('[data-course-input], [data-course-notes]')) { updateCourseInput(event.target); return; }
  if (event.target.closest('#onboarding-form')) { captureSetup(); save(); return; }
  if (event.target.id === 'topic-search') {
    filters.query=event.target.value;
    updateResults();
  }
});
document.addEventListener('keydown', event => {
  if (event.key === 'Enter' && event.target.tagName !== 'TEXTAREA' && event.target.matches?.('[data-course-input]') && !event.isComposing) {
    const button = document.querySelector('[data-action="course-check"]');
    if (button && !button.disabled) { event.preventDefault(); handleCourse(button); }
    return;
  }
  if (['onboarding','settings'].includes(route) && !['INPUT','TEXTAREA','SELECT'].includes(document.activeElement?.tagName)
      && /^[1-5]$/.test(event.key) && !event.repeat && !event.ctrlKey && !event.metaKey && !event.altKey) {
    const option = document.querySelectorAll('[data-setup-field]')[Number(event.key)-1];
    if (option && !option.disabled) { event.preventDefault(); chooseSetupAnswer(option); }
    return;
  }
  if (event.key === '/' && !['INPUT','TEXTAREA','SELECT'].includes(document.activeElement?.tagName) && !session && !dialog.open && !['onboarding','settings','assessment','ready'].includes(route)) {
    event.preventDefault();
    if (route !== 'topics') {
      history.pushState(null,'','#topics');
      renderRoute('topics',false);
    }
    document.querySelector('#topic-search')?.focus();
  }
});
dialog.addEventListener('cancel', () => { pendingRoute=null; });
setupTelegram();
root.innerHTML=renderAuthLoading();
async function startAccounts(){
  await accounts.init();
  accountsReady=true;
  let next=normalizeRoute(location.hash);
  if(!state.learner.onboarded && !authState.user && authState.status!=='error')next='auth';
  renderRoute(next,false);
  void refreshGuides();
}
void startAccounts().catch(()=>{accountsReady=true;renderRoute(normalizeRoute(location.hash),false);});
window.addEventListener('online',()=>{void accounts.retrySync();});
window.addEventListener('beforeunload',event=>{if(authState.dirty){event.preventDefault();event.returnValue='';}});
if (!storageWorking) notify('Сохранение в браузере недоступно. Можно заниматься, пока страница открыта.');
