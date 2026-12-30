import React, { useEffect, useRef, useState } from 'react';

export const blockLabels = { review: 'Разминка', focus: 'Основной фокус', gap: 'Работа над ошибками' };

export function adaptiveRequest(api, userId, endpoint, { courseId, ...options } = {}) {
  const url = new URL('/api/adaptive/' + endpoint, window.location.origin);
  if (courseId) url.searchParams.set('courseId', courseId);
  return api(url.pathname + url.search, { ...options, headers: { 'X-Account-Id': userId } });
}

export function useAdaptiveCourses(api, userId) {
  const [state, setState] = useState(null);
  const [changing, setChanging] = useState(false);
  const [retry, setRetry] = useState(0);
  const mutation = useRef(null);
  useEffect(() => {
    if (!userId) return undefined;
    const controller = new AbortController();
    setChanging(false);
    adaptiveRequest(api, userId, 'courses', { signal: controller.signal })
      .then(data => { if (!controller.signal.aborted) setState({ data, userId }); })
      .catch(error => { if (!controller.signal.aborted) setState({ error, userId }); });
    return () => {
      controller.abort();
      mutation.current?.abort();
      mutation.current = null;
    };
  }, [api, userId, retry]);

  const current = state?.userId === userId ? state : null;
  const course = current?.data?.courses.find(item => item.id === current.data.selectedCourseId);

  async function select(courseId) {
    if (!userId || !courseId || courseId === course?.id || mutation.current || !current?.data) return;
    const controller = new AbortController();
    mutation.current = controller;
    setChanging(true);
    setState({ data: current.data, userId });
    try {
      const data = await adaptiveRequest(api, userId, 'courses', { signal: controller.signal, method: 'PUT', body: { courseId } });
      if (!controller.signal.aborted) setState({ data, userId });
    } catch (error) {
      if (!controller.signal.aborted) setState({ data: current.data, error, userId });
    } finally {
      if (mutation.current === controller) {
        mutation.current = null;
        setChanging(false);
      }
    }
  }
  return { course, courses: current?.data?.courses ?? [], error: current?.error, loading: !!userId && !current,
    changing, select, reload: () => { setState(null); setRetry(value => value + 1); } };
}

export function CoursePicker({ selection }) {
  if (!selection.courses.length) return null;
  return <label className="adaptive-course-select">
    <span className="sr-only">Курс</span>
    <select value={selection.course?.id ?? ''} disabled={selection.changing} aria-busy={selection.changing || undefined}
      onChange={event => void selection.select(event.target.value)}>
      {selection.courses.map(course => <option value={course.id} key={course.id}>
        {course.title}{course.status === 'draft' ? ' · скоро' : ''}
      </option>)}
    </select>
  </label>;
}

const courseLinks = {
  'algebra-basics': '#subject/algebra', ort: '#exam/ort', geometry: '#subject/geometry',
  'sat-verbal': '#exam/sat-verbal', ielts: '#exam/ielts', nct: '#exam/nct',
};

export function CourseAvailability({ course }) {
  return <div className="adaptive-unavailable">
    <p className="adaptive-note">Адаптивные задания для этого курса готовятся.</p>
    {courseLinks[course.id] && <a className="ah-link" href={courseLinks[course.id]}>Открыть раздел курса</a>}
  </div>;
}

export function PlanCard({ plan, loading, error, action, coursePicker, titleId = 'adaptive-plan-title' }) {
  const done = plan?.completed ?? 0;
  const maximum = plan?.target ?? 10;
  return <section className="adaptive-plan ah-panel" aria-labelledby={titleId}>
    <div className="adaptive-plan__heading">
      <div><h2 id={titleId}>План на сегодня</h2>{!coursePicker && plan?.title && <p>{plan.title}</p>}</div>
      <span className="adaptive-plan__count">{done} из {maximum}</span>
    </div>
    {coursePicker}
    <div className="adaptive-plan-track">
      <progress className="sr-only" max={maximum} value={done} aria-label="Заданий выполнено" />
      <span aria-hidden="true" style={{ width: `${Math.min(100, done / maximum * 100)}%` }} />
    </div>
    {plan?.status === 'diagnostic_required' && <p className="adaptive-note">{plan.diagnosticStatus === 'active'
      ? 'Продолжи с сохранённого вопроса.' : 'Начни с 12 вопросов. По ответам подберём тренировку.'}</p>}
    {plan?.status === 'day_complete' && <p className="adaptive-note">Сегодня больше нет назначенных задач.</p>}
    {plan?.status === 'insufficient_bank' && <p className="adaptive-note">Для следующего шага пока нет подходящих заданий.</p>}
    {loading && <p className="adaptive-note" role="status">Загружаем план…</p>}
    {error && <p className="adaptive-note" role="status">{error}</p>}
    <ul className="adaptive-plan__blocks">
      {Object.entries(blockLabels).map(([id, label]) => {
        const block = plan?.blocks.find(item => item.id === id);
        const total = block ? block.completed + block.remaining : 0;
        return <li key={id}><span>{label}</span><strong>{total ? `${block.completed}/${total}` : '—'}</strong></li>;
      })}
    </ul>
    {action}
  </section>;
}

export function AdaptiveHomePlan({ api, userId }) {
  const selection = useAdaptiveCourses(api, userId);
  const courseId = selection.course?.status === 'active' ? selection.course.id : null;
  const [state, setState] = useState(null);
  useEffect(() => {
    if (!userId || !courseId) return undefined;
    const controller = new AbortController();
    adaptiveRequest(api, userId, 'daily-plan', { courseId, signal: controller.signal }).then(plan => {
      if (!controller.signal.aborted) setState({ plan, userId, courseId });
    }).catch(error => {
      if (!controller.signal.aborted) setState({ error, userId, courseId });
    });
    return () => controller.abort();
  }, [api, userId, courseId]);
  if (!userId || selection.error?.code === 'adaptive_unavailable') return null;
  const current = state?.userId === userId && state.courseId === courseId ? state : null;
  const plan = current?.plan;
  const cta = plan?.status === 'diagnostic_required' ? plan.diagnosticStatus === 'active' ? 'Продолжить диагностику' : 'Пройти диагностику'
    : plan?.status === 'day_complete' ? 'Карта навыков'
    : plan?.hasOpenTask ? 'Продолжить тренировку' : 'Начать тренировку';
  return <PlanCard plan={plan} coursePicker={selection.courses.length ? <CoursePicker selection={selection} /> : null}
    loading={selection.loading || !!courseId && !current} error={(selection.error || current?.error) ? 'Не удалось загрузить данные курса.' : null}
    action={selection.course?.status === 'draft' ? <CourseAvailability course={selection.course} />
      : selection.error && !selection.course ? <button type="button" className="ah-btn ah-btn--soft" onClick={selection.reload}>Обновить</button>
      : plan && !selection.changing && <a className="ah-btn ah-btn--primary"
        href={plan.status === 'day_complete' ? '#adaptive/map' : '#adaptive'}>{cta}</a>} />;
}
