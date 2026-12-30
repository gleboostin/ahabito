import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lessons } from '../dist/content.js';
import { reviewQuestions } from '../dist/review-content.js';
import { copy as packCopy } from '../dist/pack/index.js';
import { lessonText } from '../dist/content-copy.js';
import { theoryCopy } from '../dist/theory-copy.js';
import { notebookExample } from '../dist/notebook-content.js';
import { theoryPageView, theoryReaderView, notebookView } from '../dist/theory-ui.js';
import { coursePlan, createCourse, currentCourseStep, continueCourseTheory,
  selectCourseAnswer, checkCourse, advanceCourse, readCourse } from '../dist/course.js';
import { courseView } from '../dist/course-ui.js';
import { recapQuestion } from '../dist/recap.js';
import { recapView } from '../dist/recap-ui.js';
import { freshState } from '../dist/model.js';
import { esc, copyEsc, icon, lessonCard, detailedTheory, accountView, lessonView } from '../dist/ui.js';

const edits = new Map(packCopy);
const helpers = {esc, icon};
function strings(value, result = new Set()) {
  if (typeof value === 'string') result.add(value);
  else if (Array.isArray(value)) value.forEach(item => strings(item, result));
  else if (value && typeof value === 'object') Object.values(value).forEach(item => strings(item, result));
  return result;
}
const record = (source, target, phase = 'repair') => ({sourceLessonId:source.id,
  targetLessonId:target.id, round:0, phase, step:0, selected:null, checked:true,
  answers:[], failures:1, createdAt:1_700_000_000_000});

test('every registered editorial replacement refers to real teaching content and has an unambiguous value', () => {
  const originals = strings([lessons, reviewQuestions,
    ...lessons.map(theoryCopy), ...lessons.map(notebookExample)]);
  const seen = new Map();
  for (const [before, after] of packCopy) {
    assert.equal(typeof before, 'string');
    assert.equal(typeof after, 'string');
    assert.ok(before.trim() && after.trim());
    assert.notEqual(before, after);
    assert.ok(originals.has(before), `Unused editorial replacement: ${before}`);
    if (seen.has(before)) assert.equal(after, seen.get(before), `Conflicting replacement: ${before}`);
    seen.set(before, after);
    assert.equal(lessonText(before), after);
  }
  // Every grade and subject the pack teaches has at least one edited lesson.
  for (const { grade, subject } of new Map(lessons.map(item => [`${item.grade}/${item.subject}`, item])).values()) {
    assert.ok(lessons.filter(item => item.grade === grade && item.subject === subject)
      .some(item => [...strings([item,theoryCopy(item),notebookExample(item)])].some(text => edits.has(text))), `${grade}/${subject}: no edited lesson`);
  }
});

test('edited descriptions and section explanations appear in the catalogue and reading UI', () => {
  for (const subject of ['algebra', 'geometry']) {
    const item = lessons.find(lesson => lesson.subject === subject && edits.has(lesson.description)
      && lesson.theory.sections?.some(section => edits.has(section.heading) || edits.has(section.body)));
    assert.ok(item, subject);
    const card = lessonCard(item, freshState());
    assert.ok(card.includes(copyEsc(item.description)), item.id);
    assert.ok(!card.includes(esc(item.description)), item.id);
    const detail = detailedTheory(item);
    for (const section of learnerTheory(item).sections) for (const field of ['heading','body','example','proof']) {
      if (section[field]) assert.ok(detail.includes(copyEsc(section[field])), `${item.id}/${field}`);
    }
    const reader = theoryReaderView(item, helpers);
    const editedHeading = learnerTheory(item).sections.find(section => edits.has(section.heading));
    if (editedHeading) assert.ok(reader.includes(copyEsc(editedHeading.heading)), item.id);
  }
});

test('rendering every lesson leaves source theory, options, answer keys, diagrams and seeded exercises unchanged', () => {
  const before = JSON.stringify([lessons, reviewQuestions]);
  for (const item of lessons) {
    const seed = 7919;
    const initial = createCourse(item, seed);
    const planBefore = JSON.stringify(coursePlan(item, seed));
    const stepBefore = JSON.stringify(currentCourseStep(initial, item));
    const introBefore = JSON.stringify(theoryCopy(item));
    const notebookBefore = JSON.stringify(notebookExample(item));
    const sessionBefore = JSON.stringify(initial);
    theoryReaderView(item, helpers);
    notebookView(item, helpers);
    detailedTheory(item);
    lessonCard(item, freshState());
    courseView({course:initial}, item, {});
    lessonView({step:0,mode:'review',selected:0,checked:true,answers:[],showTheory:true},item,{});
    const target = lessons.find(other => other.id !== item.id && other.subject === item.subject);
    const gate = record(item, target);
    const questionBefore = JSON.stringify(recapQuestion(gate, lessons));
    recapView(gate, item, target, lessons);
    assert.equal(JSON.stringify(recapQuestion(gate, lessons)), questionBefore, `${item.id}: recap source`);
    assert.equal(JSON.stringify(coursePlan(item, seed)), planBefore, `${item.id}: deterministic plan`);
    assert.equal(JSON.stringify(currentCourseStep(initial, item)), stepBefore, `${item.id}: current question`);
    assert.equal(JSON.stringify(initial), sessionBefore, `${item.id}: session`);
    assert.equal(JSON.stringify(theoryCopy(item)), introBefore, `${item.id}: introduction`);
    assert.equal(JSON.stringify(notebookExample(item)), notebookBefore, `${item.id}: notebook`);
  }
  assert.equal(JSON.stringify([lessons, reviewQuestions]), before);
});

test('an answered seeded course restores the same transcript before and after viewing its edited theory', () => {
  for (const id of ['algebra-8-rational-expressions','geometry-8-trapezoid']) {
    const item = lessons.find(lesson => lesson.id === id);
    let course = continueCourseTheory(createCourse(item, 47), item);
    const question = currentCourseStep(course,item).question;
    assert.ok(question);
    course = checkCourse(selectCourseAnswer(course,question.answer,item,question.id),item,question.id);
    course = advanceCourse(course,item);
    const saved = JSON.stringify(course);
    const restoredBefore = readCourse(JSON.parse(saved),item);
    const nextBefore = currentCourseStep(restoredBefore,item);
    theoryReaderView(item, helpers);
    courseView({course:restoredBefore},item,{});
    const restoredAfter = readCourse(JSON.parse(saved),item);
    assert.deepEqual(restoredAfter,restoredBefore);
    assert.deepEqual(currentCourseStep(restoredAfter,item),nextBefore);
    assert.equal(JSON.stringify(course),saved);
  }
});

test('unknown text is unchanged, and escaping is still applied after a display replacement', () => {
  for (const input of [undefined,null,0,false,'','x < 0; A(1; 2; 3); √(x²) = |x|','<img src=x onerror="alert(1)">']) {
    assert.equal(lessonText(input),input);
    assert.equal(copyEsc(input),esc(input));
  }
  const entry = [...edits].find(([,after]) => after.includes('<') || after.includes('>'));
  assert.ok(entry, 'At least one mathematical inequality exercises escaping');
  assert.equal(copyEsc(entry[0]),esc(entry[1]));
  const html=theoryPageView({kind:'rule',paragraphs:[entry[0]]},lessons[0],helpers);
  assert.ok(html.includes(esc(entry[1])));
  assert.doesNotMatch(html,/<script|onerror=/);
});

test('formulas, answer choices, student names and written answers are not run through editorial substitutions', () => {
  const [original, edited] = [...edits].find(([before]) => before.length < 35);
  const item = lessons.find(lesson => lesson.id === 'geometry-8-trapezoid');
  const page = theoryPageView({kind:'rule',paragraphs:[original],formula:original,answer:original},item,helpers);
  assert.ok(page.includes(`<p>${esc(edited)}</p>`));
  assert.ok(page.includes(`<div class="formula theory-formula">${esc(original)}</div>`));
  assert.ok(page.includes(`<strong>Ответ:</strong> ${esc(original)}`));
  const synthetic = {...item,questions:[{prompt:original,options:[original,'<img src=x>'],answer:0,explanation:original,hint:original}]};
  const quiz=lessonView({step:0,mode:'review',selected:0,checked:true,answers:[]},synthetic,{});
  assert.ok(quiz.includes(`<h1>${esc(edited)}</h1>`));
  assert.ok(quiz.includes(`<span>${esc(original)}</span>`));
  assert.ok(quiz.includes('&lt;img src=x&gt;'));
  assert.doesNotMatch(quiz,/<img src=x>/);
  const state = freshState();
  state.learner={...state.learner,onboarded:true,profile:{name:original,grade:8,country:'<script>name</script>',goal:'understand',focus:'both'}};
  const profile=accountView(state,{},lessons);
  assert.ok(profile.includes(`<h2 id="account-identity-title">${esc(original)}</h2>`));
  assert.ok(profile.includes('&lt;script&gt;name&lt;/script&gt;'));
  assert.doesNotMatch(profile,/<script>/);
  const initial=createCourse(item,91),plan=coursePlan(item,91);
  const stepIndex=plan.steps.findIndex(step=>step.question?.inputMode==='text' && step.question.solutionRequested);
  assert.ok(stepIndex>=0);
  const course={...initial,stepIndex,phase:'question',selected:original};
  const question=currentCourseStep(course,item).question;
  const notes=`${original}\n<script>student</script>`;
  const session={course,solutionNotes:{[question.id]:notes}};
  const before=structuredClone(session);
  const html=courseView(session,item,{});
  assert.ok(html.includes(`value="${esc(original)}"`));
  assert.ok(html.includes(esc(notes)));
  assert.doesNotMatch(html,/<script>/);
  assert.deepEqual(session,before);
});
import { learnerTheory } from '../dist/learner-guides.js';
