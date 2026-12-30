import test from 'node:test';
import assert from 'node:assert/strict';
import { lessons } from '../dist/content.js';
import { reviewQuestions } from '../dist/review-content.js';
import {coursePlan,getCourseContent,legacyCoursePlan,createCourse,readCourse,currentCourseStep,continueCourseTheory,selectCourseAnswer,checkCourse,confirmCourseWritten,reviseCourseWritten,helpCourse,advanceCourse,retryCourse,completeCourse,courseEvidence} from '../dist/course.js';
const lesson=lessons.find(item=>item.id==='algebra-8-square-roots');
const correctChoice=q=>q.inputMode==='written'?'Использую подходящее правило и проверяю условия.':q.inputMode==='text'?String(q.expectedAnswer??q.answerSpec?.value??q.acceptedAnswers[0]):q.answer;
function answer(course,correct=true,item=lesson){const q=currentCourseStep(course,item).question;const choice=correct?correctChoice(q):q.inputMode==='text'?'incorrect':(q.answer+1)%q.options.length;return checkCourse(selectCourseAnswer(course,choice,item,q.id),item,q.id);}
function passUntil(course,stop='ready',item=lesson){
  for(let safety=0;safety<100&&course.phase!==stop;safety++){
    if(course.phase==='theory')course=continueCourseTheory(course,item);
    else if(course.phase==='question')course=answer(course,true,item);
    else if(course.phase==='self-check')course=confirmCourseWritten(course,item);
    else if(course.phase==='feedback')course=advanceCourse(course,item);
    else if(course.phase==='repair'||course.phase==='reinforcement')course=retryCourse(course,item);
    else if(course.phase==='ready')course=completeCourse(course,item);
    else break;
  }
  assert.equal(course.phase,stop,item.id);return course;
}
test('every course in the active pack exposes six stages with progressive practice and recall without mutating sources',()=>{
  assert.ok(lessons.length>=12,'the pack provides lessons');
  for(const item of lessons){
    const before=JSON.stringify([item,reviewQuestions[item.id]]),plan=coursePlan(item,42);
    assert.ok(plan,item.id);assert.equal(plan.version,2);assert.equal(plan.blocks.length,6);
    assert.deepEqual(plan.blocks.map(block=>block.kind),['foundation','easy','deeper','hard','recall','result']);
    assert.equal(plan.questionCount,11);assert.equal(plan.steps.filter(step=>step.question).length,11);
    assert.equal(plan.steps.at(-1).type,'result');
    assert.deepEqual(plan.steps.filter(step=>step.type==='theory').map(step=>step.blockIndex),[0,2]);
    assert.equal(plan.steps.filter(step=>step.question?.kind==='theory').length,3);
    assert.equal(JSON.stringify([item,reviewQuestions[item.id]]),before,item.id);
  }
});
test('source theory, proofs, worked examples and mistake advice remain accessible in order',()=>{
  for(const item of lessons){
    const plan=getCourseContent(item,17),sections=plan.blocks[0].sections;
    assert.deepEqual(sections.slice(1),item.theory.sections,item.id);
    assert.equal(sections[0].body,item.theory.body);assert.equal(plan.blocks[0].formula,item.theory.formula);
    assert.equal(plan.blocks[0].example,item.theory.example);
    assert.deepEqual(plan.blocks[2].mistakes,item.mistakes||[]);
    assert.match(plan.blocks[0].notebook,/тетради/);
  }
});
test('clean progress reaches the encouraging result after independent checks and explicit completion',()=>{
  let course=createCourse(lesson,123);const stages=[];
  while(course.phase!=='ready'){
    if(course.phase==='theory'){stages.push(currentCourseStep(course,lesson).blockIndex);course=continueCourseTheory(course,lesson);}
    else if(course.phase==='question')course=answer(course);
    else course=advanceCourse(course,lesson);
  }
  assert.deepEqual(stages,[0,2]);assert.equal(course.answers.length,11);
  assert.equal(currentCourseStep(course,lesson).blockIndex,5);
  assert.equal(courseEvidence(course,lesson),null);
  course=completeCourse(course,lesson);const evidence=courseEvidence(course,lesson);
  assert.equal(evidence.firstAttemptCorrect,11);assert.equal(evidence.totalQuestions,11);
  assert.equal(evidence.version,2);assert.equal(evidence.seed,123);assert.equal(evidence.reinforcementRounds,0);
});
test('an error requires local repair and a fresh attempt, never a whole repeated reinforcement round',()=>{
  let course=continueCourseTheory(createCourse(lesson,771),lesson);
  const original=currentCourseStep(course,lesson).question;course=answer(course,false);
  assert.equal(course.phase,'repair');assert.equal(course.errors,1);
  assert.equal(advanceCourse(course,lesson),course);assert.equal(completeCourse(course,lesson),course);
  course=retryCourse(course,lesson);const retry=currentCourseStep(course,lesson).question;
  assert.notEqual(retry.id,original.id);assert.notEqual(retry.prompt,original.prompt);assert.equal(currentCourseStep(course,lesson).repeated,true);
  assert.equal(checkCourse(course,lesson,original.id),course);
  course=completeCourse(passUntil(course),lesson);const evidence=courseEvidence(course,lesson);
  assert.equal(evidence.firstAttemptCorrect,10);assert.equal(evidence.errors,1);assert.equal(evidence.reinforcementRounds,0);
  assert.equal(course.answers.length,12);
});
test('help is recorded, cannot grant a correct answer and needs one independently corrected attempt',()=>{
  let course=continueCourseTheory(createCourse(lesson,173),lesson),q=currentCourseStep(course,lesson).question;
  course=selectCourseAnswer(course,correctChoice(q),lesson,q.id);course=helpCourse(course,lesson,q.id);
  assert.equal(course.phase,'repair');assert.equal(course.answers[0].correct,false);assert.equal(course.answers[0].helped,true);
  course=completeCourse(passUntil(retryCourse(course,lesson)),lesson);
  const evidence=courseEvidence(course,lesson);assert.equal(evidence.helpRequests,1);assert.equal(evidence.firstAttemptCorrect,10);assert.equal(evidence.reinforcementRounds,0);
});
test('deterministic seeds and save replay preserve text selections, errors, feedback and completion',()=>{
  assert.deepEqual(coursePlan(lesson,871),coursePlan(lesson,871));
  let course=createCourse(lesson,871);const restore=value=>{const restored=readCourse(JSON.parse(JSON.stringify(value)),lesson);assert.deepEqual(restored,value);return restored;};
  for(let i=0;i<100&&course.phase!=='complete';i++){
    course=restore(course);
    if(course.phase==='theory')course=continueCourseTheory(course,lesson);
    else if(course.phase==='question'){
      const q=currentCourseStep(course,lesson).question;
      course=restore(selectCourseAnswer(course,correctChoice(q),lesson,q.id));course=checkCourse(course,lesson,q.id);
    }else if(course.phase==='feedback')course=advanceCourse(course,lesson);
    else if(course.phase==='ready')course=completeCourse(course,lesson);
  }
  assert.ok(courseEvidence(restore(course),lesson));
});
test('forged phases and counters cannot replace transcript evidence, and illegal events are rejected',()=>{
  const first=createCourse(lesson,11),forged=readCourse({...first,phase:'complete',answers:[{correct:true}],mastered:true},lesson);
  assert.equal(forged.phase,'theory');assert.equal(courseEvidence(forged,lesson),null);
  const complete=completeCourse(passUntil(first),lesson),bad=JSON.parse(JSON.stringify(complete));
  const event=bad.events.find(event=>event.type==='answer');event.choice=(event.choice+1)%4;
  assert.equal(readCourse(bad,lesson),null);assert.equal(readCourse({...complete,events:complete.events.slice(1)},lesson),null);
  assert.equal(readCourse({...complete,lessonId:'other'},lesson),null);
  assert.equal(readCourse({...complete,seed:-1},lesson),null);
  assert.deepEqual(courseEvidence(readCourse({version:2,recipeRevision:complete.recipeRevision,seed:11,lessonId:lesson.id,events:complete.events},lesson),lesson),courseEvidence(complete,lesson));
});
test('stale and duplicate actions cannot skip theory, practice, or completion',()=>{
  let course=createCourse(lesson,10);
  assert.equal(completeCourse(course,lesson),course);assert.equal(retryCourse(course,lesson),course);assert.equal(checkCourse(course,lesson,'missing'),course);
  course=continueCourseTheory(course,lesson);const q=currentCourseStep(course,lesson).question;
  assert.equal(continueCourseTheory(course,lesson),course);assert.equal(checkCourse(course,lesson,q.id),course);
  assert.equal(selectCourseAnswer(course,-1,lesson,q.id),course);
  course=answer(course);assert.equal(checkCourse(course,lesson,q.id),course);assert.equal(helpCourse(course,lesson,q.id),course);assert.equal(advanceCourse(course,lesson,'stale'),course);
});
test('all authored courses can produce replayable completion with choice and free input',()=>{
  for(const item of lessons){
    let course=passUntil(createCourse(item,671),'complete',item);
    const evidence=courseEvidence(readCourse({version:2,recipeRevision:course.recipeRevision,seed:course.seed,lessonId:item.id,events:course.events},item),item);
    assert.equal(evidence?.totalQuestions,11,item.id);assert.equal(evidence?.firstAttemptCorrect+evidence?.writtenCount,11,item.id);
  }
});
test('legacy completed transcripts and meaningful drafts preserve their seven-question evidence',()=>{
  let course=readCourse({version:1,lessonId:lesson.id,events:[]},lesson);
  assert.deepEqual(coursePlan(lesson,0,1),legacyCoursePlan(lesson));
  course=passUntil(course,'complete');const evidence=courseEvidence(course,lesson);
  assert.equal(evidence.version,1);assert.equal(evidence.totalQuestions,7);assert.equal(evidence.firstAttemptCorrect,7);
  assert.deepEqual(readCourse(JSON.parse(JSON.stringify(course)),lesson),course);
});
test('legacy repair no longer demands endless whole-course reinforcement rounds',()=>{
  let course=readCourse({version:1,lessonId:lesson.id,events:[]},lesson);
  course=continueCourseTheory(course,lesson);course=answer(course,false);course=retryCourse(course,lesson);
  course=passUntil(course,'reinforcement');assert.equal(courseEvidence(course,lesson),null);
  course=retryCourse(course,lesson);assert.equal(course.phase,'ready');assert.equal(course.events.at(-1).type,'resolve');
  course=completeCourse(course,lesson);assert.equal(courseEvidence(course,lesson).totalQuestions,7);
  assert.deepEqual(readCourse(JSON.parse(JSON.stringify(course)),lesson),course);
});
test('historical v1 completions containing old whole reinforcement rounds still replay exactly',()=>{
  let course=readCourse({version:1,lessonId:lesson.id,events:[]},lesson);
  course=continueCourseTheory(course,lesson);course=answer(course,false);course=retryCourse(course,lesson);
  course=passUntil(course,'reinforcement');
  const oldRetry={type:'retry',stepId:currentCourseStep(course,lesson).id};
  course=readCourse({...course,events:[...course.events,oldRetry]},lesson);
  assert.equal(course.phase,'question');assert.equal(course.reinforcing,true);
  course=passUntil(course,'complete');
  assert.equal(courseEvidence(course,lesson).reinforcementRounds,1);
  assert.deepEqual(readCourse(JSON.parse(JSON.stringify(course)),lesson),course);
});

test('parameterized square-root practice avoids duplicate examples inside a session',()=>{
  for(let seed=0;seed<30;seed++){const questions=coursePlan(lesson,seed).steps.filter(step=>step.question?.kind==='practice').map(step=>step.question.prompt);assert.equal(new Set(questions).size,questions.length,`seed ${seed}`);}
});
test('authored retry keeps its own answer metadata when moving between numeric and conceptual examples',()=>{
  const item=lessons.find(l=>l.subject==='geometry');let course=createCourse(item,172);
  while(!(course.phase==='question'&&currentCourseStep(course,item).blockIndex===3&&currentCourseStep(course,item).preserveAuthored)){
    if(course.phase==='theory')course=continueCourseTheory(course,item);
    else if(course.phase==='question')course=answer(course,true,item);
    else course=advanceCourse(course,item);
  }
  let errors=0;
  for(let attempt=0;attempt<6;attempt++){
    if(currentCourseStep(course,item).question.inputMode==='written') {
      const q=currentCourseStep(course,item).question;
      assert.equal(q.expectedAnswer,undefined);
      course=checkCourse(selectCourseAnswer(course,'Объясняю правило и обосновываю вывод.',item,q.id),item,q.id);
      assert.equal(course.phase,'self-check');
      break;
    }
    course=answer(course,false,item);course=retryCourse(course,item);
    errors++;
    const q=currentCourseStep(course,item).question;
    if(q.inputMode==='text') {
      const tested=checkCourse(selectCourseAnswer(course,String(q.options[q.answer]),item,q.id),item,q.id);
      assert.equal(tested.phase,'feedback',q.prompt);
    } else assert.equal(q.expectedAnswer,undefined,'a conceptual retry cannot retain the previous numeric answer');
  }
  assert.equal(courseEvidence(passUntil(course,'complete',item),item).errors,errors);
});

test('written reasoning must be submitted and explicitly self-checked; it never becomes an automatically correct answer',()=>{
  // Any lesson whose seeded plan contains a written-reasoning task.
  const item=lessons.find(l=>coursePlan(l,7241).steps.some(step=>step.question?.inputMode==='written'));
  let course=createCourse(item,7241);
  for(let i=0;i<40;i++){
    const q=currentCourseStep(course,item)?.question;
    if(course.phase==='question'&&q?.inputMode==='written')break;
    if(course.phase==='theory')course=continueCourseTheory(course,item);
    else if(course.phase==='question')course=answer(course,true,item);
    else if(course.phase==='feedback')course=advanceCourse(course,item);
  }
  const q=currentCourseStep(course,item).question;assert.equal(q.inputMode,'written');
  assert.equal(confirmCourseWritten(course,item,q.id),course);
  const short=selectCourseAnswer(course,'да',item,q.id);assert.equal(checkCourse(short,item,q.id),short);
  assert.equal(selectCourseAnswer(course,'а'.repeat(2001),item,q.id),course);
  const original='Сравниваю две стороны и угол между ними. Применяю первый признак равенства.';
  course=checkCourse(selectCourseAnswer(course,original,item,q.id),item,q.id);
  assert.equal(course.phase,'self-check');assert.equal(course.answers.at(-1)?.selfChecked,undefined);
  assert.equal(advanceCourse(course,item,q.id),course);
  assert.deepEqual(readCourse(JSON.parse(JSON.stringify(course)),item),course);
  course=reviseCourseWritten(course,item,q.id);assert.equal(course.selected,original);
  assert.equal(currentCourseStep(course,item).question.id,q.id);
  course=checkCourse(course,item,q.id);
  assert.equal(confirmCourseWritten(course,item,'stale'),course);
  course=confirmCourseWritten(course,item,q.id);
  assert.equal(course.phase,'feedback');assert.equal(course.answers.at(-1).correct,false);assert.equal(course.answers.at(-1).selfChecked,true);
  assert.deepEqual(readCourse(JSON.parse(JSON.stringify(course)),item),course);
  assert.equal(confirmCourseWritten(course,item,q.id),course);
  const completed=passUntil(course,'complete',item),evidence=courseEvidence(completed,item);
  assert.ok(evidence.writtenCount>0);assert.equal(evidence.distinctQuestions+evidence.writtenCount,11);
  assert.equal(evidence.answers.some(answer=>answer.questionId===q.id.replace(/:attempt:\d+$/,'')),false);
});
