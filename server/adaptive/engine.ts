export const MASTERY_THRESHOLD = 85;
export const PLACEMENT_LENGTH = 12;
export const DAILY_TARGET = { review: 2, focus: 6, gap: 2 } as const;

const INITIAL_SCORE = 50;
const DAILY_LENGTH = DAILY_TARGET.review + DAILY_TARGET.focus + DAILY_TARGET.gap;
// If each review is on time, these gaps give days 3, 7, 14 and 30.
const REVIEW_GAPS = [3, 4, 7, 16, 30] as const;

export interface WeaknessReview { nextReviewDay: number; intervalStage: number; easeFactor: number; errorCount: number }

// Fixed 1, 3, 7, 14 day practice intervals with SM-2's ease adjustment.
// Early practice never pushes an already scheduled review further away.
export function scheduleWeaknessReview(previous: WeaknessReview | null, correct: boolean, day: number): WeaknessReview | null {
  if (!correct) return { nextReviewDay: day + 1, intervalStage: 0,
    easeFactor: Math.max(1.3, Math.round(((previous?.easeFactor ?? 2.5) - 0.32) * 100) / 100),
    errorCount: (previous?.errorCount ?? 0) + 1 };
  if (!previous || day < previous.nextReviewDay) return previous;
  const nextStage = Math.min(3, previous.intervalStage + 1);
  const interval = [1, 3, 7, 14][nextStage];
  return { ...previous, nextReviewDay: day + interval, intervalStage: nextStage,
    easeFactor: Math.min(2.5, Math.round((previous.easeFactor + 0) * 100) / 100) };
}

export type Mode = 'placement' | 'review' | 'practice' | 'recovery';
export type PlanBlock = keyof typeof DAILY_TARGET;

export interface Skill {
  id: string;
  topicId: string;
  prerequisiteIds: readonly string[];
  validationDifficulty: number;
  theoryRef: string;
}

export interface Question {
  id: string;
  version: number;
  courseId: string;
  skillId: string;
  difficulty: number;
  timeLimitSeconds: number;
  modes: readonly Mode[];
}

export interface SkillProgress {
  score: number;
  reviewStage: number;
  reviewDueDay: number | null;
}

interface Recovery {
  sourceSkillId: string;
  maxDifficulty: number;
  correctStreak: number;
}

export interface TopicProgress {
  wrongStreak: number;
  lastWrongDay: number | null;
  lastWrongSkillId: string | null;
  recovery: Recovery | null;
}

export interface Progress {
  skills: Readonly<Record<string, SkillProgress | undefined>>;
  topics: Readonly<Record<string, TopicProgress | undefined>>;
}

export interface CourseGraph {
  courseId: string;
  skills: ReadonlyMap<string, Skill>;
  // Each list contains every prerequisite, in prerequisite-first order.
  ancestors: ReadonlyMap<string, readonly string[]>;
}

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

export function buildCourseGraph(courseId: string, orderedSkills: readonly Skill[]): CourseGraph {
  const skills = new Map<string, Skill>();
  for (const skill of orderedSkills) {
    if (skills.has(skill.id)) throw new Error(`Duplicate skill: ${skill.id}`);
    if (!Number.isInteger(skill.validationDifficulty) || skill.validationDifficulty < 1 || skill.validationDifficulty > 10) {
      throw new Error(`Invalid validation difficulty: ${skill.id}`);
    }
    skills.set(skill.id, skill);
  }
  const ancestors = new Map<string, readonly string[]>();
  const visiting = new Set<string>();

  function visit(id: string): readonly string[] {
    const known = ancestors.get(id);
    if (known) return known;
    if (visiting.has(id)) throw new Error(`Prerequisite cycle: ${id}`);
    const skill = skills.get(id);
    if (!skill) throw new Error(`Unknown prerequisite: ${id}`);
    visiting.add(id);
    const ordered = new Set<string>();
    for (const prerequisiteId of skill.prerequisiteIds) {
      for (const ancestorId of visit(prerequisiteId)) ordered.add(ancestorId);
      ordered.add(prerequisiteId);
    }
    const result = [...ordered];
    ancestors.set(id, result);
    visiting.delete(id);
    return result;
  }

  for (const id of skills.keys()) visit(id);
  return { courseId, skills, ancestors };
}

export function isMastered(progress: Progress, skillId: string): boolean {
  return (progress.skills[skillId]?.score ?? 0) >= MASTERY_THRESHOLD;
}

export function isUnlocked(graph: CourseGraph, progress: Progress, skillId: string): boolean {
  return graph.ancestors.get(skillId)?.every(id => isMastered(progress, id)) ?? false;
}

function nextUnmastered(graph: CourseGraph, progress: Progress, targetId: string): string | undefined {
  const ancestors = graph.ancestors.get(targetId);
  return ancestors && [...ancestors, targetId].find(id => !isMastered(progress, id));
}

export function recommendSkill(graph: CourseGraph, progress: Progress, orderedTargetIds: readonly string[]): string | undefined {
  return orderedTargetIds.map(id => nextUnmastered(graph, progress, id)).find(id => id !== undefined);
}

export interface GradedAnswer {
  question: Question;
  mode: Mode;
  correct: boolean;
  studyDay: number;
  // Null for a clock we can't use, including time accommodations.
  elapsedSeconds: number | null;
  recoveryTopicId?: string;
}

export function applyAnswer(graph: CourseGraph, progress: Progress, answer: GradedAnswer) {
  const { question, mode, correct, studyDay, elapsedSeconds, recoveryTopicId } = answer;
  const skill = graph.skills.get(question.skillId);
  if (question.courseId !== graph.courseId || !skill || !question.modes.includes(mode)) {
    throw new Error('Answer does not match the issued question');
  }

  const previous = progress.skills[skill.id];
  const oldScore = previous?.score ?? INITIAL_SCORE;
  const questionRating = (question.difficulty - 1) * 100 / 9;
  const expected = 1 / (1 + 10 ** ((questionRating - oldScore) / 40));
  const ratio = elapsedSeconds === null || elapsedSeconds < 0 || !Number.isFinite(elapsedSeconds)
    ? 1 : elapsedSeconds / question.timeLimitSeconds;
  const pace = !correct || mode === 'placement' ? 1 : ratio <= 0.65 ? 1.15 : ratio > 1.25 ? 0.8 : 1;
  const ceiling = correct && question.difficulty < skill.validationDifficulty
    ? Math.max(oldScore, 84.9) : 100;
  const score = Math.round(clamp(oldScore + 24 * ((correct ? 1 : 0) - expected) * pace, 0, ceiling) * 100) / 100;

  let reviewStage = previous?.reviewStage ?? 0;
  let reviewDueDay = previous?.reviewDueDay ?? null;
  if (score < MASTERY_THRESHOLD) {
    reviewStage = 0;
    reviewDueDay = null;
  } else if (reviewDueDay === null || (mode === 'review' && !correct)) {
    reviewStage = 0;
    reviewDueDay = studyDay + REVIEW_GAPS[0];
  } else if (mode === 'review' && correct && studyDay >= reviewDueDay) {
    reviewStage = Math.min(reviewStage + 1, REVIEW_GAPS.length - 1);
    reviewDueDay = studyDay + REVIEW_GAPS[reviewStage];
  }
  const skillProgress: SkillProgress = { score, reviewStage, reviewDueDay };
  if (mode === 'placement') return { skillId: skill.id, skillProgress, topicUpdate: null };

  // A recovery question can exercise a prerequisite of the topic being repaired.
  const topicId = mode === 'recovery' ? recoveryTopicId : skill.topicId;
  const oldTopic = topicId ? progress.topics[topicId] : undefined;
  if (!topicId || (mode === 'recovery' && !oldTopic?.recovery)) {
    throw new Error('Recovery topic does not match an active recovery');
  }
  const wrongStreak = correct ? 0 : (oldTopic?.wrongStreak ?? 0) + 1;
  let recovery = oldTopic?.recovery ?? null;

  if (mode === 'recovery' && recovery) {
    const correctStreak = correct ? recovery.correctStreak + 1 : 0;
    recovery = correctStreak >= 3 ? null : {
      ...recovery,
      correctStreak,
      maxDifficulty: correct ? recovery.maxDifficulty : Math.max(1, question.difficulty - 1),
    };
  } else if (!recovery && !correct) {
    recovery = { sourceSkillId: skill.id, maxDifficulty: clamp(question.difficulty - 1, 1, 3), correctStreak: 0 };
  }

  const topicProgress: TopicProgress = {
    wrongStreak,
    lastWrongDay: correct ? oldTopic?.lastWrongDay ?? null : studyDay,
    lastWrongSkillId: correct || mode === 'recovery' ? oldTopic?.lastWrongSkillId ?? null : skill.id,
    recovery,
  };
  return { skillId: skill.id, skillProgress, topicUpdate: { topicId, topicProgress } };
}

function closest(questions: readonly Question[], target: number): Question | undefined {
  return [...questions].sort((a, b) => Math.abs(a.difficulty - target) - Math.abs(b.difficulty - target)
    || a.difficulty - b.difficulty || a.id.localeCompare(b.id))[0];
}

export interface PlacementAnswer {
  skillId: string;
  difficulty: number;
  correct: boolean;
}

export function selectPlacementQuestion({ graph, bank, orderedSkillIds, usedQuestionIds, previous, probeSkillIds = [], measuredSkillIds = new Set(), ensureCoverage = false }: {
  graph: CourseGraph;
  bank: readonly Question[];
  orderedSkillIds: readonly string[];
  usedQuestionIds: ReadonlySet<string>;
  previous?: PlacementAnswer;
  probeSkillIds?: readonly string[];
  measuredSkillIds?: ReadonlySet<string>;
  ensureCoverage?: boolean;
}): Question | undefined {
  const order = [...new Set(orderedSkillIds)];
  const probes = new Set(probeSkillIds.filter(id => !measuredSkillIds.has(id) && !order.includes(id)));
  const skillsInScope = new Set([...order,...probes]);
  const pool = bank.filter(q => q.courseId === graph.courseId && skillsInScope.has(q.skillId)
    && graph.skills.has(q.skillId) && q.modes.includes('placement') && !usedQuestionIds.has(q.id));
  const ordinary = pool.filter(question => order.includes(question.skillId));
  if (!previous) {
    const first = order.find(id => ordinary.some(q => q.skillId === id));
    return closest(ordinary.filter(q => q.skillId === first), 5);
  }

  const previousTopicId = graph.skills.get(previous.skillId)?.topicId;
  const target = clamp(previous.difficulty + (previous.correct ? 2 : -1), 1, 10);
  if (previous.correct) {
    const index = order.indexOf(previous.skillId);
    const rotated = [...order.slice(index + 1), ...order.slice(0, index + 1)];
    const minimum = Math.min(10, previous.difficulty + 1);
    const nextSkill = rotated.find(id => graph.skills.get(id)?.topicId !== previousTopicId
      && ordinary.some(q => q.skillId === id && q.difficulty >= minimum));
    if (nextSkill) return closest(ordinary.filter(q => q.skillId === nextSkill && q.difficulty >= minimum), target);
    const otherTopics = ordinary.filter(q => graph.skills.get(q.skillId)?.topicId !== previousTopicId);
    return closest(otherTopics.length ? otherTopics : ordinary, target);
  }

  // A lower-grade prerequisite is sampled once only after an error on a
  // dependent skill; an unknown prerequisite is not assumed to be a gap.
  const prerequisiteIds = new Set(graph.ancestors.get(previous.skillId));
  const prerequisiteProbes = pool.filter(q => probes.has(q.skillId) && prerequisiteIds.has(q.skillId));
  if (prerequisiteProbes.length) return closest(prerequisiteProbes, target);
  if (ensureCoverage) {
    const unmeasured = ordinary.filter(q => !measuredSkillIds.has(q.skillId));
    if (unmeasured.length) return closest(unmeasured,target);
  }
  const easier = ordinary.filter(q => q.difficulty <= target);
  if (!easier.length) return closest(ordinary, target);
  const nearest = easier.reduce((max, question) => Math.max(max, question.difficulty), 1);
  const candidates = easier.filter(q => q.difficulty === nearest);
  const sameSkill = candidates.filter(q => q.skillId === previous.skillId);
  const prerequisites = new Set(graph.ancestors.get(previous.skillId));
  const basics = candidates.filter(q => prerequisites.has(q.skillId));
  const sameTopic = candidates.filter(q => graph.skills.get(q.skillId)?.topicId === previousTopicId);
  return closest(sameSkill.length ? sameSkill : basics.length ? basics : sameTopic.length ? sameTopic : candidates, target);
}

export type PlanSlot =
  | { skillId: string; block: 'review' | 'focus' | 'gap'; mode: 'review' | 'practice' }
  | { skillId: string; block: 'gap'; mode: 'recovery'; recoveryTopicId: string; maxDifficulty: number; theoryRef: string };

export function buildDailyPlan({ graph, progress, orderedTargetIds, studyDay, completed, weaknessDueSkillIds = [] }: {
  graph: CourseGraph;
  progress: Progress;
  orderedTargetIds: readonly string[];
  studyDay: number;
  completed: Readonly<Record<PlanBlock, number>>;
  weaknessDueSkillIds?: readonly string[];
}): PlanSlot[] {
  const remaining = Math.max(0, DAILY_LENGTH - completed.review - completed.focus - completed.gap);
  const scope = new Set(orderedTargetIds.flatMap(id => [...(graph.ancestors.get(id) ?? []), id]));
  const focus = recommendSkill(graph, progress, orderedTargetIds);
  const reviews = [...scope].flatMap(id => {
    const due = progress.skills[id]?.reviewDueDay;
    return due != null && due <= studyDay && isMastered(progress, id) && isUnlocked(graph, progress, id)
      ? [{ id, due }] : [];
  }).sort((a, b) => a.due - b.due || a.id.localeCompare(b.id));

  const gaps: PlanSlot[] = [];
  const recoveries: PlanSlot[] = [];
  const seenGaps = new Set<string>();
  const topics = Object.entries(progress.topics).sort(([aId, a], [bId, b]) =>
    (b?.lastWrongDay ?? -1) - (a?.lastWrongDay ?? -1) || aId.localeCompare(bId));
  for (const [topicId, state] of topics) {
    if (!state) continue;
    const source = state.recovery?.sourceSkillId ?? state.lastWrongSkillId;
    if (!source || !scope.has(source)) continue;
    const skillId = state.recovery && isUnlocked(graph, progress, source)
      ? source : nextUnmastered(graph, progress, source) ?? source;
    const skill = graph.skills.get(skillId);
    if (!skill) continue;
    if (state.recovery) {
      recoveries.push({ skillId, block: 'gap', mode: 'recovery', recoveryTopicId: topicId,
        maxDifficulty: state.recovery.maxDifficulty, theoryRef: skill.theoryRef });
    } else if (state.wrongStreak && state.lastWrongDay !== null && studyDay - state.lastWrongDay <= 7 && !seenGaps.has(skillId)) {
      seenGaps.add(skillId);
      gaps.push({ skillId, block: 'gap', mode: 'practice' });
    }
  }

  for (const source of weaknessDueSkillIds) {
    if (!scope.has(source)) continue;
    if (isMastered(progress,source) && isUnlocked(graph,progress,source)) {
      if (!reviews.some(review => review.id === source)) reviews.push({ id:source, due:studyDay });
      continue;
    }
    const skillId = nextUnmastered(graph, progress, source) ?? source;
    if (!seenGaps.has(skillId) && !recoveries.some(slot => slot.skillId === skillId)) {
      seenGaps.add(skillId);
      gaps.push({ skillId, block: 'gap', mode: 'practice' });
    }
  }
  reviews.sort((a,b) => a.due - b.due || a.id.localeCompare(b.id));

  // A mistake on the final planned task still receives immediate recovery.
  const available = Math.max(remaining, recoveries.length);
  const reviewSlots: PlanSlot[] = reviews.slice(0, Math.max(0, DAILY_TARGET.review - completed.review))
    .map(({ id }) => ({ skillId: id, block: 'review', mode: 'review' }));
  const gapSlots = gaps.slice(0, Math.max(0, DAILY_TARGET.gap - completed.gap - recoveries.length));
  const focusCount = Math.max(0, available - recoveries.length - reviewSlots.length - gapSlots.length);
  const focusSlots: PlanSlot[] = focus ? Array.from({ length: focusCount }, () => ({
    skillId: focus, block: 'focus', mode: 'practice',
  })) : [];
  return [...recoveries, ...reviewSlots, ...focusSlots, ...gapSlots].slice(0, available);
}

export function selectPracticeQuestion({ graph, progress, plan, bank, usedQuestionIds }: {
  graph: CourseGraph;
  progress: Progress;
  plan: readonly PlanSlot[];
  bank: readonly Question[];
  usedQuestionIds: ReadonlySet<string>;
}): { slot: PlanSlot; question: Question } | undefined {
  // While in recovery, only a basic recovery question can be assigned.
  const recovering = plan.some(slot => slot.mode === 'recovery');
  for (const slot of plan) {
    if (recovering && slot.mode !== 'recovery') break;
    const skill = graph.skills.get(slot.skillId);
    if (!skill || !isUnlocked(graph, progress, skill.id)) continue;
    const score = progress.skills[skill.id]?.score ?? INITIAL_SCORE;
    let min = 1;
    let max = 10;
    let target = Math.round(1 + 9 * score / 100);
    if (slot.mode === 'recovery') {
      max = slot.maxDifficulty;
      target = max;
    } else if (slot.mode === 'review' || score >= 84.9) {
      min = skill.validationDifficulty;
      if (slot.mode === 'review') target = min;
    }
    const pool = bank.filter(q => q.courseId === graph.courseId && q.skillId === skill.id
      && q.modes.includes(slot.mode) && q.difficulty >= min && q.difficulty <= max && !usedQuestionIds.has(q.id));
    const question = closest(pool, target);
    if (question) return { slot, question };
  }
  return undefined;
}
