import { openStudentCard } from './student-card.js';
import { openReportDialog } from './report-dialog.js';

const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const initials=value=>Array.from(String(value||'?').trim()).slice(0,2).join('').toUpperCase();
const clock=value=>{const date=new Date(value);return Number.isFinite(date.getTime())?new Intl.DateTimeFormat('ru-RU',{hour:'2-digit',minute:'2-digit'}).format(date):'';};
const dateLabel=value=>{const date=new Date(value);return Number.isFinite(date.getTime())?new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'short'}).format(date):'';};
const fileSize=value=>{const bytes=Number(value)||0;return bytes<1024?`${bytes} Б`:bytes<1024*1024?`${(bytes/1024).toFixed(0)} КБ`:`${(bytes/1024/1024).toFixed(1)} МБ`;};
const fallback='<p class="social-loading" role="status">Загружаем переписки…</p>';

const menuIcon='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg>';
const bellIcon='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></svg>';
const settingsIcon='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="m19.4 15 .1.1 1.2.9-1.2 2.1-1.5-.5a7.8 7.8 0 0 1-1.5.9l-.3 1.5h-2.4l-.3-1.5a7.8 7.8 0 0 1-1.5-.9l-1.5.5-1.2-2.1 1.2-.9a7.6 7.6 0 0 1 0-1.8l-1.2-.9 1.2-2.1 1.5.5a7.8 7.8 0 0 1 1.5-.9l.3-1.5h2.4l.3 1.5a7.8 7.8 0 0 1 1.5.9l1.5-.5 1.2 2.1-1.2.9a7.6 7.6 0 0 1 0 1.7Z" transform="translate(-1 -1) scale(1.08)"/></svg>';
const closeIcon='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>';

function contactList(state,selectedId,listOpen){
  const {contacts=[],blocked=[],archivedView=false,contactSearch=''}=state;
  return `<aside class="student-chat__sidebar ${listOpen?'is-open':''}" id="chat-contact-list" aria-label="Список учеников" aria-hidden="${!listOpen}">
    <header class="student-chat__sidebar-head"><h2>Ученики</h2><div><button type="button" class="chat-icon-button" data-chat-action="refresh" aria-label="Обновить список">↻</button><button type="button" class="chat-icon-button chat-sidebar-close" data-chat-action="toggle-list" aria-label="Закрыть список">${closeIcon}</button></div></header>
    <label class="chat-contact-search"><span class="sr-only">Найти ученика или переписку</span><input id="chat-contact-search" type="search" maxlength="60" placeholder="Найти ученика…" value="${esc(contactSearch)}"></label>
    <div class="chat-list-filters"><button type="button" data-chat-action="show-active" aria-pressed="${!archivedView}">Все</button><button type="button" data-chat-action="show-archived" aria-pressed="${archivedView}">Архив</button></div>
    <div class="student-chat__contacts" role="list" aria-label="Переписки">${contacts.length?contacts.map(contact=>`<button type="button" class="student-chat__contact ${contact.id===selectedId?'is-selected':''}" data-chat-action="open" data-chat-peer="${esc(contact.id)}" role="listitem" aria-current="${contact.id===selectedId?'true':'false'}"><span class="chat-avatar ${contact.online?'is-online':''}" aria-hidden="true">${esc(initials(contact.username))}</span><span class="student-chat__contact-copy"><strong>${esc(contact.username)}${contact.pinned?' · закреплено':''}</strong><small>${contact.lastMessage?`${contact.lastMessageMine?'Ты: ':''}${esc(contact.lastMessage)}`:contact.canMessage?'Можно написать':'Переписка сохранена'}</small></span><span class="student-chat__contact-meta">${contact.unread?`<b class="chat-unread">${contact.unread>99?'99+':contact.unread}</b>`:''}${contact.lastMessageAt?dateLabel(contact.lastMessageAt):''}</span></button>`).join(''):`<div class="chat-empty"><h3>${contactSearch?'Ничего не найдено':archivedView?'Архив пуст':'Пока нет переписок'}</h3><p>${contactSearch?'Попробуй изменить запрос.':archivedView?'Архивированные переписки появятся здесь.':'Ученики, которые разрешили находить себя, появятся здесь.'}</p></div>`}</div>
    ${blocked.length?`<details class="student-chat__blocked"><summary>Заблокированные · ${blocked.length}</summary><ul>${blocked.map(person=>`<li><span>${esc(person.username)}</span><button type="button" data-chat-action="unblock" data-chat-peer="${esc(person.id)}">Разблокировать</button></li>`).join('')}</ul></details>`:''}
  </aside>`;
}

function messageBubble(message){
  const own=!!message.mine;
  const reply=message.replyToId?`<div class="chat-reply-quote"><span>Ответ на сообщение</span><p>${esc(message.replyToText||'Сообщение удалено')}</p></div>`:'';
  const attachment=message.attachment?(()=>{
    const item=message.attachment,url=esc(item.url),name=esc(item.name),isImage=['image/jpeg','image/png','image/gif','image/webp'].includes(item.mediaType);
    return isImage?`<a class="chat-image-attachment" href="${url}" target="_blank" rel="noopener noreferrer" aria-label="Открыть изображение: ${name}"><img src="${url}" alt="${name}" loading="lazy" decoding="async"></a><a class="chat-file-caption" href="${url}" target="_blank" rel="noopener noreferrer">${name} · ${fileSize(item.sizeBytes)}</a>`:`<a class="chat-file-attachment" href="${url}" aria-label="Скачать файл ${name}"><span class="chat-file-attachment__type">PDF</span><span><strong>${name}</strong><small>${fileSize(item.sizeBytes)} · Скачать</small></span><span aria-hidden="true">↓</span></a>`;
  })():'';
  const reactions=message.reactions?.length?`<div class="chat-reaction-list">${message.reactions.map(item=>`<button type="button" class="chat-reaction ${item.mine?'is-mine':''}" data-chat-action="reaction" data-message-id="${Number(message.id)}" data-emoji="${esc(item.emoji)}" aria-pressed="${item.mine}">${esc(item.emoji)} ${Number(item.count)}</button>`).join('')}</div>`:'';
  return `<article class="student-chat__message ${own?'is-mine':'is-theirs'}" data-message-id="${Number(message.id)}">${reply}${message.text?`<div class="student-chat__bubble">${esc(message.text)}</div>`:''}${attachment}<div class="student-chat__message-meta"><time datetime="${new Date(message.createdAt).toISOString()}">${clock(message.createdAt)}${message.editedAt&&!message.deleted?' · изменено':''}</time>${own?`<span class="chat-delivery" data-chat-status="${Number(message.id)}" aria-label="${message.status==='read'?'Прочитано':message.status==='delivered'?'Доставлено':'Отправлено'}">${message.status==='read'?'✓✓':message.status==='delivered'?'✓✓':'✓'}</span>`:''}</div>${reactions}<div class="student-chat__message-actions"><button type="button" data-chat-action="reply" data-message-id="${Number(message.id)}">Ответить</button>${!own&&!message.deleted?`<button type="button" data-chat-action="report-message" data-message-id="${Number(message.id)}">Пожаловаться</button>`:''}${own&&!message.deleted?`<button type="button" data-chat-action="edit" data-message-id="${Number(message.id)}">Изменить</button><button type="button" data-chat-action="delete" data-message-id="${Number(message.id)}">Удалить</button>`:''}<details class="chat-reaction-picker"><summary aria-label="Добавить реакцию">☺</summary><div>${['👍','❤️','😂','😮','😢','🎉'].map(emoji=>`<button type="button" data-chat-action="reaction" data-message-id="${Number(message.id)}" data-emoji="${emoji}" aria-label="Реакция ${emoji}">${emoji}</button>`).join('')}</div></details></div></article>`;
}

function threadView(state,selectedId){
  if(!selectedId)return `<section class="student-chat__thread student-chat__thread--empty"><div class="chat-empty-copy"><h2>С кем начнём общение?</h2><p>Выбери ученика, чтобы открыть переписку.</p><button type="button" class="chat-select-contact" data-chat-action="toggle-list">Выбрать ученика</button></div></section>`;
  const peer=state.peer;
  if(!peer)return `<section class="student-chat__thread">${state.threadError?`<p class="chat-message-state is-error" role="alert">${esc(state.threadError)}</p>`:fallback}</section>`;
  const canSend=peer.canMessage&&!state.blockedByPeer;
  return `<section class="student-chat__thread" aria-label="Переписка с ${esc(peer.username)}">
    ${state.searchOpen?`<form class="chat-search-form" data-chat-search><label class="sr-only" for="chat-thread-search">Поиск в переписке</label><input id="chat-thread-search" name="q" type="search" minlength="2" maxlength="80" placeholder="Найти сообщение…" value="${esc(state.searchQuery||'')}"><button type="submit">Найти</button></form>${state.searchError?`<p class="chat-message-state is-error">${esc(state.searchError)}</p>`:''}${state.searchResults?`<div class="chat-search-results" role="list">${state.searchResults.length?state.searchResults.map(item=>`<button type="button" data-chat-action="jump" data-message-id="${Number(item.id)}"><span>${esc(item.mine?'Ты':'Сообщение')} · ${clock(item.createdAt)}</span><strong>${esc(item.text)}</strong></button>`).join(''):'<p>Совпадений нет.</p>'}</div>`:''}`:''}
    <div class="student-chat__log" role="log" aria-label="Сообщения" aria-live="polite" aria-relevant="additions text">${state.hasMore?'<button type="button" class="chat-older" data-chat-action="older">Загрузить более ранние сообщения</button>':''}${state.messages.length?state.messages.map(messageBubble).join(''):'<div class="chat-thread-empty"><p>Переписки пока нет.</p><span>Напиши первое сообщение.</span></div>'}${state.loadingMore?'<p class="social-loading" role="status">Загружаем сообщения…</p>':''}</div>
    ${state.threadError?`<p class="chat-message-state is-error" role="alert">${esc(state.threadError)}</p>`:''}
    ${state.sendWarning?`<div class="chat-send-warning" role="alert"><p>${esc(state.sendWarning)}</p><div><button type="button" data-chat-action="cancel-warning">Не отправлять</button><button type="button" class="is-danger" data-chat-action="confirm-send">Всё равно отправить</button></div></div>`:''}
    ${canSend?`<form class="student-chat__composer ${state.selectedFile?'has-attachment':''} ${state.editingId?'is-editing':''} ${state.sending?'is-sending':''}" data-chat-form>${state.editingId?`<div class="chat-composer-context"><span>Изменение сообщения</span><button type="button" data-chat-action="cancel-edit" aria-label="Отменить редактирование">×</button></div>`:''}${state.replyingTo?`<div class="chat-composer-context"><span>Ответ: ${esc(state.replyingTo.text.slice(0,120))}</span><button type="button" data-chat-action="cancel-reply" aria-label="Отменить ответ">×</button></div>`:''}${state.selectedFile?`<div class="chat-selected-file"><span>${esc(state.selectedFile.name)} · ${fileSize(state.selectedFile.size)}</span><button type="button" data-chat-action="remove-file" aria-label="Убрать файл">×</button></div>`:''}<label class="sr-only" for="student-chat-message">Сообщение</label><textarea id="student-chat-message" name="text" maxlength="2000" rows="1" placeholder="Напиши сообщение…">${esc(state.draft)}</textarea>${!state.editingId?`<input class="chat-file-input" id="student-chat-file" type="file" accept="image/jpeg,image/png,image/gif,image/webp,application/pdf,.jpg,.jpeg,.png,.gif,.webp,.pdf" aria-label="Прикрепить изображение или PDF"><label class="chat-attach-button" for="student-chat-file" title="Прикрепить изображение или PDF" aria-label="Прикрепить изображение или PDF">＋</label>`:''}<button type="submit" aria-label="${state.editingId?'Сохранить изменения':'Отправить сообщение'}" ${state.sending||(!state.draft.trim()&&!state.selectedFile)?'disabled':''}>${state.sending?'<span class="chat-send-status" aria-hidden="true">…</span>':state.editingId?'Сохранить':'<span aria-hidden="true">↑</span>'}</button></form>`:`<div class="chat-disabled-note" role="status">${state.blockedByPeer?'Эта переписка недоступна.':'Ученик отключил новые сообщения.'}</div>`}
    <p class="chat-safety-note">Пиши уважительно. Не делись личными данными.</p>
  </section>`;
}

const PRIVACY_OPTIONS=[
  ['classmates','Одноклассники и учителя','Рекомендуем: только люди из твоих классов'],
  ['everyone','Все ученики','Тебя найдут и смогут написать все ученики'],
  ['nobody','Никто','Новые сообщения не придут, старые переписки сохранятся'],
];
function settingsMenu(state,selectedId){
  const peer=state.peer,peerId=peer?.id||selectedId;
  return `<details class="chat-conversation-menu"><summary aria-label="Настройки чата" title="Настройки чата">${settingsIcon}</summary><div class="chat-settings-menu">
    <section class="chat-settings-privacy" role="radiogroup" aria-labelledby="chat-privacy-title"><strong id="chat-privacy-title">Кто может писать мне</strong>${PRIVACY_OPTIONS.map(([value,label,hint])=>`<button type="button" role="radio" class="chat-privacy-option ${state.privacy===value?'is-on':''}" aria-checked="${state.privacy===value}" data-chat-action="privacy" data-privacy="${value}"><span>${label}</span><small>${hint}</small></button>`).join('')}</section>
    <button type="button" data-chat-action="show-archived">Открыть архив</button>
    ${peer?`<button type="button" data-chat-action="toggle-search">${state.searchOpen?'Закрыть поиск':'Найти в переписке'}</button><button type="button" data-chat-action="toggle-pin">${state.preferences?.pinned?'Открепить диалог':'Закрепить диалог'}</button><button type="button" data-chat-action="toggle-archive">${state.preferences?.archived?'Вернуть из архива':'В архив'}</button><button type="button" data-chat-action="toggle-mute">${state.preferences?.muted?'Включить звук':'Без звука'}</button><button type="button" data-chat-action="report" data-chat-peer="${esc(peerId)}">Пожаловаться</button><button type="button" class="is-danger" data-chat-action="block" data-chat-peer="${esc(peerId)}">Заблокировать ученика</button>`:''}
  </div></details>`;
}

function view(state,user,selectedId,listOpen){
  const peer=state.peer||state.contacts?.find(item=>item.id===selectedId);
  const identity=selectedId?`<button type="button" class="student-card-opener" data-chat-action="profile" aria-haspopup="dialog" title="Открыть профиль"${peer?'':' disabled'}><span class="chat-avatar ${peer?.online?'is-online':''}" aria-hidden="true">${esc(initials(peer?.username||'…'))}</span><span class="student-chat__identity-copy"><strong>${esc(peer?.username||'Загружаем переписку…')}</strong><small class="chat-peer-presence">${peer?(peer.typing?'Печатает…':peer.online?'В сети':peer.canMessage?'Не в сети':'Сейчас не принимает сообщения'):'Личные сообщения'}</small></span></button>`:'<h2>Личные сообщения</h2>';
  const toolbar=`<header class="student-chat__topbar"><button type="button" class="student-chat__list-toggle" data-chat-action="toggle-list" aria-controls="chat-contact-list" aria-expanded="${listOpen}" aria-label="${listOpen?'Скрыть список диалогов':'Открыть список диалогов'}" title="${listOpen?'Скрыть диалоги':'Список диалогов'}">${menuIcon}</button><div class="student-chat__identity">${identity}</div><div class="student-chat__top-actions">${user?.id?`<button type="button" class="chat-notification-button ${state.notificationsEnabled?'is-enabled':''}" data-chat-action="notifications" aria-label="${state.notificationsEnabled?'Уведомления включены':'Включить уведомления'}" title="${state.notificationsEnabled?'Уведомления включены':'Включить уведомления'}">${bellIcon}<span>${state.notificationsEnabled?'Уведомления включены':'Уведомления'}</span></button>${settingsMenu(state,selectedId)}`:''}</div></header>`;
  if(!user?.id)return `<section class="student-chat"><h1 class="student-chat__title">Чаты</h1>${toolbar}<div class="social-empty"><h2>Войди в аккаунт</h2><p>Переписки между учениками доступны только ученикам с аккаунтом Ahabito.</p><a class="button button-primary" href="#auth">Войти</a></div></section>`;
  return `<section class="student-chat" data-has-selection="${!!selectedId}" data-list-open="${listOpen}"><h1 class="student-chat__title">Чаты</h1>${toolbar}${state.contactsError?`<p class="chat-top-notice" role="alert">${esc(state.contactsError)}</p>`:''}${listOpen?'<button type="button" class="student-chat__scrim" data-chat-action="toggle-list" aria-label="Закрыть список диалогов"></button>':''}<div class="student-chat__layout ${listOpen?'is-list-open':''}" data-has-selection="${!!selectedId}" data-list-open="${listOpen}">${contactList(state,selectedId,listOpen)}${threadView(state,selectedId)}</div></section>`;
}

export function mountStudentChat(root,{api,uploadAttachment,user,route='chat',onNavigate=()=>{}}={}){
  if(!root?.addEventListener||typeof api!=='function')throw new TypeError('mountStudentChat requires a root and API function.');
  let disposed=false,contacts=[],blocked=[],discoverable=false,privacy='classmates',sendWarning='',confirmNext=false,peer=null,messages=[],hasMore=false,loadingMore=false,sending=false,draft='',selectedFile=null,contactsError='',threadError='',blockedByPeer=false;
  let selectedId=route.startsWith('chat/')?route.slice(5):'',listOpen=false,requestVersion=0,timer=0,contactsTimer=0,searchTimer=0,typingStopTimer=0,controller=null,logPosition=0,followLog=true,pollDelay=5000,polling=false,contactSearch='',archivedView=false,contactVersion=0,preferences={pinned:false,archived:false,muted:false},replyingTo=null,editingId=null,searchOpen=false,searchQuery='',searchResults=null,searchError='',lastTypingSent=0,contactsLoaded=false,notificationsEnabled=false,loadingThread=false,atBottom=true,queued=false;
  const newClientId=()=>{const bytes=new Uint8Array(12);globalThis.crypto?.getRandomValues?.(bytes);return Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('')||`${Date.now().toString(36)}${Math.random().toString(36).slice(2,10)}`;};
  const render=({keepScroll=false}={})=>{
    if(disposed)return;
    const log=root.querySelector?.('.student-chat__log');
    if(log){logPosition=log.scrollTop;followLog=log.scrollHeight-log.clientHeight-logPosition<64;}
    root.innerHTML=view({contacts,blocked,discoverable,privacy,sendWarning,peer,messages,hasMore,loadingMore,sending,draft,selectedFile,contactsError,threadError,blockedByPeer,contactSearch,archivedView,preferences,replyingTo,editingId,searchOpen,searchQuery,searchResults,searchError,notificationsEnabled},user,selectedId,listOpen);
    const nextLog=root.querySelector?.('.student-chat__log');
    if(nextLog){if(keepScroll&&!followLog)nextLog.scrollTop=logPosition;else nextLog.scrollTop=nextLog.scrollHeight;atBottom=nextLog.scrollHeight-nextLog.clientHeight-nextLog.scrollTop<64;}
    const field=root.querySelector?.('#student-chat-message');
    if(field){field.value=draft;if(field.style){field.style.height='auto';field.style.height=`${Math.min(120,Math.max(40,field.scrollHeight||40))}px`;}}
  };
  function renderSidebar(){
    const current=root.querySelector?.('.student-chat__sidebar');if(!current)return;
    const active=root.ownerDocument?.activeElement,preserveId=active&&current.contains(active)?active.id:'';
    const selectionStart=preserveId?active.selectionStart:null,selectionEnd=preserveId?active.selectionEnd:null;
    const template=root.ownerDocument.createElement('template');
    template.innerHTML=contactList({contacts,blocked,discoverable,contactsError,contactSearch,archivedView},selectedId,listOpen);
    const replacement=template.content.firstElementChild;if(replacement){current.replaceWith(replacement);if(preserveId){const next=replacement.querySelector(`#${preserveId}`);next?.focus?.({preventScroll:true});if(selectionStart!==null)next?.setSelectionRange?.(selectionStart,selectionEnd);}}
  }
  const request=async(path,options={})=>api(path,options);
  async function loadContacts({sidebarOnly=false}={}){
    const version=++contactVersion,params=new URLSearchParams();if(contactSearch)params.set('q',contactSearch);if(archivedView)params.set('archived','true');
    const query=params.toString();
    try{
      const result=await request(`/api/chat/contacts${query?`?${query}`:''}`);if(disposed||version!==contactVersion)return;
      const nextContacts=result.contacts||[];
      if(contactsLoaded&&chatDocument?.hidden&&typeof chatDocument.defaultView?.Notification==='function'&&chatDocument.defaultView.Notification.permission==='granted'){
        for(const item of nextContacts){const prior=contacts.find(old=>old.id===item.id);if(item.unread>(prior?.unread||0)&&!item.muted&&item.id!==selectedId){try{new chatDocument.defaultView.Notification('Новое сообщение в Ahabito',{body:`От ${item.username}`,tag:`ahabito-chat-${item.id}`});}catch{}}}
      }
      contacts=nextContacts;contactsLoaded=true;blocked=result.blocked||[];discoverable=!!result.discoverable;privacy=result.privacy||(discoverable?'everyone':'classmates');contactsError='';
    }
    catch(error){if(disposed||version!==contactVersion)return;contactsError=error?.status===401?'Войди в аккаунт, чтобы открыть чат.':'Не удалось загрузить список. Проверь соединение и попробуй снова.';}
    if(sidebarOnly)renderSidebar();else render({keepScroll:true});
  }
  function scheduleContactRefresh(){
    clearTimeout(contactsTimer);if(disposed||!user?.id)return;
    contactsTimer=setTimeout(async()=>{if(!root.ownerDocument?.hidden)await loadContacts({sidebarOnly:true});scheduleContactRefresh();},8000);
  }
  async function loadThread({append=false,after=null,before=null}={}){
    if(!selectedId||!user?.id||append&&(polling||loadingThread))return false;
    if(append)polling=true;else loadingThread=true;
    const version=++requestVersion;controller?.abort();controller=new AbortController();
    threadError='';if(before!==null){loadingMore=true;render({keepScroll:true});}
    const params=new URLSearchParams({with:selectedId});if(after!==null)params.set('after',String(after));if(before!==null)params.set('before',String(before));
    let incremental=false,ok=false;
    try{
      const result=await request(`/api/chat/messages?${params}`,{signal:controller.signal});
      if(disposed||version!==requestVersion)return;
      const peerPresenceChanged=peer?.online!==undefined&&(peer.online!==!!result.peer?.online||peer.typing!==!!result.peer?.typing);
      const peerAvailabilityChanged=peer?.canMessage!==undefined&&peer.canMessage!==!!result.peer?.canMessage;
      peer=result.peer;blockedByPeer=false;
      preferences={pinned:!!peer.pinned,archived:!!peer.archived,muted:!!peer.muted};
      if(peerPresenceChanged){const status=root.querySelector?.('.chat-peer-presence');if(status)status.textContent=peer.typing?'Печатает…':peer.online?'В сети':peer.canMessage?'Не в сети':'Сейчас не принимает сообщения';const avatar=root.querySelector?.('.student-chat__identity .chat-avatar');avatar?.classList?.toggle('is-online',!!peer.online);}
      for(const item of result.messageStatuses||[]){
        const existing=messages.find(message=>message.id===item.id);if(existing&&existing.status!==item.status){existing.status=item.status;const mark=root.querySelector?.(`[data-chat-status="${Number(item.id)}"]`);if(mark){mark.textContent=item.status==='read'||item.status==='delivered'?'✓✓':'✓';mark.setAttribute('aria-label',item.status==='read'?'Прочитано':item.status==='delivered'?'Доставлено':'Отправлено');}}
      }
      const incoming=result.messages||[];
      if(before!==null){messages=[...incoming,...messages];hasMore=!!result.hasMore;}
      else if(append){
        const seen=new Set(messages.map(item=>item.id)),fresh=incoming.filter(item=>!seen.has(item.id));
        messages=[...messages,...fresh];
        const overflow=messages.length>200;
        if(overflow){messages=messages.slice(-200);hasMore=true;}
        incremental=!overflow&&!peerAvailabilityChanged&&(!fresh.length||appendMessageNodes(fresh));
      }
      else {messages=incoming;hasMore=!!result.hasMore;}
      // Keep a bounded live transcript while retaining the server cursor for
      // older pages. New incoming traffic cannot grow an open tab indefinitely.
      if(messages.length>200){messages=messages.slice(-200);hasMore=true;}
      ok=true;
    }catch(error){
      if(disposed||version!==requestVersion||error?.name==='AbortError')return;
      if(error?.status===404){peer=null;messages=[];threadError='Ученик не найден или переписка больше недоступна.';selectedId='';onNavigate('chat');}
      else if(error?.status===401)threadError='Войди в аккаунт, чтобы продолжить переписку.';
      else threadError='Не удалось загрузить сообщения. Проверь соединение и попробуй снова.';
    }finally{loadingMore=false;if(!incremental)render({keepScroll:append||before!==null});if(append)polling=false;else if(version===requestVersion)loadingThread=false;}
    if(ok)clearUnread(selectedId);
    return ok;
  }
  function appendMessageNodes(items,{follow=false}={}){
    const log=root.querySelector?.('.student-chat__log');if(!log||!items.length)return false;
    const shouldFollow=follow||log.scrollHeight-log.clientHeight-log.scrollTop<64;
    log.querySelector('.chat-thread-empty')?.remove();
    const template=root.ownerDocument.createElement('template');
    template.innerHTML=items.map(messageBubble).join('');
    log.append(template.content);
    if(shouldFollow){log.scrollTop=log.scrollHeight;atBottom=true;}
    return true;
  }
  function schedulePolling(delay=pollDelay){
    clearTimeout(timer);if(disposed||!selectedId)return;
    timer=setTimeout(async()=>{
      if(disposed||!selectedId)return;
      const document=root.ownerDocument;
      if(document?.hidden){schedulePolling(15000);return;}
      const threadId=selectedId,last=messages.at(-1)?.id;
      const received=await loadThread({append:true,after:Number.isSafeInteger(last)?last:0});
      if(selectedId!==threadId)return;
      pollDelay=received?5000:Math.min(30000,pollDelay*2);
      schedulePolling(pollDelay);
    },Math.max(0,delay));
  }
  function onVisibility(){if(root.ownerDocument?.hidden){clearTimeout(timer);return;}pollDelay=5000;schedulePolling(0);}
  // Opening a thread is the read receipt, so its counter goes at once rather
  // than on the next contact refresh.
  function clearUnread(id){
    const contact=contacts.find(item=>item.id===id);if(!contact?.unread)return;
    contacts=contacts.map(item=>item.id===id?{...item,unread:0}:item);renderSidebar();
  }
  function open(id){if(typeof id!=='string'||!id)return;loadingThread=false;draft='';selectedFile=null;selectedId=id;listOpen=false;peer=null;messages=[];hasMore=false;preferences={pinned:false,archived:false,muted:false,...(contacts.find(item=>item.id===id)||{})};replyingTo=null;editingId=null;searchOpen=false;searchResults=null;pollDelay=5000;onNavigate(`chat/${id}`);void loadThread().then(ok=>{if(ok&&!disposed&&selectedId===id&&!coarsePointer())root.querySelector('#student-chat-message')?.focus?.({preventScroll:true});});schedulePolling();}
  function selectedMessage(id){return messages.find(item=>item.id===Number(id));}
  async function changePreference(key){
    if(!peer)return;
    const next={...preferences,[key]:!preferences[key]};
    try{preferences=await request(`/api/chat/preferences/${encodeURIComponent(peer.id)}`,{method:'PUT',body:next});contacts=contacts.map(item=>item.id===peer.id?{...item,...preferences}:item);render();await loadContacts({sidebarOnly:true});}
    catch{threadError='Не удалось изменить параметры переписки. Попробуй ещё раз.';render();}
  }
  async function searchMessages(form){
    const query=String(new FormData(form).get('q')||'').trim();if(query.length<2){searchError='Введи хотя бы два символа.';render();return;}
    searchQuery=query;searchError='';
    try{const params=new URLSearchParams({with:peer.id,q:query});const result=await request(`/api/chat/search?${params}`);searchResults=result.messages||[];render();}
    catch{searchError='Не удалось выполнить поиск. Попробуй ещё раз.';render();}
  }
  function setTyping(value){
    if(!peer?.id)return;
    if(value){const stamp=Date.now();if(stamp-lastTypingSent<2500)return;lastTypingSent=stamp;}
    void request('/api/chat/typing',{method:'POST',body:{recipientId:peer.id,isTyping:value}}).catch(()=>{});
  }
  function keydown(event){
    if(event.key==='Enter'&&event.target?.id==='student-chat-message'&&!event.shiftKey&&!event.isComposing&&!coarsePointer()){
      event.preventDefault();event.target.form?.requestSubmit?.();return;
    }
    if(event.key!=='Escape'||!listOpen)return;
    listOpen=false;render();root.querySelector('.student-chat__list-toggle')?.focus?.({preventScroll:true});
  }
  async function click(event){
    const button=event.target?.closest?.('[data-chat-action]');if(!button||!root.contains(button))return;
    const action=button.dataset.chatAction,id=button.dataset.chatPeer;
    if(action==='open'){open(id);return;}
    if(action==='profile'&&selectedId){
      openStudentCard({api:request,id:selectedId,opener:button,doc:root.ownerDocument,
        onMessage:()=>root.querySelector('#student-chat-message')?.focus?.({preventScroll:true})});
      return;
    }
    if(action==='toggle-list'){listOpen=!listOpen;render();if(listOpen)root.querySelector('#chat-contact-search')?.focus?.({preventScroll:true});else root.querySelector('.student-chat__list-toggle')?.focus?.({preventScroll:true});return;}
    if(action==='back'){draft='';selectedFile=null;selectedId='';peer=null;messages=[];replyingTo=null;editingId=null;clearTimeout(timer);onNavigate('chat');await loadContacts();return;}
    if(action==='refresh'){await loadContacts({sidebarOnly:true});if(selectedId)await loadThread();return;}
    if(action==='show-active'||action==='show-archived'){listOpen=true;archivedView=action==='show-archived';await loadContacts();return;}
    if(action==='toggle-search'){searchOpen=!searchOpen;searchResults=null;searchError='';render();if(searchOpen)root.querySelector('#chat-thread-search')?.focus?.();return;}
    if(action==='cancel-reply'){replyingTo=null;render();root.querySelector('#student-chat-message')?.focus?.();return;}
    if(action==='cancel-edit'){editingId=null;draft='';render();root.querySelector('#student-chat-message')?.focus?.();return;}
    if(action==='remove-file'){selectedFile=null;threadError='';render({keepScroll:true});return;}
    if(action==='toggle-pin'){await changePreference('pinned');return;}
    if(action==='toggle-archive'){await changePreference('archived');return;}
    if(action==='toggle-mute'){await changePreference('muted');return;}
    if(action==='notifications'){
      const NotificationApi=chatDocument?.defaultView?.Notification;
      if(typeof NotificationApi!=='function'){contactsError='Этот браузер не поддерживает уведомления.';render();return;}
      try{notificationsEnabled=NotificationApi.permission==='granted'||await NotificationApi.requestPermission()==='granted';if(!notificationsEnabled)contactsError='Уведомления отключены в настройках браузера.';render();}
      catch{contactsError='Не удалось включить уведомления в этом браузере.';render();}return;
    }
    if(action==='reply'){
      const message=selectedMessage(button.dataset.messageId);if(message){replyingTo={id:message.id,text:message.text};editingId=null;draft='';render();root.querySelector('#student-chat-message')?.focus?.();}return;
    }
    if(action==='edit'){
      const message=selectedMessage(button.dataset.messageId);if(message?.mine&&!message.deleted){editingId=message.id;replyingTo=null;draft=message.text;render();const field=root.querySelector('#student-chat-message');field?.focus?.();field?.setSelectionRange?.(field.value.length,field.value.length);}return;
    }
    if(action==='delete'){
      const message=selectedMessage(button.dataset.messageId);if(!message?.mine||!root.ownerDocument.defaultView.confirm('Удалить это сообщение?'))return;
      try{const result=await request(`/api/chat/messages/${message.id}`,{method:'DELETE',body:{}});messages=messages.map(item=>item.id===message.id?{...item,...result.message,reactions:[]}:item);render({keepScroll:true});}
      catch{threadError='Не удалось удалить сообщение. Попробуй ещё раз.';render({keepScroll:true});}return;
    }
    if(action==='reaction'){
      const message=selectedMessage(button.dataset.messageId),emoji=button.dataset.emoji;if(!message||!emoji)return;
      const mine=message.reactions?.some(item=>item.emoji===emoji&&item.mine);
      try{await request(`/api/chat/reactions/${message.id}`,{method:mine?'DELETE':'PUT',body:{emoji}});await loadThread();}
      catch{threadError='Не удалось сохранить реакцию. Попробуй ещё раз.';render({keepScroll:true});}return;
    }
    if(action==='jump'){
      const messageId=Number(button.dataset.messageId);let target=root.querySelector(`[data-message-id="${messageId}"]`);
      if(!target){await loadThread({before:messageId+1});target=root.querySelector(`[data-message-id="${messageId}"]`);}
      target?.scrollIntoView?.({behavior:'smooth',block:'center'});return;
    }
    if(action==='privacy'){
      const next=button.dataset.privacy;if(!PRIVACY_OPTIONS.some(([value])=>value===next)||next===privacy)return;
      button.disabled=true;
      try{const result=await request('/api/chat/settings',{method:'PATCH',body:{privacy:next}});privacy=result.privacy||next;discoverable=!!result.discoverable;contactsError='';await loadContacts();}
      catch{contactsError='Не удалось изменить настройку. Попробуй ещё раз.';render();}
      return;
    }
    if((action==='report'&&id)||action==='report-message'){
      const targetId=action==='report'?id:peer?.id;if(!targetId)return;
      openReportDialog({api:request,targetId,name:peer?.username||'',messageId:action==='report-message'?Number(button.dataset.messageId):null,source:'chat',opener:button,doc:root.ownerDocument,
        onDone:async({blocked:wasBlocked})=>{if(!wasBlocked||disposed)return;selectedId='';peer=null;messages=[];clearTimeout(timer);onNavigate('chat');await loadContacts();}});
      return;
    }
    if(action==='cancel-warning'){sendWarning='';render({keepScroll:true});root.querySelector('#student-chat-message')?.focus?.();return;}
    if(action==='confirm-send'){sendWarning='';confirmNext=true;render({keepScroll:true});root.querySelector('[data-chat-form]')?.requestSubmit?.();return;}
    if(action==='block'&&id){if(!root.ownerDocument.defaultView.confirm('Заблокировать этого ученика? Переписка исчезнет из списка.'))return;
      try{await request(`/api/chat/blocks/${encodeURIComponent(id)}`,{method:'POST',body:{}});selectedId='';peer=null;messages=[];clearTimeout(timer);onNavigate('chat');await loadContacts();}
      catch{threadError='Не удалось заблокировать ученика. Попробуй ещё раз.';render();}return;
    }
    if(action==='unblock'&&id){try{await request(`/api/chat/blocks/${encodeURIComponent(id)}`,{method:'DELETE'});await loadContacts();}
      catch{contactsError='Не удалось снять блокировку. Попробуй ещё раз.';render();}return;}
    if(action==='older'&&messages.length){const first=messages[0]?.id;if(Number.isSafeInteger(first))await loadThread({before:first});}
  }
  async function submit(event){
    if(event.target?.matches?.('[data-chat-search]')){event.preventDefault();await searchMessages(event.target);return;}
    if(!event.target?.matches?.('[data-chat-form]'))return;event.preventDefault();
    // A message sent while the previous one is still on its way goes right after it.
    if(sending){queued=true;return;}
    const text=String(new FormData(event.target).get('text')||'').trim();if((!text&&!selectedFile)||!peer?.canMessage)return;
    if(editingId&&!text)return;
    if(text.length>2000){threadError='Сократи сообщение до 2000 символов.';render();return;}
    // The composer empties at once, so the learner can type the next message
    // while this one is on its way; a failure puts the text back.
    sending=true;threadError='';sendWarning='';
    const confirmed=confirmNext;confirmNext=false;
    const editing=editingId,reply=replyingTo,file=selectedFile,clientId=newClientId();
    const field=root.querySelector('#student-chat-message'),submitButton=root.querySelector('.student-chat__composer button[type="submit"]');
    if(!editing){draft='';if(field){field.value='';if(field.style)field.style.height='auto';}}
    if(submitButton)submitButton.disabled=true;
    let sent=false;
    try{
      const result=editing
        ?await request(`/api/chat/messages/${editing}`,{method:'PATCH',body:{text,...(confirmed?{confirmed:true}:{})}})
        :file
          ?await (async()=>{if(typeof uploadAttachment!=='function')throw new Error('Отправка файлов пока недоступна.');const form=new FormData();form.set('recipientId',peer.id);form.set('text',text);form.set('replyToId',reply?.id?String(reply.id):'');form.set('file',file,file.name);if(confirmed)form.set('confirmed','true');return uploadAttachment('/api/chat/attachments',form);})()
          :await request('/api/chat/messages',{method:'POST',body:{recipientId:peer.id,text,replyToId:reply?.id||null,clientId,...(confirmed?{confirmed:true}:{})}});
      if(disposed)return;
      if(!editing&&reply)result.message.replyToText=reply.text||'';
      if(editing){messages=messages.map(item=>item.id===editing?{...item,...result.message,replyToId:item.replyToId,replyToText:item.replyToText,reactions:item.reactions}:item);draft='';editingId=null;}
      // A poll may already have brought this message in: never show it twice.
      else if(!messages.some(item=>item.id===result.message.id)){messages=[...messages,result.message];if(messages.length>200)messages=messages.slice(-200);appendMessageNodes([result.message],{follow:true});}
      if(selectedFile===file)selectedFile=null;
      if(replyingTo===reply)replyingTo=null;
      threadError='';sent=true;setTyping(false);
      if(editing||reply)render({keepScroll:true});
      // The thread is appended in place, so the sent file's chip has to go by hand.
      if(!selectedFile){root.querySelector('.chat-selected-file')?.remove();root.querySelector('.student-chat__composer')?.classList.remove('has-attachment');const picker=root.querySelector('.student-chat__composer input[type="file"]');if(picker)picker.value='';}
      void loadContacts({sidebarOnly:true});
    }catch(error){
      if(disposed)return;queued=false;
      if(!editing&&!draft.trim())draft=text;
      if(error?.code==='chat_message_warning'){sendWarning=error.message;threadError='';return;}
      threadError=error?.code==='chat_message_blocked'||error?.code==='chat_broadcast_blocked'?error.message:error?.status===429?'Слишком много сообщений подряд. Попробуй позже.':error?.status===409?'Ученик больше не принимает сообщения.':error?.status===401?'Войди в аккаунт, чтобы продолжить.':error?.status===413||error?.status===415||error?.code==='chat_files_unavailable'?error.message:'Сообщение не отправлено. Проверь соединение и попробуй ещё раз.';
    }finally{
      sending=false;
      if(!disposed){
        if(sent){const button=root.querySelector('.student-chat__composer button[type="submit"]');if(button)button.disabled=!draft.trim()&&!selectedFile;
          if(queued){queued=false;if(draft.trim())root.querySelector('[data-chat-form]')?.requestSubmit?.();}}
        else{render({keepScroll:true});root.querySelector('#student-chat-message')?.focus?.({preventScroll:true});}
      }
    }
  }
  function input(event){
    if(event.target?.id==='chat-contact-search'){contactSearch=event.target.value.slice(0,60);clearTimeout(searchTimer);searchTimer=setTimeout(()=>void loadContacts({sidebarOnly:true}),250);return;}
    if(event.target?.id!=='student-chat-message')return;
    draft=event.target.value.slice(0,2000);
    if(event.target.style){event.target.style.height='auto';event.target.style.height=`${Math.min(120,Math.max(40,event.target.scrollHeight||40))}px`;}
    const button=root.querySelector('.student-chat__composer button[type="submit"]');if(button)button.disabled=sending||(!draft.trim()&&!selectedFile);
    clearTimeout(typingStopTimer);if(draft.trim()){setTyping(true);typingStopTimer=setTimeout(()=>setTyping(false),6000);}else setTyping(false);
  }
  function change(event){
    if(event.target?.id!=='student-chat-file')return;
    const file=event.target.files?.[0];if(!file)return;
    if(file.size<1||file.size>8*1024*1024){threadError='Файл должен быть не больше 8 МБ.';selectedFile=null;render({keepScroll:true});return;}
    if(!['image/jpeg','image/png','image/gif','image/webp','application/pdf'].includes(file.type)){threadError='Прикрепи изображение PNG, JPG, GIF, WebP или PDF.';selectedFile=null;render({keepScroll:true});return;}
    selectedFile=file;threadError='';render({keepScroll:true});
  }
  const coarsePointer=()=>!!chatDocument?.defaultView?.matchMedia?.('(pointer: coarse)')?.matches;
  function scroll(event){if(event.target?.classList?.contains?.('student-chat__log')){const log=event.target;atBottom=log.scrollHeight-log.clientHeight-log.scrollTop<64;}}
  // Pictures load after the thread is placed: keep the newest message in view.
  function load(event){if(event.target?.tagName!=='IMG'||!atBottom)return;const log=event.target.closest?.('.student-chat__log');if(log)log.scrollTop=log.scrollHeight;}
  const chatDocument=root.ownerDocument;
  const NotificationApi=chatDocument?.defaultView?.Notification;
  notificationsEnabled=typeof NotificationApi==='function'&&NotificationApi.permission==='granted';
  root.addEventListener('click',click);root.addEventListener('keydown',keydown);root.addEventListener('submit',submit);root.addEventListener('input',input);root.addEventListener('change',change);root.addEventListener('scroll',scroll,true);root.addEventListener('load',load,true);
  if(typeof chatDocument?.addEventListener==='function')chatDocument.addEventListener('visibilitychange',onVisibility);
  render();
  if(user?.id){void loadContacts();scheduleContactRefresh();if(selectedId){void loadThread();schedulePolling();}}
  return {destroy(){if(disposed)return;disposed=true;clearTimeout(timer);clearTimeout(contactsTimer);clearTimeout(searchTimer);clearTimeout(typingStopTimer);if(peer?.id)setTyping(false);controller?.abort();root.removeEventListener('click',click);root.removeEventListener('keydown',keydown);root.removeEventListener('submit',submit);root.removeEventListener('input',input);root.removeEventListener('change',change);root.removeEventListener('scroll',scroll,true);root.removeEventListener('load',load,true);if(typeof chatDocument?.removeEventListener==='function')chatDocument.removeEventListener('visibilitychange',onVisibility);}};
}
