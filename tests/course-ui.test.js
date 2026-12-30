import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lessons } from '../dist/content.js';
import { coursePlan, createCourse, currentCourseStep, continueCourseTheory, selectCourseAnswer, checkCourse, helpCourse, advanceCourse, retryCourse, completeCourse } from '../dist/course.js';
import { courseView } from '../dist/course-ui.js';
import { esc } from '../dist/ui.js';
import { lessonText } from '../dist/content-copy.js';
import { lessonTheoryPages } from '../dist/theory-pages.js';
import { notebookExample } from '../dist/notebook-content.js';
import { geometryQuestionDiagram } from '../dist/question-diagrams.js';
import { learnerTheory } from '../dist/learner-guides.js';

const lesson = lessons.find(item => item.id === 'geometry-8-trapezoid');
const nextLesson = lessons.find(item => item.id === 'geometry-8-pythagoras');
const render = (course, session = {}, next = null) => courseView({ lessonId:lesson.id, course, ...session }, lesson, {}, next);
const answer = (course, correct = true) => {
  const q = currentCourseStep(course,lesson).question;
  const choice = q.inputMode === 'text' ? correct ? String(q.expectedAnswer ?? q.answerSpec?.value ?? q.options[q.answer]) : '987654321' : correct ? q.answer : (q.answer + 1) % q.options.length;
  return checkCourse(selectCourseAnswer(course,choice,lesson,q.id),lesson,q.id);
};
function until(predicate, initial = createCourse(lesson,41)) {
  let course=initial;
  for(let i=0;i<100&&!predicate(course);i++) {
    if(course.phase==='theory')course=continueCourseTheory(course,lesson);
    else if(course.phase==='question')course=answer(course);
    else if(course.phase==='feedback')course=advanceCourse(course,lesson);
    else if(course.phase==='repair')course=retryCourse(course,lesson);
    else throw Error('Unexpected phase '+course.phase);
  }
  assert.ok(predicate(course));return course;
}

test('the first theory screen contains one reading card and a collapsed lesson outline',()=>{
  const course=createCourse(lesson,41),html=render(course),plan=coursePlan(lesson,course.seed);
  const step=currentCourseStep(course,lesson),pages=lessonTheoryPages(step,lesson);
  assert.match(html,/Этап 1 из 6/);
  assert.equal((html.match(/class="course-block-number"/g)||[]).length,6);
  assert.match(html,/<details class="course-outline">/);
  assert.doesNotMatch(html,/<details class="course-outline" open/);
  assert.equal((html.match(/data-theory-panel/g)||[]).length,1);
  assert.ok(html.includes(esc(lessonText(pages[0].title))));
  for(const paragraph of pages[0].paragraphs) assert.ok(html.includes(esc(lessonText(paragraph))));
  assert.match(html,/data-theory-page="0"/);
  assert.doesNotMatch(html,/class="notebook-sheet"|data-course-input|data-course-answer=/);
  assert.ok(html.includes(`aria-valuemax="${plan.steps.length}"`));
  assert.doesNotMatch(html,/К простым задачам/);
});

test('the early worked example shows a concrete notebook record and the matching problem diagram',()=>{
  const course=createCourse(lesson,41),step=currentCourseStep(course,lesson),pages=lessonTheoryPages(step,lesson);
  const index=pages.findIndex(page=>page.kind==='notebook');
  assert.ok(index>0 && index<pages.length-1);
  const html=render(course,{theoryPage:{stepId:step.id,index}});
  const example=notebookExample(lesson);
  assert.match(html,/Пример и запись решения/);
  assert.match(html,/<div class="notebook-sheet">/);
  assert.match(html,/<ol class="notebook-lines">/);
  assert.doesNotMatch(html,/Посмотреть образец записи/);
  assert.ok(html.includes(esc(lessonText(example.prompt))));
  assert.ok(html.includes(geometryQuestionDiagram(lesson,example.question)));
  for(const line of example.steps) assert.ok(html.includes(esc(line.write)));
  assert.match(html,/Далее/);
  assert.match(html,/data-action="course-theory-back"/);
  assert.match(html,/sqrt\(5\)/);
  assert.match(html,/3\/4/);
  assert.match(html,/3\*4/);
});

test('deeper examples and mistake advice are separate cards after simple practice',()=>{
  const course=until(c=>c.phase==='theory'&&currentCourseStep(c,lesson).blockIndex===2);
  const step=currentCourseStep(course,lesson),pages=lessonTheoryPages(step,lesson);
  const first=render(course);
  assert.match(first,/Этап 3 из 6/);
  assert.equal((first.match(/data-theory-panel/g)||[]).length,1);
  assert.doesNotMatch(first,/class="theory-mistake-list"/);
  const mistakeIndex=pages.findIndex(page=>page.kind==='mistakes');
  assert.equal(mistakeIndex,pages.length-1);
  const mistakes=render(course,{theoryPage:{stepId:step.id,index:mistakeIndex}});
  for(const mistake of lesson.mistakes)assert.ok(mistakes.includes(esc(lessonText(mistake))));
  assert.match(mistakes,/Перейти к самостоятельной работе/);
});

test('independent stage uses labelled text input with no offered answers and preserves the draft',()=>{
  const course=until(c=>c.phase==='question'&&currentCourseStep(c,lesson).question?.inputMode==='text');
  const q=currentCourseStep(course,lesson).question;
  const html=render(course);
  assert.match(html,/data-course-input/);
  assert.match(html,/label for="course-answer"/);
  assert.doesNotMatch(html,/data-course-answer=/);
  assert.match(html,/data-action="course-check"[^>]*disabled/);
  assert.match(html,/data-math-insert="\/"/);
  const selected=selectCourseAnswer(course,'12/3',lesson,q.id);
  assert.match(render(selected),/value="12\/3"/);
  assert.doesNotMatch(render(selected),/data-action="course-check"[^>]*disabled/);
  const checked=render(answer(course));
  assert.match(checked,/<h2>Верно<\/h2>/);
  assert.match(checked,/readonly/);
  assert.match(checked,/data-action="course-next"/);
});

test('selected written-work tasks keep learner notes and clearly offer self-check against the solution',()=>{
  const course=until(c=>c.phase==='question'&&currentCourseStep(c,lesson).question?.solutionRequested);
  const q=currentCourseStep(course,lesson).question;
  const html=render(course,{solutionNotes:{[q.id]:'1. a=4\n2. <script>wrong</script>'}});
  assert.match(html,/data-course-notes/);
  assert.match(html,/Проверяется только ответ/);
  assert.match(html,/&lt;script&gt;wrong&lt;\/script&gt;/);
  assert.doesNotMatch(html,/<script>/);
});

test('repair keeps completed progress, explains current mistake and does not promise restarting the whole lesson',()=>{
  const course=until(c=>c.phase==='question'&&currentCourseStep(c,lesson).blockIndex===3);
  const q=currentCourseStep(course,lesson).question;
  for(const failed of [answer(course,false),helpCourse(course,lesson,q.id)]){
    assert.equal(failed.phase,'repair');
    const html=render(failed);
    assert.match(html,/место в уроке и записи сохраняются/);
    assert.ok(html.includes(esc(lessonText(q.explanation))));
    assert.match(html,/data-action="course-retry"/);
    assert.doesNotMatch(html,/data-course-answer=|data-action="course-complete"/);
  }
});

test('recall stage returns to memory questions with answer choices',()=>{
  const course=until(c=>c.phase==='question'&&currentCourseStep(c,lesson).blockIndex===4);
  assert.match(render(course),/Вопрос по теории/);
  assert.match(render(course),/data-course-answer=/);
  assert.doesNotMatch(render(course),/data-course-input/);
});

test('finish reports completed practice and keeps the saved result and scheduled review',()=>{
  const course=until(c=>c.phase==='ready');
  assert.match(render(course),/Задания выполнены/);
  assert.match(render(course),/>11<\/strong><span>заданий пройдено/);
  const complete=completeCourse(course,lesson);
  const html=render(complete,{resultSaved:true,earned:20,nextReviewLabel:'Повторим завтра'},nextLesson);
  assert.match(html,/Результат сохранён/);
  assert.match(html,/\+20 XP/);
  assert.match(html,/Повторим завтра/);
  assert.ok(html.includes(`data-lesson="${nextLesson.id}"`));
});

const normalizedText = html => html.replace(/<[^>]+>/g,' ').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&amp;/g,'&').replace(/\s+/g,'');

test('all rewritten rules and original formulas, examples and proofs remain reachable across the reading cards',()=>{
  const before=JSON.stringify(lessons);
  for(const item of lessons){
    const plan=coursePlan(item,123),course=createCourse(item,123);
    const rendered=[];
    for(const stepIndex of plan.steps.map((step,index)=>step.type==='theory'?index:-1).filter(index=>index>=0)) {
      const current={...course,stepIndex,phase:'theory'};
      const step=currentCourseStep(current,item);
      const pages=lessonTheoryPages(step,item);
      for(let index=0;index<pages.length;index++) {
        const html=courseView({course:current,theoryPage:{stepId:step.id,index}},item,{});
        assert.equal((html.match(/data-theory-panel/g)||[]).length,1,`${item.id}: ${index}`);
        rendered.push(html);
      }
    }
    const text=normalizedText(rendered.join(' '));
    for(const section of learnerTheory(item).sections) for(const key of ['body','proof','example','formula']) {
      if(section[key])assert.ok(text.includes(normalizedText(esc(key === 'formula' ? section[key] : lessonText(section[key])))),`${item.id}: ${section.heading}: ${key}`);
    }
  }
  assert.equal(JSON.stringify(lessons),before,'reading cards must not change exercises or stored course identities');
});
