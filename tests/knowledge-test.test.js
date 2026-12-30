import test from 'node:test';
import assert from 'node:assert/strict';
import { createKnowledgeDraft, getAdaptiveState, answerAdaptive, evaluateAdaptive, restoreAdaptiveResult, sanitizeAdaptiveDraft, KNOWLEDGE_TEST } from '../dist/adaptive.js';
import { getLearningPlan } from '../dist/learner.js';
import { freshState } from '../dist/model.js';
import { lessons } from '../dist/content.js';

const started = Date.now() - 60_000;
function run(grade, pick, focus = 'both') {
  let draft = createKnowledgeDraft(grade, focus, started);
  const asked = [];
  while (!getAdaptiveState(draft).complete) {
    const question = getAdaptiveState(draft).question;
    asked.push(question);
    const answer = pick(question, asked.length - 1);
    draft = answer && typeof answer === 'object' ? answerAdaptive(draft, null, answer.reason) : answerAdaptive(draft, answer);
  }
  return { draft, asked, result: evaluateAdaptive(draft) };
}
const right = question => question.answer;
const wrong = question => (question.answer + 1) % question.options.length;
const learner = (grade, assessment = null) => {
  const state = freshState();
  state.grade = grade;
  state.learner.onboarded = true;
  state.learner.profile = { name: 'Тест', grade, country: '', goal: 'understand', focus: 'both' };
  state.learner.assessment = assessment;
  return state;
};

test('the knowledge test asks between 10 and 15 questions and covers both subjects', () => {
  for (const grade of [7, 8, 9, 10, 11]) {
    for (const pick of [right, wrong, (q, i) => (i % 2 ? right(q) : wrong(q))]) {
      const { asked, result } = run(grade, pick);
      assert.ok(asked.length >= KNOWLEDGE_TEST.min && asked.length <= KNOWLEDGE_TEST.max, `grade ${grade}: ${asked.length} questions`);
      assert.ok(new Set(asked.map(item => item.subject)).size === 2, 'algebra and geometry are both checked');
      assert.equal(result.version, 3);
      assert.equal(result.total, asked.length);
    }
  }
});

test('after a mistake the test traces the prerequisites of that topic', () => {
  const { asked } = run(9, wrong);
  const first = asked[0], second = asked[1];
  assert.ok(second.grade < first.grade || second.skillId !== first.skillId);
  assert.ok(asked.some(item => item.grade < 9), 'earlier-grade foundations are checked after errors');
});

test('correct answers mark topics as known, wrong answers and «not studied» mark gaps', () => {
  const strong = run(9, right).result;
  assert.ok(strong.skills.filter(skill => skill.status === 'ready').length >= 8);
  assert.equal(strong.skills.filter(skill => skill.status === 'gap').length, 0);
  const weak = run(9, wrong).result;
  assert.ok(weak.skills.filter(skill => skill.status === 'gap').length >= 8);
  assert.ok(weak.recommendations.length > 0);
  const unstudied = run(8, () => ({ reason: 'not-studied' })).result;
  assert.ok(unstudied.skills.some(skill => skill.status === 'unlearned'));
  assert.ok(weak.skills.some(skill => skill.inferred), 'untested topics can be inferred from related answers');
});

test('a saved test is restored only from its real answers', () => {
  const { draft, result } = run(10, (q, i) => (i % 3 ? right(q) : wrong(q)));
  assert.deepEqual(restoreAdaptiveResult(result), result);
  const forged = { ...draft, answers: draft.answers.map((answer, index) => index === 0 ? { ...answer, questionId: 'forged-1' } : answer) };
  assert.equal(sanitizeAdaptiveDraft(forged), null);
});
