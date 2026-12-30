import { skills } from './adaptive.js';
import { orderedCourseLessons, lessonReady } from './curriculum.js';

const diagnosticStatuses = new Set(['unseen', 'uncertain', 'gap', 'ready', 'unlearned']);
const comfortable = status => ['ready', 'practiced', 'retained'].includes(status);
const validGrade = grade => [7, 8, 9, 10, 11].includes(grade);

function evidenceFor(progress, lesson, after) {
  const course = progress?.courseEvidence;
  const validCourse = [1, 2].includes(course?.version) && Number.isFinite(course.at) && course.at > after
    && Number.isInteger(course.total) && course.total >= 6
    && Number.isInteger(course.correct) && course.correct >= 0 && course.correct <= course.total
    && Number.isInteger(course.helped) && course.helped >= 0 && course.helped <= course.total;
  const evidence = progress?.evidence;
  const validLegacy = !(!evidence || !Number.isFinite(evidence.at) || evidence.at <= after
      || evidence.total !== lesson.questions.length || !Number.isInteger(evidence.correct)
      || evidence.correct < 0 || evidence.correct > evidence.total
      || !Number.isInteger(evidence.helped) || evidence.helped < 0 || evidence.helped > evidence.total
      || !['base', 'review'].includes(evidence.bank) || !['learn', 'review'].includes(evidence.mode));
  if (validCourse && (!validLegacy || course.at >= evidence.at)) {
    return { ...course, independent: course.correct === course.total && course.helped === 0 };
  }
  if (!validLegacy) return null;
  return { ...evidence, independent: evidence.correct === evidence.total && evidence.helped === 0 };
}

/** A route is a queue of learning actions, never a list of automatically awarded completions. */
export function buildPersonalPlan(state, lessons, learner, subjectOverride) {
  const grade = validGrade(learner?.profile?.grade) ? learner.profile.grade : validGrade(state?.grade) ? state.grade : 7;
  const focus = ['algebra', 'geometry'].includes(subjectOverride) ? subjectOverride
    : ['algebra', 'geometry'].includes(learner?.profile?.focus) ? learner.profile.focus : 'both';
  const assessment = [2, 3].includes(learner?.assessment?.version) && learner.assessment.grade === grade
    ? learner.assessment : null;
  const assessedAt = Number.isFinite(assessment?.completedAt) ? assessment.completedAt : 0;
  const records = new Map((assessment?.skills ?? []).map(record => [record.id, record]));
  const lessonMap = new Map(lessons.filter(lesson => lesson.grade <= grade).map(lesson => [lesson.id, lesson]));
  const skillMap = new Map(skills.filter(skill => skill.grade <= grade).map(skill => [skill.id, skill]));
  const selected = skill => focus === 'both' || skill.subject === focus;
  const relevant = new Set();
  function includePrerequisites(id) {
    if (relevant.has(id) || !skillMap.has(id)) return;
    relevant.add(id);
    for (const prerequisite of skillMap.get(id).prerequisites) includePrerequisites(prerequisite);
  }
  for (const skill of skillMap.values()) if (selected(skill)) includePrerequisites(skill.id);

  const evidenceMap = new Map();
  for (const lesson of lessonMap.values()) {
    const evidence = evidenceFor(state?.progress?.[lesson.id], lesson, assessedAt);
    if (evidence) evidenceMap.set(lesson.id, evidence);
  }
  const knowledge = [...skillMap.values()].filter(skill => relevant.has(skill.id)).map(skill => {
    const record = records.get(skill.id);
    const diagnosticStatus = diagnosticStatuses.has(record?.status) ? record.status : 'unseen';
    const mapped = skill.lessonIds.map(id => lessonMap.get(id)).filter(Boolean);
    const evidence = mapped.map(lesson => evidenceMap.get(lesson.id)).filter(Boolean);
    const independent = evidence.filter(item => item.independent).length;
    const allIndependent = mapped.length > 0 && independent === mapped.length;
    const allRetained = allIndependent && mapped.every(lesson => {
      const retained = state?.progress?.[lesson.id]?.retentionEvidence;
      return retained?.independent === true && retained.correct === retained.total && retained.helped === 0
        && retained.total === lesson.questions.length && retained.mode === 'review' && retained.bank === 'review'
        && retained.at > assessedAt && retained.at <= evidenceMap.get(lesson.id).at;
    });
    const failed = evidence.some(item => item.correct < item.total);
    const helped = evidence.some(item => item.helped > 0);
    const status = allRetained ? 'retained' : allIndependent ? 'practiced'
      : failed ? 'gap' : helped ? 'uncertain' : diagnosticStatus;
    return {
      id: skill.id, title: skill.title, grade: skill.grade, subject: skill.subject,
      prerequisites: [...skill.prerequisites], lessonIds: mapped.map(lesson => lesson.id),
      status, diagnosticStatus, correct: record?.correct ?? 0, total: record?.total ?? 0,
      independentLessons: independent, lessonTotal: mapped.length,
      origin: allIndependent || failed || helped ? 'practice'
        : record?.total > 0 || diagnosticStatus === 'unlearned' ? 'diagnostic' : 'unseen',
    };
  });
  const knowledgeMap = new Map(knowledge.map(item => [item.id, item]));
  const lessonSkills = new Map();
  for (const skill of skillMap.values()) {
    for (const id of skill.lessonIds) {
      if (!lessonSkills.has(id)) lessonSkills.set(id, []);
      lessonSkills.get(id).push(skill.id);
    }
  }
  const steps = [];
  const addedLessons = new Set();
  const visitedSkills = new Set();
  const visiting = new Set();
  const courseRanks = new Map(orderedCourseLessons(lessons).map((lesson, index) => [lesson.id, index]));
  const skillRank = skill => Math.min(...skill.lessonIds.map(id => courseRanks.get(id) ?? Infinity));

  function addLesson(lesson, skill, dependencyTitle = '') {
    if (!lesson || addedLessons.has(lesson.id)) return;
    const item = skill ? knowledgeMap.get(skill.id) : null;
    const isEarlier = lesson.grade < grade || (focus !== 'both' && lesson.subject !== focus);
    const after = ['gap', 'uncertain', 'unlearned'].includes(item?.diagnosticStatus) ? assessedAt : 0;
    if (isEarlier ? evidenceMap.get(lesson.id)?.independent : lessonReady(state?.progress?.[lesson.id], lesson, after)) return;
    const needsCheck = isEarlier && item && ['unseen', 'uncertain'].includes(item.status);
    const kind = needsCheck ? 'check' : isEarlier ? 'foundation'
      : state?.progress?.[lesson.id]?.completedAt ? 'practice' : 'current';
    let reason;
    if (item?.status === 'gap') {
      reason = item.origin === 'practice'
        ? `В заданиях по теме «${item.title}» были ошибки. Повтори правило и реши ещё раз.`
        : item.total > 0 ? `В тесте были ошибки по теме «${item.title}». Повтори её перед следующими уроками.`
        : `По ответам теста тема «${item.title}» пока не усвоена: на ней строятся темы, где были ошибки.`;
    } else if (item?.status === 'unlearned') {
      reason = `Ты отметил, что ещё не изучал тему «${item.title}». Начни с теории и примера.`;
    } else if (needsCheck) {
      reason = item.status === 'unseen'
        ? `Тема «${item.title}» ещё не проверена. Реши задания по ней.`
        : `По ответам пока нельзя оценить знание темы «${item.title}». Нужны ещё задания.`;
    } else {
      reason = `Тема программы ${grade} класса: теория и задачи.`;
    }
    if (lesson.grade < grade) reason += ` Это материал ${lesson.grade} класса.`;
    if (dependencyTitle) reason += ` Эта тема нужна для изучения «${dependencyTitle}».`;
    addedLessons.add(lesson.id);
    steps.push({ lessonId: lesson.id, skillId: skill?.id ?? null, kind, reason });
  }

  function needsFoundation(id, forceUnknown = false, path = new Set()) {
    if (path.has(id)) return false;
    const skill = skillMap.get(id), item = knowledgeMap.get(id);
    if (!skill || (skill.grade === grade && selected(skill)) || comfortable(item?.status)) return false;
    if (['gap', 'unlearned'].includes(item?.status) || item?.status === 'uncertain' && item.origin !== 'unseen') return true;
    if (forceUnknown) return true;
    const nextPath = new Set(path).add(id);
    return skill.prerequisites.some(prerequisite => needsFoundation(prerequisite, false, nextPath));
  }

  function addFoundation(id, dependencyTitle, forceUnknown = false) {
    const skill = skillMap.get(id);
    if (!skill || visitedSkills.has(id) || visiting.has(id) || !needsFoundation(id, forceUnknown)) return;
    visiting.add(id);
    // Unknown ancestors are checked only when repairing a specific demonstrated difficulty.
    // Current-grade subjects remain in chapter order; a broad diagnostic skill cannot pull
    // a later paragraph (e.g. triangle angles) ahead of the chapter that introduces it.
    const prerequisites = skill.prerequisites.map(id => skillMap.get(id)).filter(Boolean)
      .sort((a, b) => a.grade - b.grade || a.subject.localeCompare(b.subject)
        || skillRank(a) - skillRank(b));
    for (const prerequisite of prerequisites) addFoundation(prerequisite.id, skill.title, true);
    for (const lesson of orderedCourseLessons(skill.lessonIds.map(id => lessonMap.get(id)).filter(Boolean))) {
      addLesson(lesson, skill, dependencyTitle);
    }
    visitedSkills.add(id);
    visiting.delete(id);
  }

  const currentLessons = orderedCourseLessons(lessons, { grade, subject: focus });
  // Current-grade topics the knowledge test confirmed are kept, but after the
  // topics the learner still needs, so the route starts where help is needed.
  const known = [];
  const testConfirmed = lesson => assessment?.version === 3 && !state?.progress?.[lesson.id]?.completedAt
    && (lessonSkills.get(lesson.id) ?? []).some(id => knowledgeMap.get(id)?.status === 'ready' && knowledgeMap.get(id)?.diagnosticStatus === 'ready');
  for (const lesson of currentLessons) {
    if (testConfirmed(lesson)) { known.push(lesson); continue; }
    const mappedSkills = (lessonSkills.get(lesson.id) ?? []).map(id => skillMap.get(id));
    const item = knowledgeMap.get(mappedSkills[0]?.id);
    const after = ['gap', 'uncertain', 'unlearned'].includes(item?.diagnosticStatus) ? assessedAt : 0;
    if (lessonReady(state?.progress?.[lesson.id], lesson, after)) continue;
    for (const skill of mappedSkills) {
      for (const prerequisite of skill.prerequisites) addFoundation(prerequisite, lesson.title);
    }
    addLesson(lesson, mappedSkills[0]);
  }
  for (const lesson of known) {
    if (addedLessons.has(lesson.id)) continue;
    addedLessons.add(lesson.id);
    const skill = knowledgeMap.get((lessonSkills.get(lesson.id) ?? [])[0]);
    steps.push({ lessonId: lesson.id, skillId: skill?.id ?? null, kind: 'known',
      reason: `Тест показал, что тема «${skill?.title ?? lesson.title}» тебе знакома. Её можно пройти быстрее или вернуться к ней позже.` });
  }
  const assessed = knowledge.filter(item => item.total > 0 || item.diagnosticStatus === 'unlearned' || (assessment?.version === 3 && item.diagnosticStatus !== 'unseen')).length;
  return {
    grade, focus, personalized: true, steps,
    recommended: steps.map(step => lessonMap.get(step.lessonId)),
    knowledge,
    coverage: { assessed, total: knowledge.length, percent: knowledge.length ? Math.round(assessed / knowledge.length * 100) : 0 },
  };
}

/** Subject choice changes the queue, never completion history or the diagnostic profile. */
export function buildSubjectPlans(state, lessons, learner) {
  return {
    algebra: buildPersonalPlan(state, lessons, learner, 'algebra'),
    geometry: buildPersonalPlan(state, lessons, learner, 'geometry'),
  };
}
