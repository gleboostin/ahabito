import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { adaptiveRequest } from './Plan.jsx';
import { Exercise } from './Learning.jsx';
import { CourseText } from './RichContent.jsx';

function Classroom({api,user}) {
  const [classes,setClasses]=useState(null), [selected,setSelected]=useState(''), [members,setMembers]=useState([]), [works,setWorks]=useState([]);
  const [catalog,setCatalog]=useState(null), [skill,setSkill]=useState(''), [materials,setMaterials]=useState([]), [checked,setChecked]=useState([]);
  const [work,setWork]=useState(null), [report,setReport]=useState(null), [editing,setEditing]=useState('');
  const [title,setTitle]=useState(''), [grade,setGrade]=useState('9'), [code,setCode]=useState(''), [invite,setInvite]=useState(null);
  const [workTitle,setWorkTitle]=useState(''), [kind,setKind]=useState('homework'), [username,setUsername]=useState('');
  const [busy,setBusy]=useState(false), [error,setError]=useState(''), [notice,setNotice]=useState('');
  const req=(path,options={})=>adaptiveRequest(api,user.id,`classroom/${path}`,options);
  async function refreshClasses(){setClasses(await req('classes'));}
  async function refreshClass(id){
    const data=await req(`assignments?classId=${encodeURIComponent(id)}`); setWorks(data.assignments);
    const own=classes?.owned.some(item=>item.id===id);
    setMembers(own ? (await req(`members?classId=${encodeURIComponent(id)}`)).members : []);
  }
  async function run(action){if(busy)return;setBusy(true);setError('');setNotice('');try{await action();}catch(e){setError(e?.message || 'Не удалось выполнить действие. Попробуй ещё раз.');}finally{setBusy(false);}}
  useEffect(()=>{if(!user?.id)return; let alive=true;
    adaptiveRequest(api,user.id,'classroom/classes').then(data=>{if(alive)setClasses(data);}).catch(e=>{if(alive)setError(e?.message || 'Не удалось загрузить классы.');});
    return ()=>{alive=false;};},[api,user?.id]);
  useEffect(()=>{if(!selected || !classes)return;let alive=true;setWorks([]);setMembers([]);setWork(null);setReport(null);setEditing('');setSkill('');setChecked([]);
    const own=classes.owned.some(item=>item.id===selected);
    Promise.all([req(`assignments?classId=${encodeURIComponent(selected)}`),own ? req(`members?classId=${encodeURIComponent(selected)}`) : Promise.resolve({members:[]}),
      own ? adaptiveRequest(api,user.id,'learning/catalog') : Promise.resolve(null)])
      .then(([a,m,c])=>{if(alive){setWorks(a.assignments);setMembers(m.members);setCatalog(c);}})
      .catch(e=>{if(alive)setError(e?.message || 'Не удалось открыть класс.');});return ()=>{alive=false;};},[selected,user?.id]);
  useEffect(()=>{if(!selected || !skill || !classes?.isTeacher)return;let alive=true;setMaterials([]);setChecked([]);
    req(`materials?classId=${encodeURIComponent(selected)}&skillId=${encodeURIComponent(skill)}`)
      .then(data=>{if(alive){setMaterials(data.items);if(editing && work)setChecked(work.items.map(item=>item.id));}})
      .catch(e=>{if(alive)setError(e?.message || 'Не удалось загрузить задания.');});return ()=>{alive=false;};},[selected,skill,editing]);
  const owned=!!classes?.owned.some(item=>item.id===selected);
  const current=[...(classes?.owned || []),...(classes?.joined || [])].find(item=>item.id===selected);
  const skills=(catalog?.skills || []).filter(s=>s.id.startsWith('starter:'));
  const selectedSubject=subjectId=>{const t=catalog?.topics.find(x=>x.id===subjectId.topic_id);return catalog?.modules.find(x=>x.id===t?.module_id)?.subject_id || '';};
  const subjects=(catalog?.subjects || []).filter(s=>skills.some(skill=>selectedSubject(skill)===s.id));
  async function openWork(id){const data=await req(`assignment?assignmentId=${encodeURIComponent(id)}`);setWork(data);setReport(null);setEditing('');}
  async function showReport(id){setReport(await req(`report?assignmentId=${encodeURIComponent(id)}`));setWork(null);setEditing('');}
  return <div className="adaptive-practice classroom">
    <header className="adaptive-practice__header"><h1>Классы</h1><span className="classroom-role">{user?.accountType==='teacher' ? 'Учитель' : 'Ученик'}</span></header>
    {!user ? <section className="ah-panel adaptive-guest"><p>Войди, чтобы присоединиться к классу.</p><a href="#auth" className="ah-btn ah-btn--primary">Войти</a></section> : <>
      {error && <p className="adaptive-error" role="alert">{error}</p>}{notice && <p role="status">{notice}</p>}
      {!classes && !error && <p role="status">Загружаем классы…</p>}
      {classes && <>
        {classes.teacherRequest==='pending' && !classes.isTeacher && <p role="status" className="adaptive-theory">Заявка на доступ учителя отправлена администратору. После подтверждения здесь появится возможность создавать классы.</p>}
        {classes.teacherRequest==='revoked' && !classes.isTeacher && <p role="status" className="adaptive-theory">Доступ учителя отозван. Обратись к администратору.</p>}
        {classes.isAdmin && classes.pendingTeachers?.length > 0 && <section className="adaptive-theory"><h2>Заявки учителей</h2><ul className="classroom-list">{classes.pendingTeachers.map(person=><li key={person.username}><span>{person.display_name || person.username} · {person.username}</span><button className="ah-btn ah-btn--soft" disabled={busy} onClick={()=>void run(async()=>{await req('teacher',{method:'POST',body:{username:person.username,action:'grant'}});await refreshClasses();setNotice('Права учителя выданы.');})}>Подтвердить</button></li>)}</ul></section>}
        {classes.isAdmin && <details className="adaptive-theory"><summary>Управление доступом учителя</summary><p>Выдай право учителя существующему подтверждённому аккаунту по никнейму.</p><form className="classroom-form" onSubmit={e=>{e.preventDefault();void run(async()=>{await req('teacher',{method:'POST',body:{username,action:'grant'}});setUsername('');await refreshClasses();setNotice('Права учителя выданы.');});}}><label>Никнейм<input value={username} onChange={e=>setUsername(e.target.value)} required maxLength={64}/></label><button className="ah-btn ah-btn--soft" disabled={busy}>Выдать доступ</button><button type="button" className="ah-btn ah-btn--soft" disabled={busy || !username.trim()} onClick={()=>void run(async()=>{await req('teacher',{method:'POST',body:{username,action:'revoke'}});setUsername('');await refreshClasses();setNotice('Доступ учителя отозван.');})}>Отозвать доступ</button></form></details>}
        {!selected && <div className="classroom-sections">
          <div className="classroom-side">
          <section className="classroom-card"><div className="classroom-heading"><h2>Мои классы</h2><span className="classroom-count">{[...classes.owned,...classes.joined].length}</span></div>{![...classes.owned,...classes.joined].length ? <p className="adaptive-note">У тебя пока нет классов.</p> : <div className="learning-subjects">{[...classes.owned.map(x=>({...x,owner:true})),...classes.joined].map(item=><button key={item.id} type="button" className="learning-subject-button" disabled={item.status==='pending'} onClick={()=>{setSelected(item.id);setInvite(null);}}>{item.title} · {item.grade} класс {item.owner?'· учитель':item.status==='pending'?'· ожидает подтверждения':'· ученик'}</button>)}</div>}</section>
          {user.accountType!=='teacher' && <section className="adaptive-theory classroom-card"><h2>Вступить в класс</h2><p>После подтверждения заявки учитель увидит результаты назначенных им работ.</p><form className="classroom-form" onSubmit={e=>{e.preventDefault();void run(async()=>{const result=await req('join',{method:'POST',body:{code}});setCode('');await refreshClasses();setNotice(result.status==='active'?'Ты уже в классе.':'Заявка отправлена учителю.');});}}><label>Код приглашения<input value={code} onChange={e=>setCode(e.target.value)} autoComplete="off" required maxLength={100}/></label><button className="ah-btn ah-btn--soft" disabled={busy}>Отправить заявку</button></form></section>}
          {classes.isTeacher && <section className="adaptive-theory classroom-card"><h2>Создать класс</h2><form className="classroom-form" onSubmit={e=>{e.preventDefault();void run(async()=>{const result=await req('classes',{method:'POST',body:{title,grade:Number(grade)}});setInvite(result);setTitle('');await refreshClasses();});}}>
            <label>Название<input value={title} onChange={e=>setTitle(e.target.value)} placeholder="Например, 9А" required maxLength={100}/></label><label>Класс<select value={grade} onChange={e=>setGrade(e.target.value)}>{[7,8,9,10,11].map(n=><option key={n} value={n}>{n}</option>)}</select></label><button className="ah-btn ah-btn--primary" disabled={busy}>Создать</button></form></section>}
          {invite && <section className="adaptive-theory"><strong>Код приглашения</strong><p><code>{invite.code}</code></p><p>Сохрани и передай ученикам: код показан один раз и действует 7 дней.</p></section>}
          </div>
          <section className="classroom-card classroom-placeholder"><p className="adaptive-note">Учитель назначает работу, а ученик занимается в своём темпе.</p><h2>Домашние задания</h2><p>Выбери класс слева, чтобы увидеть назначенные работы и результаты.</p></section>
        </div>}
        {selected && <><button className="ah-link classroom-back" onClick={()=>{setSelected('');setWork(null);setReport(null);setInvite(null);}}>← Все классы</button><h2>{current?.title} · {current?.grade} класс</h2>
          {owned && <><section className="adaptive-theory"><div className="classroom-heading"><h3>Ученики и заявки</h3><button type="button" className="ah-btn ah-btn--soft" disabled={busy} onClick={()=>void run(async()=>{setInvite(await req('invite',{method:'POST',body:{classId:selected}}));})}>Новый код</button></div>
            {invite && <p>Код на 7 дней: <code>{invite.code}</code> — сохрани его сейчас.</p>}
            {!members.length ? <p>Пока нет заявок.</p> : <ul className="classroom-list">{members.map(member=><li key={member.id}><span>{member.display_name || member.username} · {member.status==='pending'?'заявка':'в классе'}</span>{<span className="classroom-actions">{(member.status==='pending'?[['approve','Принять'],['reject','Отклонить']]:[['remove','Исключить']]).map(([decision,label])=><button key={decision} type="button" className="ah-btn ah-btn--soft" disabled={busy} onClick={()=>void run(async()=>{await req('members',{method:'POST',body:{classId:selected,userId:member.id,decision}});await refreshClass(selected);})}>{label}</button>)}</span>}</li>)}</ul>}</section>
            <section className="adaptive-theory"><h3>{editing?'Изменить состав работы':'Назначить работу'}</h3><p>Выбери тему и оставь отмеченными нужные задания.</p>
              {!editing && <><label className="classroom-field">Название<input value={workTitle} maxLength={150} onChange={e=>setWorkTitle(e.target.value)} placeholder="Например, линейные уравнения"/></label><label className="classroom-field">Тип<select value={kind} onChange={e=>setKind(e.target.value)}><option value="lesson">Урок</option><option value="homework">Домашнее задание</option></select></label></>}
              <label className="classroom-field">Тема<select value={skill} disabled={!!editing} onChange={e=>setSkill(e.target.value)}><option value="">Выбери тему</option>{subjects.map(subject=><optgroup key={subject.id} label={subject.title}>{skills.filter(s=>selectedSubject(s)===subject.id).map(s=><option key={s.id} value={s.id}>{s.title}</option>)}</optgroup>)}</select></label>
              {skill && !materials.length && <p>Нет доступных заданий.</p>}<div className="classroom-materials">{materials.map(item=><label className="adaptive-choice" key={item.id}><input type="checkbox" checked={checked.includes(item.id)} onChange={e=>setChecked(e.target.checked?[...checked,item.id]:checked.filter(id=>id!==item.id))}/><span><CourseText>{item.content.prompt}</CourseText></span></label>)}</div>
              <div className="classroom-actions"><button type="button" className="ah-btn ah-btn--primary" disabled={busy || !skill || !checked.length || (!editing && !workTitle.trim())} onClick={()=>void run(async()=>{await req('assignments',{method:editing?'PUT':'POST',body:editing?{classId:selected,assignmentId:editing,materialIds:checked}:{classId:selected,skillId:skill,title:workTitle,kind,materialIds:checked}});setWorkTitle('');setSkill('');setEditing('');setWork(null);await refreshClass(selected);setNotice('Работа сохранена.');})}>{editing?'Сохранить состав':'Назначить классу'}</button>{editing && <button type="button" className="ah-btn ah-btn--soft" onClick={()=>{setEditing('');setSkill('');setWork(null);}}>Отмена</button>}</div>
            </section></>}
          <section><h3>Работы класса</h3>{!works.length ? <p className="adaptive-note">Работ пока нет.</p> : <ul className="classroom-list">{works.map(item=><li key={item.id}><span><strong>{item.title}</strong> · {item.kind==='homework'?'Домашнее задание':'Урок'} · {item.item_count} заданий</span><span className="classroom-actions"><button className="ah-btn ah-btn--soft" onClick={()=>void run(()=>openWork(item.id))}>Открыть</button>{owned && <button className="ah-btn ah-btn--soft" onClick={()=>void run(()=>showReport(item.id))}>Результаты</button>}</span></li>)}</ul>}</section>
          {work && <section className="classroom-work"><h3>{work.assignment.title}</h3>{owned && <button className="ah-btn ah-btn--soft" onClick={()=>{setEditing(work.assignment.id);setSkill(work.assignment.skill_id);setChecked(work.items.map(item=>item.id));}}>Выбрать задания</button>}
            {work.learning?.status==='locked' && <p>Сначала закрепи основы: {work.learning.blockedBy.map(item=>item.title).join(', ')}.</p>}
            {work.learning?.status==='ready' && work.learning.items.filter(item=>item.kind==='lesson' || item.kind==='example').map(item=><section className="adaptive-theory" key={item.id}><strong>{item.kind==='lesson'?'Объяснение':'Пример'}</strong><p><CourseText>{item.content.text}</CourseText></p></section>)}
            {(owned || work.learning?.status!=='locked') && work.items.map(item=>!item.available ? <p role="status" key={item.id}>Задание изменилось. Учителю нужно пересоздать работу.</p> : owned ? <p key={item.id}><CourseText>{item.content.prompt}</CourseText></p> : <div key={item.id}>{work.completed.some(row=>row.material_id===item.id) && <p className="adaptive-note">Ответ уже отправлен — можно попробовать ещё раз.</p>}<Exercise item={item} api={api} userId={user.id} assignmentId={work.assignment.id}/></div>)}
          </section>}
          {report && <section className="adaptive-theory"><h3>Результаты: {report.assignment.title}</h3><ul>{report.members.map(member=><li key={member.id}>{member.display_name || member.username}: {member.completed} из {member.total} · {member.completed===member.total && member.total>0?'завершено':'в работе'}</li>)}</ul><h4>Частые ошибки</h4>{report.mistakes.length ? <ul>{report.mistakes.map(item=><li key={item.id}><CourseText>{item.prompt}</CourseText> — ошибок: {item.mistakes}</li>)}</ul> : <p>Пока нет ошибок в этой работе.</p>}</section>}
        </>}
      </>}
    </>}
  </div>;
}
export function mountClassroom(element,options){const root=createRoot(element);root.render(<Classroom {...options}/>);return {destroy:()=>root.unmount()};}
