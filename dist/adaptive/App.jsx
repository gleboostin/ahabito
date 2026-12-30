import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { adaptiveRequest, blockLabels, CourseAvailability, CoursePicker, PlanCard, useAdaptiveCourses } from './Plan.jsx';
import { createTaskClock } from './timing.js';
import { CourseAnswer, CourseText, QuestionContext } from './RichContent.jsx';

const statuses = { locked: 'Заблокировано', in_progress: 'В процессе', mastered: 'Освоено' };
const publicError = error => error?.status === 401 ? 'Сессия закончилась. Войди снова.'
  : error?.status ? error.message : 'Не удалось связаться с сервером. Попробуй ещё раз.';
const getZone = () => encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Bishkek');

function MasteryMap({ map }) {
  return <div className="adaptive-map">
    <p className="adaptive-note">Проверено {map.measured} из {map.total}. Следующие темы открываются после освоения нужных навыков на {map.threshold}%.</p>
    {map.modules.map(module => <section key={module.id} className="adaptive-map__module" aria-labelledby={`adaptive-module-${module.id}`}>
      <h2 id={`adaptive-module-${module.id}`}>{module.title}</h2>
      <ul className="adaptive-map__list">{module.topics.map(topic => (
        <li key={topic.id} className="adaptive-map__topic">
          {!(topic.skills.length === 1 && topic.skills[0].title === topic.title) && <h3>{topic.title}</h3>}
          <ul>{topic.skills.map(skill => <li key={skill.id} className="adaptive-skill">
            <div className="adaptive-skill__head">
              <strong>{skill.title}</strong>
              <span className={`adaptive-skill__status is-${skill.status}`}>
                {skill.status === 'locked' && <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><rect x="5" y="10" width="14" height="11" rx="2" /><path d="M8 10V7a4 4 0 1 1 8 0v3" /></svg>}
                {statuses[skill.status]}
              </span>
            </div>
            {skill.status === 'locked' && <p>Сначала: {skill.blockedBy.map(item => item.title).join(', ')}.</p>}
            {skill.status !== 'locked' && (skill.score === null
              ? <p>Ещё не проверен</p> : <div className="adaptive-skill__meter">
                <progress className="adaptive-meter" max={100} value={skill.score} aria-label={`Мастерство: ${skill.title}`} />
                <span>{Math.floor(skill.score)}%</span>
              </div>)}
            {skill.needsRecovery && <p>Назначен короткий разбор</p>}
          </li>)}</ul>
        </li>
      ))}</ul>
    </section>)}
  </div>;
}

// Skill theory is plain text: the first paragraph is the short rule, and any
// further blank-line separated blocks are worked guides shown on demand.
export function Theory({ theory }) {
  if (!theory) return null;
  const [summary, ...guides] = String(theory.text ?? '').split(/\n\s*\n/);
  return <aside className="adaptive-theory" aria-label="Краткая теория">
    <strong>{theory.title}</strong><p><CourseText>{summary}</CourseText></p>
    {guides.length > 0 && <details className="adaptive-theory__guides">
      <summary>Подробные разборы ({guides.length})</summary>
      {guides.map((guide, index) => <section className="adaptive-theory__guide" key={index}>
        {guide.split('\n').map((line, row) => <p key={row}><CourseText>{line}</CourseText></p>)}
      </section>)}
    </details>}
  </aside>;
}

function DiagnosticResult({ result, finalAnswer, busy, onContinue }) {
  const heading = useRef(null);
  useEffect(() => { heading.current?.focus(); }, []);
  return <section className="adaptive-result ah-panel" aria-labelledby="adaptive-result-title">
    <div><h2 id="adaptive-result-title" ref={heading} tabIndex={-1}>Диагностика завершена</h2>
      <p className="adaptive-note">{result.correct} из {result.answered} верных ответов · Проверено {result.measured} из {result.total} навыков</p></div>
    <div><h3>Уже освоено</h3>
      {result.mastered.length ? <ul>{result.mastered.map(skill => <li key={skill.id}>{skill.title} · {Math.floor(skill.score)}%</li>)}</ul>
        : <p>Пока ни один проверенный навык не достиг {result.threshold}%. План начнётся с нужной основы.</p>}</div>
    <div><h3>С чего начать</h3>
      <p>{result.nextSkill?.title ?? 'Основы подтверждены. План предложит повторение, когда придёт срок.'}</p></div>
    {finalAnswer?.explanation?.length > 0 && <details><summary>Разбор последнего ответа</summary>
      <ol>{finalAnswer.explanation.map((step, index) => <li key={index}><CourseText>{step}</CourseText></li>)}</ol></details>}
    <button type="button" className="ah-btn ah-btn--primary" disabled={busy} onClick={onContinue}>Перейти к плану на сегодня</button>
  </section>;
}

function Question({ task, diagnostic, feedback, busy, error, onSubmit, onNext }) {
  const [answer, setAnswer] = useState('');
  const [clock] = useState(() => createTaskClock({ visible: !document.hidden, resumed: task.resumed }));
  const [timing, setTiming] = useState(() => clock.read());
  const heading = useRef(null);
  const next = useRef(null);
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    if (feedback) { next.current?.focus({ preventScroll: true }); return undefined; }
    const update = () => setTiming(clock.read());
    const onVisibility = () => { clock.setVisible(!document.hidden); update(); };
    document.addEventListener('visibilitychange', onVisibility);
    onVisibility();
    const interval = window.setInterval(update, 500);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [clock, feedback]);
  const minutes = Math.floor(timing.seconds / 60);
  const seconds = String(Math.floor(timing.seconds) % 60).padStart(2, '0');
  return <section className="adaptive-task ah-panel" aria-label={diagnostic ? 'Входная диагностика' : 'Тренировочная задача'}>
    <div className="adaptive-task__meta">
      <span>{diagnostic ? `Вопрос ${diagnostic.answered + 1} из ${diagnostic.targetCount}` : blockLabels[task.block]}</span>
      <span className="adaptive-time">
        <span className="adaptive-timer" role="timer" aria-label="Время решения">{minutes}:{seconds}</span>
        {!feedback && timing.interrupted && <small>{timing.paused ? 'Пауза' : 'Темп не учитывается'}</small>}
      </span>
    </div>
    {diagnostic && <progress className="adaptive-meter" max={diagnostic.targetCount} value={feedback?.diagnostic?.answered ?? diagnostic.answered} aria-label="Вопросов диагностики пройдено" />}
    <QuestionContext context={task.question.context} />
    <h2 ref={heading} tabIndex={-1}><CourseText>{task.question.prompt}</CourseText></h2>
    {!feedback && <Theory theory={task.theory} />}
    {feedback ? <>
      <div className={`adaptive-feedback ${feedback.correct ? 'is-correct' : ''}`} aria-live="polite">
        <strong>{feedback.correct ? 'Верно' : <>Ответ: <CourseAnswer value={feedback.expectedAnswer} /></>}</strong>
        {feedback.explanation?.length > 0 && <ol>{feedback.explanation.map((step, index) => <li key={index}><CourseText>{step}</CourseText></li>)}</ol>}
        {!diagnostic && <p>Мастерство по навыку · {Math.floor(feedback.masteryScore)}%</p>}
      </div>
      {feedback.theory && <>
        <p className="adaptive-note">Короткий разбор и закрепление · {feedback.recovery?.correctStreak ?? 0} из 3</p>
        <Theory theory={feedback.theory} />
      </>}
      <button ref={next} type="button" className="ah-btn ah-btn--primary" disabled={busy} onClick={onNext}>Следующее задание</button>
    </> : <form className="adaptive-response" onSubmit={event => {
      event.preventDefault();
      if (typeof answer === 'number' || answer.trim()) onSubmit(answer, clock.read().interrupted || document.hidden);
    }}>
      {task.question.answerType === 'choice'
        ? <fieldset><legend className="sr-only">Выбери ответ</legend>
          {task.question.options.map((option, index) => <label className="adaptive-choice" key={index}>
            <input type="radio" name="adaptive-answer" checked={answer === index} disabled={busy} onChange={() => setAnswer(index)} />
            <span><CourseText>{option}</CourseText></span>
          </label>)}
        </fieldset>
        : <label className="adaptive-response__field"><span>Ответ</span>
          <input value={answer} onChange={event => setAnswer(event.target.value)} disabled={busy}
            maxLength={128} autoComplete="off" enterKeyHint="done" />
        </label>}
      <button type="submit" className="ah-btn ah-btn--primary" disabled={busy || typeof answer === 'string' && !answer.trim()}>
        {busy ? 'Проверяем…' : 'Проверить ответ'}
      </button>
    </form>}
    {error && <p className="adaptive-error" role="alert">{publicError(error)}</p>}
  </section>;
}

function CourseWorkspace({ api, userId, course, mapPage }) {
  const [plan, setPlan] = useState(null);
  const [map, setMap] = useState(null);
  const [task, setTask] = useState(null);
  const [diagnostic, setDiagnostic] = useState(null);
  const [feedback, setFeedback] = useState(null);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(true);
  const request = useRef(null);
  const pendingAnswer = useRef(null);

  function call(endpoint, signal, body) {
    return adaptiveRequest(api, userId, endpoint, { courseId: course.id, signal, ...(body ? { method: 'POST', body } : {}) });
  }

  function run(action) {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setError(null);
    setBusy(true);
    action(controller.signal).catch(problem => {
      if (!controller.signal.aborted) setError(problem);
    }).finally(() => {
      if (request.current === controller) {
        request.current = null;
        setBusy(false);
      }
    });
  }

  async function refresh(signal) {
    if (mapPage) {
      const data = await call('progress-map', signal);
      if (!signal.aborted) setMap(data);
    } else {
      const data = await call('daily-plan', signal);
      if (!signal.aborted) setPlan(data);
    }
  }

  useEffect(() => {
    if (userId) run(refresh);
    return () => {
      request.current?.abort();
      request.current = null;
    };
  }, [userId, course.id, mapPage]);

  function nextTask(mode = task?.mode) {
    run(async signal => {
      if (mode === 'placement' || plan?.status === 'diagnostic_required') {
        const data = await call(`diagnostic?timeZone=${getZone()}`, signal);
        if (signal.aborted) return;
        setDiagnostic(data.status === 'active' ? data : null);
        setTask(data.task ?? null);
        if (data.status === 'completed') setResult(data.result);
      } else {
        const data = await call('next-task', signal);
        if (signal.aborted) return;
        setTask(data.status === 'ready' ? data : null);
        setDiagnostic(null);
        if (data.status !== 'ready') await refresh(signal);
      }
      if (!signal.aborted) { setFeedback(null); pendingAnswer.current = null; }
    });
  }

  function submit(answer, timingInterrupted) {
    if (request.current || !task) return;
    const submission = pendingAnswer.current?.assignmentId === task.assignmentId && pendingAnswer.current.answer === answer
      ? pendingAnswer.current
      : { assignmentId: task.assignmentId, submissionId: globalThis.crypto.randomUUID(), answer, timingInterrupted };
    if (timingInterrupted) submission.timingInterrupted = true;
    pendingAnswer.current = submission;
    run(async signal => {
      const response = await call(diagnostic ? 'diagnostic/answer' : 'submit', signal, submission);
      if (signal.aborted) return;
      setFeedback(response);
      if (response.diagnostic?.result) {
        setResult(response.diagnostic.result);
        setTask(null);
        setDiagnostic(null);
      }
    });
  }

  function leaveTask() {
    run(async signal => {
      await refresh(signal);
      if (!signal.aborted) { setTask(null); setDiagnostic(null); setFeedback(null); setResult(null); pendingAnswer.current = null; }
    });
  }

  const canStart = plan?.status === 'ready' || plan?.status === 'diagnostic_required';
  return <>
    {mapPage ? (map ? <MasteryMap map={map} /> : busy ? <p role="status">Загружаем карту…</p> : null)
      : result ? <DiagnosticResult result={result} finalAnswer={feedback} busy={busy} onContinue={leaveTask} />
      : task ? <>
        <button type="button" className="adaptive-back ah-link" disabled={busy} onClick={leaveTask}>К плану</button>
        <Question key={task.assignmentId} task={task} diagnostic={diagnostic} feedback={feedback} busy={busy}
          error={error} onSubmit={submit} onNext={() => nextTask()} />
        {['submission_conflict', 'assignment_closed', 'assignment_not_found'].includes(error?.code) &&
          <button type="button" className="ah-btn ah-btn--soft" disabled={busy} onClick={() => nextTask()}>Открыть текущее задание</button>}
      </> : <PlanCard plan={plan} loading={busy && !plan} action={<div className="adaptive-plan__actions">
        {canStart && <button type="button" className="ah-btn ah-btn--primary" disabled={busy} onClick={() => nextTask()}>
          {plan.status === 'diagnostic_required' ? plan.diagnosticStatus === 'active' ? 'Продолжить диагностику' : 'Начать диагностику'
            : plan.hasOpenTask ? 'Продолжить тренировку' : 'Начать тренировку'}
        </button>}
        {plan?.diagnosticStatus === 'completed' && <button type="button" className="ah-btn ah-btn--soft" disabled={busy}
          onClick={() => nextTask('placement')}>Результат диагностики</button>}
      </div>} />}
    {error && !task && <div className="adaptive-error" role="alert"><p>{publicError(error)}</p>
      {error.status === 401 ? <a href="#auth" className="ah-link">Войти</a>
        : <button type="button" className="ah-btn ah-btn--soft" disabled={busy} onClick={result ? leaveTask : () => run(refresh)}>Обновить</button>}
    </div>}
  </>;
}

function AdaptiveApp({ api, user, route }) {
  const mapPage = route === 'adaptive/map';
  const selection = useAdaptiveCourses(api, user?.id);
  return <div className="adaptive-practice">
    <header className="adaptive-practice__header">
      <a className="ah-link" href="#today">Главная</a>
      <h1>Адаптивная практика</h1>
      <div className="adaptive-practice__tools">
        <nav className="adaptive-tabs" aria-label="Разделы адаптивной практики">
          <a href="#adaptive" aria-current={!mapPage ? 'page' : undefined}>Тренировка</a>
          <a href="#adaptive/map" aria-current={mapPage ? 'page' : undefined}>Карта навыков</a>
        </nav>
        <CoursePicker selection={selection} />
      </div>
    </header>
    {selection.error && <div className="adaptive-error" role="alert"><p>{publicError(selection.error)}</p>
      {!selection.course && <button type="button" className="ah-btn ah-btn--soft" onClick={selection.reload}>Обновить</button>}</div>}
    {!user ? <section className="ah-panel adaptive-guest"><p>Войди, чтобы сохранять ответы и продолжать тренировку на любом устройстве.</p>
      <a href="#auth" className="ah-btn ah-btn--primary">Войти</a></section>
      : selection.loading ? <p role="status">Загружаем курсы…</p>
      : selection.course?.status === 'draft' ? <CourseAvailability course={selection.course} />
      : selection.course && <CourseWorkspace key={selection.course.id} api={api} userId={user.id} course={selection.course} mapPage={mapPage} />}
  </div>;
}

export function mountAdaptive(element, options) {
  const root = createRoot(element);
  root.render(<AdaptiveApp {...options} />);
  return { destroy: () => root.unmount() };
}
