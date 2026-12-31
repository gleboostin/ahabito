import { lessonReady } from './curriculum.js';
import { lessonText } from './content-copy.js';
import { pendingSubjectLesson, studySubject, validStudySubject } from './subject-study.js';
import { createTutorMotion } from './reactbits-motion.js';
import { loadChats, saveChat, deleteChat, newChatId, chatTitle } from './tutor-history.js';

const MAX_MESSAGE = 2000;
const MAX_REPLIES = 40;
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const subjectName = subject => subject === 'geometry' ? 'Геометрия' : 'Алгебра';
const arrow = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14m-6-6 6 6-6 6"/></svg>';
const plusIcon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';
const stopIcon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>';
const collapseIcon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
const historyIcon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h10"/></svg>';
const closeIcon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>';
const chatIcon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11a8 8 0 0 1-8 8H4l-2 2V11a9 9 0 0 1 18 0Z"/><path d="M7 8h8M7 12h5"/></svg>';
const promptCommands = [
  {key:'объясни', title:'Объясни проще', detail:'Переформулировать объяснение коротко', insert:'Объясни эту тему проще: '},
  {key:'пример', title:'Покажи пример', detail:'Разобрать один пример по шагам', insert:'Покажи пример по этой теме: '},
  {key:'задача', title:'Дай задачу', detail:'Попробовать решить самому', insert:'Дай одну задачу по этой теме без решения: '},
  {key:'проверь', title:'Проверь ответ', detail:'Проверить решение или вычисления', insert:'Проверь мой ответ: '},
  {key:'почему', title:'Объясни почему', detail:'Разобрать непонятный переход', insert:'Почему так получается: '},
];
const normalizePrompt = value => String(value ?? '').toLocaleLowerCase('ru').replace(/ё/g,'е').replace(/\s+/g,' ').trim();

function promptToken(field) {
  const caret = Number.isInteger(field?.selectionStart) ? field.selectionStart : String(field?.value ?? '').length;
  const before = String(field?.value ?? '').slice(0,caret);
  const match = /(?:^|\s)([@/])([^\n]*)$/u.exec(before);
  if (!match) return null;
  return {trigger:match[1],query:match[2].trim(),start:match.index + match[0].indexOf(match[1]),end:caret,key:`${match[1]}${normalizePrompt(match[2])}`};
}

function promptOptions(token, lessons, grade) {
  if (token.trigger === '/') return promptCommands
    .filter(command => !token.query || command.key.startsWith(normalizePrompt(token.query)) || normalizePrompt(command.title).includes(normalizePrompt(token.query)))
    .map(command => ({title:command.title,detail:command.detail,insert:command.insert}));
  const query = normalizePrompt(token.query);
  return lessons.map((lesson,index) => {
    const title = String(lessonText(lesson.title));
    const full = normalizePrompt(`${title} ${subjectName(lesson.subject)} ${lesson.grade} класс`);
    const words = query.split(' ').filter(Boolean);
    const matches = !query || full.includes(query) || words.every(word => full.includes(word));
    const score = !query ? 0 : full.startsWith(query) ? 3 : normalizePrompt(title).startsWith(query) ? 2 : 1;
    return {lesson,title,detail:`${subjectName(lesson.subject)} · ${lesson.grade} класс`,matches,score,index};
  }).filter(option => option.matches)
    .sort((a,b) => b.score - a.score || Math.abs(a.lesson.grade - grade) - Math.abs(b.lesson.grade - grade) || a.index - b.index)
    .slice(0,6)
    .map(({lesson,title,detail}) => ({title,detail,insert:`${title} `,lessonId:lesson.id}));
}

/** The open conversation. Completed chats are also saved per account (tutor-history.js). */
export function createTutorConversation(ownerId = 'guest') {
  return {ownerId:String(ownerId), chatId:newChatId(), title:'', messages:[], draft:'', collapsed:false, error:null, retryId:null, activeLessonId:null, sequence:0};
}

export const TUTOR_UNAVAILABLE = 'ИИ-репетитор на этом сервере пока не подключён. Вопрос остался в поле ввода, а заниматься можно по урокам и темам.';

export function tutorError(error) {
  if (error?.code === 'account_changed') return {kind:'auth', text:'Аккаунт изменился. Войди заново, чтобы продолжить чат.'};
  if (error?.code === 'authentication_required' || Number(error?.status) === 401) return {kind:'auth', text:'Войди в аккаунт, чтобы пользоваться чатом.'};
  if (error?.code === 'rate_limited' || Number(error?.status) === 429) return {kind:'retry', text:'Лимит сообщений исчерпан. Попробуй позже.'};
  if (['tutor_timeout','request_timeout'].includes(error?.code)) return {kind:'retry', text:'Ответ не успел загрузиться. Попробуй ещё раз.'};
  // No model provider on this server: retrying cannot help, so no retry button.
  if (error?.code === 'tutor_unavailable') return {kind:'unavailable', text:TUTOR_UNAVAILABLE};
  if (error?.code === 'tutor_busy') return {kind:'retry', text:'Чат временно недоступен. Можно продолжить занятия из своего прогресса.'};
  if (error?.code === 'invalid_tutor_message' || Number(error?.status) === 413) return {kind:'input', text:'Сократи вопрос до 2000 символов и отправь ещё раз.'};
  return {kind:'retry', text:'Не удалось получить ответ. Проверь соединение и попробуй ещё раз.'};
}

function requestHistory(messages) {
  const history = messages.filter(message => message.status === 'sent').slice(-8)
    .map(({role,content}) => ({role,content:content.slice(0,4000)}));
  let size = history.reduce((total,message) => total + message.content.length,0);
  while (size > 12000 && history.length) size -= history.shift().content.length;
  // A detached assistant reply does not have the preceding student question.
  while (history[0]?.role === 'assistant') history.shift();
  return history;
}

/** Request lifecycle is independent of the DOM, so leaving a route cannot reveal a late reply. */
export function createTutorSession({api, lessons = [], user = null, conversation, subject = null, available = () => true, onChange = () => {}} = {}) {
  const ownerId = String(user?.id || 'guest');
  const store = conversation?.ownerId === ownerId ? conversation : createTutorConversation(ownerId);
  const lessonMap = new Map(lessons.map(lesson => [lesson.id,lesson]));
  let pending = null, disposed = false;
  const snapshot = () => ({...store, messages:store.messages.map(message=>({...message,lessonIds:[...(message.lessonIds || [])]})), pending:!!pending, signedIn:!!user?.id});
  const notify = () => { if (!disposed) onChange(snapshot()); };
  let selectedSubject=validStudySubject(subject)?subject:null;
  const updateDraft = text => { store.draft = String(text ?? '').slice(0,MAX_MESSAGE); };

  async function submit(value = store.draft, retry = false) {
    if (disposed || pending) return false;
    const content = String(value ?? '').trim();
    if (!content) return false;
    if (content.length > MAX_MESSAGE) {store.error = tutorError({code:'invalid_tutor_message'}); notify(); return false;}
    store.collapsed = false;
    if (!user?.id) {store.draft = content;store.error = tutorError({code:'authentication_required'});notify();return false;}
    // Without a configured tutor nothing is sent; the question stays in the field.
    if (!available()) {store.draft = content;store.error = tutorError({code:'tutor_unavailable'});notify();return false;}
    const oldMessage = retry ? store.messages.find(message=>message.id === store.retryId && message.role === 'user' && message.status === 'failed') : null;
    if (retry && !oldMessage) return false;
    const preceding = oldMessage ? store.messages.slice(0,store.messages.indexOf(oldMessage)) : store.messages;
    const history = requestHistory(preceding);
    const lastProposal = lessonMap.has(store.activeLessonId) ? store.activeLessonId : [...preceding].reverse().find(message=>message.role === 'assistant' && message.lessonIds?.length)?.lessonIds?.[0];
    const message = oldMessage || {id:++store.sequence,role:'user',content,status:'pending'};
    message.status = 'pending';
    if (!oldMessage) store.messages.push(message);
    store.messages = store.messages.slice(-MAX_REPLIES);
    if (!retry) store.draft = '';
    store.error = null;store.retryId = null;
    const request = {controller:new AbortController(),message};
    pending = request;notify();
    try {
      const result = await api('/api/tutor/message',{method:'POST',body:{message:content,history,...(selectedSubject?{subject:selectedSubject}:{}),...(lastProposal && lessonMap.has(lastProposal) ? {lessonId:lastProposal} : {})},headers:{'X-Account-Id':ownerId},signal:request.controller.signal});
      if (disposed || pending !== request || request.controller.signal.aborted) return false;
      if (typeof result?.message !== 'string' || !result.message.trim() || result.message.length > 16000) throw new Error('Invalid tutor response');
      const ids = Array.isArray(result.lessons) ? result.lessons.map(lesson=>lesson?.id).filter(id=>lessonMap.has(id)) : [];
      message.status = 'sent';
      if (ids.length) store.activeLessonId = ids[0];
      store.messages.push({id:++store.sequence,role:'assistant',content:result.message.trim(),status:'sent',lessonIds:[...new Set(ids)].slice(0,1)});
      store.messages = store.messages.slice(-MAX_REPLIES);
      return true;
    } catch (error) {
      if (disposed || pending !== request) return false;
      const failure = tutorError(error);
      if (failure.kind === 'unavailable') {
        // The server has no tutor: take the question back into the field.
        store.messages = store.messages.filter(item => item !== message);
        store.draft = content;store.error = failure;
        return false;
      }
      message.status = 'failed';store.retryId = message.id;store.error = failure;
      return false;
    } finally {
      if (!disposed && pending === request) {pending = null;notify();}
    }
  }

  return {
    snapshot, updateDraft, submit,
    setSubject(value){selectedSubject=validStudySubject(value)?value:null;},
    retry() {const message=store.messages.find(item=>item.id === store.retryId);return message ? submit(message.content,true) : Promise.resolve(false);},
    setCollapsed(value) {store.collapsed = !!value;notify();},
    clear() {if(disposed || pending)return;Object.assign(store,createTutorConversation(ownerId));notify();},
    newChat() {if(disposed || pending)return false;Object.assign(store,createTutorConversation(ownerId));notify();return true;},
    openChat(saved) {
      if(disposed || pending || !saved?.id)return false;
      const messages=saved.messages.map((message,index)=>({id:index+1,role:message.role,content:message.content,status:'sent',lessonIds:(message.lessonIds||[]).filter(id=>lessonMap.has(id))}));
      Object.assign(store,createTutorConversation(ownerId),{chatId:saved.id,title:saved.title,messages,sequence:messages.length,activeLessonId:lessonMap.has(saved.activeLessonId)?saved.activeLessonId:null});
      notify();return true;
    },
    cancel() {
      if(disposed || !pending)return false;
      const request=pending;pending=null;request.controller.abort();
      request.message.status='cancelled';store.retryId=null;store.error=null;notify();return true;
    },
    destroy() {
      if(disposed)return;
      disposed = true;
      if(pending) {
        pending.message.status='failed';store.retryId=pending.message.id;
        store.error={kind:'retry',text:'Ответ не был получен. Отправь вопрос ещё раз, чтобы продолжить.'};
        pending.controller.abort();pending=null;
      }
    },
  };
}

function lessonProposal(lesson, state) {
  const hasDraft = !!state?.drafts?.[lesson.id] && !state.drafts[lesson.id].resultSaved;
  return `<div class="tutor-lesson"><div><span>${subjectName(lesson.subject)} · ${lesson.grade} класс</span><strong>${esc(lessonText(lesson.title))}</strong></div><button type="button" data-tutor-action="lesson" data-tutor-lesson="${esc(lesson.id)}">${hasDraft ? 'Продолжить урок' : 'Начать урок'}${arrow}</button></div>`;
}

function tutorTextParagraphs(value) {
  return String(value ?? '').trim().split(/\n[ \t]*\n/u).filter(Boolean).flatMap(block => {
    if (block.includes('\n')) return block.split(/\n+/u).map(line=>line.trim()).filter(Boolean);
    const pieces=block.split(/(?<=[.!?])\s+(?=[А-ЯЁA-Z])/u).map(piece=>piece.trim()).filter(Boolean);
    const sentences=[];
    for(const piece of pieces) {
      if (/^(?:\d{1,2}|шаг\s+\d{1,2})\.$/iu.test(sentences.at(-1) || '')) sentences[sentences.length-1]+=` ${piece}`;
      else sentences.push(piece);
    }
    if(sentences.length<=3 && block.length<=280)return [block.trim()];
    const paragraphs=[];let current=[];
    for(const sentence of sentences) {
      if(current.length>=2 || (current.length && current.join(' ').length+sentence.length>280)) {
        paragraphs.push(current.join(' '));current=[];
      }
      current.push(sentence);
    }
    if(current.length)paragraphs.push(current.join(' '));
    return paragraphs;
  });
}

function tutorFormattedText(value) {
  const source = String(value ?? '');
  const fraction = /(?<![A-Za-zА-Яа-яЁё0-9])(\([^()\n]{1,80}\)|\d+(?:[.,]\d+)?|[A-Za-zА-Яа-яЁё])\s*\/\s*(\([^()\n]{1,100}\)|\d+(?:[.,]\d+)?|[A-Za-zА-Яа-яЁё])(?![A-Za-zА-Яа-яЁё0-9])/gu;
  const ungroup = part => part.startsWith('(') && part.endsWith(')') ? part.slice(1, -1) : part;
  let html = '', cursor = 0;
  for (const match of source.matchAll(fraction)) {
    const numerator = ungroup(match[1].trim()), denominator = ungroup(match[2].trim());
    html += esc(source.slice(cursor, match.index));
    html += `<span class="tutor-fraction" role="math" aria-label="${esc(`${numerator} делить на ${denominator}`)}"><span class="tutor-fraction__numerator">${esc(numerator)}</span><span class="tutor-fraction__denominator">${esc(denominator)}</span></span>`;
    cursor = match.index + match[0].length;
  }
  return html + esc(source.slice(cursor));
}

// Same delimiters as the server: $$…$$ on its own, $…$ inside a sentence.
const MATH = /\$\$([\s\S]+?)\$\$|\$(?!\s)([^$\n]+?)(?<!\s)\$(?!\d)/gu;
const mathSpan = (tex, display) => `<span class="tutor-math${display ? ' tutor-math--display' : ''}" data-tex="${esc(tex)}"${display ? ' data-display="true"' : ''}>${esc(tex)}</span>`;

/** Text with formulas: TeX goes into placeholders that KaTeX fills in after rendering. */
export function tutorRichText(value) {
  const source = String(value ?? '');
  let html = '', cursor = 0;
  for (const match of source.matchAll(MATH)) {
    html += tutorFormattedText(source.slice(cursor, match.index));
    html += mathSpan((match[1] ?? match[2]).trim(), match[1] !== undefined);
    cursor = match.index + match[0].length;
  }
  return html + tutorFormattedText(source.slice(cursor));
}

/** Paragraphs of a reply; a display formula stands alone, so it is never split. */
function replyParagraphs(value) {
  const parts = [], source = String(value ?? '');
  let cursor = 0;
  for (const match of source.matchAll(/\$\$[\s\S]+?\$\$/gu)) {
    parts.push(...tutorTextParagraphs(source.slice(cursor, match.index)), match[0]);
    cursor = match.index + match[0].length;
  }
  return [...parts, ...tutorTextParagraphs(source.slice(cursor))];
}

function tutorMessageText(message) {
  if(message.role!=='assistant')return esc(message.content);
  return replyParagraphs(message.content).map(paragraph=>/^\$\$[\s\S]+\$\$$/u.test(paragraph) ? `<div class="tutor-math-block">${tutorRichText(paragraph)}</div>` : `<p>${tutorRichText(paragraph)}</p>`).join('');
}

let katexModule = null;
const KATEX_OPTIONS = { throwOnError: false, trust: false, strict: 'ignore', maxExpand: 500, maxSize: 20, output: 'htmlAndMathml' };
/** Draws every formula placeholder with KaTeX, loaded on first use. A formula KaTeX cannot read stays as its source text. */
export async function typesetTutorMath(root) {
  const pending = [...(root?.querySelectorAll?.('.tutor-math:not([data-rendered])') || [])];
  if (!pending.length) return 0;
  katexModule ||= import('katex').then(module => module.default || module);
  let katex;
  try { katex = await katexModule; } catch { katexModule = null; return 0; }
  let count = 0;
  for (const node of pending) {
    if (!node.isConnected && node.isConnected !== undefined) continue;
    try {
      node.innerHTML = katex.renderToString(node.dataset.tex || '', { ...KATEX_OPTIONS, displayMode: node.dataset.display === 'true' });
      node.dataset.rendered = 'true';
      // KaTeX adds MathML next to the drawing, so screen readers get the formula.
      count++;
    } catch { node.dataset.rendered = 'error'; }
  }
  return count;
}

export function tutorProgressView(state = {}, stats = {}, lessons = []) {
  const grade = state.learner?.profile?.grade ?? state.grade ?? 7;
  const mastered = lessons.filter(lesson=>lessonReady(state.progress?.[lesson.id],lesson));
  const completed = lessons.filter(lesson=>state.progress?.[lesson.id]?.completedAt)
    .sort((a,b)=>state.progress[b.id].completedAt - state.progress[a.id].completedAt);
  const pending = pendingSubjectLesson(state,lessons);
  const week = Array.isArray(stats.week) ? stats.week : [];
  return `<section class="tutor-progress" data-tutor-transition aria-labelledby="tutor-progress-title"><div class="tutor-progress__heading"><div><p>${grade} класс</p><h2 id="tutor-progress-title">Мои занятия</h2></div><a href="#progress">Весь прогресс${arrow}</a></div>
    <div class="tutor-progress__stats"><div><strong data-count-up="${mastered.length}">${mastered.length}</strong><span>тем закреплено</span></div><div><strong data-count-up="${Math.max(0,state.xp || 0)}">${Math.max(0,state.xp || 0)}</strong><span>очков опыта</span></div><div><strong>${Math.max(0,stats.streak || 0)}</strong><span>дней подряд</span></div><div><strong>${stats.due?.length || 0}</strong><span>тем к повторению</span></div></div>
    ${week.length ? `<div class="tutor-week" aria-label="Занятия на этой неделе">${week.map(day=>`<div class="${day.active ? 'is-complete' : ''} ${day.today ? 'is-today' : ''}" aria-label="${esc(day.label)}${day.active ? ': занимался' : ''}${day.today ? ', сегодня' : ''}"><span>${esc(day.label)}</span><i aria-hidden="true">${day.active ? '✓' : ''}</i></div>`).join('')}</div>` : ''}
    ${pending ? `<section class="tutor-progress__continue"><h3>Продолжить занятие</h3>${lessonProposal(pending,state)}</section>` : ''}
    <div class="tutor-subject-progress">${['algebra','geometry'].map(subject=>{
      const pool=lessons.filter(lesson=>lesson.grade === grade && lesson.subject === subject);
      const count=pool.filter(lesson=>lessonReady(state.progress?.[lesson.id],lesson)).length;
      return `<section><div><h3>${subjectName(subject)}</h3><span>${count} / ${pool.length}</span></div><progress value="${count}" max="${pool.length || 1}" aria-label="${subjectName(subject)}, закреплено ${count} из ${pool.length} тем ${grade} класса"></progress></section>`;
    }).join('')}</div>
    <section class="tutor-recent"><div class="tutor-progress__heading"><h3>Последние занятия</h3>${completed.length ? '<a href="#review">Повторить темы</a>' : ''}</div>${completed.length ? `<ul>${completed.slice(0,6).map(lesson=>`<li><span><strong>${esc(lessonText(lesson.title))}</strong><small>${subjectName(lesson.subject)} · ${lesson.grade} класс</small></span><span class="tutor-recent__done">Пройдено</span></li>`).join('')}</ul>` : '<p>Здесь появятся пройденные темы.</p>'}</section>
  </section>`;
}

const chatDate = time => {
  if(!Number.isFinite(time) || time <= 0)return '';
  const date=new Date(time), now=new Date();
  const sameDay=date.toDateString()===now.toDateString();
  return sameDay ? date.toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'}) : date.toLocaleDateString('ru-RU',{day:'numeric',month:'short'});
};

function historyView(chat, chats, open) {
  const list = chats.length
    ? `<ul class="tutor-history__list">${chats.map(item=>`<li class="${item.id===chat.chatId?'is-active':''}"><button type="button" class="tutor-history__open" data-tutor-chat="${esc(item.id)}"${item.id===chat.chatId?' aria-current="true"':''}${chat.pending?' disabled':''}><span>${esc(item.title)}</span><small>${esc(chatDate(item.updatedAt))}</small></button><button type="button" class="tutor-history__delete" data-tutor-delete="${esc(item.id)}" aria-label="Удалить чат «${esc(item.title)}»" title="Удалить"${chat.pending?' disabled':''}>${closeIcon}</button></li>`).join('')}</ul>`
    : `<p class="tutor-history__empty">${chat.signedIn ? 'Здесь появятся прошлые чаты.' : 'Войди, чтобы чаты сохранялись.'}</p>`;
  return `<aside class="tutor-history${open?' is-open':''}" id="tutor-history" aria-label="История чатов"${open?'':' hidden'}>
    <div class="tutor-history__top"><button type="button" class="tutor-history__new" data-tutor-action="new-chat"${chat.pending?' disabled':''}>${plusIcon}<span>Новый чат</span></button><button type="button" class="tutor-history__close" data-tutor-action="history-close" aria-label="Закрыть историю">${closeIcon}</button></div>
    <p class="tutor-history__label">Недавние</p>${list}
    <a class="tutor-history__practice" href="#adaptive">Адаптивная практика</a>
  </aside>`;
}

export function tutorChatView(chat, {state = {},stats = {},lessons = [],chats = [],historyOpen = false,tutorAvailable = true} = {}) {
  const lessonMap = new Map(lessons.map(lesson=>[lesson.id,lesson]));
  const chosen=studySubject(state,lessons);
  const subjectChoices=`<div class="tutor-subject-choice" role="group" aria-label="Предмет">${['algebra','geometry'].map(subject=>`<button type="button" class="${chosen===subject?'is-selected':''}" data-action="choose-subject" data-subject="${subject}" aria-pressed="${chosen===subject}">${subjectName(subject)}</button>`).join('')}</div>`;
  const title = chat.messages.length ? (chat.title || chatTitle(chat.messages)) : 'Новый чат';
  return `<section class="tutor-space tutor-app${historyOpen?' is-history-open':''}">
    ${historyView(chat, chats, historyOpen)}
    <button type="button" class="tutor-history__scrim" data-tutor-action="history-close" aria-label="Закрыть историю" tabindex="-1"></button>
    <div class="tutor-main">
      <header class="tutor-main__head"><h1 class="sr-only">Уроки</h1>
        <button type="button" class="tutor-main__history" data-tutor-action="history" aria-controls="tutor-history" aria-expanded="${historyOpen}" aria-label="История чатов">${historyIcon}</button>
        <h2 class="tutor-main__title">${esc(title)}</h2>
        ${subjectChoices}
        <button type="button" class="tutor-main__new" data-tutor-action="new-chat" aria-label="Новый чат" title="Новый чат"${chat.pending?' disabled':''}>${plusIcon}</button>
      </header>
      <section class="tutor-chat${chat.messages.length ? ' has-messages' : ''}" aria-label="Учебный чат Ahabito">
        <div class="tutor-chat__body" id="tutor-conversation" role="log" aria-label="Переписка" aria-live="polite" aria-relevant="additions text"><div class="tutor-chat__column">
          ${!chat.messages.length ? `<div class="tutor-welcome"><h2>Какую тему разберём?</h2><p>${chosen ? `${subjectName(chosen)} · ` : ''}Напиши тему или вставь условие задачи.</p></div>` : chat.messages.map(message=>`<article class="tutor-message tutor-message--${message.role}" data-message-id="${esc(message.id)}"><span class="${message.role === 'user' ? 'sr-only' : 'tutor-message__author'}">${message.role === 'user' ? 'Ты:' : 'Ahabito'}</span><div class="tutor-message__text">${tutorMessageText(message)}</div>${message.status === 'failed' ? '<span class="tutor-message__status">Ответ не получен</span>' : message.status === 'cancelled' ? '<span class="tutor-message__status">Ответ остановлен</span>' : ''}${message.role === 'assistant' ? (message.lessonIds || []).filter(id=>lessonMap.has(id)).slice(0,1).map(id=>lessonProposal(lessonMap.get(id),state)).join('') : ''}</article>`).join('')}
          ${chat.pending ? '<div class="tutor-pending" role="status"><span class="tutor-pending__dots" aria-hidden="true"><i></i><i></i><i></i></span><span>Готовлю ответ</span></div>' : ''}
        </div></div>
        <div class="tutor-chat__dock">
          ${!tutorAvailable && !chat.error ? `<div class="tutor-error tutor-error--notice" role="status"><p>${esc(TUTOR_UNAVAILABLE)}</p><a href="#topics">К темам</a></div>` : ''}
          ${chat.error ? `<div class="tutor-error${chat.error.kind === 'unavailable' ? ' tutor-error--notice' : ''}" role="alert"><p>${esc(chat.error.text)}</p>${chat.error.kind === 'auth' ? '<button type="button" data-tutor-action="login">Войти</button>' : chat.retryId && chat.error.kind === 'retry' ? '<button type="button" data-tutor-action="retry">Повторить</button>' : chat.error.kind === 'unavailable' ? '<a href="#topics">К темам</a>' : ''}</div>` : ''}
          <form class="tutor-composer${chat.draft.trim() || chat.pending ? ' is-armed' : ''}" data-tutor-form><div class="tutor-prompt-menu" id="tutor-prompt-suggestions" role="listbox" aria-label="Подсказки" hidden></div><label class="sr-only" for="tutor-message-input">Тема или вопрос</label><textarea id="tutor-message-input" name="message" rows="1" maxlength="2000" placeholder="Напиши тему или вопрос…" enterkeyhint="send" autocomplete="off" aria-autocomplete="list" aria-controls="tutor-prompt-suggestions" aria-expanded="false">${esc(chat.draft)}</textarea><div class="tutor-composer__toolbar"><button type="button" class="tutor-composer__topic" data-tutor-action="topics" aria-label="Выбрать тему урока" title="Выбрать тему урока">${plusIcon}<span>Тема</span></button><span class="tutor-composer__hint">@ — тема · / — команда</span></div><button type="${chat.pending ? 'button' : 'submit'}" class="tutor-composer__send${chat.pending ? ' is-busy' : chat.draft.trim() ? ' is-armed' : ''}"${chat.pending ? ' data-tutor-action="cancel" aria-label="Остановить ожидание ответа" title="Остановить ожидание ответа"' : ` aria-label="Отправить сообщение"${chat.draft.trim() ? '' : ' disabled'}`}><span class="tutor-send__arrow">${arrow}</span><span class="tutor-send__stop">${stopIcon}</span></button></form>
          <p class="tutor-chat__note">Ответ может содержать ошибку. Не отправляй личные данные. <a href="/privacy.html">О данных</a></p>
        </div>
      </section>
    </div>
  </section>`;
}

export function mountTutorChat(root, {api,state = {},stats = {},lessons = [],user = null,tutorAvailable = true,initialQuery = '',conversation,onStartLesson = () => {},onNavigate = () => {}} = {}) {
  if (!root?.addEventListener || typeof api !== 'function') throw new TypeError('mountTutorChat requires a root and API function.');
  let disposed=false, context={state,stats,lessons,user,tutorAvailable}, session;
  let renderedUserId=null, hasRendered=false, transcriptPosition=0, followTranscript=true;
  let promptSuggestionState=null, activePromptSuggestion=0, dismissedPromptKey=null;
  let historyOpen=false, chats=[];
  const ownerKey = () => String(context.user?.id || 'guest');
  const reloadChats = () => { chats = context.user?.id ? loadChats(ownerKey(), win) : []; };
  const doc=root.ownerDocument, win=doc?.defaultView, viewport=win?.visualViewport;
  const motion=createTutorMotion(root);
  const lessonIds = new Set(lessons.map(lesson=>lesson.id));
  const input = () => root.querySelector?.('#tutor-message-input');
  const resizeInput = () => {const field=input();if(field?.style){field.style.height='auto';field.style.height=`${Math.min(150,Math.max(24,field.scrollHeight || 24))}px`;}};
  function syncComposerState() {
    const field=input(), composer=field?.closest?.('.tutor-composer'), send=composer?.querySelector?.('.tutor-composer__send');
    if(!field || !composer || !send)return;
    const pending=!!session?.snapshot?.().pending, armed=pending || !!field.value.trim();
    composer.classList.toggle('is-armed',armed);
    send.classList.toggle('is-armed',armed && !pending);send.classList.toggle('is-busy',pending);
    if(!pending)send.disabled=!armed;
  }
  function hidePromptMenu() {
    const menu=root.querySelector?.('#tutor-prompt-suggestions');
    const field=input();
    if(menu)menu.hidden=true;
    field?.setAttribute?.('aria-expanded','false');
    field?.removeAttribute?.('aria-activedescendant');
    promptSuggestionState=null;activePromptSuggestion=0;
  }
  function syncPromptMenu() {
    const field=input(), menu=root.querySelector?.('#tutor-prompt-suggestions');
    if(!field || !menu || doc?.activeElement !== field) {hidePromptMenu();return;}
    const token=promptToken(field);
    if(!token) {dismissedPromptKey=null;hidePromptMenu();return;}
    if(dismissedPromptKey && dismissedPromptKey !== token.key)dismissedPromptKey=null;
    if(dismissedPromptKey === token.key) {hidePromptMenu();return;}
    const grade=Number(context.state?.learner?.profile?.grade ?? context.state?.grade ?? 7);
    const options=promptOptions(token,context.lessons,grade);
    if(!options.length) {hidePromptMenu();return;}
    if(promptSuggestionState?.key !== token.key)activePromptSuggestion=0;
    promptSuggestionState={...token,options};
    menu.innerHTML=options.map((option,index)=>`<button type="button" class="tutor-prompt-option${index===activePromptSuggestion?' is-active':''}" id="tutor-prompt-option-${index}" role="option" aria-selected="${index===activePromptSuggestion}" data-tutor-suggestion="${index}"><span><strong>${esc(option.title)}</strong><small>${esc(option.detail)}</small></span>${option.lessonId ? '' : '<kbd>↵</kbd>'}</button>`).join('');
    menu.hidden=false;
    field.setAttribute('aria-expanded','true');
    field.setAttribute('aria-activedescendant',`tutor-prompt-option-${activePromptSuggestion}`);
  }
  function choosePromptSuggestion(index) {
    const field=input(), state=promptSuggestionState, option=state?.options?.[index];
    if(!field || !state || !option)return false;
    const before=field.value.slice(0,state.start), after=field.value.slice(state.end);
    const value=`${before}${option.insert}${after}`.slice(0,MAX_MESSAGE);
    const caret=Math.min(value.length,before.length+option.insert.length);
    field.value=value;session.updateDraft(value);dismissedPromptKey=null;hidePromptMenu();resizeInput();syncComposerState();
    field.focus({preventScroll:true});field.setSelectionRange?.(caret,caret);
    return true;
  }
  function openTopicPicker() {
    const field=input();if(!field)return;
    const caret=Number.isInteger(field.selectionStart)?field.selectionStart:field.value.length;
    const before=field.value.slice(0,caret), after=field.value.slice(caret);
    const spacer=before && !/\s$/u.test(before) ? ' ' : '';
    const value=`${before}${spacer}@${after}`.slice(0,MAX_MESSAGE);
    const position=before.length+spacer.length+1;
    field.value=value;session.updateDraft(value);dismissedPromptKey=null;
    field.focus({preventScroll:true});field.setSelectionRange?.(position,position);syncComposerState();syncPromptMenu();
  }
  function render() {
    if(disposed)return;
    const previousInput=input();
    const focused=!!previousInput && doc?.activeElement === previousInput;
    const selection=focused ? {value:previousInput.value,start:previousInput.selectionStart,end:previousInput.selectionEnd,direction:previousInput.selectionDirection,scrollTop:previousInput.scrollTop} : null;
    const previousLog=root.querySelector?.('.tutor-chat__body');
    if(previousLog) {
      transcriptPosition=previousLog.scrollTop || 0;
      followTranscript=previousLog.scrollHeight - previousLog.clientHeight - transcriptPosition <= 80;
    }
    const chat=session.snapshot();
    const newestUser=[...chat.messages].reverse().find(message=>message.role === 'user')?.id ?? null;
    const submitted=newestUser !== null && newestUser !== renderedUserId;
    // A finished exchange is saved, so it reappears in the history after reload.
    // Opening an old chat does not move it to the top; only new replies do.
    const sentCount=chat.messages.filter(message=>message.status==='sent').length;
    const known=chats.find(item=>item.id===chat.chatId);
    if(!chat.pending && context.user?.id && chat.messages.some(message=>message.role==="assistant" && message.status==="sent") && (!known || known.messages.length!==Math.min(sentCount,40))) {
      if(saveChat(ownerKey(),chat,win))reloadChats();
    }
    root.innerHTML=tutorChatView(chat,{...context,chats,historyOpen});
    void typesetTutorMath(root);
    motion.afterRender({collapsed:chat.collapsed,messageIds:chat.messages.map(message=>message.id),pending:chat.pending});
    resizeInput();
    syncComposerState();
    const log=root.querySelector?.('.tutor-chat__body');
    if(log) {
      // A new answer must not pull a learner away from the earlier explanation
      // they are reading. Sending their own question deliberately follows it.
      log.scrollTop=(!hasRendered || submitted || followTranscript) ? log.scrollHeight : transcriptPosition;
    }
    if(focused) {
      const field=input();
      field?.focus?.({preventScroll:true});
      if(field && selection.value === field.value && Number.isInteger(selection.start) && Number.isInteger(selection.end)) {
        field.setSelectionRange?.(selection.start,selection.end,selection.direction);
        field.scrollTop=selection.scrollTop || 0;
      }
    }
    syncPromptMenu();
    renderedUserId=newestUser;hasRendered=true;
  }
  const start = store => createTutorSession({api,lessons,user:context.user,subject:studySubject(context.state,context.lessons),conversation:store,available:()=>context.tutorAvailable !== false,onChange:render});
  reloadChats();
  session=start(conversation);
  function syncViewport() {
    const keyboard=!!viewport && win.innerWidth < 960 && viewport.height < win.innerHeight - 120;
    doc?.body?.classList?.toggle('tutor-keyboard-open',keyboard);
    if(viewport) {
      const height=`${Math.round(viewport.height)}px`;
      root.style?.setProperty('--tutor-viewport-height',height);
      doc?.body?.style?.setProperty('--tutor-viewport-height',height);
    }
  }
  function submit(event) {if(!event.target?.hasAttribute?.('data-tutor-form'))return;event.preventDefault();session.updateDraft(input()?.value ?? session.snapshot().draft);void session.submit();}
  function change(event) {if(event.target?.id !== 'tutor-message-input')return;session.updateDraft(event.target.value);resizeInput();syncComposerState();syncPromptMenu();}
  function keydown(event) {
    if(event.key==='Escape' && historyOpen) {event.preventDefault();setHistoryOpen(false);return;}
    if(event.target?.id !== 'tutor-message-input')return;
    if(promptSuggestionState?.options?.length && ['ArrowDown','ArrowUp'].includes(event.key)) {
      event.preventDefault();const count=promptSuggestionState.options.length;
      activePromptSuggestion=(activePromptSuggestion+(event.key==='ArrowDown'?1:-1)+count)%count;syncPromptMenu();return;
    }
    if(promptSuggestionState?.options?.length && (event.key==='Enter' || event.key==='Tab')) {
      event.preventDefault();choosePromptSuggestion(activePromptSuggestion);return;
    }
    if(event.key==='Escape' && promptSuggestionState) {event.preventDefault();dismissedPromptKey=promptSuggestionState.key;hidePromptMenu();return;}
    if(event.key === 'Enter' && !event.shiftKey && !event.isComposing){event.preventDefault();session.updateDraft(event.target.value);void session.submit();}
  }
  function pointerdown(event) {if(event.target?.closest?.('[data-tutor-suggestion]'))event.preventDefault();}
  function focusout(event) {if(event.target?.id==='tutor-message-input' && !event.relatedTarget?.closest?.('.tutor-prompt-menu'))hidePromptMenu();}
  function setHistoryOpen(open) {
    historyOpen=open;render();
    root.querySelector?.(`[data-tutor-action="${open?'history-close':'history'}"]`)?.focus?.({preventScroll:true});
  }
  function click(event) {
    const suggestion=event.target?.closest?.('[data-tutor-suggestion]');
    if(suggestion && root.contains(suggestion)){choosePromptSuggestion(Number(suggestion.dataset.tutorSuggestion));return;}
    const openButton=event.target?.closest?.('[data-tutor-chat]');
    if(openButton && root.contains(openButton)){const saved=chats.find(item=>item.id===openButton.dataset.tutorChat);historyOpen=false;if(saved && saved.id!==session.snapshot().chatId)session.openChat(saved);else render();input()?.focus?.({preventScroll:true});return;}
    const removeButton=event.target?.closest?.('[data-tutor-delete]');
    if(removeButton && root.contains(removeButton)){const id=removeButton.dataset.tutorDelete;chats=deleteChat(ownerKey(),id,win);if(id===session.snapshot().chatId)session.newChat();else render();return;}
    const button=event.target?.closest?.('[data-tutor-action]');
    if(!button || !root.contains(button))return;
    const action=button.dataset.tutorAction;
    if(action==='collapse' || action==='expand'){session.setCollapsed(action==='collapse');root.querySelector?.('[data-tutor-action="'+(action==='collapse'?'expand':'collapse')+'"]')?.focus?.({preventScroll:true});}
    else if(action==='clear' || action==='new-chat'){historyOpen=false;session.newChat();input()?.focus?.({preventScroll:true});}
    else if(action==='history'){setHistoryOpen(!historyOpen);}
    else if(action==='history-close'){setHistoryOpen(false);}
    else if(action==='topics')openTopicPicker();
    else if(action==='cancel')session.cancel();
    else if(action==='retry')void session.retry();
    else if(action==='login')onNavigate('auth');
    else if(action==='lesson' && lessonIds.has(button.dataset.tutorLesson))onStartLesson(button.dataset.tutorLesson);
  }
  root.addEventListener('submit',submit);root.addEventListener('input',change);root.addEventListener('keydown',keydown);root.addEventListener('pointerdown',pointerdown);root.addEventListener('focusout',focusout);root.addEventListener('click',click);
  viewport?.addEventListener?.('resize',syncViewport);win?.addEventListener?.('resize',syncViewport);syncViewport();
  render();
  if(initialQuery.trim()){session.setCollapsed(false);void session.submit(initialQuery.trim());}
  return {
    refresh(next = {}) {
      if(disposed)return;
      const owner=String(context.user?.id || 'guest');
      context={...context,...next};
      session.setSubject(studySubject(context.state,context.lessons));
      if(String(context.user?.id || 'guest') !== owner){session.destroy();reloadChats();historyOpen=false;session=start(next.conversation);hasRendered=false;renderedUserId=null;transcriptPosition=0;followTranscript=true;}
      render();
    },
    destroy() {
      if(disposed)return;disposed=true;session.destroy();motion.destroy();
      root.removeEventListener('submit',submit);root.removeEventListener('input',change);root.removeEventListener('keydown',keydown);root.removeEventListener('pointerdown',pointerdown);root.removeEventListener('focusout',focusout);root.removeEventListener('click',click);
      viewport?.removeEventListener?.('resize',syncViewport);win?.removeEventListener?.('resize',syncViewport);
      doc?.body?.classList?.remove('tutor-keyboard-open');root.style?.removeProperty('--tutor-viewport-height');
      doc?.body?.style?.removeProperty('--tutor-viewport-height');
    },
  };
}
