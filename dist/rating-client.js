import { openStudentCard } from './student-card.js';
import { lessonReady } from './curriculum.js';
const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const initials=value=>Array.from(String(value||'?').trim()).slice(0,2).join('').toUpperCase();
const pluralTopics=n=>n%100>=11&&n%100<=14?'тем':n%10===1?'тема':n%10>=2&&n%10<=4?'темы':'тем';

function successStats({state={},stats={},lessons=[]}={}){
  const grade=Number(state.learner?.profile?.grade ?? state.grade);
  const course=lessons.filter(lesson=>lesson.grade===grade);
  const completed=course.filter(lesson=>lessonReady(state.progress?.[lesson.id],lesson)).length;
  const total=course.length;
  return {streak:Number.isSafeInteger(stats.streak)&&stats.streak>0?stats.streak:0,completed,total,progress:total?Math.round(completed/total*100):0};
}

const nameOf=row=>String(row?.displayName||row?.username||'Ученик');
const pointsWord=n=>n%100>=11&&n%100<=14?'баллов':n%10===1?'балл':n%10>=2&&n%10<=4?'балла':'баллов';

/** Learner's own progress: place, points, gap to the next place and learning metrics. */
const personalMarkup=(personal,data=null)=>{
  if(!personal)return '';
  const rows=Array.isArray(data?.rankings)?data.rankings:[];
  const mine=rows.find(row=>row.isCurrent);
  const place=Number(mine?.place||data?.currentRank)||null, total=Number(data?.total)||0;
  const points=Number(mine?.points)||0;
  const ahead=place>1?rows.find(row=>Number(row.place)===place-1):null;
  // Ties are broken by sign-up date, so passing someone needs strictly more points.
  const gapTopics=ahead?Math.max(1,Math.ceil((Number(ahead.points)-points+1)/20)):0;
  const status=!place?'Войди, чтобы попасть в рейтинг'
    :place===1?'Ты на первом месте.'
    :ahead?`До ${place-1}-го места: ${gapTopics} ${gapTopics===1?'тема':pluralTopics(gapTopics)} (${gapTopics*20} ${pointsWord(gapTopics*20)})`:'';
  return `<section class="rank-me" aria-labelledby="rating-successes-title">
    <div class="rank-me__top"><div><h2 id="rating-successes-title">Мой прогресс</h2><p>Твой результат в ${personal.grade} классе</p></div>
      ${place?`<div class="rank-me__place" aria-label="Твоё место: ${place}${total?` из ${total}`:''}"><strong>#${place}</strong><span>${total?`из ${total}`:'место'}</span></div>`:''}</div>
    ${status?`<p class="rank-me__status">${status}</p>`:''}
    <div class="rank-me__grid">
      <article><strong>${points}</strong><span>${pointsWord(points)}</span></article>
      <article><strong>${personal.streak}</strong><span>дней подряд</span></article>
      <article><strong>${personal.completed}</strong><span>${pluralTopics(personal.completed)} пройдено</span></article>
    </div>
    <div class="rank-me__progress"><div><span>Программа ${personal.grade} класса</span><strong>${personal.progress}%</strong></div><progress max="100" value="${personal.progress}" aria-label="Пройдено ${personal.progress} процентов программы"></progress><small>${personal.completed} из ${personal.total} тем</small></div>
  </section>`;
};

// A rated learner opens their public card; the row itself keeps its layout.
const opener=(row,inner,extra)=>typeof row.id==='string'&&row.id?`<button type="button" class="student-card-opener ${extra}" data-student-card="${esc(row.id)}" aria-haspopup="dialog" title="Открыть профиль">${inner}</button>`:inner;
const avatar=(row,extra='')=>`<span class="rank-avatar ${extra}" aria-hidden="true">${esc(initials(nameOf(row)))}</span>`;
const podium=top=>{
  const order=[top[1],top[0],top[2]];
  return `<ol class="rank-podium" aria-label="Первые три места">${order.map(row=>{
    if(!row)return '<li class="rank-podium__slot is-empty" aria-hidden="true"></li>';
    const place=Number(row.place);
    return `<li class="rank-podium__slot place-${place} ${row.isCurrent?'is-current':''}"${row.isCurrent?' aria-current="true"':''}>
      ${opener(row,`${avatar(row,'is-large')}<strong class="rank-podium__name">${esc(nameOf(row))}${row.isCurrent?' · ты':''}</strong>`,'rank-podium__person')}
      <span class="rank-podium__points">${Number(row.points)} ${pointsWord(Number(row.points))}</span>
      <span class="rank-podium__step" aria-label="Место ${place}">${place}</span></li>`;}).join('')}</ol>`;
};
const rowMarkup=row=>`<li class="rating-row ${row.isCurrent?'is-current':''}"${row.isCurrent?' aria-current="true"':''}><span class="rating-place" aria-label="Место ${Number(row.place)}">${Number(row.place)}</span>${opener(row,`${avatar(row)}<span class="rating-user"><strong>${esc(nameOf(row))}${row.isCurrent?' · ты':''}</strong><small>${Number(row.completedTopics)} ${pluralTopics(Number(row.completedTopics))} закреплено</small></span>`,'rating-person')}<span class="rating-score">${Number(row.points)}<small>${pointsWord(Number(row.points))}</small></span></li>`;

export function ratingMarkup(data,personal=null){
  const rows=(Array.isArray(data?.rankings)?data.rankings:[]).slice().sort((a,b)=>Number(a.place)-Number(b.place));
  const top=rows.filter(row=>Number(row.place)<=5);
  const board=top.length?`<section class="rank-board" aria-labelledby="rank-board-title"><div class="rank-board__heading"><h2 id="rank-board-title">Топ-5 учеников</h2><span>${Number(data.total)||top.length} в рейтинге</span></div>${podium(top.slice(0,3))}${top.length>3?`<ol class="rating-table" start="4" aria-label="Места 4–5">${top.slice(3).map(rowMarkup).join('')}</ol>`:''}</section>`
    :'<div class="social-empty"><h2>Рейтинг пока пуст</h2><p>В него попадут ученики с подтверждёнными завершёнными темами.</p></div>';
  return `${board}${personalMarkup(personal,data)}`;
}

export function mountRating(root,{api,user,state,stats,lessons,onNavigate=value=>{location.hash=value;}}={}){
  if(!root?.querySelector||typeof api!=='function')throw new TypeError('mountRating requires a root and API function.');
  let disposed=false,controller=new AbortController();
  const target=()=>root.querySelector('#rating-content');
  const personal={grade:Number(state?.learner?.profile?.grade ?? state?.grade)||7,...successStats({state,stats,lessons})};
  if(!user?.id){const host=target();if(host)host.innerHTML='<div class="social-empty"><h2>Войди, чтобы попасть в рейтинг</h2><p>Рейтинг показывает подтверждённые темы учеников с аккаунтом.</p><a class="button button-primary" href="#auth">Войти или создать аккаунт</a></div>'+personalMarkup(personal);return {destroy(){disposed=true;controller.abort();}};}
  Promise.resolve(api('/api/rating',{signal:controller.signal})).then(data=>{
    if(disposed)return;const host=target();if(host)host.innerHTML=ratingMarkup(data,personal);
  }).catch(error=>{
    if(disposed||error?.name==='AbortError')return;const host=target();if(host)host.innerHTML=`<p class="chat-message-state is-error" role="alert">${error?.status===401?'Войди в аккаунт, чтобы открыть рейтинг.':'Не удалось загрузить рейтинг. Проверь соединение и попробуй снова.'}</p><button type="button" class="button button-ghost" data-rating-retry>Повторить</button>`;
  });
  function retry(event){
    const card=event.target.closest?.('[data-student-card]');
    if(card&&root.contains(card)){const id=card.dataset.studentCard;openStudentCard({api,id,self:id===user.id,opener:card,doc:root.ownerDocument,onMessage:peer=>onNavigate(`chat/${peer}`)});return;}
    if(!event.target.closest?.('[data-rating-retry]'))return;controller.abort();controller=new AbortController();const host=target();if(host)host.innerHTML='<p class="social-loading" role="status">Загружаем рейтинг…</p>';Promise.resolve(api('/api/rating',{signal:controller.signal})).then(data=>{if(!disposed&&target())target().innerHTML=ratingMarkup(data,personal);}).catch(()=>{if(!disposed&&target())target().innerHTML='<p class="chat-message-state is-error" role="alert">Не удалось загрузить рейтинг. Попробуй ещё раз.</p><button type="button" class="button button-ghost" data-rating-retry>Повторить</button>';});}
  root.addEventListener('click',retry);
  return {destroy(){if(disposed)return;disposed=true;controller.abort();root.removeEventListener('click',retry);}};
}
