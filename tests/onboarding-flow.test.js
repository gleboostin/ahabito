import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STORAGE_KEY, freshState, readState } from '../dist/model.js';
import { lessons } from '../dist/content.js';
import { createAdaptiveDraft, getAdaptiveState, answerAdaptive, evaluateAdaptive, ADAPTIVE_MAX_QUESTIONS } from '../dist/adaptive.js';
import { recapQuestion, createRecap, beginRecap } from '../dist/recap.js';
import { currentCourseStep, coursePlan } from '../dist/course.js';
import { getLearningPlan, evaluateDiagnostic } from '../dist/learner.js';
import { ASSESSMENT_LOADING_STAGES } from '../dist/onboarding-ui.js';
import { initialLearnerState, mergeGuestProgress } from '../dist/account-fields.js';

// Exercise the real event controller with in-memory host adapters, without a browser.
let instance = 0;
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
async function launch(raw, hash = '#today', writable = true, reducedMotion = true, telegramApi = null, accountUser = null, accountOptions = {}) {
  const events = { document: {}, window: {} };
  let finishAccountBoot;
  const accountBoot = new Promise(resolve => { finishAccountBoot = resolve; });
  const accountRequests = [];
  const accountStorage = new Map();
  const credentialPayloads = [];
  const tutorPayloads = [];
  let cloudState = accountOptions.state ?? null, cloudRevision = cloudState ? 1 : 0, finishAccountSave;
  const accountSaved = new Promise(resolve => { finishAccountSave = resolve; });
  globalThis.fetch = async (path, options = {}) => {
    accountRequests.push({path,method:options.method || 'GET'});
    if (path === '/api/auth/session') return Response.json({
      user:accountUser, csrfToken:'t'.repeat(43), googlePending:accountOptions.googlePending ?? null,
      providers:{username:true,telegram:false,email:false,google:false,...accountOptions.providers},
    });
    if (path === '/api/auth/username/register') {
      const body=JSON.parse(options.body);
      accountUser={id:'new-registration',username:body.username.toLowerCase(),displayName:body.username,hasPassword:true,status:'active',role:'student'};
      // Like the server: a profile in the request creates the account's starting progress.
      if (body.grade !== undefined) { cloudState=readState(JSON.stringify(initialLearnerState(freshState,{name:body.username,grade:body.grade,birthDate:body.birthDate,goal:body.goal})),lessons); cloudRevision=1; }
      // Guest lessons sent with the sign-up are merged in the same request.
      if (body.importGuest) cloudState=readState(JSON.stringify(mergeGuestProgress(body.importGuest,cloudState)),lessons);
      return Response.json({user:accountUser,csrfToken:'t'.repeat(43),...(body.grade !== undefined ? {progress:{userId:accountUser.id,state:cloudState,revision:cloudRevision}} : {})}, {status:201});
    }
    if (path === '/api/auth/logout' && accountOptions.loginAccounts) {
      assert.equal(options.method, 'POST');
      assert.equal(options.headers.get('X-CSRF-Token'), 't'.repeat(43));
      accountUser = null;
      return Response.json({ok:true});
    }
    if (path === '/api/auth/username/login' && accountOptions.loginAccounts) {
      assert.equal(options.method, 'POST');
      assert.equal(options.headers.get('X-CSRF-Token'), 't'.repeat(43));
      const body = JSON.parse(options.body), login = accountOptions.loginAccounts[body.username];
      assert.ok(login, 'The test must explicitly provide the login account');
      assert.equal(body.password, 'test-password-only');
      accountUser = login.user;
      cloudState = readState(JSON.stringify(login.state), lessons);
      cloudRevision = 1;
      return Response.json({user:accountUser,csrfToken:'t'.repeat(43)});
    }
    if (accountUser && path === '/api/account/credentials') {
      assert.equal(options.method, 'POST');
      assert.equal(options.headers.get('X-Account-Id'), accountUser.id);
      assert.equal(options.headers.get('X-CSRF-Token'), 't'.repeat(43));
      const body = JSON.parse(options.body);
      credentialPayloads.push(body);
      accountUser = {...accountUser,username:body.username,hasPassword:true};
      return Response.json({user:accountUser,csrfToken:'t'.repeat(43)});
    }
    if (accountUser && path === '/api/account/progress') {
      assert.equal(options.headers.get('X-Account-Id'),accountUser.id);
      if (options.method === 'PUT') {
        const body = JSON.parse(options.body);
        assert.equal(body.expectedRevision,cloudRevision);
        cloudState = readState(JSON.stringify(body.state),lessons);
        cloudRevision++; finishAccountSave();
      }
      return Response.json({userId:accountUser.id,state:cloudState,revision:cloudRevision});
    }
    if (path === '/api/content/guides') {
      // This request follows the startup render, making the async app boot observable.
      finishAccountBoot();
      return Response.json({overrides:{},revision:0});
    }
    if (path === '/api/tutor/message' && accountOptions.tutorResponse) {
      assert.ok(accountUser, 'Only an authenticated learner may send a tutor request');
      assert.equal(options.method, 'POST');
      assert.equal(options.credentials, 'same-origin');
      assert.equal(options.headers.get('X-CSRF-Token'), 't'.repeat(43));
      tutorPayloads.push(JSON.parse(options.body));
      return Response.json(accountOptions.tutorResponse, {status:accountOptions.tutorStatus ?? 200});
    }
    throw new Error(`Unexpected onboarding API request: ${path}`);
  };
  let saved = raw ?? null, storageWrites = 0;
  let telegramLoad = null, mainRenders = 0, credentialRenders = 0;
  const telegramScript = { addEventListener(event, callback) { if (event === 'load') telegramLoad = callback; } };
  const classList = { add() {}, remove() {}, toggle() {} };
  const elements = new Map();
  let setupButtons = [], preparationSteps = [], topicChoices = [], timerNow = 0, timerId = 0;
  let tutorControls = [];
  const mainListeners = new Map();
  const decodeHtml = value => value.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  function parseTutorControls(html) {
    for (const key of ['#tutor-message-input', '.tutor-chat__body', '[data-tutor-form]']) elements.delete(key);
    const textarea = html.match(/<textarea\b[^>]*id="tutor-message-input"[^>]*>([\s\S]*?)<\/textarea>/);
    if (textarea) elements.set('#tutor-message-input', {
      id:'tutor-message-input',value:decodeHtml(textarea[1]),style:{},scrollHeight:24,
      focus() { document.activeElement = this; },
    });
    if (html.includes('class="tutor-chat__body"')) elements.set('.tutor-chat__body', {scrollTop:0,scrollHeight:200});
    if (html.includes('data-tutor-form')) elements.set('[data-tutor-form]', {hasAttribute: name => name === 'data-tutor-form'});
    tutorControls = [...html.matchAll(/<button\b[^>]*data-tutor-action="([^"]+)"[^>]*>/g)].map(match => {
      const button = {
        dataset:{tutorAction:match[1],tutorLesson:match[0].match(/data-tutor-lesson="([^"]+)"/)?.[1]},
        disabled:/\sdisabled(?:[\s>]|=)/.test(match[0]),
        closest: selector => selector === '[data-tutor-action]' || selector === 'button' ? button : null,
        focus() { document.activeElement = this; },
      };
      return button;
    });
  }
  async function dispatchTutor(type, event) {
    const listeners = [...mainListeners.get(type) ?? []];
    assert.ok(listeners.length, `The mounted tutor must handle ${type}`);
    for (const listener of listeners) listener(event);
    await wait(0);
  }
  const timers = new Map();
  // Model the real disclosure controls rendered into a catalogue; no learning state is stored here.
  function parseTopicChoices(html) {
    const attribute = (tag, name) => tag.match(new RegExp(`\\b${name}="([^"]*)"`))?.[1] ?? null;
    return [...html.matchAll(/<(article|li)\b[^>]*\bdata-topic-choice(?=[=\s>])[^]*?<\/\1>/g)].map(match => {
      const markup = match[0];
      const selectorTag = markup.match(/<button\b[^>]*data-action="select-topic"[^>]*>/)?.[0];
      const panelTag = markup.match(/<[^>]*\bdata-topic-actions(?=[=\s>])[^>]*>/)?.[0];
      const ctaTag = markup.match(/<button\b[^>]*data-lesson="[^"]+"[^>]*>/)?.[0];
      assert.ok(selectorTag && panelTag && ctaTag, 'Each rendered topic must have a selector and a hidden launch panel');
      assert.equal(attribute(selectorTag, 'data-lesson'), null, 'Selecting a topic must not use the lesson launch action');
      assert.doesNotMatch(markup, /href="#theory\//, 'Topic rows must not retain a separate theory link');
      const attrs = new Map([['aria-expanded', attribute(selectorTag, 'aria-expanded')]]);
      const classes = new Set((attribute(markup, 'class') ?? '').split(/\s+/));
      const row = {
        classes,
        classList: {
          contains: name => classes.has(name),
          toggle(name, force = !classes.has(name)) { if (force) classes.add(name); else classes.delete(name); return force; },
          add(name) { classes.add(name); }, remove(name) { classes.delete(name); },
        },
        querySelector(selector) {
          if (selector === '[data-action="select-topic"]' || selector === '[data-topic-id]') return button;
          if (selector === '[data-topic-actions]') return panel;
          if (selector === '[data-lesson]') return cta;
          return null;
        },
        contains(node) { return [row, button, panel, cta].includes(node); },
      };
      const button = {
        dataset: {action:'select-topic', topicId:attribute(selectorTag, 'data-topic-id')},
        disabled:false,
        setAttribute(name, value) { attrs.set(name, value); },
        getAttribute(name) { return attrs.get(name) ?? null; },
        closest(selector) { return selector === '[data-topic-choice]' ? row : selector === 'button' ? button : null; },
        focus() { document.activeElement = button; },
      };
      const panel = { hidden: /\shidden(?:[\s>]|=)/.test(panelTag), querySelector: selector => selector === '[data-lesson]' ? cta : null };
      const cta = {dataset:{lesson:attribute(ctaTag, 'data-lesson')},disabled:false,
        closest: selector => selector === '[data-topic-choice]' ? row : selector === 'button' ? cta : null};
      return Object.assign(row, {button, panel, cta});
    });
  }
  const navLinks = ['today', 'courses', 'adaptive', 'classroom', 'chat'].map((key,index) => {
    const classes = new Set();
    const attributes = new Map([['href', `#${key}`]]);
    return {
      dataset: { navKey: key }, classes, attributes,
      getBoundingClientRect() { return {left:index*88,top:6,width:82,height:56}; },
      classList: { toggle(name, enabled) { if (enabled) classes.add(name); else classes.delete(name); } },
      setAttribute(name, value) { attributes.set(name, value); },
      removeAttribute(name) { attributes.delete(name); },
      getAttribute(name) { return attributes.get(name) ?? null; },
      querySelector() { return null; },
    };
  });
  // The animation has separate resource tests; this adapter exercises its persistent DOM host.
  const stage = {clientLeft:0,getBoundingClientRect(){return {left:0,top:0,width:440,height:68};}};
  const indicator = {style:{}};
  const nav = {
    ownerDocument:null,isConnected:true,
    getBoundingClientRect(){return {left:0,top:0,width:440,height:68};},
    querySelector(selector){return selector==='.pill-nav__stage'?stage:selector==='.pill-nav__indicator'?indicator:null;},
    querySelectorAll(selector){return selector==='[data-nav-key]'||selector==='.pill-nav__item'?navLinks:[];},
    addEventListener(){},removeEventListener(){},contains(){return true;},
  };
  let navMounts = 0, navMarkup = '';
  const navHost = {
    hidden: true,
    get innerHTML() { return navMarkup; },
    set innerHTML(value) { navMarkup = value; navMounts++; },
    querySelector(selector) {
      if (selector === '.pill-nav') return nav;
      return navLinks.find(link => selector === `[data-nav-key="${link.dataset.navKey}"]`) ?? null;
    },
    querySelectorAll(selector) { return selector === '[data-nav-key]' || selector === '.pill-nav__item' ? navLinks : []; },
  };
  // The sign-in screen wires its own listeners; this card keeps them so a test can submit its forms.
  const authForm = mode => ({ dataset:{authForm:mode}, data:{}, setAttribute() {}, removeAttribute() {},
    querySelector: query => query === 'fieldset' ? {disabled:false} : null, querySelectorAll: () => [] });
  const authListeners = new Map();
  const authCard = { forms:{login:authForm('login'), register:authForm('register')}, listeners:authListeners,
    get ownerDocument() { return document; }, contains: () => true, querySelectorAll: () => [],
    addEventListener(type, callback) { authListeners.set(type, callback); },
    removeEventListener(type, callback) { if (authListeners.get(type) === callback) authListeners.delete(type); },
    steps:{dataset:{step:'2'}},
    querySelector(query) { if (query === '[data-auth-steps]') return authCard.steps; const mode = query.match(/^form\[data-auth-form="(login|register)"\]$/)?.[1]; return mode ? authCard.forms[mode] : null; } };
  const element = selector => {
    if (selector === '[data-auth-screen]') return authCard;
    if (selector === '#onboarding-form') return elements.get(selector) ?? null;
    if (selector === '#bottom-nav-root') return navHost;
    if (selector === '#telegram-sdk') return telegramScript;
    if (['#tutor-message-input','.tutor-chat__body','[data-tutor-form]'].includes(selector)) return elements.get(selector) ?? null;
    const tutorAction = selector.match(/^\[data-tutor-action="([^"]+)"\]$/)?.[1];
    if (tutorAction) return tutorControls.find(button => button.dataset.tutorAction === tutorAction) ?? null;
    if (selector === '.home-search-prompt' || selector === '#home-search-input' || selector === '.assessment-loading-status') return elements.get(selector) ?? null;
    if (!elements.has(selector)) {
      let html = '';
      elements.set(selector, {
      get innerHTML() { return html; },
      set innerHTML(value) {
        html = value;
        if (selector === '#account-credentials-root') credentialRenders++;
        if (selector === '#app' || selector === '#main-content') elements.delete('#account-credentials-root');
        if (['#app','#main-content','#topic-results'].includes(selector)) topicChoices = parseTopicChoices(value);
        if (selector === '#main-content') {
          mainRenders++;
          parseTutorControls(value);
          const prompt = value.match(/<label class="home-search-prompt"[^>]*>([\s\S]*?)<\/label>/)?.[1];
          if (prompt !== undefined) {
            elements.set('.home-search-prompt', {textContent:prompt.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')});
            const input = {id:'home-search-input', value:'', selectionStart:0, selectionEnd:0,
              focus() { document.activeElement = this; }};
            elements.set('#home-search-input', input);
          } else {
            elements.delete('.home-search-prompt');
            elements.delete('#home-search-input');
          }
        }
        if (selector !== '#app') return;
        elements.delete('.home-search-prompt');
        elements.delete('#home-search-input');
        elements.delete('#onboarding-form');
        elements.delete('.assessment-loading-status');
        const loadingStatus = value.match(/<[^>]*class="assessment-loading-status"[^>]*>([^<]*)<\//)?.[1];
        if (loadingStatus !== undefined) elements.set('.assessment-loading-status', {textContent:loadingStatus});
        preparationSteps = [...value.matchAll(/data-preparation-step="([^"]+)"/g)].map(match => ({dataset:{preparationStep:match[1]},classList,setAttribute(){}}));
        setupButtons = [...value.matchAll(/<button[^>]*data-setup-field="([^"]+)"[^>]*data-setup-value="([^"]+)"[^>]*>/g)].map(match => ({dataset:{setupField:match[1],setupValue:match[2]},disabled:false,classList,setAttribute(){}}));
        const nextTag = value.match(/<button[^>]*data-action="setup-next"[^>]*>/)?.[0];
        if (nextTag) elements.set('[data-action="setup-next"]', {
          dataset:{action:'setup-next',setupStep:nextTag.match(/data-setup-step="([^"]+)"/)?.[1]},
          disabled:/\sdisabled(?:[\s>]|=)/.test(nextTag),
        });
        else elements.delete('[data-action="setup-next"]');
        const checkTag = value.match(/<button[^>]*data-action="course-check"[^>]*>/)?.[0];
        if (checkTag) elements.set('[data-action="course-check"]', {
          dataset: { action: 'course-check', courseQuestion: checkTag.match(/data-course-question="([^"]+)"/)?.[1] },
          disabled: /\sdisabled(?:[\s>]|=)/.test(checkTag),
        });
        else elements.delete('[data-action="course-check"]');
        if (value.includes('<form id="onboarding-form"')) {
          const name = value.match(/id="quiz-input" name="([^"]+)"/)?.[1];
          const initial = value.match(/id="quiz-input"[^>]* value="([^"]*)"/)?.[1] ?? '';
          const decoded = initial.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
          elements.set('#onboarding-form', { id: 'onboarding-form', dataset:{}, data: { [name]: decoded }, elements: { name: { focus() {} } } });
        }
      },
      textContent: '', classList, focus() {}, scrollIntoView() {},
      insertAdjacentHTML(position, value) { assert.equal(position,'beforeend'); html += value; },
      setAttribute() {}, removeAttribute() {}, toggleAttribute() {}, addEventListener() {}, removeEventListener() {}, showModal() { this.open = true; }, close() { this.open = false; },
      querySelector: element,
      ...(selector === '#main-content' ? {
        get ownerDocument() { return document; },
        addEventListener(type, callback) {
          if (!mainListeners.has(type)) mainListeners.set(type, new Set());
          mainListeners.get(type).add(callback);
        },
        removeEventListener(type, callback) { mainListeners.get(type)?.delete(callback); },
        contains: node => tutorControls.includes(node) || ['#tutor-message-input','[data-tutor-form]'].some(key => elements.get(key) === node),
      } : {}),
      ...(selector === '#app' ? {
        querySelectorAll: query => query === '[data-topic-choice]' ? topicChoices : [],
        contains: node => topicChoices.some(row => row.contains(node)),
      } : {}),
    });
    }
    return elements.get(selector);
  };
  let currentHash = hash;
  globalThis.location = {
    pathname:'/', search:'',
    get hash() { return currentHash; },
    set hash(value) {
      currentHash = value.startsWith('#') ? value : `#${value}`;
      queueMicrotask(() => events.window.hashchange?.());
    },
  };
  globalThis.history = {
    replaceState(_state, _title, value) { currentHash = value; },
    pushState(_state, _title, value) { currentHash = value; },
  };
  globalThis.localStorage = {
    getItem(key) { if (!accountUser) assert.equal(key, STORAGE_KEY); return key === STORAGE_KEY ? saved : accountStorage.get(key) ?? null; },
    setItem(key, value) { storageWrites++; if (!accountUser) assert.equal(key, STORAGE_KEY); if (!writable) throw new Error('Storage unavailable'); if (key === STORAGE_KEY) saved = value; else accountStorage.set(key,value); },
  };
  globalThis.window = { ...(telegramApi ? {Telegram:{WebApp:telegramApi}} : {}), scrollTo() {}, matchMedia: () => ({ matches: reducedMotion }), addEventListener(name, fn) { events.window[name] = fn; },
    removeEventListener() {},
    setTimeout(callback, delay) { const id=++timerId; timers.set(id,{callback,at:timerNow+delay}); return id; },
    clearTimeout(id) { timers.delete(id); },
  };
  globalThis.document = {
    title: '', body: { classList }, activeElement: null,
    querySelector: element, querySelectorAll: selector => selector === '[data-setup-field]' ? setupButtons : selector === '[data-preparation-step]' ? preparationSteps : selector === '[data-topic-choice]' ? topicChoices : [],
    addEventListener(name, fn) { events.document[name] = fn; },
  };
  nav.ownerDocument=document;
  globalThis.FormData = class { constructor(form) { this.data = new Map(Object.entries(form.data)); } has(k) { return this.data.has(k); } get(k) { const v = this.data.get(k); return Array.isArray(v) ? v[0] : v; } getAll(k) { const v = this.data.get(k); return v === undefined ? [] : Array.isArray(v) ? v : [v]; } [Symbol.iterator]() { return [...this.data].flatMap(([k, v]) => Array.isArray(v) ? v.map(item => [k, item]) : [[k, v]])[Symbol.iterator](); } };
  await import(`../dist/app.js?flow-test=${++instance}`);
  let bootTimeout;
  try {
    await Promise.race([accountBoot,new Promise((_,reject) => {
      bootTimeout=setTimeout(()=>reject(new Error('The account session must finish loading before onboarding assertions.')),1000);
    })]);
  } finally { clearTimeout(bootTimeout); }
  // «Лидеры рейтинга» on «Сегодня» reads /api/rating on its own once a signed-in home renders.
  assert.deepEqual(accountRequests.filter(request => request.path !== '/api/rating'),[{path:'/api/auth/session',method:'GET'},...(accountUser?[{path:'/api/account/progress',method:'GET'}]:[]),{path:'/api/content/guides',method:'GET'}]);
  return {
    saved: () => saved,
    storageWrites: () => storageWrites,
    accountIdentity: () => element('#account-identity-root').innerHTML + element('#account-notices-root').innerHTML,
    accountCredentials: () => element('#account-credentials-root').innerHTML,
    credentialRenders: () => credentialRenders,
    credentialPayloads: () => credentialPayloads,
    tutorPayloads: () => tutorPayloads,
    tutorListeners: () => Object.fromEntries([...mainListeners].map(([type,listeners]) => [type,listeners.size])),
    accountRequests: () => accountRequests,
    accountCache: () => JSON.parse(accountStorage.get(`${STORAGE_KEY}:account:${accountUser?.id}`) || 'null'),
    cloudState: () => cloudState,
    replaceCloudState(value) { cloudState = readState(JSON.stringify(value), lessons); cloudRevision++; },
    async reconnect() { events.window.online(); await wait(0); },
    leaveDialogOpen: () => element('#leave-dialog').open === true,
    async waitForAccountSave() { await accountSaved; await wait(0); },
    topicChoices: () => topicChoices,
    state: () => JSON.parse(saved),
    html: () => element('#app').innerHTML,
    main: () => element('#main-content').innerHTML,
    preparationStatus: () => element('.assessment-loading-status')?.textContent,
    pendingTimers: () => timers.size,
    async advanceTime(ms) {
      const until = timerNow + ms;
      for (let next; (next=[...timers.entries()].filter(([,timer])=>timer.at<=until).sort((a,b)=>a[1].at-b[1].at)[0]);) {
        timerNow=next[1].at; timers.delete(next[0]); next[1].callback(); await Promise.resolve();
      }
      timerNow=until;
    },
    homeSearch: () => ({prompt:element('.home-search-prompt'), input:element('#home-search-input'), mainRenders}),
    telegramReady(api) {
      assert.ok(telegramLoad, 'The app must listen for the independently loaded SDK');
      window.Telegram = {WebApp:api};
      const callback = telegramLoad;
      telegramLoad = null;
      callback();
    },
    navigation: () => ({ host: navHost, links: navLinks, mounts: navMounts }),
    async activateNav(key) {
      const link = navLinks.find(item => item.dataset.navKey === key);
      assert.ok(link);
      events.document.click({ target: { closest(selector) { return selector === 'a[href^="#"]' ? link : null; } }, preventDefault() {} });
      await wait(0);
    },
    async submit(data, id = 'onboarding-form') {
      const form = { id, dataset:{}, data, elements: { name: { focus() {} } } };
      if (id === 'onboarding-form') elements.set('#onboarding-form', form);
      events.document.submit({ target:form, preventDefault() {} });
      await Promise.resolve();
    },
    async tutorSubmit(value) {
      const input = element('#tutor-message-input'), form = element('[data-tutor-form]');
      assert.ok(input && form, 'The tutor composer must be rendered');
      input.value = value;
      await dispatchTutor('input', {target:input});
      await dispatchTutor('submit', {target:form,preventDefault(){}});
    },
    async tutorAction(action, lessonId) {
      const button = tutorControls.find(control => control.dataset.tutorAction === action && (!lessonId || control.dataset.tutorLesson === lessonId));
      assert.ok(button, `Expected a rendered tutor ${action} button`);
      await dispatchTutor('click', {target:button,preventDefault(){}});
    },
    // Submits the last registration step of the sign-in screen with these answers.
    async submitRegistration(data) {
      const submit = authCard.listeners.get('submit');
      assert.ok(submit, 'The sign-in screen must be open');
      authCard.forms.register.data = data;
      submit({target:authCard.forms.register,preventDefault(){},stopPropagation(){}});
      for (let index = 0; index < 4; index++) await wait(0);
    },
    async submitSettings(data) {
      events.document.submit({target:{id:'profile-settings-form',data},preventDefault(){}});
      await wait(0);
    },
    async submitLogin(username) {
      const submit = authCard.listeners.get('submit');
      assert.ok(submit, 'The sign-in screen must be open');
      authCard.forms.login.data = {username,password:'test-password-only'};
      submit({target:authCard.forms.login,preventDefault(){},stopPropagation(){}});
      await wait(0); await wait(0);
    },
    async submitCredentials(data) {
      events.document.submit({target:{dataset:{authForm:'credentials'},data},preventDefault(){}});
      await wait(0);
    },
    async input(data) {
      const form = element('#onboarding-form');
      assert.ok(form, 'Text input must belong to the currently rendered question');
      Object.assign(form.data, data);
      events.document.input({ target: { closest: selector => selector === '#onboarding-form' ? form : null } });
      await Promise.resolve();
    },
    async courseInput(value, { questionId, notes = false } = {}) {
      const html = element('#app').innerHTML;
      const controlName = notes ? 'course-notes' : 'course-input';
      const tag = html.match(new RegExp(`<[^>]*data-${controlName}[^>]*>`))?.[0];
      assert.ok(tag, `Expected a rendered ${controlName} control`);
      const input = {
        value, tagName: tag.startsWith('<textarea') ? 'TEXTAREA' : 'INPUT',
        dataset: { [notes ? 'courseNotes' : 'courseInput']: '', courseQuestion: questionId ?? tag.match(/data-course-question="([^"]+)"/)?.[1] },
        matches: selector => selector.split(',').map(part => part.trim()).includes(`[data-${controlName}]`),
        closest: () => null,
      };
      events.document.input({ target: input });
      await Promise.resolve();
      return input;
    },
    async pressEnter(input, isComposing = false) {
      let prevented = false;
      events.document.keydown({ key: 'Enter', target: input, isComposing, preventDefault() { prevented = true; } });
      await Promise.resolve();
      return prevented;
    },
    async key(key, {focusTag='BODY', repeat=false} = {}) {
      document.activeElement={tagName:focusTag};
      let prevented=false;
      events.document.keydown({key,repeat,target:document.activeElement,preventDefault(){prevented=true;}});
      await Promise.resolve();
      return prevented;
    },
    async click(dataset) {
      if ((dataset.diagnosticAnswer != null || dataset.action?.startsWith('diagnostic-')) && !dataset.questionId) {
        dataset = { ...dataset, questionId: element('#app').innerHTML.match(/data-question-id="([^"]+)"/)?.[1] };
      }
      if ((dataset.recapAnswer != null || dataset.action?.startsWith('recap-')) && !dataset.recapQuestion) {
        dataset = { ...dataset, recapQuestion: element('#app').innerHTML.match(/data-recap-question="([^"]+)"/)?.[1] };
      }
      if ((dataset.courseAnswer != null || dataset.action?.startsWith('course-')) && !dataset.courseQuestion) {
        dataset = { ...dataset, courseQuestion: element('#app').innerHTML.match(/data-course-question="([^"]+)"/)?.[1] };
      }
      if (dataset.action === 'setup-next' && dataset.setupStep === undefined) {
        dataset = {...dataset, setupStep:element('#app').innerHTML.match(/data-action="setup-next"[^>]*data-setup-step="([^"]+)"/)?.[1]};
      }
      const button = dataset.action === 'select-topic'
        ? topicChoices.find(row => row.button.dataset.topicId === dataset.topicId)?.button
        : { dataset, disabled:false };
      assert.ok(button, 'The selected topic must be rendered');
      events.document.click({ target: { closest(selector) { return selector === 'button' ? button : null; } }, preventDefault() {} });
      await Promise.resolve();
    },
    async chooseAndContinue(field, value) {
      await this.click({setupField:field,setupValue:String(value)});
      await this.click({action:'setup-next'});
    },
    async navigate(value) { location.hash=value; await Promise.resolve(); },
  };
}

// Learning-flow scenarios deliberately choose the visible guest action before
// exercising onboarding. The first-entry test below verifies the choice itself.
async function launchGuest(...args) {
  const app=await launch(...args);
  if (location.hash==='#auth') {
    assert.match(app.html(),/data-action="auth-guest"/);
    await app.click({action:'auth-guest'});
  }
  return app;
}

test('an account available at startup personalizes the home without replacing the local learning profile', async () => {
  const state = freshState();
  state.learner.onboarded = true;
  state.learner.profile = {name:'Алия',grade:8,country:'',goal:'understand',focus:'both'};
  const saved = JSON.stringify(state);
  const app = await launch(saved, '#today', true, true, {platform:'ios', initDataUnsafe:{user:{first_name:'Глеб'}}});
  assert.equal(app.homeSearch().prompt.textContent, 'Глеб, какую тему разобрать?');
  assert.equal(app.saved(), saved);
  assert.equal(app.state().learner.profile.name, 'Алия');
});

test('a late account name changes only the home prompt and preserves an in-progress search', async () => {
  const state = freshState();
  state.learner.onboarded = true;
  state.learner.profile = {name:'Алия',grade:8,country:'',goal:'understand',focus:'both'};
  const saved = JSON.stringify(state), app = await launch(saved);
  const before = app.homeSearch(), markup = app.main();
  assert.equal(before.prompt.textContent, 'Алия, какую тему разобрать?');
  before.input.value = 'квадратные корни';
  before.input.selectionStart = 2;
  before.input.selectionEnd = 7;
  before.input.focus();
  const name = '<img src=x onerror=alert(1)>';
  app.telegramReady({platform:'android', initDataUnsafe:{user:{first_name:name}}});
  const after = app.homeSearch();
  assert.equal(after.prompt, before.prompt, 'Keep the existing label node');
  assert.equal(after.prompt.textContent, `${name}, какую тему разобрать?`);
  assert.equal(after.input, before.input, 'Keep the existing input node');
  assert.equal(after.input.value, 'квадратные корни');
  assert.equal(after.input.selectionStart, 2);
  assert.equal(after.input.selectionEnd, 7);
  assert.equal(document.activeElement, before.input);
  assert.equal(after.mainRenders, before.mainRenders);
  assert.equal(app.main(), markup, 'Do not replace page HTML to update one text node');
  assert.equal(location.hash, '#today');
  assert.equal(app.saved(), saved);
});

test('an account received on another section is used on the next home visit without changing routes', async () => {
  const state = freshState();
  state.learner.onboarded = true;
  state.learner.profile = {name:'Алия',grade:8,country:'',goal:'understand',focus:'both'};
  const saved = JSON.stringify(state), app = await launch(saved, '#classes');
  const markup = app.main(), renders = app.homeSearch().mainRenders;
  assert.equal(app.homeSearch().prompt, null);
  app.telegramReady({platform:'tdesktop', initDataUnsafe:{user:{first_name:'Глеб'}}});
  assert.equal(location.hash, '#classes');
  assert.equal(app.main(), markup);
  assert.equal(app.homeSearch().prompt, null);
  assert.equal(app.homeSearch().mainRenders, renders);
  assert.equal(app.saved(), saved);
  await app.activateNav('today');
  assert.equal(app.homeSearch().prompt.textContent, 'Глеб, какую тему разобрать?');
  assert.equal(app.saved(), saved);
});

test('first entry, reload, optional test, resume, results and profile change form one persistent flow', async () => {
  let app = await launch(null,'#lesson/algebra-9-quadratic-equations');
  assert.equal(location.hash,'#auth');
  assert.match(app.html(),/data-auth-form="login"/);
  assert.match(app.html(),/data-action="auth-guest"/);
  assert.equal(app.saved(),null,'Merely opening the sign-in choice must not create learning progress');
  await app.click({action:'auth-guest'});
  assert.equal(location.hash,'#onboarding');
  assert.match(app.html(),/Как тебя называть/);
  await app.submit({ name:'   ' });
  assert.match(app.html(),/Как тебя называть/);
  await app.submit({ name:'Алия' });
  assert.equal(app.state().learner.setup.step,1);
  app = await launchGuest(app.saved(),location.hash);
  assert.match(app.html(),/Выбери свой класс/);
  await app.chooseAndContinue('grade','9');
  await app.chooseAndContinue('goal','improve');
  await app.chooseAndContinue('focus','geometry');
  assert.equal(app.state().learner.setup.step,4);
  const countryScreen = app.saved();
  await app.click({ setupField:'minutes', setupValue:'15' });
  assert.equal(app.saved(),countryScreen, 'Removed time choices cannot advance the new flow');
  await app.submit({ country:'Кыргызстан' });
  assert.equal(app.state().learner.onboarded,false);
  assert.match(app.html(),/data-action="setup-test"/);
  await app.click({ action:'setup-skip' });
  assert.equal(location.hash,'#ready');
  assert.match(app.html(),/Приступить к урокам/);
  await app.click({ action:'ready-enter' });
  assert.equal(location.hash,'#classes');
  assert.equal(app.state().learner.profile.name,'Алия');
  assert.equal(app.state().learner.profile.grade,9);
  assert.equal('minutes' in app.state().learner.profile,false);
  assert.doesNotMatch(app.main(),/минут в день/);
  await app.navigate('#classes');
  assert.match(app.main(), /class="tutor-space tutor-app/);
  assert.match(app.main(), /Какую тему разберём/);
  assert.equal(app.state().learner.assessment,null);
  app = await launch(app.saved());
  assert.equal(location.hash,'#today');

  await app.click({ action:'start-assessment' });
  await app.click({ diagnosticAnswer:String(getAdaptiveState(app.state().learner.assessmentDraft).question.answer) });
  await app.click({ action:'diagnostic-next' });
  assert.equal(app.state().learner.assessmentDraft.answers.length,1);
  await app.navigate('#today');
  app = await launch(app.saved());
  await app.click({ action:'start-assessment' });
  assert.match(app.html(),/Вопрос 2\b/);
  for (let i=1;app.state().learner.assessmentDraft && i<15;i++) await app.click({ action:'diagnostic-unknown' });
  assert.equal(app.state().learner.assessment.correct,1);
  assert.ok(app.state().learner.assessment.total>=10 && app.state().learner.assessment.total<=15);
  assert.equal(app.state().learner.assessmentDraft,null);
  assert.equal(app.state().xp,0);
  assert.deepEqual(app.state().progress,{});
  await app.advanceTime(2100);
  assert.equal(location.hash,'#ready');
  assert.match(app.html(),/Приступить к урокам/);
  assert.doesNotMatch(app.html(),/Разобрать все ответы/);

  await app.navigate('#profile');
  await app.click({ action:'edit-profile' });
  assert.equal(location.hash,'#settings');
  assert.match(app.html(),/id="profile-settings-form"/);
  assert.doesNotMatch(app.html(),/id="onboarding-form"/,'Settings is one form, not the first-run questionnaire');
  assert.equal(app.state().learner.profile.grade,9);
  await app.submitSettings({ name:'Алия', grade:'11', goal:'exams', focus:'both', country:'Кыргызстан', birthDate:'' });
  assert.equal(app.state().learner.profile.grade,11);
  assert.equal(app.state().learner.assessment,null);
  assert.equal(app.state().learner.assessmentDraft,null);
  assert.equal(location.hash,'#account');
  await app.click({ action:'start-assessment' });
  assert.equal(app.state().learner.assessmentDraft.grade,11);
});

test('starting test from the welcome screen and retaking a perfect result work', async () => {
  const app = await launchGuest();
  await app.submit({ name:'Илья' });
  await app.chooseAndContinue('grade','7');
  await app.chooseAndContinue('goal','habit');
  await app.chooseAndContinue('focus','both');
  await app.input({ country:'Не сохранять' });
  await app.click({ action:'setup-country-skip' });
  assert.equal(app.state().learner.setup.country,'');
  await app.click({ action:'setup-test' });
  assert.equal(app.state().learner.onboarded,true);
  assert.equal(location.hash,'#assessment');
  for (let i=0;app.state().learner.assessmentDraft && i<15;i++) {
    const question = getAdaptiveState(app.state().learner.assessmentDraft).question;
    await app.click({ diagnosticAnswer:String(question.answer) });
    await app.click({ action:'diagnostic-next' });
  }
  assert.ok(app.state().learner.assessment.total>=10 && app.state().learner.assessment.total<=15);
  assert.equal(app.state().learner.assessment.correct,app.state().learner.assessment.total);
  assert.equal(app.state().learner.assessment.version,3);
  await app.advanceTime(2100);
  assert.equal(location.hash,'#ready');
  assert.match(app.html(),/Приступить к урокам/);
  await app.navigate('#assessment');
  assert.match(app.html(),/data-topic-id="algebra-7-linear-equations"/);
  await app.click({ action:'retake-assessment' });
  assert.equal(app.state().learner.assessmentDraft.answers.length,0);
  assert.match(app.html(),/Вопрос 1\b/);
});

test('the knowledge test adapts its length, preserves choices until Continue and offers the lesson entry slider after preparation', async () => {
  for (const response of ['correct','unknown','not-studied']) {
    const initial = freshState();
    initial.learner.onboarded = true;
    initial.learner.profile = {name:'Алия',grade:10,country:'',goal:'understand',focus:'both'};
    const app = await launch(JSON.stringify(initial),'#assessment');
    assert.match(app.html(), /10–15 вопросов · 5–7 минут/);
    await app.click({action:'start-assessment'});
    let lastQuestionId, index=0;
    while (app.state().learner.assessmentDraft) {
      const draft = app.state().learner.assessmentDraft;
      const question = getAdaptiveState(draft).question;
      lastQuestionId = question.id;
      assert.equal(draft.version,3);
      assert.equal(draft.answers.length,index);
      assert.match(app.html(),new RegExp(`Вопрос ${index+1} из ~(12|15)`));
      const next = app.html().match(/<button[^>]*data-action="diagnostic-next"[^>]*>/)?.[0];
      assert.match(next,/disabled/);
      if (response==='correct') {
        await app.click({diagnosticAnswer:String((question.answer+1)%question.options.length)});
        assert.equal(app.state().learner.assessmentDraft.answers.length,index);
        await app.click({diagnosticAnswer:String(question.answer)});
        assert.equal(app.state().learner.assessmentDraft.answers.length,index);
        assert.equal(app.state().learner.assessmentDraft.selected,question.answer);
        await app.click({action:'diagnostic-next'});
      } else await app.click({action:response==='unknown'?'diagnostic-unknown':'diagnostic-unlearned'});
      index++;
      assert.ok(index<=15,'the test never asks more than 15 questions');
    }
    const result = app.state().learner.assessment;
    assert.ok(result.total>=10 && result.total<=15);
    assert.equal(result.correct,response==='correct'?result.total:0);
    assert.ok(result.subjects.every(subject=>subject.total>=1),'both subjects are checked');
    if(response==='correct')assert.ok(result.skills.some(skill=>skill.status==='ready'));
    else assert.ok(result.skills.filter(skill=>['gap','unlearned'].includes(skill.status)).length>=3,'wrong answers reveal several gaps');
    if(response!=='correct')assert.ok(result.answers.every(answer=>answer.reason===response));
    assert.equal(result.provisional,true);
    assert.equal(app.preparationStatus(),ASSESSMENT_LOADING_STAGES[0]);
    assert.doesNotMatch(app.html(),/data-diagnostic-answer=/);
    const saved=app.saved();
    await app.click({action:'diagnostic-next',questionId:lastQuestionId});
    await app.click({action:'diagnostic-unknown',questionId:lastQuestionId});
    assert.equal(app.saved(),saved);
    await app.advanceTime(2100);
    assert.equal(location.hash,'#ready');
    assert.match(app.html(),/Приступить к урокам/);
    await app.click({action:'ready-enter'});
    assert.equal(location.hash,'#classes');
    assert.doesNotMatch(app.html(),/Разобрать все ответы|data-diagnostic-answer=/);
    assert.deepEqual(app.state().learner.assessment,result);
    assert.equal(app.saved(),saved);
    assert.equal(app.state().xp,0);
    assert.deepEqual(app.state().progress,{});
    assert.equal(app.pendingTimers(),0);
  }
});

test('the questionnaire and optional test remain usable when local storage is unavailable', async () => {
  const app = await launchGuest(null,'#today',false);
  await app.submit({ name:'Саша' });
  await app.chooseAndContinue('grade','8');
  await app.chooseAndContinue('goal','understand');
  await app.chooseAndContinue('focus','algebra');
  await app.click({ action:'setup-country-skip' });
  assert.match(app.html(),/Сохранение в браузере недоступно/);
  await app.click({ action:'setup-test' });
  await app.click({ action:'diagnostic-unknown' });
  assert.match(app.html(),/Вопрос 2\b/);
  assert.equal(app.saved(),null);
});

test('going back and reloading retain text and chosen answers at the current question', async () => {
  let app = await launchGuest();
  await app.input({ name:'Нурай' });
  app = await launchGuest(app.saved(), '#onboarding');
  assert.match(app.html(), /value="Нурай"/);
  await app.submit({ name:'Нурай' });
  await app.chooseAndContinue('grade','10');
  await app.chooseAndContinue('goal','exams');
  await app.click({ action:'setup-back' });
  assert.equal(app.state().learner.setup.step,2);
  app = await launchGuest(app.saved(), '#onboarding');
  assert.equal(app.state().learner.setup.grade,10);
  assert.match(app.html(), /data-setup-value="exams" aria-pressed="true"/);
  await app.chooseAndContinue('goal','habit');
  // No subject question: the goal leads straight to the school.
  assert.equal(app.state().learner.setup.step,4);
  await app.input({ country:'IB' });
  await app.click({ action:'setup-back' });
  assert.equal(app.state().learner.setup.step,2);
  assert.equal(app.state().learner.setup.country,'IB');
  await app.chooseAndContinue('goal','habit');
  assert.match(app.html(), /value="IB"/);
  await app.submit({ country:'IB' });
  assert.equal(app.state().learner.setup.step,5);
  app = await launchGuest(app.saved(), '#onboarding');
  assert.match(app.html(), /data-action="setup-test"/);
  await app.click({ action:'setup-skip' });
  assert.deepEqual(app.state().learner.profile, { name:'Нурай', grade:10, country:'IB', goal:'habit', focus:'both' });
});

test('choices stay editable until Continue, and stale confirmation cannot skip a step', async () => {
  const app = await launchGuest(null, '#today', true, false);
  await app.submit({ name:'Амир' });
  await app.click({ setupField:'grade', setupValue:'9' });
  await app.click({ setupField:'grade', setupValue:'11' });
  assert.equal(app.state().learner.setup.grade,11);
  assert.equal(app.state().learner.setup.step,1);
  await wait(260);
  await app.advanceTime(5000);
  assert.equal(app.state().learner.setup.step,1, 'Selecting an answer never starts a transition timer');
  await app.click({setupField:'grade',setupValue:'99'});
  await app.click({setupField:'goal',setupValue:'exams'});
  assert.equal(app.state().learner.setup.grade,11);
  await app.click({action:'setup-next',setupStep:'3'});
  assert.equal(app.state().learner.setup.step,1);
  const confirmGrade = {action:'setup-next',setupStep:'1'};
  await app.click(confirmGrade);
  assert.equal(app.state().learner.setup.step,2);
  await app.click(confirmGrade);
  await app.click({ setupField:'grade', setupValue:'7' });
  assert.equal(app.state().learner.setup.grade,11);
  assert.equal(app.state().learner.setup.step,2);
  await app.click({ setupField:'goal', setupValue:'exams' });
  await app.click({ action:'setup-back' });
  assert.equal(app.state().learner.setup.step,1);
  await app.advanceTime(5000);
  assert.equal(app.state().learner.setup.step,1);
  assert.match(app.html(), /Выбери свой класс/);
  await app.chooseAndContinue('grade','8');
  assert.equal(app.state().learner.setup.step,2);
  assert.equal(app.state().learner.setup.goal,'exams');
});

test('unconfirmed selections persist on reload and keyboard selection waits for Continue', async () => {
  let app = await launchGuest();
  await app.submit({name:'Нурай'});
  assert.equal(await app.key('4'),true);
  assert.equal(app.state().learner.setup.grade,10);
  assert.equal(app.state().learner.setup.step,1);
  app = await launchGuest(app.saved(),'#onboarding');
  assert.match(app.html(),/data-setup-value="10" aria-pressed="true"/);
  assert.equal(app.state().learner.setup.step,1);
  await app.key('2',{focusTag:'INPUT'});
  assert.equal(app.state().learner.setup.grade,10, 'Typing in a text field is not an option shortcut');
  await app.click({action:'setup-next'});
  assert.equal(app.state().learner.setup.step,2);
  await app.key('3');
  assert.equal(app.state().learner.setup.goal,'exams');
  assert.equal(app.state().learner.setup.step,2);
  await app.click({action:'setup-next'});
  assert.equal(app.state().learner.setup.step,4,'the subject question is skipped');
  assert.doesNotMatch(app.html(),/data-setup-field="focus"/);
  await app.click({action:'setup-back'});
  assert.equal(app.state().learner.setup.step,2);
  assert.match(app.html(),/data-setup-value="exams" aria-pressed="true"/);
});

function finalDiagnosticState(adaptive = true) {
  const state = freshState();
  state.learner.onboarded = true;
  state.learner.profile = {name:'Алия',grade:8,country:'',goal:'understand',focus:'algebra'};
  if (adaptive) {
    let draft=createAdaptiveDraft(8,'algebra',Date.now()-60_000);
    for (;;) {
      const question=getAdaptiveState(draft).question;
      const next=answerAdaptive(draft,question.answer);
      if (getAdaptiveState(next).complete) {
        state.learner.assessmentDraft={...draft,selected:question.answer};
        break;
      }
      draft=next;
    }
  } else state.learner.assessmentDraft={grade:8,answers:[2,1,3,1,2],selected:3};
  return state;
}

test('completed diagnostics persist before preparation, show each status and then offer lesson entry without result statistics', async () => {
  for (const adaptive of [true,false]) {
    for (const reducedMotion of [true,false]) {
      const app=await launch(JSON.stringify(finalDiagnosticState(adaptive)),'#assessment',true,reducedMotion);
      const questionId=app.html().match(/data-question-id="([^"]+)"/)?.[1];
      await app.click({action:'diagnostic-next',questionId});
      assert.equal(app.state().learner.assessmentDraft,null);
      assert.ok(app.state().learner.assessment.completedAt);
      const saved=app.saved();
      assert.equal(location.hash,'#today','Reloading preparation should return to home');
      assert.match(app.html(),/Готовим результат/);
      assert.doesNotMatch(app.html(),/data-diagnostic-answer=|Разобрать все ответы/);
      assert.equal(app.preparationStatus(),ASSESSMENT_LOADING_STAGES[0]);
      await app.advanceTime(699);
      assert.equal(app.preparationStatus(),ASSESSMENT_LOADING_STAGES[0]);
      await app.advanceTime(1);
      assert.equal(app.preparationStatus(),ASSESSMENT_LOADING_STAGES[1]);
      await app.click({action:'diagnostic-next',questionId});
      await app.click({action:'retake-assessment'});
      assert.equal(app.saved(),saved, 'Repeated final clicks cannot recompute or restart the assessment');
      assert.equal(app.preparationStatus(),ASSESSMENT_LOADING_STAGES[1]);
      await app.advanceTime(700);
      assert.equal(app.preparationStatus(),ASSESSMENT_LOADING_STAGES[2]);
      await app.advanceTime(700);
      assert.equal(location.hash,'#ready');
      assert.equal(document.title,'Можно начинать · Ahabito');
      assert.match(app.html(),/Приступить к урокам/);
      assert.doesNotMatch(app.html(),/Разобрать все ответы|assessment-loading-status/);
      assert.equal(app.preparationStatus(),undefined);
      assert.equal(app.pendingTimers(),0);
      assert.equal(app.saved(),saved, 'The presentation never changes learning results or awards XP');
      assert.equal(app.state().xp,0);
    }
  }
});

test('leaving preparation cancels timers and cannot redirect the learner away from their chosen page', async () => {
  const app=await launch(JSON.stringify(finalDiagnosticState()),'#assessment');
  await app.click({action:'diagnostic-next'});
  const saved=app.saved();
  await app.advanceTime(700);
  await app.navigate('#classes');
  assert.equal(app.pendingTimers(),0);
  await app.advanceTime(10_000);
  assert.equal(location.hash,'#classes');
  assert.equal(app.saved(),saved);
  await app.navigate('#assessment');
  assert.match(app.html(),/Разобрать все ответы/);
  assert.doesNotMatch(app.html(),/assessment-loading-status/);
});

test('reload during preparation opens home with the saved results and no extra delay', async () => {
  let app=await launch(JSON.stringify(finalDiagnosticState()),'#assessment');
  await app.click({action:'diagnostic-next'});
  const result=app.state().learner.assessment;
  assert.match(app.html(),/assessment-loading-status/);
  const reloadHash=location.hash;
  assert.equal(reloadHash,'#today');
  app=await launch(app.saved(),reloadHash);
  assert.deepEqual(app.state().learner.assessment,result);
  assert.equal(app.state().learner.assessmentDraft,null);
  assert.equal(location.hash,'#today');
  assert.match(app.main(),/id="home-search-form"/);
  assert.doesNotMatch(app.html(),/Разобрать все ответы|assessment-loading-status/);
  assert.equal(app.pendingTimers(),0);
  await app.navigate('#assessment');
  assert.match(app.html(),/Разобрать все ответы/);
  assert.doesNotMatch(app.html(),/assessment-loading-status/);
  assert.deepEqual(app.state().learner.assessment,result);
});

test('the ready screen survives reload and entering lessons preserves all saved learning data', async () => {
  let app=await launch(JSON.stringify(finalDiagnosticState()),'#assessment');
  await app.click({action:'diagnostic-next'});
  await app.advanceTime(2100);
  assert.equal(location.hash,'#ready');
  const saved=app.saved();
  app=await launch(saved,location.hash);
  assert.equal(location.hash,'#ready');
  assert.match(app.html(),/Приступить к урокам/);
  assert.doesNotMatch(app.html(),/Разобрать все ответы|навыков проверено/);
  assert.equal(app.navigation().host.hidden,true);
  await app.click({action:'ready-enter'});
  assert.equal(location.hash,'#classes');
  assert.equal(app.saved(),saved);
  assert.equal(app.navigation().host.hidden,false);
  await app.navigate('#account');
  await app.click({action:'ready-enter'});
  assert.equal(location.hash,'#account','Stale ready controls cannot leave another page');
  assert.equal(app.saved(),saved);
});

test('five main sections include courses, trainer, classes and real Chat and preserve account, progress, saved work and old profile links', async () => {
  const state = freeChoiceLearner(8);
  state.studySubject = 'geometry';
  state.xp = 75;
  state.activity = ['2026-10-20', '2026-10-21'];
  const completed = lessons.find(item => item.grade === 7 && item.subject === 'algebra');
  const unfinished = lessons.find(item => item.grade === 8 && item.subject === 'geometry');
  state.progress[completed.id] = {completedAt:Date.now()-86400000,dueAt:Date.now()-1000,stage:1,reviewCount:1,lastAwardDate:'2026-10-21'};
  state.drafts[unfinished.id] = {
    lessonId:unfinished.id,mode:'learn',bank:'base',step:1,answers:[{correct:true,helped:false}],
    selected:null,hint:false,checked:false,showTheory:false,resultSaved:false,updatedAt:Date.now(),
  };
  state.learner.assessment = evaluateDiagnostic(8,Array(6).fill(null),Date.now());
  const app = await launch(JSON.stringify(state));
  const before = app.saved();
  for (const [key,title] of [['today','Сегодня'],['courses','Курсы'],['adaptive','Адаптивная практика'],['classroom','Мои классы'],['chat','Чат'],['rating','Рейтинг'],['account','Мой аккаунт']]) {
    // Rating and account live in the header's account menu, not in the tabs.
    if (key === 'rating' || key === 'account') await app.navigate(`#${key}`);
    else await app.activateNav(key);
    assert.equal(location.hash,`#${key}`);
    assert.equal(document.title,`${title} · Ahabito`);
    if (key === 'chat') {
      assert.match(app.main(),/Переписки между учениками/);
    } else if (key === 'rating') {
      assert.match(app.main(),/<h1[^>]*>Рейтинг<\/h1>/);
    } else if (key === 'account') {
      assert.match(app.main(),/data-action="edit-profile"/);
      assert.match(app.main(),/Алия/);
      assert.match(app.main(),/href="#progress"/);
      assert.match(app.main(),/href="#review"/);
      assert.doesNotMatch(app.main(),/class="profile-stats"|class="profile-history"/);
    }
    assert.equal(app.saved(),before,`Opening ${key} must not modify learning data`);
  }
  const progressLink = app.main().match(/href="(#progress)"/);
  assert.ok(progressLink,'Progress remains reachable from the Account screen');
  await app.navigate(progressLink[1]);
  assert.equal(document.title,'Прогресс · Ahabito');
  assert.match(app.main(),/class="profile-stats"/);
  assert.match(app.main(),new RegExp(`data-lesson="${completed.id}"`));
  assert.doesNotMatch(app.main(),/data-action="edit-profile"|class="learner-details"/);
  assert.deepEqual(app.navigation().links.filter(link => link.attributes.get('aria-current')).map(link => link.dataset.navKey),[]);
  const reviewLink = app.main().match(/href="(#review)"/);
  assert.ok(reviewLink,'Review remains reachable from the Progress screen');
  await app.navigate(reviewLink[1]);
  assert.equal(location.hash,'#review');
  assert.match(app.main(),new RegExp(`data-review="${completed.id}"`));
  assert.deepEqual(app.navigation().links.filter(link => link.attributes.get('aria-current')).map(link => link.dataset.navKey),[]);
  await app.navigate('#profile');
  assert.equal(location.hash,'#account','Existing account bookmarks keep working');
  assert.equal(document.title,'Мой аккаунт · Ahabito');
  assert.match(app.main(),/data-action="edit-profile"/);
  assert.equal(app.saved(),before);
});

test('bottom navigation keeps one mounted host and five owning tabs while review counts stay in Account', async () => {
  const state = freshState();
  state.learner.onboarded = true;
  state.learner.profile = { name:'Данияр', grade:7, country:'', goal:'understand', focus:'both', minutes:10 };
  const lesson = lessons.find(item => item.grade === 7 && item.subject === 'algebra');
  state.progress[lesson.id] = { completedAt:Date.now()-86400000, dueAt:Date.now()-1000, stage:0, reviewCount:0, lastAwardDate:'' };
  const app = await launch(JSON.stringify(state));
  const original = app.navigation();
  assert.equal(original.mounts,1);
  assert.equal(original.host.hidden,false);
  assert.deepEqual([...original.host.innerHTML.matchAll(/data-nav-key="([^"]+)"/g)].map(match=>match[1]),['today','courses','adaptive','classroom','chat']);
  assert.doesNotMatch(original.host.innerHTML,/nav-count|тем к повторению/);
  assert.match(original.host.innerHTML,/Сегодня/);
  assert.equal(document.title,'Сегодня · Ahabito');
  const assertActive = key => {
    const snapshot = app.navigation();
    assert.equal(snapshot.host,original.host);
    assert.equal(snapshot.mounts,1);
    const expected = key ? [key] : [];
    assert.deepEqual(snapshot.links.filter(link => link.attributes.get('aria-current') === 'page').map(link => link.dataset.navKey),expected);
    assert.deepEqual(snapshot.links.filter(link => link.classes.has('active')).map(link => link.dataset.navKey),expected);
  };
  assertActive('today');
  for (const key of ['courses','chat','today']) {
    await app.activateNav(key);
    assert.equal(location.hash,`#${key}`);
    assertActive(key);
  }
  for (const route of ['#class/9','#topics','#class/7','#plan']) {
    await app.navigate(route);
    assertActive('courses');
  }
  // Account-menu pages keep the dock mounted with no tab selected.
  for (const route of ['#progress','#review','#rating','#account']) {
    await app.navigate(route);
    assertActive(null);
  }
  await app.navigate('#profile');
  assert.match(app.main(),/Тем к повторению: 1/);
  await app.click({ action:'edit-profile' });
  assert.equal(app.navigation().host.hidden,true);
  await app.navigate('#profile');
  assert.equal(app.navigation().host.hidden,false);
  assertActive(null);
  await app.click({ action:'start-assessment' });
  assert.equal(app.navigation().host.hidden,true);
  await app.navigate('#today');
  assert.equal(app.navigation().host.hidden,false);
  assertActive('today');

  await app.click({review:lesson.id});
  assert.equal(app.navigation().host.hidden,true);
  for (let index = 0; index < lesson.questions.length; index++) {
    await app.click({ answer:'0' });
    await app.click({ action:'check-answer' });
    await app.click({ action:'next-question' });
  }
  await app.navigate('#review');
  assert.equal(app.navigation().host.hidden,false);
  assertActive(null);
  assert.doesNotMatch(app.navigation().host.innerHTML,/nav-count|тем к повторению/);
  await app.navigate('#account');
  assertActive(null);
  assert.doesNotMatch(app.main(),/Тем к повторению:/);
});

test('subject routes preserve separate drafts, profile grade and progress when switching or reloading', async () => {
  const state = freshState();
  state.grade = 11; // Browsing another class must not change the learner's course.
  state.learner = {...state.learner, onboarded:true, profile:{name:'Алия', grade:8, country:'', goal:'understand', focus:'both'}};
  let app = await launch(JSON.stringify(state), '#subject/algebra');
  assert.equal(location.hash, '#subject/algebra');
  assert.equal(document.title, 'Алгебра · Ahabito');
  assert.equal(app.state().studySubject, 'algebra');
  assert.equal(app.state().learner.profile.grade, 8);
  assert.equal(app.state().grade, 11);
  assert.equal(app.navigation().links[1].attributes.get('aria-current'), 'page');
  const algebraId = app.main().match(/data-lesson="([^"]+)"/)[1];
  assert.equal(lessons.find(lesson => lesson.id === algebraId).subject, 'algebra');
  await app.click({lesson:algebraId});
  await app.navigate('#subject/geometry');
  assert.equal(location.hash, `#lesson/${algebraId}`, 'An unfinished lesson still uses the save-and-leave guard');
  await app.click({action:'confirm-leave'});
  assert.equal(location.hash, '#subject/geometry');
  assert.equal(document.title, 'Геометрия · Ahabito');
  const algebraDraft = structuredClone(app.state().drafts[algebraId]);
  const geometryId = app.main().match(/data-lesson="([^"]+)"/)[1];
  assert.equal(lessons.find(lesson => lesson.id === geometryId).subject, 'geometry');
  await app.click({lesson:geometryId});
  await app.navigate('#subject/algebra');
  await app.click({action:'confirm-leave'});
  assert.equal(location.hash, '#subject/algebra');
  assert.equal(app.main().match(/data-lesson="([^"]+)"/)[1], algebraId);
  assert.deepEqual(app.state().drafts[algebraId], algebraDraft);
  const savedDrafts = readState(app.saved(), lessons).drafts;
  app = await launch(app.saved(), '#subject/geometry?tgWebAppVersion=8.0');
  assert.equal(location.hash, '#subject/geometry');
  assert.equal(app.state().studySubject, 'geometry');
  assert.equal(app.main().match(/data-lesson="([^"]+)"/)[1], geometryId);
  assert.deepEqual(app.state().drafts, savedDrafts);
  assert.deepEqual(app.state().progress, {});
  assert.equal(app.state().xp, 0);
  await app.navigate('#subject/unknown');
  assert.equal(location.hash, '#today');
});

test('reading theory stays independent; full practice teaches in blocks and resumes its saved step', async () => {
  const state=freshState();
  state.learner={...state.learner,onboarded:true,profile:{name:'Алия',grade:7,country:'',goal:'understand',focus:'both',minutes:10}};
  const lesson=lessons.find(l=>l.id==='geometry-7-triangle-angles');
  const raw=JSON.stringify(state);
  const app=await launch(raw,`#theory/${lesson.id}`);
  assert.match(app.main(),/Перейти к практике/);
  assert.equal(app.saved(),raw,'Reading alone must not save a lesson draft or award XP');
  assert.equal(app.navigation().links[1].attributes.get('aria-current'),'page');
  await app.navigate('#topics');
  assert.equal(app.saved(),raw);
  await app.navigate(`#theory/${lesson.id}`);
  await app.click({practice:lesson.id});
  assert.equal(location.hash,`#lesson/${lesson.id}`);
  assert.equal(app.state().drafts[lesson.id].course.phase,'theory');
  assert.equal(app.state().xp,0);
  assert.equal(app.navigation().host.hidden,true);
  await readTheory(app);
  const first=currentCourseStep(app.state().drafts[lesson.id].course,lesson).question.answer;
  await app.click({courseAnswer:String(first)});
  await app.click({action:'course-check'});
  await app.click({action:'course-next'});
  await app.click({action:'leave-lesson'});
  await app.click({action:'confirm-leave'});
  await app.navigate(`#theory/${lesson.id}`);
  await app.click({practice:lesson.id});
  assert.equal(app.state().drafts[lesson.id].course.stepIndex,2,'Reading must preserve the expanded practice position');
});


test('adaptive diagnostic rejects stale answers, preserves selected choice on reload and distinguishes unstudied topics', async () => {
  const state = freshState();
  state.learner.onboarded = true;
  state.learner.profile = {name:'Алия',grade:10,country:'',goal:'understand',focus:'algebra',minutes:10};
  let app = await launch(JSON.stringify(state));
  await app.click({action:'start-assessment'});
  const first = getAdaptiveState(app.state().learner.assessmentDraft).question;
  await app.click({diagnosticAnswer:String(first.answer),questionId:first.id});
  app = await launch(app.saved(), '#assessment');
  assert.equal(app.state().learner.assessmentDraft.selected,first.answer);
  await app.click({action:'diagnostic-next',questionId:first.id});
  const after = app.state().learner.assessmentDraft.answers.length;
  await app.click({action:'diagnostic-unknown',questionId:first.id});
  await app.click({diagnosticAnswer:'0',questionId:first.id});
  assert.equal(app.state().learner.assessmentDraft.answers.length,after);
  assert.equal(app.state().learner.assessmentDraft.selected,null);
  await app.click({action:'diagnostic-unlearned'});
  assert.equal(app.state().learner.assessmentDraft.answers.at(-1).reason,'not-studied');
  await app.navigate('#today');
  const saved = app.saved();
  await app.click({action:'diagnostic-unknown',questionId:first.id});
  assert.equal(app.saved(),saved);
});

test('a guest question is carried through the explicit tutor login action and submitted once after sign-in', async () => {
  const guest = freeChoiceLearner(8), student = freeChoiceLearner(9);
  const user = {id:'guest-tutor-login',displayName:'Лена',username:'lena',hasPassword:true,role:'student',status:'active'};
  const app = await launch(JSON.stringify(guest), '#classes', true, true, null, null, {
    loginAccounts:{lena:{user,state:student}}, tutorResponse:{message:'Начнём с примера.',lessons:[]},
  });
  await app.click({action:'choose-subject',subject:'algebra'});
  const guestAfterChoice=app.saved();
  await app.tutorSubmit('Объясни квадратные корни');
  assert.equal(app.tutorPayloads().length, 0);
  await app.tutorAction('login');
  assert.equal(location.hash, '#auth');
  await app.submitLogin('lena');
  assert.equal(location.hash, '#classes');
  assert.match(app.main(), /Начнём с примера/);
  assert.deepEqual(app.tutorPayloads(), [{message:'Объясни квадратные корни',history:[]}]);
  assert.equal(app.accountCache().state.learner.profile.grade, 9, 'Login uses the account learning profile');
  assert.equal(app.saved(), guestAfterChoice, 'Signing in must not overwrite the guest device copy');
  await app.activateNav('today');
  await app.navigate('#classes');
  assert.equal(app.tutorPayloads().length, 1);
});

test('logging out and signing in as another learner clears the first conversation and its request history', async () => {
  const guest = freeChoiceLearner(7), firstState = freeChoiceLearner(10), nextState = freeChoiceLearner(8);
  firstState.xp = 120;
  const firstUser = {id:'chat-owner-a',displayName:'Алия',username:'aliya',hasPassword:true,role:'student',status:'active'};
  const nextUser = {id:'chat-owner-b',displayName:'Лена',username:'lena',hasPassword:true,role:'student',status:'active'};
  const app = await launch(JSON.stringify(guest), '#classes', true, true, null, firstUser, {
    state:firstState, loginAccounts:{lena:{user:nextUser,state:nextState}},
    tutorResponse:{message:'Разберём задачу по шагам.',lessons:[]},
  });
  await app.click({action:'choose-subject',subject:'algebra'});
  await app.tutorSubmit('Личный вопрос первого ученика про корни');
  assert.match(app.main(), /Личный вопрос первого ученика/);
  await app.navigate('#account');
  await app.click({action:'auth-logout'});
  await wait(0);
  assert.equal(location.hash, '#auth');
  await app.submitLogin('lena');
  assert.equal(location.hash, '#assessment', 'A learner without the knowledge test is asked to take it after signing in');
  assert.match(app.html(), /Мини-тест знаний/);
  await app.navigate('#classes');
  assert.match(app.main(), /Новый чат/);
  assert.doesNotMatch(app.main(), /Личный вопрос первого ученика|Разберём задачу по шагам|tutor-history__open/);
  await app.click({action:'choose-subject',subject:'algebra'});
  assert.match(app.main(), /Какую тему разберём/);
  await app.tutorSubmit('Треугольники');
  assert.deepEqual(app.tutorPayloads()[1], {message:'Треугольники',history:[],subject:'algebra'});
  assert.equal(app.accountCache().userId, nextUser.id);
  assert.deepEqual(app.cloudState(), readState(JSON.stringify(nextState),lessons));
});

test('an expired tutor session opens login without looping to Account and keeps the protected progress cache', async () => {
  const guest = freeChoiceLearner(7), student = recapLearner();
  const user = {id:'expired-tutor-session',displayName:'Алия',username:'aliya',hasPassword:true,role:'student',status:'active'};
  const app = await launch(JSON.stringify(guest), '#classes', true, true, null, user, {
    state:student,tutorStatus:401,tutorResponse:{error:'authentication_required',message:'Сессия истекла.'},
  });
  const cloud = structuredClone(app.cloudState());
  await app.click({action:'choose-subject',subject:'algebra'});
  const protectedCache = structuredClone(app.accountCache());
  await app.tutorSubmit('Личный вопрос из просроченной сессии');
  assert.match(app.main(), /data-tutor-action="login"/);
  assert.match(app.main(), /Личный вопрос из просроченной сессии/);
  assert.equal(app.tutorPayloads().length, 1);
  await app.tutorAction('login');
  assert.equal(location.hash, '#auth', 'An expired identity must not redirect the login button back to Account');
  assert.match(app.html(), /data-auth-form="login"/);
  assert.deepEqual(app.accountCache(), protectedCache, 'Clearing the expired identity preserves its recoverable local progress');
  assert.deepEqual(app.cloudState(), cloud);
  assert.equal(app.saved(), JSON.stringify(guest));
  await app.navigate('#classes');
  assert.match(app.main(), /Новый чат/);
  assert.doesNotMatch(app.main(), /Личный вопрос из просроченной сессии/);
  await app.click({action:'choose-subject',subject:'algebra'});
  assert.match(app.main(), /Какую тему разберём/);
  assert.equal(app.tutorPayloads().length, 1, 'The expired question is not silently retried as a guest');
});

const recapSource = lessons.find(l => l.id === 'algebra-8-root-transformations');
const recapTarget = lessons.find(l => l.id === 'algebra-10-powers');
function recapLearner() {
  const state = freshState();
  state.grade = 10;
  state.learner.onboarded = true;
  state.learner.profile = {name:'Алия',grade:10,country:'',goal:'understand',focus:'both',minutes:10};
  state.progress[recapSource.id] = {completedAt:1000,dueAt:9000,stage:0,reviewCount:0,lastAwardDate:''};
  state.xp = 20;
  return state;
}
const targetDraft = app => app.state().drafts[recapTarget.id];
async function answerRecap(app, correct = true) {
  const question = recapQuestion(targetDraft(app).recap, lessons);
  await app.click({recapAnswer:String(correct ? question.answer : (question.answer + 1) % question.options.length)});
  await app.click({action:'recap-check'});
}

test('catalogue topic selection reveals one launch button without navigating or writing learning state', async () => {
  for (const route of ['#class/8', '#subject/algebra', '#subject/geometry', '#topics', '#plan']) {
    const initial = freeChoiceLearner(8);
    initial.studySubject = 'algebra';
    const app = await launch(JSON.stringify(initial), route);
    const rows = app.topicChoices();
    assert.ok(rows.length >= 2, `${route} must render topic controls`);
    const first = rows[0];
    const second = rows.find(row => row.button.dataset.topicId !== first.button.dataset.topicId);
    assert.ok(second);
    assert.ok(rows.every(row => row.panel.hidden && row.button.getAttribute('aria-expanded') === 'false'));
    const saved = app.saved(), writes = app.storageWrites();
    const choose = row => app.click({action:'select-topic', topicId:row.button.dataset.topicId});
    await choose(first);
    assert.equal(first.button.getAttribute('aria-expanded'), 'true');
    assert.equal(first.panel.hidden, false);
    assert.equal(first.classes.has('is-selected'), true);
    assert.equal(rows.filter(row => !row.panel.hidden).length, 1);
    await choose(second);
    assert.equal(first.button.getAttribute('aria-expanded'), 'false');
    assert.equal(first.panel.hidden, true);
    assert.equal(first.classes.has('is-selected'), false);
    assert.equal(second.button.getAttribute('aria-expanded'), 'true');
    assert.equal(second.panel.hidden, false);
    assert.equal(rows.filter(row => !row.panel.hidden).length, 1);
    await choose(second);
    assert.ok(rows.every(row => row.panel.hidden && row.button.getAttribute('aria-expanded') === 'false'));
    assert.ok(rows.every(row => !row.classes.has('is-selected')));
    assert.equal(location.hash, route, 'Choosing and closing a topic must stay in the catalogue');
    assert.equal(app.saved(), saved, 'Selection must not create or change a lesson draft');
    assert.equal(app.storageWrites(), writes, 'Selection must not even rewrite unchanged storage');
  }
});

function theoryControl(app, action = 'course-theory-next') {
  const tag = app.html().match(new RegExp(`<button[^>]*data-action="${action}"[^>]*>`))?.[0];
  assert.ok(tag, `Expected the visible ${action} control`);
  const theoryStep = tag.match(/data-theory-step="([^"]+)"/)?.[1];
  const theoryPage = tag.match(/data-theory-page="([^"]+)"/)?.[1];
  assert.ok(theoryStep, 'Theory controls must identify the rendered stage');
  assert.match(theoryPage ?? '', /^\d+$/, 'Theory controls must identify the rendered card');
  return {action, theoryStep, theoryPage};
}

test('reconnecting rebinds an open lesson to the refreshed account draft and closes stale leave controls', async () => {
  const lesson = lessons.find(item => item.id === 'geometry-8-trapezoid');
  const user = {id:'refreshed-student',username:'aliya',hasPassword:true,role:'student',status:'active'};
  const app = await launch(null, `#lesson/${lesson.id}`, true, true, null, user, {state:freeChoiceLearner(8)});
  await app.waitForAccountSave();
  const originalControl = theoryControl(app);
  assert.equal(originalControl.theoryPage, '0');
  await app.click({action:'leave-lesson'});
  assert.equal(app.leaveDialogOpen(), true);

  const remote = structuredClone(app.cloudState());
  remote.drafts[lesson.id].theoryPage = {stepId:originalControl.theoryStep,index:1};
  app.replaceCloudState(remote);
  await app.reconnect();

  assert.equal(location.hash, `#lesson/${lesson.id}`);
  assert.equal(app.leaveDialogOpen(), false);
  assert.equal(theoryControl(app).theoryPage, '1');
  const beforeStaleClick = structuredClone(app.accountCache().state);
  await app.click(originalControl);
  assert.deepEqual(app.accountCache().state, beforeStaleClick, 'A control from the replaced draft cannot advance the new card');
  await app.click(theoryControl(app));
  assert.equal(theoryControl(app).theoryPage, '2', 'The refreshed lesson must remain interactive');
  assert.equal(app.accountCache().state.drafts[lesson.id].theoryPage.index, 2);
  await app.reconnect();
  assert.equal(app.cloudState().drafts[lesson.id].theoryPage.index, 2);
});

test('a refreshed account without the open draft returns home without creating a new lesson attempt', async () => {
  const lesson = lessons.find(item => item.id === 'geometry-8-trapezoid');
  const user = {id:'completed-elsewhere',username:'aliya',hasPassword:true,role:'student',status:'active'};
  const app = await launch(null, `#lesson/${lesson.id}`, true, true, null, user, {state:freeChoiceLearner(8)});
  await app.waitForAccountSave();
  const remote = structuredClone(app.cloudState());
  delete remote.drafts[lesson.id];
  remote.draft = null;
  const writes = app.accountRequests().filter(request => request.method === 'PUT').length;
  app.replaceCloudState(remote);
  await app.reconnect();

  assert.equal(location.hash, '#today');
  assert.match(app.main(), /home-search-form/);
  assert.equal(app.accountCache().state.drafts[lesson.id], undefined);
  assert.equal(app.cloudState().drafts[lesson.id], undefined);
  assert.equal(app.accountRequests().filter(request => request.method === 'PUT').length, writes);
});

async function readTheory(app) {
  const lessonId = location.hash.slice('#lesson/'.length);
  for (let card = 0; card < 40; card++) {
    if (app.state().drafts[lessonId].course.phase !== 'theory') return;
    await app.click(theoryControl(app));
  }
  assert.fail('The theory cards must lead to practice within a bounded number of steps');
}

async function advanceExpandedCourse(app, lesson) {
    const course = app.state().drafts[lesson.id].course;
    if (course.phase === 'theory') await readTheory(app);
    else if (course.phase === 'question') {
      const question = currentCourseStep(course, lesson).question;
      if (question.inputMode === 'text') await app.courseInput(String(question.expectedAnswer ?? question.answerSpec?.value));
      else if (question.inputMode === 'written') await app.courseInput(`${question.options[question.answer]}. ${question.explanation}`);
      else await app.click({courseAnswer:String(question.answer)});
      await app.click({action:'course-check'});
    } else if (course.phase === 'feedback') await app.click({action:'course-next'});
    else if (course.phase === 'self-check') await app.click({action:'course-confirm-written'});
    else if (['repair','reinforcement'].includes(course.phase)) await app.click({action:'course-retry'});
    else if (course.phase === 'ready') await app.click({action:'course-complete'});
    else assert.fail(`Unexpected phase ${course.phase}`);
}

async function completeExpandedCourse(app, lesson, stopAtReady = false) {
  for (let action = 0; action < 150; action++) {
    const course = app.state().drafts[lesson.id].course;
    if (course.phase === 'complete' || stopAtReady && course.phase === 'ready') return;
    await advanceExpandedCourse(app, lesson);
  }
  assert.fail('Expanded course failed to terminate');
}

async function reachCourseQuestion(app, lesson, predicate) {
  for (let action = 0; action < 80; action++) {
    const course = app.state().drafts[lesson.id].course;
    const step = currentCourseStep(course, lesson);
    if (course.phase === 'question' && predicate(step.question)) return step.question;
    if (['ready', 'complete'].includes(course.phase)) break;
    await advanceExpandedCourse(app, lesson);
  }
  assert.fail(`Course ${lesson.id} did not render the requested question`);
}

test('theory cards resume across reload and exit without recording lesson completion or skipping practice', async () => {
  const initial = freshState();
  initial.grade = 8;
  initial.learner.onboarded = true;
  initial.learner.profile = {name:'Алия',grade:8,country:'',goal:'understand',focus:'geometry'};
  const lesson = lessons.find(item => item.id === 'geometry-8-trapezoid');
  let app = await launch(JSON.stringify(initial), `#lesson/${lesson.id}`);
  const draft = () => app.state().drafts[lesson.id];
  const assertSingleCard = () => assert.equal((app.html().match(/\bdata-theory-panel(?:=|\s|>)/g) || []).length, 1,
    'Only the current theory card should be rendered');
  assertSingleCard();
  const first = theoryControl(app);
  assert.equal(first.theoryPage, '0');
  const originalCourse = structuredClone(draft().course);
  const originalXP = app.state().xp;
  const originalProgress = structuredClone(app.state().progress);
  const beforeInvalid = app.saved();
  for (const dataset of [
    {action:'course-theory-next'},
    {...first,theoryStep:'another-lesson:theory'},
    {...first,theoryPage:'-1'},
    {...first,theoryPage:'0.5'},
    {...first,theoryPage:'99'},
  ]) await app.click(dataset);
  assert.equal(app.saved(), beforeInvalid, 'Missing or stale identity cannot move a theory card');
  await app.click(first);
  assertSingleCard();
  assert.equal(theoryControl(app).theoryPage, '1');
  assert.deepEqual(draft().course, originalCourse, 'Reading a card does not add an engine event');
  assert.equal(app.state().xp, originalXP);
  assert.deepEqual(app.state().progress, originalProgress);
  const afterFirst = app.saved();
  await app.click(first);
  assert.equal(app.saved(), afterFirst, 'A duplicate click cannot skip the next card');
  const savedCursor = structuredClone(draft().theoryPage);
  assert.deepEqual(savedCursor, {stepId:first.theoryStep,index:1});
  app = await launch(app.saved(), `#lesson/${lesson.id}`);
  assertSingleCard();
  assert.equal(theoryControl(app).theoryPage, '1');
  assert.deepEqual(draft().theoryPage, savedCursor);
  assert.deepEqual(draft().course, originalCourse);
  await app.click(theoryControl(app, 'course-theory-back'));
  assert.equal(theoryControl(app).theoryPage, '0');
  assert.deepEqual(draft().course, originalCourse);
  await app.click(theoryControl(app));
  await app.click({action:'leave-lesson'});
  await app.click({action:'confirm-leave'});
  await app.navigate('#subject/geometry');
  await app.click({lesson:lesson.id});
  assert.equal(theoryControl(app).theoryPage, '1', 'Returning from Lessons resumes the reading position');
  assert.deepEqual(draft().course, originalCourse);
  let lastControl;
  for (let card = 0; card < 40 && draft().course.phase === 'theory'; card++) {
    assertSingleCard();
    lastControl = theoryControl(app);
    await app.click(lastControl);
    if (draft().course.phase === 'theory') assert.deepEqual(draft().course.events, [], 'Intermediate cards do not advance the lesson engine');
  }
  assert.equal(draft().course.phase, 'question');
  assert.equal(draft().course.events.length, 1, 'The last card records exactly one theory transition');
  assert.equal(draft().course.events[0].type, 'theory');
  assert.equal(draft().course.stepIndex, 1);
  assert.equal(app.state().xp, originalXP);
  assert.deepEqual(app.state().progress, originalProgress);
  const atPractice = app.saved();
  await app.click(lastControl);
  await app.click({...lastControl, action:'course-theory-back'});
  assert.equal(app.saved(), atPractice, 'Old theory controls cannot skip or rewind a practice question');
  const questionCourse = structuredClone(draft().course);
  app = await launch(app.saved(), `#lesson/${lesson.id}`);
  assert.deepEqual(draft().course, questionCourse, 'Reload after the final card preserves the actual practice position');
  for (let action = 0; action < 40 && !(draft().course.phase === 'theory' && currentCourseStep(draft().course, lesson).blockIndex === 2); action++) {
    await advanceExpandedCourse(app, lesson);
  }
  assert.equal(currentCourseStep(draft().course, lesson).blockIndex, 2);
  const deeper = theoryControl(app);
  assert.notEqual(deeper.theoryStep, first.theoryStep);
  assert.equal(deeper.theoryPage, '0', 'The deeper stage starts on its own first card');
  const beforeDeeper = structuredClone(draft().course);
  await app.click(deeper);
  assert.equal(theoryControl(app).theoryPage, '1');
  assert.deepEqual(draft().course, beforeDeeper);
  app = await launch(app.saved(), `#lesson/${lesson.id}`);
  assert.equal(theoryControl(app).theoryPage, '1', 'Mid-lesson theory resumes independently of the first stage');
  assert.deepEqual(draft().course, beforeDeeper);
  await readTheory(app);
  assert.equal(draft().course.phase, 'question');
  assert.equal(draft().course.events.filter(event => event.type === 'theory').length, 2);
  assert.equal(app.state().xp, originalXP);
  assert.deepEqual(app.state().progress, originalProgress);
});

test('lesson workspace stays on unfinished course, interleaves theory, persists errors and advances only after full practice', async () => {
  const state = freshState();
  state.grade = 8;
  state.learner.onboarded = true;
  state.learner.profile = {name:'Алия',grade:8,country:'',goal:'understand',focus:'algebra',minutes:10};
  const [first,next] = getLearningPlan(state,lessons).recommended;
  assert.equal(first.id,'algebra-8-rational-expressions');
  let app = await launch(JSON.stringify(state), '#subject/algebra');
  assert.equal(app.main().match(/data-lesson="([^"]+)"/)[1],first.id);
  await app.click({lesson:first.id});
  assert.match(app.html(), /data-action="course-theory-next"/);
  assert.equal(app.state().drafts[first.id].course.phase,'theory');
  await readTheory(app);
  const question = currentCourseStep(app.state().drafts[first.id].course,first).question;
  await app.click({courseAnswer:String((question.answer+1)%question.options.length)});
  app = await launch(app.saved(), `#lesson/${first.id}`);
  assert.equal(app.state().drafts[first.id].course.selected,(question.answer+1)%question.options.length);
  await app.click({action:'course-check'});
  assert.equal(app.state().drafts[first.id].course.phase,'repair');
  assert.match(app.html(), /В ответе есть ошибка/);
  const before = app.saved();
  for (const dataset of [{action:'next-question'}, {action:'start-questions'}, {answer:'0'}, {action:'course-complete'}, {action:'course-theory-next'}]) await app.click(dataset);
  assert.equal(app.saved(),before,'Old controls cannot skip unfinished practice');
  assert.equal(app.state().xp,0);
  assert.deepEqual(app.state().progress,{});
  await app.click({action:'leave-lesson'});
  await app.click({action:'confirm-leave'});
  await app.navigate('#subject/algebra');
  assert.equal(app.main().match(/data-lesson="([^"]+)"/)[1],first.id);
  app = await launch(app.saved(), `#lesson/${first.id}`);
  assert.equal(app.state().drafts[first.id].course.phase,'repair');
  await app.click({action:'course-retry'});
  const afterRetry = app.saved();
  await app.click({courseAnswer:String(question.answer),courseQuestion:question.id});
  await app.click({action:'course-check',courseQuestion:question.id});
  assert.equal(app.saved(),afterRetry,'Stale answers cannot enter another attempt');
  await completeExpandedCourse(app,first,true);
  const course = app.state().drafts[first.id].course;
  assert.equal(course.phase,'ready');
  assert.equal(course.events.filter(event=>event.type==='theory').length,2);
  assert.equal(course.reinforcing,false,'A local error must not restart the entire lesson');
  assert.equal(course.round,0);
  assert.equal(app.state().xp,0);
  assert.equal(getLearningPlan(app.state(),lessons).recommended[0].id,first.id);
  app = await launch(app.saved(), `#lesson/${first.id}`);
  await app.click({action:'course-complete'});
  assert.equal(app.state().xp,20);
  const plannedQuestions = coursePlan(first,course.seed).steps.filter(step => step.question);
  assert.equal(plannedQuestions.length,11);
  const gradedCount = plannedQuestions.filter(step => step.question.inputMode !== 'written').length;
  assert.equal(app.state().progress[first.id].courseEvidence.total,gradedCount);
  assert.equal(app.state().progress[first.id].courseEvidence.firstAttemptCorrect,gradedCount-1);
  assert.equal(app.state().progress[first.id].courseEvidence.errors,1);
  assert.equal(getLearningPlan(app.state(),lessons).recommended[0].id,next.id);
  assert.match(app.html(), new RegExp(`data-lesson="${next.id}"`));
  const completed = app.saved();
  await app.click({action:'course-complete'});
  assert.equal(app.saved(),completed,'Finishing twice cannot award duplicate XP');
  app = await launch(app.saved(), '#subject/algebra');
  assert.equal(app.main().match(/data-lesson="([^"]+)"/)[1],next.id);
  await app.click({lesson:next.id});
  assert.match(app.html(), /Повторение прошлого урока/);
  assert.equal(app.state().drafts[next.id].recap.sourceLessonId,first.id);
});

test('open answers and solution notes persist through input events, reload and keyboard submission', async () => {
  const initial = recapLearner();
  initial.progress = {};
  initial.xp = 0;
  const lesson = lessons.find(item => item.id === 'algebra-8-square-roots');
  let app = await launch(JSON.stringify(initial), `#lesson/${lesson.id}`);
  const question = await reachCourseQuestion(app, lesson, item => item.inputMode === 'text' && item.solutionRequested);
  assert.match(app.html(), /data-course-input/);
  assert.doesNotMatch(app.html(), /data-course-answer=/);
  const before = app.saved();
  await app.courseInput('999', {questionId: 'stale-question'});
  assert.equal(app.saved(), before, 'An old input event must not answer a new exercise');
  const notes = 'Дано: квадрат числа. Использую √(a²) = |a|. Ответ записываю неотрицательным.';
  await app.courseInput(notes, {notes:true});
  await app.courseInput(String(question.expectedAnswer));
  assert.equal(app.state().drafts[lesson.id].course.selected, String(question.expectedAnswer));
  assert.equal(app.state().drafts[lesson.id].solutionNotes[question.id], notes);
  app = await launch(app.saved(), `#lesson/${lesson.id}`);
  assert.equal(app.state().drafts[lesson.id].course.selected, String(question.expectedAnswer));
  assert.equal(app.state().drafts[lesson.id].solutionNotes[question.id], notes);
  const input = await app.courseInput(String(question.expectedAnswer));
  assert.equal(await app.pressEnter(input, true), false, 'An IME composition must not submit prematurely');
  assert.equal(app.state().drafts[lesson.id].course.phase, 'question');
  assert.equal(await app.pressEnter(input), true);
  assert.equal(app.state().drafts[lesson.id].course.phase, 'feedback');
  await app.click({action:'course-next'});
  assert.notEqual(currentCourseStep(app.state().drafts[lesson.id].course, lesson).question.id, question.id);
  const after = app.saved();
  await app.courseInput('0', {questionId: question.id});
  assert.equal(app.saved(), after);
});

test('partly completed old time and country screens resume the shorter setup without restarting', async () => {
  for (const oldStep of [4,5,6]) {
    const state = freshState();
    state.learner.setup = {flowVersion:2,step:oldStep,name:'Амир',grade:9,country:'Кыргызстан',goal:'understand',focus:'both',minutes:5};
    const app = await launchGuest(JSON.stringify(state),'#onboarding');
    assert.doesNotMatch(app.html(),/Сколько минут|data-setup-field="minutes"/);
    if (oldStep < 6) {
      assert.match(app.html(),/name="country"/);
      await app.submit({country:'Кыргызстан'});
    }
    assert.match(app.html(),/data-action="setup-test"/);
    await app.click({action:'setup-skip'});
    assert.equal(app.state().learner.setup.flowVersion,3);
    assert.equal(app.state().learner.setup.step,5);
    assert.equal(app.state().learner.onboarded,true);
    assert.deepEqual(app.state().learner.profile,{name:'Амир',grade:9,country:'Кыргызстан',goal:'understand',focus:'both'});
  }
});

test('editing a migrated profile without changing grade or subjects preserves its diagnostic', async () => {
  const state = freshState();
  state.grade = 8;
  state.learner.onboarded = true;
  state.learner.profile = {name:'Алия',grade:8,country:'Кыргызстан',goal:'understand',focus:'both',minutes:10};
  state.learner.assessment = {grade:8,answers:[null,null,null,null,null,null],completedAt:123456};
  const app = await launch(JSON.stringify(state),'#profile');
  await app.click({action:'edit-profile'});
  assert.match(app.html(),/name="country"/);
  await app.submitSettings({name:'Алия',grade:'8',goal:'improve',focus:'both',country:'Кыргызстан',birthDate:''});
  assert.equal(location.hash,'#account');
  assert.equal(app.state().learner.profile.goal,'improve');
  assert.equal('minutes' in app.state().learner.profile,false);
  assert.equal(app.state().learner.assessment.completedAt,123456);
  assert.equal(app.state().learner.assessment.total,6);
});

const nextStudyLesson = app => app.main().match(/data-lesson="([^"]+)"/)?.[1];
function assertSubjectSwitchPreservesLearning(before, after) {
  before = readState(JSON.stringify(before),lessons);
  after = readState(JSON.stringify(after),lessons);
  for (const key of ['learner','progress','drafts','draft','xp','activity','recapPasses','grade']) {
    assert.deepEqual(after[key],before[key],`Changing subject must preserve ${key}`);
  }
}
function freeChoiceLearner(grade = 7) {
  const state = freshState();
  state.grade = grade;
  state.learner.onboarded = true;
  state.learner.profile = {name:'Алия',grade,country:'Кыргызстан',goal:'understand',focus:'both'};
  return state;
}

test('Lessons opens a collapsible chat; real progress keeps the registered grade and existing subject routes work', async () => {
  const initial = freeChoiceLearner(8);
  initial.grade = 11; // A previously browsed class must not replace the registered class.
  initial.xp = 45;
  let app = await launch(JSON.stringify(initial));
  assert.equal(location.hash,'#today');
  // «Сегодня» offers lessons of the registered class, never of a browsed one.
  assert.doesNotMatch(app.main(),/data-action="choose-subject"/);
  assert.match(app.main(),/<span class="sky-chip sky-chip--outline">8 класс<\/span>/);
  assert.match(app.main(),/data-lesson="[a-z]+-8-/);
  assert.doesNotMatch(app.main(),/data-lesson="[a-z]+-11-/);
  assert.match(app.main(),/id="home-search-form"/);
  assert.equal(app.saved(),JSON.stringify(initial),'Reading home does not choose a subject or change learning state');
  await app.navigate('#classes');
  assert.equal(location.hash,'#classes');
  assert.match(app.main(), /class="tutor-space tutor-app/);
  assert.match(app.main(), /Какую тему разберём/);
  assert.match(app.main(), /data-action="choose-subject"/);
  assert.match(app.main(), /id="tutor-message-input"/);
  assert.doesNotMatch(app.main(), /data-topic-choice|class-card|grade-tabs/);
  assert.equal(app.state().studySubject,null);
  await app.click({action:'choose-subject',subject:'algebra'});
  assert.match(app.main(), /Какую тему разберём/);
  assert.equal(app.state().studySubject,'algebra');
  const before = app.saved();
  await app.tutorAction('history');
  assert.match(app.main(), /tutor-app is-history-open/);
  assert.doesNotMatch(app.main(), /class="tutor-progress"|data-topic-choice/);
  assert.equal(app.saved(), before, 'Opening the chat list must not change learning state');
  await app.tutorAction('history-close');
  assert.match(app.main(), /id="tutor-message-input"/);
  assert.deepEqual(app.tutorListeners(), {submit:1,input:1,keydown:1,pointerdown:1,focusout:1,click:1});
  await app.tutorSubmit('Как найти площадь?');
  assert.match(app.main(), /data-tutor-action="login"/);
  assert.match(app.main(), /Как найти площадь\?/);
  assert.equal(app.tutorPayloads().length, 0, 'Guest questions never call the authenticated AI endpoint');
  await app.navigate('#subject/geometry');
  assert.ok(Object.values(app.tutorListeners()).every(count=>count===0),'leaving the chat removes its scoped event listeners');
  assert.equal(app.state().studySubject, 'geometry');
  assertSubjectSwitchPreservesLearning(JSON.parse(before), app.state());
  assert.equal(nextStudyLesson(app), getLearningPlan(app.state(),lessons,'geometry').recommended[0].id);
  app = await launch(app.saved(), '#subject/geometry');
  assert.equal(app.state().studySubject, 'geometry');
  assert.equal(lessons.find(lesson => lesson.id === nextStudyLesson(app)).subject, 'geometry');
  await app.navigate('#class/7');
  assert.equal(app.state().grade, 7);
  await app.navigate('#classes');
  assert.match(app.main(), /class="tutor-space tutor-app/);
  assert.equal(app.state().learner.profile.grade, 8);
  assert.equal(app.state().studySubject, 'geometry');
});

test('a direct link to an existing geometry draft selects geometry and resumes its exact saved course', async () => {
  const initial = freeChoiceLearner(8);
  initial.studySubject = 'geometry';
  const geometry = getLearningPlan(initial,lessons,'geometry').recommended[0];
  const app = await launch(JSON.stringify(initial),`#lesson/${geometry.id}`);
  await readTheory(app);
  await app.click({action:'leave-lesson'});
  await app.click({action:'confirm-leave'});
  await app.navigate('#subject/algebra');
  const before = app.state();
  assert.equal(before.studySubject,'algebra');
  await app.navigate(`#lesson/${geometry.id}`);
  assert.equal(location.hash,`#lesson/${geometry.id}`);
  assert.equal(app.state().studySubject,'geometry');
  assert.deepEqual(app.state().drafts[geometry.id].course,before.drafts[geometry.id].course);
  assert.deepEqual(app.state().learner,before.learner);
  assert.deepEqual(app.state().progress,before.progress);
});

test('a fresh authenticated account can import existing guest progress before onboarding', {timeout:5000}, async () => {
  const guest = freshState();
  guest.learner.onboarded = true;
  guest.learner.profile = {name:'Сохранившийся гость',grade:8,country:'',goal:'understand',focus:'both'};
  guest.grade = 8; guest.xp = 40;
  guest.progress[lessons[0].id] = {completedAt:Date.now()-1000,dueAt:Date.now()+86400000,stage:1,reviewCount:0,lastAwardDate:''};
  const original = JSON.stringify(guest);
  const user = {id:'fresh-student',displayName:'Новый аккаунт',email:'fresh@example.test',role:'student',status:'active'};
  const app = await launch(original,'#account',true,true,null,user);

  assert.equal(location.hash,'#account');
  assert.match(app.main(),/<h1>Мой аккаунт<\/h1>/);
  assert.match(app.main(),/href="#onboarding"/);
  assert.match(app.accountIdentity(),/Новый аккаунт/);
  assert.match(app.accountIdentity(),/data-action="auth-import"/);
  assert.equal(app.accountCache().state.learner.onboarded,false);
  assert.deepEqual(app.accountCache().state.progress,{});
  assert.equal(app.accountRequests().filter(request=>request.method==='PUT').length,0,'Opening the account must not silently import guest data');
  assert.equal(app.saved(),original);

  await app.click({action:'auth-import'});
  await app.waitForAccountSave();

  const expected = readState(original,lessons);
  assert.equal(location.hash,'#account');
  assert.equal(app.cloudState().learner.onboarded,true);
  assert.equal(app.cloudState().learner.profile.name,'Сохранившийся гость');
  assert.equal(app.cloudState().xp,40);
  assert.deepEqual(app.cloudState().progress,expected.progress);
  assert.equal(app.accountCache().dirty,false);
  assert.equal(app.accountCache().revision,1);
  assert.equal(app.accountRequests().filter(request=>request.method==='PUT').length,1);
  assert.doesNotMatch(app.accountIdentity(),/data-action="auth-import"/);
  assert.match(app.accountIdentity(),/Прогресс сохранён в аккаунте/);
  assert.equal(app.saved(),original,'Explicit import must keep the guest copy isolated and unchanged');
});

test('Telegram launch metadata never signs in automatically, including when the SDK arrives late', async () => {
  for (const late of [false, true]) {
    const hostCalls = [];
    const api = {
      platform:'ios', initDataUnsafe:{user:{first_name:'Telegram preview'}},
      get initData() { assert.fail('Authentication must not read Telegram initData'); },
      ready:()=>hostCalls.push('ready'), expand:()=>hostCalls.push('expand'),
      isVersionAtLeast:()=>true, setHeaderColor:()=>hostCalls.push('theme'),
      BackButton:{onClick:()=>hostCalls.push('back'),hide(){}},
    };
    const app = await launch(null, '#auth', true, true, late ? null : api, null, {
      providers:{username:true,telegram:true,google:true,email:true},
      googlePending:{email:'old-provider@example.test',requiresPasswordSetup:true},
    });
    if (late) app.telegramReady(api);
    await wait(0);
    assert.equal(location.hash, '#auth');
    assert.match(app.html(), /name="username"/);
    assert.match(app.html(), /name="password"/);
    // «Telegram» may appear only as an answer to «откуда ты о нас узнал».
    assert.doesNotMatch(app.html().replace(/<select id="reg-source"[\s\S]*?<\/select>/, ''), /Google|Telegram|old-provider|name="email"|name="code"|google-password/);
    assert.deepEqual(app.accountRequests().map(request=>request.path), ['/api/auth/session','/api/content/guides']);
    assert.deepEqual(hostCalls, ['ready','expand','theme','back']);
    assert.equal(app.saved(), null, 'Opening a Telegram launch must not create or import guest progress');
  }
});

test('legacy credential setup preserves the account, learning progress and guest copy without restarting onboarding', async () => {
  for (const hasPassword of [false, true]) {
    const guest = freeChoiceLearner(9);
    guest.learner.profile.name = 'Отдельный гость';
    const guestCopy = JSON.stringify(guest);
    const cloud = freeChoiceLearner(8);
    cloud.learner.profile.name = 'Существующий ученик';
    cloud.xp = 75;
    cloud.progress[lessons[0].id] = {completedAt:Date.now()-1000,dueAt:Date.now()+86400000,stage:1,reviewCount:0,lastAwardDate:''};
    const user = {id:'legacy-student',displayName:'Прежнее имя',username:null,hasPassword,role:'student',status:'active'};
    const app = await launch(guestCopy, '#account', true, true, null, user, {
      state:cloud, googlePending:{email:'stale@example.test',requiresPasswordSetup:true},
    });
    assert.equal(location.hash, '#account', 'Stale provider metadata must not redirect a valid account');
    assert.match(app.accountCredentials(), /data-auth-form="credentials"/);
    assert.equal(app.accountCredentials().includes('name="currentPassword"'), hasPassword);
    const formRenders = app.credentialRenders();
    await app.click({action:'auth-sync-retry'});
    await wait(0);
    assert.equal(app.credentialRenders(), formRenders, 'Background progress refresh must retain the form and entered values');
    const expected = readState(JSON.stringify(cloud), lessons);
    await app.submitCredentials({username:' Legacy_Student ',password:'new disposable password',
      ...(hasPassword ? {currentPassword:'old disposable password'} : {}),role:'admin'});

    assert.deepEqual(app.credentialPayloads(), [{username:'legacy_student',password:'new disposable password',
      ...(hasPassword ? {currentPassword:'old disposable password'} : {})}]);
    assert.equal(location.hash, '#account');
    assert.match(app.accountIdentity(), /legacy_student/);
    assert.equal(app.accountCredentials(), '', 'Completed accounts must no longer be prompted for setup');
    assert.deepEqual(app.accountCache().state, expected);
    assert.equal(app.accountCache().revision, 1);
    assert.equal(app.accountCache().dirty, false);
    assert.equal(app.saved(), guestCopy);
    assert.equal(app.accountRequests().filter(request=>request.method==='PUT').length, 0);
    assert.deepEqual(app.cloudState(), cloud);
  }
});

const registration = (username, extra = {}) => ({username,password:'registration secret 123',grade:'9',birthDate:'2010-06-15',goal:'exams',source:'friends',...extra});

test('registration sends the whole profile in one request and opens the knowledge test', {timeout:5000}, async()=>{
  const app=await launch(null,'#auth');
  await app.click({action:'auth-mode',mode:'register'});
  await app.submitRegistration(registration('Алия Петрова'));
  assert.equal(location.hash,'#assessment');
  assert.match(app.html(),/Мини-тест знаний/);
  assert.equal(app.accountRequests().filter(request=>request.path==='/api/account/progress').length,0,'Progress arrives with the registration reply');
  const profile=app.accountCache().state.learner.profile;
  assert.equal(profile.name,'Алия Петрова');assert.equal(profile.grade,9);assert.equal(profile.goal,'exams');assert.equal(profile.birthDate,'2010-06-15');
  assert.equal(app.accountCache().state.learner.onboarded,true);
  await app.click({action:'start-assessment'});
  assert.equal(app.accountCache().state.learner.assessmentDraft.version,3);
  assert.match(app.html(),/Вопрос 1 из ~12/);
});

test('with «Перенести мои занятия» the guest lessons arrive with the sign-up and no transfer question follows', {timeout:5000}, async()=>{
  const guest=freeChoiceLearner(9);guest.learner.profile.name='Гостевой ученик';guest.xp=40;
  guest.progress[lessons[0].id]={completedAt:Date.now()-1000,dueAt:Date.now()+86400000,stage:1,reviewCount:0,lastAwardDate:''};
  const original=JSON.stringify(guest);
  const app=await launch(original,'#auth');
  await app.submitRegistration(registration('Новый ученик',{importGuest:'1'}));
  assert.doesNotMatch(app.html(),/auth-setup-import|auth-setup-fresh/);
  assert.equal(app.cloudState().xp,40);
  assert.deepEqual(app.cloudState().progress,readState(original,lessons).progress);
  assert.equal(app.cloudState().learner.profile.name,'Новый ученик');
  assert.equal(app.cloudState().learner.profile.birthDate,'2010-06-15');
  assert.equal(location.hash,app.cloudState().learner.assessment ? '#today' : '#assessment');
  assert.equal(app.saved(),original,'The guest copy on this device stays untouched');
});

test('without the transfer box the account starts fresh and the guest copy stays untouched', {timeout:5000}, async()=>{
  const guest=freeChoiceLearner(9);guest.xp=75;
  const original=JSON.stringify(guest);
  const app=await launch(original,'#auth');
  await app.submitRegistration(registration('Новый ученик'));
  assert.doesNotMatch(app.html(),/auth-setup-import|auth-setup-fresh/);
  assert.equal(location.hash,'#assessment');
  assert.equal(app.accountCache().state.xp,0);
  assert.equal(app.accountCache().state.learner.profile.name,'Новый ученик');
  assert.equal(app.saved(),original);
});

test('a guest test for another grade is not carried into the registered profile', {timeout:5000}, async()=>{
  const guest=freeChoiceLearner(7);guest.xp=25;
  const original=JSON.stringify(guest);
  const app=await launch(original,'#auth');
  await app.submitRegistration(registration('Новый ученик',{importGuest:'1'}));
  assert.equal(app.cloudState().xp,25);
  assert.equal(app.cloudState().learner.profile.grade,9);
  assert.equal(app.cloudState().learner.assessment,null);
  assert.equal(location.hash,'#assessment');
});

test('account profile settings save and clear an optional birthday on one form', async()=>{
  const user={id:'birthday-settings',username:'aliya',displayName:'Алия',hasPassword:true,status:'active',role:'student'};
  const initial=freeChoiceLearner(8);
  initial.learner.profile.birthDate='2010-05-20';
  initial.learner.setup={...initial.learner.profile,flowVersion:3,step:0,accountSetup:true,birthDatePending:false};
  let app=await launch(null,'#settings',true,true,null,user,{state:initial});
  assert.match(app.html(),/id="settings-birthDate"[^>]*value="2010-05-20"/);
  assert.match(app.html(),/необязательно/);
  await app.submitSettings({name:'Алия',grade:'8',goal:'understand',focus:'both',country:'Кыргызстан',birthDate:'2010-06-15'});
  assert.equal(location.hash,'#account');
  assert.equal(app.accountCache().state.learner.profile.birthDate,'2010-06-15');
  await app.waitForAccountSave();
  app=await launch(null,'#account',true,true,null,user,{state:app.cloudState()});
  await app.click({action:'edit-profile'});
  assert.match(app.html(),/value="2010-06-15"/);
  await app.submitSettings({name:'Алия',grade:'8',goal:'understand',focus:'both',country:'Кыргызстан',birthDate:''});
  assert.equal(location.hash,'#account');
  assert.equal(app.accountCache().state.learner.profile.birthDate,undefined);
  assert.equal(app.accountCache().state.learner.onboarded,true);
});

test('settings explain a wrong answer under its field and keep the profile unchanged', async()=>{
  const user={id:'settings-errors',username:'aliya',displayName:'Алия',hasPassword:true,status:'active',role:'student'};
  const app=await launch(null,'#settings',true,true,null,user,{state:freeChoiceLearner(8)});
  await app.submitSettings({name:'  ',grade:'8',goal:'understand',focus:'both',country:'',birthDate:''});
  assert.equal(location.hash,'#settings');
  assert.match(app.html(),/id="settings-name-error">Укажи имя или никнейм\./);
  await app.submitSettings({name:'Алия',grade:'8',goal:'understand',focus:'both',country:'',birthDate:'2024-01-01'});
  assert.match(app.html(),/id="settings-birthDate-error">/);
  assert.equal(app.accountCache().state.learner.profile.grade,8);
});

test('strengths and a short note chosen in #settings are saved with the account and shown on #account', async()=>{
  const user={id:'strengths-settings',username:'aliya',displayName:'Алия',hasPassword:true,status:'active',role:'student'};
  let app=await launch(null,'#settings',true,true,null,user,{state:freeChoiceLearner(8)});
  assert.match(app.html(),/<legend>В чём я хорош<\/legend>/);
  assert.doesNotMatch(app.html(),/name="strengths" value="fractions" checked/);
  const base={name:'Алия',grade:'8',goal:'understand',focus:'both',country:'',birthDate:''};
  // Too many tags, and a phone number in the note, are explained under their fields.
  await app.submitSettings({...base,strengths:['fractions','olympiad','proofs','triangles','functions','mental-math']});
  assert.match(app.html(),/id="settings-strengths-error">Выбери не больше 5 тем\./);
  assert.match(app.html(),/name="strengths" value="mental-math" checked/,'the choice survives the error');
  await app.submitSettings({...base,strengths:['fractions'],about:'пиши мне +7 999 123 45 67'});
  assert.match(app.html(),/id="settings-about-error">/);
  await app.submitSettings({...base,strengths:['olympiad','fractions','not-a-tag'],about:'Люблю задачи на <движение>'});
  assert.equal(location.hash,'#account');
  const profile=app.accountCache().state.learner.profile;
  assert.deepEqual(profile.strengths,['fractions','olympiad']);
  assert.equal(profile.about,'Люблю задачи на <движение>');
  await app.waitForAccountSave();
  assert.deepEqual(app.cloudState().learner.profile.strengths,['fractions','olympiad'],'the server keeps the tags');
  await wait(0);
  const account=app.html()+app.main();
  assert.match(account,/<h2 id="account-strengths-title">В чём я хорош<\/h2>/);
  assert.match(account,/<li>Дроби<\/li><li>Олимпиадные задачи<\/li>/);
  assert.match(account,/Люблю задачи на &lt;движение&gt;/);
  assert.doesNotMatch(account,/<движение>/);
});
