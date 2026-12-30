import { createHash, randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { HttpError, json } from '../http.js';
import { evaluateAnswer } from '../../dist/answer-check.js';
import { MAX_TIMED_SECONDS } from '../../dist/adaptive/timing.js';
import {
  applyAnswer, buildDailyPlan, DAILY_TARGET, isMastered, isUnlocked, MASTERY_THRESHOLD,
  PLACEMENT_LENGTH, recommendSkill, selectPlacementQuestion, selectPracticeQuestion,
  scheduleWeaknessReview,
} from './engine.ts';
import type { Mode, PlanBlock, PlanSlot, Progress, TopicProgress } from './engine.ts';
import { all, get, isoDay, loadBank, loadCourse, loadItem, loadProgress, localDay, timeZone, transaction } from './store.ts';
import type { BankItem, Catalog } from './store.ts';
import { courseSelection, requestedCourse, saveCourseSelection } from './courses.ts';
import { learningRead } from './learning.ts';
import { transferAdaptiveToLearning, transferEvidence } from './synergy.ts';
import { gradePrerequisiteProbes, gradeScopedCatalog, savedScope, scopeSelection } from './curriculum.ts';
import { materialRead, submitMaterial } from './materials.ts';
import { classroomApi } from './classrooms.ts';

type Route = 'adaptive-courses' | 'adaptive-diagnostic' | 'adaptive-diagnostic-answer' | 'adaptive-daily-plan'
  | 'adaptive-next-task' | 'adaptive-submit' | 'adaptive-progress-map'
  | 'adaptive-learning-catalog' | 'adaptive-learning-track' | 'adaptive-learning-weaknesses' | 'adaptive-learning-materials' | 'adaptive-learning-synergy' | 'adaptive-learning-selection'
  | 'adaptive-learning-next' | 'adaptive-learning-progress' | 'adaptive-learning-daily' | 'adaptive-learning-attempt'
  | `adaptive-classroom-${string}`;

interface Context {
  route: Route;
  method?: string;
  url: URL;
  user: { id: string; token_hash: string };
  body: Record<string, unknown> | null;
  now: number;
}

type Enrollment = { time_zone: string; revision: number };
type Placement = { id: string; target_count: number; bank_snapshot_json: string; result_json: string | null; status: 'active' | 'completed' };
type PlacementSnapshot = { skills:string[]; versions:[string,number][]; includePractice?:boolean; probeSkills?:string[]; scopeKey?:string|null };
type Assignment = {
  id: string; skill_id: string; question_id: string; question_version: number; placement_id: string | null;
  plan_block: PlanBlock | null; plan_study_day: number | null; recovery_topic_id: string | null;
  mode: Mode; status: 'issued' | 'submitted' | 'expired'; issued_at: number;
};
type PlacementAnswer = { skill_id: string; question_id: string; difficulty: number; correct: number; mastery_after: number };
type Attempt = { assignment_id: string; submission_id: string; payload_hash: string; feedback_json: string };
type WeaknessRow = { next_review_day: number; interval_stage: number; ease_factor: number; error_count: number };

const ENGINE_VERSION = 'elo-v1';
const error = (status: number, code: string, message: string) => new HttpError(status, code, message);
const bankEmpty = () => error(409, 'insufficient_bank', 'Для следующего шага пока нет подходящего задания.');
const blocks = Object.keys(DAILY_TARGET) as PlanBlock[];
const zeroCounts = (): Record<PlanBlock, number> => ({ review: 0, focus: 0, gap: 0 });

function activeAssignment(db: DatabaseSync, userId: string, courseId: string) {
  return get<Assignment>(db, "SELECT * FROM adaptive_assignments WHERE user_id=? AND course_id=? AND status='issued'", userId, courseId);
}

function latestPlacement(db: DatabaseSync, userId: string, courseId: string, scopeKey:string|null) {
  return get<Placement>(db, `SELECT id,target_count,bank_snapshot_json,result_json,status FROM adaptive_placements
    WHERE user_id=? AND course_id=? AND status IN ('active','completed')
      AND COALESCE(json_extract(bank_snapshot_json,'$.scopeKey'),'')=COALESCE(?,'')
    ORDER BY status='active' DESC, started_at DESC LIMIT 1`, userId, courseId, scopeKey);
}

function placementAnswers(db: DatabaseSync, placementId: string) {
  return all<PlacementAnswer>(db, `SELECT a.skill_id,a.question_id,q.difficulty,r.correct,r.mastery_after
    FROM adaptive_assignments a JOIN adaptive_attempts r ON r.assignment_id=a.id
    JOIN adaptive_questions q ON q.id=a.question_id AND q.version=a.question_version
    WHERE a.placement_id=? AND r.grading_status='graded'
    ORDER BY r.submitted_at,a.rowid`, placementId);
}

function placementSummary(catalog: Catalog, placement: Placement, answers: PlacementAnswer[]) {
  const { skills: ordered } = JSON.parse(placement.bank_snapshot_json) as { skills: string[] };
  const progress: Progress = {
    skills: Object.fromEntries(answers.map(answer => [answer.skill_id, {
      score: answer.mastery_after, reviewStage: 0, reviewDueDay: null,
    }])),
    topics: {},
  };
  const skill = (id: string) => ({ id, title: catalog.skills.get(id)?.title ?? id, score: progress.skills[id]?.score ?? null });
  const recommended = recommendSkill(catalog.graph, progress, ordered);
  return {
    answered: answers.length, correct: answers.filter(answer => answer.correct).length,
    measured: ordered.filter(id => progress.skills[id] !== undefined).length, total: ordered.length,
    prerequisitesMeasured: Object.keys(progress.skills).filter(id=>!ordered.includes(id)).map(skill),
    threshold: MASTERY_THRESHOLD, mastered: ordered.filter(id => isMastered(progress, id)).map(skill),
    nextSkill: recommended ? skill(recommended) : null,
  };
}

function theory(catalog: Catalog, skillId: string) {
  const skill = catalog.skills.get(skillId);
  return skill ? { ref: skill.theory_ref, title: skill.title, text: skill.theory_text } : null;
}

function publicTask(catalog: Catalog, assignment: Assignment, item: BankItem, now: number, resumed = false) {
  return {
    status: 'ready', assignmentId: assignment.id, mode: assignment.mode, block: assignment.plan_block,
    planDate: assignment.plan_study_day === null ? null : isoDay(assignment.plan_study_day),
    issuedAt: assignment.issued_at, serverNow: now, resumed,
    theory: assignment.mode === 'recovery' ? theory(catalog, item.skillId) : null,
    question: {
      skillId: item.skillId, title: catalog.skills.get(item.skillId)?.title, difficulty: item.difficulty,
      timeLimitSeconds: item.timeLimitSeconds, prompt: item.prompt.text, answerType: item.answerType,
      ...(item.answerType === 'choice' ? { options: item.prompt.options } : {}),
      ...(item.prompt.context ? { context: item.prompt.context } : {}),
    },
  };
}

function issue(db: DatabaseSync, userId: string, item: BankItem, now: number, mode: Mode,
  placementId: string | null, day: number | null, slot: PlanSlot | null): Assignment {
  const id = randomUUID();
  const block = slot?.block ?? null;
  const recoveryTopic = slot?.mode === 'recovery' ? slot.recoveryTopicId : null;
  db.prepare(`INSERT INTO adaptive_assignments
    (id,user_id,course_id,skill_id,question_id,question_version,mode,placement_id,plan_study_day,plan_block,
      recovery_topic_id,status,engine_version,issued_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,'issued',?,?)`)
    .run(id, userId, item.courseId, item.skillId, item.id, item.version, mode, placementId, day, block, recoveryTopic, ENGINE_VERSION, now);
  return {
    id, skill_id: item.skillId, question_id: item.id, question_version: item.version, mode,
    placement_id: placementId, plan_study_day: day, plan_block: block,
    recovery_topic_id: recoveryTopic, status: 'issued', issued_at: now,
  };
}

// Diagnostics hand out just one pinned question at a time, including on reload.
function placementPool(bank:BankItem[], skills:readonly string[], includePractice:boolean) {
  const scoped = new Set(skills);
  return bank.filter(item => scoped.has(item.skillId)
    && (item.modes.includes('placement') || (includePractice && item.modes.includes('practice'))))
    .map(item => item.modes.includes('placement') ? item : {...item,modes:[...item.modes,'placement' as const]});
}

function diagnostic(db: DatabaseSync, catalog: Catalog, userId: string, now: number, includePractice = false,
  probeSkills:string[] = [], diagnosticGraph = catalog.graph, scopeKey:string|null = null) {
  const courseId = catalog.course.id;
  let placement = latestPlacement(db, userId, courseId,scopeKey);
  if (placement?.status === 'completed') {
    const result = placement.result_json ? JSON.parse(placement.result_json) as ReturnType<typeof placementSummary>
      : placementSummary(catalog, placement, placementAnswers(db, placement.id));
    return { status: 'completed', placementId: placement.id, answered: placement.target_count, targetCount: placement.target_count, result };
  }
  if (!placement) {
    const available = loadBank(db,courseId);
    if (placementPool(available,catalog.orderedIds,includePractice).length < PLACEMENT_LENGTH) throw bankEmpty();
    const bank = placementPool(available,[...catalog.orderedIds,...probeSkills],includePractice);
    const snapshot = JSON.stringify({ skills: catalog.orderedIds, probeSkills, versions: bank.map(item => [item.id, item.version]), includePractice, scopeKey });
    placement = { id: randomUUID(), target_count: PLACEMENT_LENGTH, bank_snapshot_json: snapshot, result_json: null, status: 'active' };
    db.prepare(`INSERT INTO adaptive_placements
      (id,user_id,course_id,target_count,catalog_version,bank_snapshot_json,status,started_at) VALUES (?,?,?,?,?,?,'active',?)`)
      .run(placement.id, userId, courseId, PLACEMENT_LENGTH, catalog.course.catalog_version, snapshot, now);
  }
  const answers = placementAnswers(db, placement.id);
  let assignment = activeAssignment(db, userId, courseId);
  const resumed = !!assignment;
  let item: BankItem;
  if (assignment) {
    if (assignment.placement_id !== placement.id) throw error(409, 'assignment_conflict', 'Уже открыто другое задание.');
    item = loadItem(db, courseId, assignment.question_id, assignment.question_version);
  } else {
    const snapshot = JSON.parse(placement.bank_snapshot_json) as PlacementSnapshot;
    const bank = placementPool(loadBank(db, courseId, snapshot.versions),[...snapshot.skills,...(snapshot.probeSkills ?? [])],snapshot.includePractice === true);
    const last = answers.at(-1);
    const picked = selectPlacementQuestion({
      graph: diagnosticGraph, bank, orderedSkillIds: snapshot.skills, usedQuestionIds: new Set(answers.map(answer => answer.question_id)),
      probeSkillIds:snapshot.probeSkills ?? [], measuredSkillIds:new Set(answers.map(answer=>answer.skill_id)),
      ensureCoverage:snapshot.includePractice === true,
      previous: last ? { skillId: last.skill_id, difficulty: last.difficulty, correct: !!last.correct } : undefined,
    });
    const selected = bank.find(candidate => candidate === picked);
    if (!selected) throw bankEmpty();
    item = selected;
    assignment = issue(db, userId, item, now, 'placement', placement.id, null, null);
  }
  return {
    status: 'active', placementId: placement.id, answered: answers.length,
    targetCount: placement.target_count, task: publicTask(catalog, assignment, item, now, resumed),
  };
}

function dayPlan(db: DatabaseSync, catalog: Catalog, userId: string, day: number, progress: Progress) {
  const rows = all<{ question_id: string; plan_block: PlanBlock; status: Assignment['status']; grading_status: string | null }>(db,
    `SELECT a.question_id,a.plan_block,a.status,r.grading_status FROM adaptive_assignments a
    LEFT JOIN adaptive_attempts r ON r.assignment_id=a.id
    WHERE a.user_id=? AND a.course_id=? AND a.plan_study_day=?`, userId, catalog.course.id, day);
  const completed = zeroCounts();
  for (const row of rows) if (row.grading_status === 'graded') completed[row.plan_block]++;
  const weaknessDueSkillIds = all<{skill_id:string}>(db, `SELECT skill_id FROM adaptive_weakness_reviews
    WHERE user_id=? AND course_id=? AND next_review_day<=? ORDER BY next_review_day,skill_id`, userId, catalog.course.id, day)
    .map(row => row.skill_id);
  const plan = buildDailyPlan({ graph: catalog.graph, progress, orderedTargetIds: catalog.orderedIds, studyDay: day, completed, weaknessDueSkillIds });
  const bank = plan.length ? loadBank(db, catalog.course.id) : [];
  const used = new Set(rows.map(row => row.question_id));
  const select = (slots: PlanSlot[], usedQuestionIds: ReadonlySet<string>) =>
    selectPracticeQuestion({ graph: catalog.graph, progress, plan: slots, bank, usedQuestionIds });
  const pick = (slots: PlanSlot[], usedQuestionIds: ReadonlySet<string>) => {
    const selected = select(slots, usedQuestionIds);
    if (selected || !slots.some(slot => slot.block === 'focus') || slots.some(slot => slot.mode === 'recovery')) return selected;
    // A smaller bank can run out of variants for the main skill. Another
    // unmastered, available skill can use the remaining focus slots.
    const planned = new Set(slots.map(slot => slot.skillId));
    const alternatives: PlanSlot[] = catalog.orderedIds.filter(id => !planned.has(id)
      && !isMastered(progress, id) && isUnlocked(catalog.graph, progress, id))
      .map(skillId => ({ skillId, block: 'focus', mode: 'practice' }));
    return select(alternatives, usedQuestionIds);
  };
  const selection = pick(plan, used);
  return { completed, plan, bank, used, pick, selection };
}

function dailyPlan(db: DatabaseSync, catalog: Catalog, userId: string, day: number, progress: Progress, placed: boolean) {
  const base = { date: isoDay(day), target: 10 };
  if (!placed) {
    return { ...base, status: 'diagnostic_required', completed: 0, slots: [],
      blocks: blocks.map(id => ({ id, target: DAILY_TARGET[id], completed: 0, remaining: 0 })) };
  }
  const { completed, plan, used, pick, selection } = dayPlan(db, catalog, userId, day, progress);
  const pending = activeAssignment(db, userId, catalog.course.id);
  const slots: { block: PlanBlock; skillId: string; title: string | undefined }[] = [];
  const addSlot = (slot: { block: PlanBlock; skillId: string }) =>
    slots.push({ ...slot, title: catalog.skills.get(slot.skillId)?.title });
  if (pending?.plan_study_day === day && pending.plan_block) addSlot({ block: pending.plan_block, skillId: pending.skill_id });
  const future = [...plan];
  if (pending?.plan_study_day === day) {
    const index = future.findIndex(slot => slot.block === pending.plan_block && slot.skillId === pending.skill_id);
    if (index !== -1) future.splice(index, 1);
  }
  const done = blocks.reduce((count, id) => count + completed[id], 0);
  for (const slot of future) {
    if (done + slots.length >= base.target && slot.mode !== 'recovery') break;
    const choice = pick([slot], used);
    if (!choice) continue;
    used.add(choice.question.id);
    addSlot({ block: slot.block, skillId: slot.skillId });
  }
  return {
    ...base, status: pending || selection ? 'ready' : plan.length ? 'insufficient_bank' : 'day_complete',
    completed: done, slots, hasOpenTask: !!pending,
    blocks: blocks.map(id => ({
      id, target: DAILY_TARGET[id], completed: completed[id], remaining: slots.filter(slot => slot.block === id).length,
    })),
  };
}

function nextTask(db: DatabaseSync, catalog: Catalog, userId: string, day: number, progress: Progress, now: number) {
  const courseId = catalog.course.id;
  const open = activeAssignment(db, userId, courseId);
  if (open) return publicTask(catalog, open, loadItem(db, courseId, open.question_id, open.question_version), now, true);
  const { selection, plan, bank } = dayPlan(db, catalog, userId, day, progress);
  if (!plan.length) return { status: 'day_complete' };
  const selected = bank.find(item => item === selection?.question);
  if (!selection || !selected) throw bankEmpty();
  db.prepare('INSERT OR IGNORE INTO adaptive_daily_plans(user_id,course_id,study_day,created_at) VALUES (?,?,?,?)')
    .run(userId, courseId, day, now);
  const assignment = issue(db, userId, selected, now, selection.slot.mode, null, day, selection.slot);
  return publicTask(catalog, assignment, selected, now);
}

function saveTopic(db: DatabaseSync, userId: string, courseId: string, topicId: string, state: TopicProgress) {
  db.prepare(`INSERT INTO adaptive_topic_progress
    (user_id,course_id,topic_id,wrong_streak,last_wrong_day,last_wrong_skill_id,
      recovery_skill_id,recovery_max_difficulty,recovery_correct_streak) VALUES (?,?,?,?,?,?,?,?,?)
    ON CONFLICT(user_id,course_id,topic_id) DO UPDATE SET wrong_streak=excluded.wrong_streak,
      last_wrong_day=excluded.last_wrong_day,last_wrong_skill_id=excluded.last_wrong_skill_id,
      recovery_skill_id=excluded.recovery_skill_id,recovery_max_difficulty=excluded.recovery_max_difficulty,
      recovery_correct_streak=excluded.recovery_correct_streak`).run(userId, courseId, topicId, state.wrongStreak,
      state.lastWrongDay, state.lastWrongSkillId, state.recovery?.sourceSkillId ?? null,
      state.recovery?.maxDifficulty ?? null, state.recovery?.correctStreak ?? 0);
}

function submit(db: DatabaseSync, catalog: Catalog, userId: string, day: number, progress: Progress, now: number,
  placementMode: boolean, body: Context['body']) {
  const { assignmentId, submissionId, answer } = body ?? {};
  const idPattern = /^[A-Za-z0-9_-]{16,80}$/;
  if (typeof assignmentId !== 'string' || !idPattern.test(assignmentId)
    || typeof submissionId !== 'string' || !idPattern.test(submissionId)
    || !(typeof answer === 'string' && answer.trim() && answer.length <= 128 || Number.isInteger(answer))) {
    throw error(422, 'invalid_answer', 'Введите ответ в указанном формате.');
  }
  const courseId = catalog.course.id;
  const assignment = get<Assignment>(db, 'SELECT * FROM adaptive_assignments WHERE id=? AND user_id=? AND course_id=?',
    assignmentId, userId, courseId);
  if (!assignment || (assignment.mode === 'placement') !== placementMode) throw error(404, 'assignment_not_found', 'Задание не найдено.');
  const value = typeof answer === 'string' ? answer.trim() : answer;
  const hash = createHash('sha256').update(JSON.stringify([assignmentId, value])).digest('hex');
  const prior = all<Attempt>(db, `SELECT assignment_id,submission_id,payload_hash,feedback_json FROM adaptive_attempts
    WHERE user_id=? AND course_id=? AND (assignment_id=? OR submission_id=?)`, userId, courseId, assignmentId, submissionId);
  if (prior.length) {
    if (prior.length === 1 && prior[0].assignment_id === assignmentId && prior[0].submission_id === submissionId && prior[0].payload_hash === hash) {
      return JSON.parse(prior[0].feedback_json) as object;
    }
    throw error(409, 'submission_conflict', 'Это задание уже проверено. Откройте следующее.');
  }
  if (assignment.status !== 'issued') throw error(409, 'assignment_closed', 'Это задание уже закрыто.');
  const selectedScope = savedScope(db,userId,courseId);
  const scopeKey = selectedScope ? `${selectedScope.curriculum_id}:${selectedScope.grade}` : null;
  const placement = placementMode ? latestPlacement(db, userId, courseId,scopeKey) : undefined;
  if (placementMode && (placement?.status !== 'active' || placement.id !== assignment.placement_id)) {
    throw error(409, 'placement_closed', 'Диагностика уже завершена.');
  }
  const item = loadItem(db, courseId, assignment.question_id, assignment.question_version);
  const grading = evaluateAnswer(item.answerType === 'choice'
    ? { inputMode: 'choice', options: item.prompt.options, answer: item.grading.answer }
    : { inputMode: 'text', expectedAnswer: item.grading.answer }, value);
  if (!grading.valid) throw error(422, 'invalid_answer', 'Введите ответ в указанном формате.');
  // A browser can opt out of the pace factor, but can't claim a faster time.
  const wallSeconds = Math.max(0, (now - assignment.issued_at) / 1000);
  const elapsed = wallSeconds >= MAX_TIMED_SECONDS || body?.timingInterrupted === true ? null : wallSeconds;
  const snapshot = placement ? JSON.parse(placement.bank_snapshot_json) as PlacementSnapshot : null;
  const practiceAllowed = !!snapshot?.includePractice && [...snapshot.skills,...(snapshot.probeSkills ?? [])].includes(item.skillId)
    && snapshot.versions.some(([id,version]) => id === item.id && version === item.version) && item.modes.includes('practice');
  const scoredItem = practiceAllowed && !item.modes.includes('placement') ? {...item,modes:[...item.modes,'placement' as const]} : item;
  const calculation = applyAnswer(catalog.graph, progress, {
    question: scoredItem, mode: assignment.mode, correct: grading.correct, studyDay: day,
    elapsedSeconds: elapsed, recoveryTopicId: assignment.recovery_topic_id ?? undefined,
  });
  const { skillId, skillProgress, topicUpdate } = calculation;
  const oldScore = progress.skills[skillId]?.score ?? null;
  const updated: Progress = {
    skills: { ...progress.skills, [skillId]: skillProgress },
    topics: topicUpdate ? { ...progress.topics, [topicUpdate.topicId]: topicUpdate.topicProgress } : progress.topics,
  };
  const recovering = !!topicUpdate?.topicProgress.recovery;
  const recoverySlot = recovering
    ? buildDailyPlan({ graph: catalog.graph, progress: updated, orderedTargetIds: catalog.orderedIds, studyDay: day, completed: zeroCounts() })
      .find(slot => slot.mode === 'recovery' && slot.recoveryTopicId === topicUpdate?.topicId)
    : undefined;
  const history = placement ? placementAnswers(db, placement.id) : [];
  const count = history.length + 1;
  const placementComplete = !!placement && count >= placement.target_count;
  const currentScope = placementComplete ? savedScope(db,userId,courseId) : undefined;
  const fullCatalog = currentScope ? loadCourse(db,courseId) : undefined;
  const summaryCatalog = currentScope && fullCatalog ? gradeScopedCatalog(db,fullCatalog,updated,currentScope) : catalog;
  const result = placementComplete ? placementSummary(summaryCatalog, placement, [...history, {
    skill_id: skillId, question_id: item.id, difficulty: item.difficulty, correct: Number(grading.correct), mastery_after: skillProgress.score,
  }]) : null;
  const response = {
    gradingStatus: 'graded', assignmentId, correct: grading.correct, skillId, elapsedSeconds: elapsed,
    masteryBefore: oldScore, masteryScore: skillProgress.score,
    expectedAnswer: item.answerType === 'choice' ? item.prompt.options?.[Number(item.grading.answer)] : item.grading.answer,
    explanation: item.grading.explanation, theory: recoverySlot ? theory(catalog, recoverySlot.skillId) : null,
    recovery: recovering ? { correctStreak: topicUpdate?.topicProgress.recovery?.correctStreak, target: 3 } : null,
    diagnostic: placement ? { status: placementComplete ? 'completed' : 'active', answered: count, targetCount: placement.target_count, result } : null,
  };
  db.prepare(`INSERT INTO adaptive_skill_progress
    (user_id,course_id,skill_id,mastery_score,review_stage,review_due_day,updated_at) VALUES (?,?,?,?,?,?,?)
    ON CONFLICT(user_id,course_id,skill_id) DO UPDATE SET mastery_score=excluded.mastery_score,
      review_stage=excluded.review_stage,review_due_day=excluded.review_due_day,updated_at=excluded.updated_at`)
    .run(userId, courseId, skillId, skillProgress.score, skillProgress.reviewStage, skillProgress.reviewDueDay, now);
  if (topicUpdate) saveTopic(db, userId, courseId, topicUpdate.topicId, topicUpdate.topicProgress);
  db.prepare(`INSERT INTO adaptive_attempts
    (user_id,course_id,assignment_id,submission_id,payload_hash,response_json,submitted_at,elapsed_seconds,grading_status,
      graded_at,grader_version,correct,mastery_before,mastery_after,feedback_json)
    VALUES (?,?,?,?,?,?,?,?,'graded',?,?,?,?,?,?)`)
    .run(userId, courseId, assignmentId, submissionId, hash, JSON.stringify(value), now, elapsed, now, 'ahabito-v1',
      Number(grading.correct), oldScore ?? 50, skillProgress.score, JSON.stringify(response));
  if (!placementMode) {
    const old = get<WeaknessRow>(db, `SELECT next_review_day,interval_stage,ease_factor,error_count FROM adaptive_weakness_reviews
      WHERE user_id=? AND course_id=? AND skill_id=?`, userId, courseId, skillId);
    const next = scheduleWeaknessReview(old ? { nextReviewDay:old.next_review_day, intervalStage:old.interval_stage,
      easeFactor:old.ease_factor, errorCount:old.error_count } : null, grading.correct, day);
    if (next) db.prepare(`INSERT INTO adaptive_weakness_reviews
      (user_id,course_id,skill_id,next_review_day,interval_stage,ease_factor,error_count,updated_at) VALUES (?,?,?,?,?,?,?,?)
      ON CONFLICT(user_id,course_id,skill_id) DO UPDATE SET next_review_day=excluded.next_review_day,
      interval_stage=excluded.interval_stage,ease_factor=excluded.ease_factor,error_count=excluded.error_count,updated_at=excluded.updated_at`)
      .run(userId,courseId,skillId,next.nextReviewDay,next.intervalStage,next.easeFactor,next.errorCount,now);
    transferEvidence(db, { userId, assignmentId, courseId, skillId, delta:skillProgress.score - (oldScore ?? 50), now });
    transferAdaptiveToLearning(db, { userId, assignmentId, courseId, skillId, delta:skillProgress.score - (oldScore ?? 50), now });
  }
  db.prepare("UPDATE adaptive_assignments SET status='submitted' WHERE id=?").run(assignmentId);
  if (placementComplete) db.prepare("UPDATE adaptive_placements SET status='completed',ended_at=?,result_json=? WHERE id=?")
    .run(now, JSON.stringify(result), placement.id);
  db.prepare('UPDATE adaptive_enrollments SET revision=revision+1 WHERE user_id=? AND course_id=?').run(userId, courseId);
  return response;
}

function progressMap(catalog: Catalog, progress: Progress, revision: number) {
  const modules = catalog.modules.map(module => ({
    ...module, topics: catalog.topics.filter(topic => topic.module_id === module.id).map(topic => {
      const skills = catalog.orderedIds.filter(id => catalog.skills.get(id)?.topic_id === topic.id).map(id => {
        const skill = catalog.skills.get(id);
        const state = progress.skills[id];
        const mastered = isMastered(progress, id);
        const unlocked = isUnlocked(catalog.graph, progress, id);
        return {
          id, title: skill?.title, score: state?.score ?? null, mastered, unlocked,
          status: !unlocked ? 'locked' : mastered ? 'mastered' : 'in_progress',
          prerequisiteIds: catalog.graph.skills.get(id)?.prerequisiteIds ?? [],
          blockedBy: (catalog.graph.ancestors.get(id) ?? []).filter(ancestorId => !isMastered(progress, ancestorId))
            .map(ancestorId => ({ id: ancestorId, title: catalog.skills.get(ancestorId)?.title })),
          reviewDueOn: state?.reviewDueDay == null ? null : isoDay(state.reviewDueDay),
          needsRecovery: !!progress.topics[topic.id]?.recovery,
        };
      });
      return { id: topic.id, title: topic.title, mastered: skills.length > 0 && skills.every(skill => skill.mastered), skills };
    }),
  }));
  return { revision, threshold: MASTERY_THRESHOLD, measured: catalog.orderedIds.filter(id => progress.skills[id]).length, total: catalog.orderedIds.length, modules };
}

export function executeAdaptive(db: DatabaseSync, context: Context): Response {
  const { route, method, url, user, body, now } = context;
  const writes = route.startsWith('adaptive-classroom-') ? method !== 'GET' : route === 'adaptive-learning-attempt' || (route === 'adaptive-learning-selection' ? method === 'PUT' : route.startsWith('adaptive-learning-') ? false : route === 'adaptive-courses' ? method === 'PUT'
    : route !== 'adaptive-progress-map' && route !== 'adaptive-daily-plan');
  const result = transaction(db, writes, () => {
    const active = get<{role:string}>(db, `SELECT u.role FROM sessions s JOIN users u ON u.id=s.user_id
      WHERE s.user_id=? AND s.token_hash=? AND s.expires_at>? AND u.status='active'`, user.id, user.token_hash, now);
    if (!active) {
      throw error(401, 'authentication_required', 'Сессия завершилась. Войдите ещё раз.');
    }
    if (route.startsWith('adaptive-classroom-')) return classroomApi(db,route,method ?? 'GET',url,{id:user.id,role:active.role},body,now);
    if (route === 'adaptive-learning-attempt') return submitMaterial(db,user.id,body,now);
    if (route === 'adaptive-learning-next' || route === 'adaptive-learning-progress' || route === 'adaptive-learning-daily') return materialRead(db,route,url,user.id,now);
    if (route === 'adaptive-learning-selection') {
      const courseId = requestedCourse(db,user.id,url);
      const catalog = loadCourse(db,courseId);
      if (!catalog) throw error(404,'course_not_found','Этот курс пока недоступен.');
      return scopeSelection(db,{userId:user.id,courseId,body,method,now,catalog,progress:loadProgress(db,user.id,courseId)});
    }
    if (route.startsWith('adaptive-learning-')) return learningRead(db, route, url, user.id);
    if (route === 'adaptive-courses') {
      if (writes) saveCourseSelection(db, user.id, body?.courseId, now);
      return courseSelection(db, user.id);
    }
    const courseId = requestedCourse(db, user.id, url);
    let catalog = loadCourse(db, courseId);
    if (!catalog) throw error(404, 'course_not_found', 'Этот курс пока недоступен.');
    const fullCatalog = catalog;
    const progress = loadProgress(db, user.id, courseId);
    const scope = savedScope(db,user.id,courseId);
    if (scope) {
      catalog = gradeScopedCatalog(db,catalog,progress,scope);
      if (!catalog.orderedIds.length) throw error(409,'curriculum_unmapped','Проверенный маршрут временно недоступен.');
    }
    if (route === 'adaptive-diagnostic') {
      db.prepare('INSERT OR IGNORE INTO adaptive_enrollments(user_id,course_id,time_zone,scope_json,created_at) VALUES (?,?,?,?,?)')
        .run(user.id, courseId, timeZone(url.searchParams.get('timeZone')), JSON.stringify({ skillIds: catalog.orderedIds }), now);
      const probes = scope ? gradePrerequisiteProbes(db,fullCatalog,catalog.orderedIds,scope) : [];
      const scopeKey = scope ? `${scope.curriculum_id}:${scope.grade}` : null;
      return { courseId, ...diagnostic(db, catalog, user.id, now, !!scope, probes, fullCatalog.graph,scopeKey) };
    }
    const enrollment = get<Enrollment>(db, 'SELECT time_zone,revision FROM adaptive_enrollments WHERE user_id=? AND course_id=?',
      user.id, courseId);
    const day = localDay(now, enrollment?.time_zone ?? timeZone(url.searchParams.get('timeZone')));
    const placement = latestPlacement(db, user.id, courseId,scope ? `${scope.curriculum_id}:${scope.grade}` : null);
    const placed = placement?.status === 'completed';
    if (route === 'adaptive-progress-map') {
      return { courseId, title: catalog.course.title, diagnosticStatus: placement?.status ?? 'not_started',
        ...progressMap(catalog, progress, enrollment?.revision ?? 0) };
    }
    if (route === 'adaptive-daily-plan') {
      return { courseId, title: catalog.course.title, diagnosticStatus: placement?.status ?? 'not_started',
        ...dailyPlan(db, catalog, user.id, day, progress, placed) };
    }
    if (route === 'adaptive-next-task') {
      return { courseId, ...(placed ? nextTask(db, catalog, user.id, day, progress, now) : { status: 'diagnostic_required' }) };
    }
    return submit(db, catalog, user.id, day, progress, now, route === 'adaptive-diagnostic-answer', body);
  });
  return json(result);
}
