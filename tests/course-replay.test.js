import test from 'node:test';
import assert from 'node:assert/strict';
import { lessons } from '../dist/content.js';
import {
  coursePlan, readCourse, currentCourseStep, continueCourseTheory, helpCourse, retryCourse, courseEvidence,
} from '../dist/course.js';

const lesson = lessons.find(item => item.id === 'algebra-8-square-roots');
const formats = [{version:1}, {version:2,seed:77}, {version:2,seed:77,recipeRevision:1}];

function retries(format, count) {
  const initial = readCourse({...format,lessonId:lesson.id,events:[]},lesson);
  const first = continueCourseTheory(initial,lesson);
  const base = currentCourseStep(first,lesson).question.id.replace(/:attempt:0$/, '');
  const events = [{type:'theory',stepId:currentCourseStep(initial,lesson).id}];
  for (let index=0;index<count;index++) {
    const stepId = `${base}:attempt:${index}`;
    events.push({type:'help',stepId},{type:'retry',stepId});
  }
  return {...initial,events};
}

function freeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}

// Count visits to reconstructed answer history, including array copies, rather
// than relying on a machine-dependent wall-clock threshold. Fixed-size question
// banks are not answer history and do not count toward this work bound.
function historyWork(read) {
  let visits = 0;
  const visit = value => { if (value?.baseQuestionId) visits++; };
  const iterator = Array.prototype[Symbol.iterator];
  const methods = Object.fromEntries(['filter','some','find','findLast','map','reduce'].map(name => [name,Array.prototype[name]]));
  try {
    Array.prototype[Symbol.iterator] = function* () {
      const source = iterator.call(this);
      for (let next=source.next();!next.done;next=source.next()) { visit(next.value); yield next.value; }
    };
    for (const [name, original] of Object.entries(methods)) {
      Array.prototype[name] = function (callback, ...args) {
        return original.call(this, function (...values) {
          visit(values[name === 'reduce' ? 1 : 0]);
          return callback.apply(this,values);
        }, ...args);
      };
    }
    return {course:read(),get visits(){return visits;}};
  } finally {
    Array.prototype[Symbol.iterator] = iterator;
    for (const [name, original] of Object.entries(methods)) Array.prototype[name] = original;
  }
}

for (const format of formats) {
  test(`long v${format.version} recipe ${format.recipeRevision || 0} transcripts have bounded answer-history work`, () => {
    const raw = freeze(retries(format,2000));
    const before = JSON.stringify(raw);
    const measured = historyWork(() => readCourse(raw,lesson));
    assert.ok(measured.course);
    assert.equal(measured.course.phase,'question');
    assert.equal(measured.course.answers.length,2000);
    assert.equal(measured.course.helpRequests,2000);
    assert.equal(currentCourseStep(measured.course,lesson).attempt,2000);
    assert.ok(measured.visits <= raw.events.length * 16, `History visits must scale with events: ${measured.visits} visits for ${raw.events.length} events`);
    assert.equal(JSON.stringify(raw),before,'Replay must not mutate persisted input');
    assert.deepEqual(Object.keys(measured.course),Object.keys(raw),'Replay indexes must not enter saved course state');
  });
}

test('the existing 20,000-event boundary accepts real history and rejects excess or forged events', () => {
  for (const format of formats) {
    const raw = retries(format,9999);
    const nextId = raw.events.at(-1).stepId.replace(/:attempt:9998$/,':attempt:9999');
    raw.events.push({type:'help',stepId:nextId});
    assert.equal(raw.events.length,20000);
    const course = readCourse(raw,lesson);
    assert.equal(course?.phase,'repair');
    assert.equal(course.answers.length,10000);
    assert.equal(readCourse({...raw,events:[...raw.events,{type:'retry',stepId:nextId}]},lesson),null);
    const forged = structuredClone(raw);
    forged.events.at(-1).stepId = nextId.replace(/:attempt:9999$/,':attempt:10000');
    assert.equal(readCourse(forged,lesson),null);
    assert.equal(courseEvidence(course,lesson),null,'Long histories cannot substitute for completion');
  }
});

test('public actions and independent replays do not mutate prior history or trust saved indexes', () => {
  for (const format of formats) {
    const raw = retries(format,50), course = freeze(readCourse(raw,lesson));
    const before = JSON.stringify(course);
    const repaired = helpCourse(course,lesson,currentCourseStep(course,lesson).id);
    assert.equal(repaired.answers.length,51);
    assert.equal(JSON.stringify(course),before);
    assert.equal(retryCourse(freeze(repaired),lesson).phase,'question');
    const forged = {...raw,attempts:{},failedRounds:[],answers:[{baseQuestionId:'forged',correct:true}],phase:'complete'};
    assert.deepEqual(readCourse(forged,lesson),course);
    const independent = readCourse(raw,lesson);
    independent.answers[0].helped = false;
    independent.answers.push({baseQuestionId:'forged'});
    assert.deepEqual(readCourse(raw,lesson),course);
  }
});

function historicalReinforcement(rounds) {
  const plan = coursePlan(lesson,0,1), attempts = new Map(), events = [];
  let lastId;
  function question(step, assisted) {
    const q = step.question, attempt = attempts.get(q.id) || 0;
    let index = attempt;
    if (assisted) {
      const stepId = `${q.id}:attempt:${index++}`;
      events.push({type:'help',stepId},{type:'retry',stepId});
    }
    lastId = `${q.id}:attempt:${index}`;
    const choice = (q.answer - index % q.options.length + q.options.length) % q.options.length;
    events.push({type:'answer',stepId:lastId,choice},{type:'next',stepId:lastId});
    attempts.set(q.id,index+1);
  }
  let first = true;
  for (const step of plan.steps) {
    if (!step.question) events.push({type:'theory',stepId:step.id});
    else { question(step,first); first=false; }
  }
  const sequence = [plan.steps.at(-1),...plan.steps.filter(step=>step.question?.bank==='review')];
  for (let round=1;round<=rounds;round++) {
    events.push({type:'retry',stepId:lastId});
    for (let index=0;index<sequence.length;index++) question(sequence[index],index===0 && round<rounds);
  }
  events.push({type:'complete',stepId:lastId});
  return {version:1,lessonId:lesson.id,events};
}

test('historical reinforcement rounds keep their outcomes without rescanning earlier rounds', () => {
  const raw = freeze(historicalReinforcement(400));
  const measured = historyWork(() => readCourse(raw,lesson));
  assert.equal(measured.course?.phase,'complete');
  assert.equal(measured.course.round,400);
  assert.equal(measured.course.helpRequests,400);
  assert.ok(measured.visits <= raw.events.length * 16, `Reinforcement rescanned ${measured.visits} historical answers`);
  assert.equal(courseEvidence(measured.course,lesson).reinforcementRounds,400);
  assert.deepEqual(readCourse(measured.course,lesson),measured.course);
});
