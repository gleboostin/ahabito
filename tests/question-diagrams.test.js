import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lessons } from '../dist/content.js';
import { reviewQuestions } from '../dist/review-content.js';
import { skills, createAdaptiveDraft, getAdaptiveState } from '../dist/adaptive.js';
import { getDiagnostic } from '../dist/learner.js';
import { generateQuestionVariant } from '../dist/exercise-variants.js';
import { coursePlan, createCourse } from '../dist/course.js';
import { courseView } from '../dist/course-ui.js';
import { lessonView } from '../dist/ui.js';
import { recapView } from '../dist/recap-ui.js';
import { assessmentView } from '../dist/onboarding-ui.js';
import { geometryQuestionPrompt, geometryQuestionDrawing, geometryQuestionDiagram, diagnosticQuestionDiagram } from '../dist/question-diagrams.js';

const geometry = lessons.filter(lesson => lesson.subject === 'geometry');
function validDrawing(lesson, question) {
  const drawing = geometryQuestionDrawing(lesson, question);
  assert.ok(drawing?.svg, `${lesson.id}: ${question.prompt}`);
  assert.ok(drawing.label?.length > 4, `Accessible description missing: ${lesson.id}`);
  assert.match(drawing.svg, /<(path|line|polygon|polyline|circle|ellipse|rect)\b/, `No geometry: ${lesson.id}`);
  assert.doesNotMatch(drawing.svg, /(?:NaN|Infinity|undefined)|<script|<foreignObject|\son\w+=/, lesson.id);
}

test('every authored and review exercise in every geometry topic of the pack has a diagram', () => {
  assert.ok(geometry.length >= 5);
  for (const lesson of geometry) for (const question of [...lesson.questions, ...reviewQuestions[lesson.id]]) validDrawing(lesson, question);
});

test('two angles of one triangle do not introduce a second triangle in the drawing', () => {
  const lesson = geometry.find(item => item.id === 'geometry-7-triangle-angles');
  const closedTriangles = svg => (svg.match(/<path d="[^"]+Z"/g) || []).length;
  for (const question of [lesson.questions[0], {prompt:'Два угла треугольника равны 45° и 55°. Найди третий угол.'}]) {
    const drawing = geometryQuestionDrawing(lesson, question);
    assert.equal(closedTriangles(drawing.svg), 1, question.prompt);
    assert.doesNotMatch(drawing.label, /Два треугольника/);
    assert.doesNotMatch(drawing.svg, />[DEF]<\/text>/, 'No invented second set of vertices');
  }
  for (const prompt of [
    'Два треугольника имеют одинаковые стороны. Какой признак равенства применим?',
    'Два прямоугольных треугольника: гипотенузы равны, по одному катету равны. Чего достаточно для вывода?',
  ]) {
    const drawing = geometryQuestionDrawing(lesson, {prompt});
    assert.equal(closedTriangles(drawing.svg), 2, prompt);
    assert.match(drawing.svg, />D<\/text>/);
    assert.match(drawing.svg, />F<\/text>/);
  }
});

test('generated numerical/categorical variants and written/recall tasks keep diagram coverage', () => {
  for (const lesson of geometry) {
    for (let seed = 0; seed < 12; seed++) for (const difficulty of ['basic', 'hard']) {
      validDrawing(lesson, generateQuestionVariant(lesson, lesson.questions[0], seed, {difficulty}));
    }
    for (const step of coursePlan(lesson, 71).steps) if (step.question) validDrawing(lesson, step.question);
  }
});

test('geometry questions in both diagnostic banks receive diagrams', () => {
  for (const skill of skills.filter(skill => skill.subject === 'geometry')) for (const question of skill.questions) {
    assert.match(diagnosticQuestionDiagram({...question, subject:skill.subject, grade:skill.grade, lessonId:skill.lessonIds[0]}), /data-question-diagram=/, question.prompt);
  }
  for (let grade = 7; grade <= 11; grade++) for (const question of getDiagnostic(grade).filter(question => question.subject === 'geometry')) {
    assert.match(diagnosticQuestionDiagram(question, grade), /data-question-diagram=/, question.prompt);
  }
});

test('diagrams use the condition, never the answer key or an incorrect written proposal', () => {
  const lesson = geometry.find(lesson => lesson.id === 'geometry-8-parallelogram-tests');
  const original = {prompt:'Диагонали ABCD пересекаются в O: AO = OC = 9 см, BO = OD = 7 см. Найди BD.'};
  const ordinary = geometryQuestionDiagram(lesson, original);
  const written = {...original, writtenProposal:{text:'999999'}, prompt:`Ученик ответил на вопрос «${original.prompt}» так: «999999». Проверь его ответ: объясни, что верно или неверно, и при необходимости исправь.`};
  assert.equal(geometryQuestionPrompt(written), original.prompt);
  assert.equal(geometryQuestionDiagram(lesson, written), ordinary);
  for (const item of geometry) {
    const question = generateQuestionVariant(item, item.questions[0], 31);
    const poisoned = {...question, options:['SECRET_ANSWER'], answer:0, expectedAnswer:'SECRET_ANSWER', explanation:'SECRET_ANSWER', hint:'SECRET_ANSWER'};
    assert.equal(geometryQuestionDiagram(item, poisoned), geometryQuestionDiagram(item, question), item.id);
    assert.doesNotMatch(geometryQuestionDiagram(item, poisoned), /SECRET_ANSWER/);
  }
});

test('algebra stays unchanged and absent questions do not render empty figure cards', () => {
  assert.equal(geometryQuestionDiagram(lessons.find(lesson => lesson.subject === 'algebra'), {prompt:'x + 1 = 4'}), '');
  assert.equal(geometryQuestionDiagram(geometry[0], null), '');
});

test('course choice, text, written, recall and repair views display the exercise diagram', () => {
  const covered = new Set();
  for (const lesson of geometry) {
    const initial = createCourse(lesson, 71);
    const plan = coursePlan(lesson, initial.seed);
    for (const [stepIndex, step] of plan.steps.entries()) {
      if (!step.question) continue;
      const kind = step.question.kind === 'theory' ? 'recall' : step.question.inputMode || 'choice';
      if (covered.has(kind)) continue;
      covered.add(kind);
      const course = {...initial, phase:'question', stepIndex};
      assert.match(courseView({course}, lesson, {}), /data-question-diagram=/, kind);
      assert.match(courseView({course:{...course, phase:'repair'}}, lesson, {}), /data-question-diagram=/, `repair ${kind}`);
    }
  }
  assert.deepEqual([...covered].sort(), ['choice', 'recall', 'text', 'written']);
});

test('legacy and spaced review exercises display their own drawing', () => {
  const lesson = geometry.find(lesson => lesson.id === 'geometry-8-trapezoid');
  for (const mode of ['learn', 'review']) {
    const questions = mode === 'review' ? reviewQuestions[lesson.id] : lesson.questions;
    const html = lessonView({mode, step:0, answers:[], selected:null}, {...lesson, questions}, {});
    assert.match(html, /data-question-diagram="geometry-8-trapezoid"/);
  }
});

test('entry recap and diagnostic screens render the diagram before answer choices', () => {
  const source = geometry.find(lesson => lesson.id === 'geometry-8-parallelogram-tests');
  const target = geometry.find(lesson => lesson.id === 'geometry-8-trapezoid');
  for (const phase of ['question', 'repair']) {
    const gate = {sourceLessonId:source.id, targetLessonId:target.id, round:0, phase, step:1, selected:null, checked:false, answers:[], failures:0, createdAt:1792926000000};
    const html = recapView(gate, source, target, lessons);
    assert.match(html, /data-question-diagram="geometry-8-parallelogram-tests"/);
    if (phase === 'question') assert.ok(html.indexOf('data-question-diagram=') < html.indexOf('data-recap-answer='));
  }
  const draft = createAdaptiveDraft(8, 'geometry', 1792926000000);
  assert.equal(getAdaptiveState(draft).question.subject, 'geometry');
  const html = assessmentView({profile:{grade:8}, assessmentDraft:draft}, lessons);
  assert.match(html, /data-question-diagram=/);
  assert.ok(html.indexOf('data-question-diagram=') < html.indexOf('data-diagnostic-answer='));
});
