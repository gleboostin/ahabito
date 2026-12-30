import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { adaptiveRequest } from './Plan.jsx';
import { CourseText } from './RichContent.jsx';
import { LEARNING_GROUPS } from './groups.js';

export function Exercise({ item, api, userId, assignmentId, onComplete }) {
  const [answer, setAnswer] = useState('');
  const [feedback, setFeedback] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef(null);
  const content = item.content || {};
  const audio = typeof content.audio === 'string' ? content.audio : content.audio?.src;
  async function submit(event) {
    event.preventDefault();
    if (busy || (typeof answer === 'string' && !answer.trim())) return;
    setBusy(true); setError('');
    try {
      if (!pending.current || pending.current.answer !== answer) pending.current = {answer, submissionId:crypto.randomUUID()};
      const result = await adaptiveRequest(api,userId,assignmentId ? 'classroom/attempt' : 'learning/attempt',
        {method:'POST',body:{materialId:item.id,submissionId:pending.current.submissionId,answer,...(assignmentId ? {assignmentId} : {})}});
      setFeedback(result); onComplete?.();
    } catch (err) { setError(err?.message || 'Не удалось отправить ответ.'); }
    finally { setBusy(false); }
  }
  return <section className="adaptive-task ah-panel">
    <h3><CourseText>{content.prompt}</CourseText></h3>
    {audio && <audio controls src={audio}>Аудиозапись недоступна.</audio>}
    {feedback ? <div className="adaptive-feedback" role="status">
      <strong>{feedback.gradingStatus === 'pending' ? feedback.message : feedback.correct ? 'Верно' : `Ответ: ${feedback.expectedAnswer}`}</strong>
      {feedback.solution?.length > 0 && <ol>{feedback.solution.map((step,i) => <li key={i}><CourseText>{step}</CourseText></li>)}</ol>}
      {feedback.recovery?.theory?.content?.text && <p><CourseText>{feedback.recovery.theory.content.text}</CourseText></p>}
      {feedback.recovery?.practice?.length > 0 && <details><summary>Похожие задания для закрепления</summary>
        {feedback.recovery.practice.map(practice=><Exercise key={practice.id} item={practice} api={api} userId={userId}/>)}</details>}
    </div> : <form className="adaptive-response" onSubmit={submit}>
      {content.responseType === 'constructed' ? <label className="adaptive-response__field">Ответ<textarea value={answer} onChange={event=>setAnswer(event.target.value)} maxLength={4000} /></label>
        : <fieldset><legend className="sr-only">Выбери ответ</legend>{(content.options || []).map((option,i)=><label className="adaptive-choice" key={i}>
          <input type="radio" name={item.id} checked={answer === i} onChange={()=>setAnswer(i)} /><span><CourseText>{option}</CourseText></span>
        </label>)}</fieldset>}
      <button className="ah-btn ah-btn--primary" type="submit" disabled={busy || (typeof answer === 'string' && !answer.trim())}>{busy ? 'Проверяем…' : 'Проверить'}</button>
    </form>}
    {error && <p role="alert" className="adaptive-error">{error}</p>}
  </section>;
}

function Learning({ api, user, route }) {
  const [catalog,setCatalog] = useState(null);
  const [subject,setSubject] = useState('');
  const [skill,setSkill] = useState('');
  const [lesson,setLesson] = useState(null);
  const [error,setError] = useState('');
  useEffect(()=>{
    if (!user?.id) return;
    const controller = new AbortController();
    adaptiveRequest(api,user.id,'learning/catalog',{signal:controller.signal}).then(setCatalog)
      .catch(err=>{if (!controller.signal.aborted) setError(err?.message || 'Не удалось загрузить каталог.');});
    return ()=>controller.abort();
  },[api,user?.id]);
  useEffect(()=>{
    if (!skill || !user?.id) return;
    const controller = new AbortController();
    setLesson(null); setError('');
    adaptiveRequest(api,user.id,`learning/next?skill=${encodeURIComponent(skill)}`,{signal:controller.signal})
      .then(setLesson).catch(err=>{if (!controller.signal.aborted) setError(err?.message || 'Не удалось открыть урок.');});
    return ()=>controller.abort();
  },[api,user?.id,skill]);
  const moduleById = new Map((catalog?.modules || []).map(item=>[item.id,item]));
  const topicById = new Map((catalog?.topics || []).map(item=>[item.id,item]));
  const starterSkills = (catalog?.skills || []).filter(item=>item.id.startsWith('starter:'));
  const subjectFor = item => moduleById.get(topicById.get(item.topic_id)?.module_id)?.subject_id;
  const group = LEARNING_GROUPS.find(item=>item.id === route?.split('/')[1]);
  const skills = starterSkills.filter(item=>subjectFor(item)===subject);
  const chosen = starterSkills.find(item=>item.id===skill);
  return <div className="adaptive-practice">
    <header className="adaptive-practice__header"><a className="ah-link" href={group ? '#learning' : '#today'}>{group ? 'Все направления' : 'Главная'}</a><h1>{group?.title || 'Учебные материалы'}</h1>
      <p className="adaptive-note">Начальные уроки: объяснение, пример и упражнения. Полная программа по классам ещё готовится.</p></header>
    {!group ? <div className="learning-group-grid">{LEARNING_GROUPS.map(item=><a key={item.id} className="learning-group-card" href={`#learning/${item.id}`}>
      <strong>{item.title}</strong><span>{item.subjects.map(([,title])=>title).join(' · ')}</span><span className="learning-group-card__link">Открыть →</span>
    </a>)}</div> : <>
      <div className="learning-subjects" aria-label="Выбор предмета">{group.subjects.map(([id,title])=><button type="button" key={id} className="learning-subject-button" aria-pressed={subject===id} onClick={()=>{setSubject(id);setSkill('');setLesson(null);setError('');}}>{title}</button>)}</div>
      {!user && subject && <section className="ah-panel adaptive-guest"><p>Войди, чтобы открыть темы и сохранять ответы.</p><a href="#auth" className="ah-btn ah-btn--primary">Войти</a></section>}
      {user && <>{!catalog && !error && <p role="status">Загружаем материалы…</p>}
        {catalog && subject && (skills.length ? <div className="adaptive-learning-selectors">
          <label>Тема <select value={skill} onChange={event=>setSkill(event.target.value)}><option value="">Выбери тему</option>{skills.map(item=><option key={item.id} value={item.id}>{item.title}</option>)}</select></label>
        </div> : <p className="adaptive-note">Для этого предмета начальные материалы пока готовятся.</p>)}
        {skill && !lesson && !error && <p role="status">Открываем урок…</p>}
        {lesson?.status === 'locked' && <p>Сначала изучи: {lesson.blockedBy.map(item=>item.title).join(', ')}.</p>}
        {lesson?.status === 'ready' && <div key={skill} className="adaptive-learning-content"><h2>{chosen?.title}</h2>
          {lesson.items.map(item=>item.kind === 'practice' ? <Exercise key={item.id} item={item} api={api} userId={user.id}/>
            : <section className="adaptive-theory" key={item.id}><strong>{item.kind === 'example' ? 'Пример' : 'Объяснение'}</strong><p><CourseText>{item.content?.text}</CourseText></p></section>)}
          {lesson.nextOffset !== null && <p className="adaptive-note">Показана первая часть материалов.</p>}
          {!lesson.items.length && <p>Материалы для этой темы готовятся.</p>}
        </div>}
      </>}
    </>}
    {error && <p role="alert" className="adaptive-error">{error}</p>}
  </div>;
}
export function mountLearning(element, options) {
  const root=createRoot(element); root.render(<Learning {...options}/>); return {destroy:()=>root.unmount()};
}
