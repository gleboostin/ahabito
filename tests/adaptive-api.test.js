import test from 'node:test';
import assert from 'node:assert/strict';
import { createD1 } from './helpers/d1.js';
import { createApiHandler } from '../server/api.js';
import { randomToken, sha256 } from '../server/crypto.js';
import { executeAdaptive } from '../server/adaptive/api.ts';
import { seedAdaptive } from '../server/adaptive/seed.ts';
import { importCourse } from '../scripts/import-course.ts';
import { seedLearningTaxonomy } from '../server/learning-taxonomy.js';
import { seedLearningStarters } from '../server/learning-starters.js';
import { seedLearningSynergies } from '../server/learning-synergy-seed.js';
import { seedCurriculumCandidates } from '../server/curriculum-candidates.js';
import { seedKgMathStandard } from '../server/kg-math-standard-seed.js';
import ort from '../content/courses/ort.json' with { type: 'json' };

const origin = 'https://ahabito.test';
const start = Date.UTC(2026, 11, 1, 12);
const day = 86_400_000;

async function fixture(t, { seed = true } = {}) {
  const db = createD1();
  t.after(() => db.close());
  if (seed) seedAdaptive(db.sqlite);
  let now = start;
  const handler = createApiHandler({ now: () => now, logger: record => assert.fail(JSON.stringify(record)) });
  const env = { ACCOUNTS_DB: db, APP_ORIGIN: origin, ADAPTIVE_API: context => executeAdaptive(db.sqlite, context) };
  async function student(id) {
    const token = randomToken(), csrf = randomToken();
    db.sqlite.prepare("INSERT INTO users(id,display_name,status,created_at,last_seen_at) VALUES (?,?,'active',?,?)").run(id, id, now, now);
    db.sqlite.prepare('INSERT INTO sessions(token_hash,user_id,csrf_hash,created_at,expires_at) VALUES (?,?,?,?,?)')
      .run(await sha256(token), id, await sha256(csrf), now, now + 90 * day);
    return { id, token, csrf };
  }
  const me = await student('adaptive-test-student');
  async function call(path, { user = me, body, csrf = true, method = body ? 'POST' : 'GET' } = {}) {
    const headers = new Headers();
    if (user) {
      headers.set('Cookie', `__Host-ahabito_session=${user.token}; __Host-ahabito_csrf=${user.csrf}`);
      headers.set('X-Account-Id', user.id);
      if (csrf) headers.set('X-CSRF-Token', user.csrf);
    }
    if (body) {
      headers.set('Content-Type', 'application/json');
      headers.set('Origin', origin);
    }
    const response = await handler(new Request(origin + '/api/adaptive/' + path, {
      headers, method, ...(body ? { body: JSON.stringify(body) } : {}),
    }), env);
    return { status: response.status, data: await response.json() };
  }
  function answerFor(task, { correct = true } = {}) {
    const row = db.sqlite.prepare(`SELECT q.grading_json FROM adaptive_questions q JOIN adaptive_assignments a
      ON a.question_id=q.id AND a.question_version=q.version WHERE a.id=?`).get(task.assignmentId);
    const answer = JSON.parse(row.grading_json).answer;
    return {
      assignmentId: task.assignmentId, submissionId: crypto.randomUUID(),
      answer: correct ? answer : typeof answer === 'number' ? (answer + 1) % task.question.options.length : '99999',
      elapsedSeconds: 0,
    };
  }
  function advance(seconds = 35) { now += seconds * 1000; }
  async function placement(correct = true, courseId) {
    const params = courseId ? `?courseId=${courseId}` : '';
    const ids = new Set();
    let lastResult = null;
    for (let index = 0; index < 12; index++) {
      const { status, data } = await call(`diagnostic${params}${params ? '&' : '?'}timeZone=Asia%2FBishkek`);
      assert.equal(status, 200);
      assert.equal(data.answered, index);
      assert.equal(data.targetCount, 12);
      assert.equal(ids.has(data.task.assignmentId), false);
      ids.add(data.task.assignmentId);
      advance();
      const result = await call(`diagnostic/answer${params}`, { body: answerFor(data.task, { correct }) });
      assert.equal(result.status, 200);
      assert.equal(result.data.correct, correct);
      assert.equal(result.data.diagnostic.status, index === 11 ? 'completed' : 'active');
      lastResult = result.data.diagnostic.result;
    }
    assert.equal((await call(`diagnostic${params}`)).data.status, 'completed');
    return lastResult;
  }
  return { db, me, student, call, answerFor, advance, placement, currentTime: () => now };
}

test('adaptive course starts empty and diagnoses once, with account and retry checks', async t => {
  const f = await fixture(t);
  const other = await f.student('another-adaptive-student');
  assert.equal((await f.call('progress-map', { user: null })).status, 401);
  assert.equal((await f.call('diagnostic', { csrf: false })).status, 403);
  const empty = (await f.call('progress-map')).data;
  assert.equal(empty.measured, 0);
  assert.equal(empty.revision, 0);
  assert.ok(empty.modules.flatMap(module => module.topics).flatMap(topic => topic.skills).some(skill => skill.status === 'locked'));
  assert.equal((await f.call('next-task')).data.status, 'diagnostic_required');
  const [first, duplicate] = await Promise.all([f.call('diagnostic'), f.call('diagnostic')]);
  assert.equal(first.data.task.assignmentId, duplicate.data.task.assignmentId);
  assert.equal(first.data.task.question.answer, undefined);
  const body = f.answerFor(first.data.task);
  assert.equal((await f.call('diagnostic/answer', { body, user: other })).status, 404);
  await f.placement();
  // The first answer made by placement belongs to the same assignment. Reuse
  // its original request ID to simulate a network retry after completion.
  const saved = f.db.sqlite.prepare('SELECT submission_id,feedback_json FROM adaptive_attempts WHERE assignment_id=?').get(body.assignmentId);
  body.submissionId = saved.submission_id;
  const retry = await f.call('diagnostic/answer', { body });
  assert.deepEqual(retry.data, JSON.parse(saved.feedback_json));
  assert.equal((await f.call('diagnostic/answer', { body: { ...body, answer: '99999' } })).status, 409);
  assert.equal((await f.call('progress-map')).data.revision, 12);
  assert.equal((await f.call('progress-map', { user: other })).data.revision, 0);
  assert.equal((await f.call('daily-plan')).data.slots.length, 10);
});

test('learning catalogue, verified grade track and weaknesses remain account scoped', async t => {
  const f = await fixture(t);
  seedLearningTaxonomy(f.db.sqlite);
  assert.equal((await f.call('learning/catalog', {user:null})).status, 401);
  const catalog = await f.call('learning/catalog');
  assert.equal(catalog.status, 200);
  assert.ok(catalog.data.subjects.some(subject => subject.id === 'sat-verbal'));
  assert.ok(catalog.data.gradeLevels.some(level => level.curriculum_id === 'kg-2026-11-ru'));
  const params = '?curriculum=kg-2026-11-ru&grade=8&courseId=algebra-basics';
  assert.equal((await f.call('learning/track' + params)).data.status, 'unmapped');
  const mapping = f.db.sqlite.prepare(`INSERT INTO curriculum_skill_mappings
    (curriculum_id,course_id,skill_id,grade,reference,status) VALUES ('kg-2026-11-ru','algebra-basics',?,?,?,'verified')`);
  mapping.run('linear-equations',7,'test reference');
  mapping.run('linear-systems',8,'test reference');
  mapping.run('quadratic-equations',9,'test reference');
  let track = (await f.call('learning/track' + params)).data;
  assert.deepEqual(track.targets.map(skill => skill.id), ['linear-systems']);
  assert.deepEqual(track.prerequisites, []);
  f.db.sqlite.prepare(`INSERT INTO adaptive_enrollments(user_id,course_id,time_zone,scope_json,created_at)
    VALUES (?,'algebra-basics','Asia/Bishkek','{}',?)`).run(f.me.id, start);
  f.db.sqlite.prepare(`INSERT INTO adaptive_skill_progress(user_id,course_id,skill_id,mastery_score,updated_at)
    VALUES (?,'algebra-basics','linear-equations',30,?)`).run(f.me.id, start);
  track = (await f.call('learning/track' + params)).data;
  assert.deepEqual(track.prerequisites.map(skill => skill.id), ['linear-equations']);
  const other = await f.student('learning-other');
  assert.deepEqual((await f.call('learning/track' + params,{user:other})).data.prerequisites, []);
  assert.deepEqual((await f.call('learning/weaknesses?courseId=algebra-basics',{user:other})).data.skills, []);
  assert.equal((await f.call('learning/track?curriculum=kg-2026-11-ru&grade=99&courseId=algebra-basics')).status, 400);
  const visible = await f.call('learning/materials?subject=sat-math');
  assert.equal(visible.status, 200);
  assert.ok(visible.data.items.every(item => !JSON.stringify(item).includes('"answer"')));
});

test('verified equivalent skills transfer evidence once to an enrolled course', async t => {
  const f = await fixture(t);
  seedLearningTaxonomy(f.db.sqlite);
  importCourse(f.db.sqlite, ort);
  await f.placement(false);
  f.db.sqlite.prepare(`INSERT INTO adaptive_enrollments(user_id,course_id,time_zone,scope_json,created_at)
    VALUES (?,'ort','Asia/Bishkek','{}',?)`).run(f.me.id,start);
  const task = (await f.call('next-task?courseId=algebra-basics')).data;
  const skills = f.db.sqlite.prepare('SELECT id FROM learning_micro_skills ORDER BY id LIMIT 2').all();
  const [source, target] = skills.map(row => row.id);
  const link = f.db.sqlite.prepare(`INSERT INTO learning_adaptive_skill_links(learning_skill_id,course_id,skill_id,status)
    VALUES (?,?,?,'verified')`);
  link.run(source,'algebra-basics',task.question.skillId);
  link.run(target,'ort','ort:ratios');
  f.db.sqlite.prepare(`INSERT INTO learning_skill_mappings(source_skill_id,target_skill_id,relation,source_url,status)
    VALUES (?,?,'equivalent','https://example.test/spec','verified')`).run(source,target);
  const body = f.answerFor(task, {correct:false});
  const response = await f.call('submit?courseId=algebra-basics',{body});
  assert.equal(response.status,200);
  const transferred = f.db.sqlite.prepare(`SELECT mastery_score FROM adaptive_skill_progress
    WHERE user_id=? AND course_id='ort' AND skill_id='ort:ratios'`).get(f.me.id);
  assert.ok(transferred.mastery_score < 50);
  assert.equal((await f.call('learning/synergy')).data.events.length,1);
  assert.equal((await f.call('submit?courseId=algebra-basics',{body})).status,200);
  assert.equal((await f.call('learning/synergy')).data.events.length,1);
  const other = await f.student('synergy-other');
  assert.equal((await f.call('learning/synergy',{user:other})).data.events.length,0);
});

test('seeded school exercises transfer only narrow evidence to SAT, ОРТ and IELTS', async t => {
  const f=await fixture(t);
  seedLearningTaxonomy(f.db.sqlite);
  seedLearningStarters(f.db.sqlite);
  seedLearningSynergies(f.db.sqlite);
  seedKgMathStandard(f.db.sqlite);
  for (const suffix of ['practice','practice-2','practice-3']) {
    const result = await f.call('learning/attempt',{body:{materialId:`starter:math:${suffix}`,submissionId:crypto.randomUUID(),answer:0}});
    assert.equal(result.data.correct,true);
  }
  let skills=(await f.call('learning/progress')).data.skills;
  assert.equal(skills.find(skill=>skill.skill_id==='kg12:math:7:algebra:linear-equations:skill').mastery_score,80);
  const official = (await f.call('learning/next?skill=kg12:math:7:algebra:linear-equations:skill')).data;
  assert.equal(official.items.length,5);
  for (const target of ['starter:sat-linear','starter:ort-linear']) {
    const item=skills.find(skill=>skill.skill_id===target);
    assert.equal(item.mastery_score,79.9);
    assert.equal(item.directly_assessed,0);
  }
  const english={materialId:'starter:general-english:practice',submissionId:crypto.randomUUID(),answer:0};
  await f.call('learning/attempt',{body:english});
  await f.call('learning/attempt',{body:english});
  skills=(await f.call('learning/progress')).data.skills;
  for (const target of ['starter:sat-agreement','starter:ielts-agreement']) {
    assert.equal(skills.find(skill=>skill.skill_id===target).mastery_score,60);
  }
  const synergy=(await f.call('learning/synergy')).data;
  assert.equal(synergy.mappings.length,6);
  assert.equal(synergy.evidence.length,12);
  assert.equal(synergy.materialEvents.length,8);
  const other=await f.student('seeded-synergy-other');
  assert.equal((await f.call('learning/synergy',{user:other})).data.materialEvents.length,0);
});

test('selected grade restricts the live plan and brings back a measured prerequisite gap', async t => {
  const f = await fixture(t);
  await f.placement(false);
  const mapping = f.db.sqlite.prepare(`INSERT INTO curriculum_skill_mappings
    (curriculum_id,course_id,skill_id,grade,reference,status) VALUES ('kg-2026-11-ru','algebra-basics',?,?,?,'verified')`);
  mapping.run('linear-equations',7,'test reference');
  mapping.run('linear-systems',8,'test reference');
  mapping.run('quadratic-equations',9,'test reference');
  const params = '?courseId=algebra-basics';
  const selected = await f.call('learning/selection' + params,{method:'PUT',body:{curriculumId:'kg-2026-11-ru',grade:8}});
  assert.equal(selected.status,200);
  assert.equal(selected.data.skills,1);
  const map = await f.call('progress-map' + params);
  assert.equal(map.data.total,1);
  assert.deepEqual(map.data.modules.flatMap(m => m.topics).flatMap(t => t.skills).map(s => s.id), ['linear-systems']);
  assert.equal(map.data.diagnosticStatus,'not_started');
  await f.placement(false,'algebra-basics');
  const next = await f.call('next-task' + params);
  assert.equal(next.data.question.skillId,'linear-equations');
  const blocked = await f.call('learning/selection' + params,{method:'PUT',body:{clear:true}});
  assert.equal(blocked.status,409);
  await f.call('submit' + params,{body:f.answerFor(next.data)});
  assert.equal((await f.call('learning/selection' + params,{method:'PUT',body:{clear:true}})).status,200);
  assert.equal((await f.call('progress-map' + params)).data.total,6);
});

test('grade changes keep separate diagnostic histories and preserve earlier results', async t => {
  const f=await fixture(t);
  seedLearningTaxonomy(f.db.sqlite);
  seedCurriculumCandidates(f.db.sqlite);
  const route='learning/selection?courseId=algebra-basics';
  const select=grade=>f.call(route,{method:'PUT',body:{curriculumId:'kg-2026-12-ru',grade}});
  assert.equal((await select(7)).status,200);
  await f.placement(false,'algebra-basics');
  const grade7=(await f.call('diagnostic?courseId=algebra-basics')).data.placementId;
  assert.equal((await select(8)).status,200);
  assert.equal((await f.call('daily-plan?courseId=algebra-basics')).data.status,'diagnostic_required');
  const first=await f.call('diagnostic?courseId=algebra-basics');
  assert.equal(first.data.status,'active');
  assert.notEqual(first.data.placementId,grade7);
  assert.equal((await select(7)).status,409);
  await f.placement(false,'algebra-basics');
  assert.equal((await select(7)).status,200);
  const resumed=await f.call('diagnostic?courseId=algebra-basics');
  assert.equal(resumed.data.status,'completed');
  assert.equal(resumed.data.placementId,grade7);
  assert.equal(f.db.sqlite.prepare("SELECT count(*) n FROM adaptive_placements WHERE user_id=? AND status='completed'").get(f.me.id).n,2);
});

test('verified Kyrgyz grade selection starts a scoped diagnostic without altering question versions', async t => {
  const f=await fixture(t);
  seedLearningTaxonomy(f.db.sqlite);
  seedCurriculumCandidates(f.db.sqlite);
  seedLearningStarters(f.db.sqlite);
  seedKgMathStandard(f.db.sqlite);
  const before=f.db.sqlite.prepare('SELECT count(*) n FROM adaptive_questions').get().n;
  const selected=await f.call('learning/selection?courseId=algebra-basics',{
    method:'PUT',body:{curriculumId:'kg-2026-12-ru',grade:7},
  });
  assert.equal(selected.status,200);
  assert.equal(selected.data.skills,1);
  await f.placement(false,'algebra-basics');
  const answers=f.db.sqlite.prepare(`SELECT a.skill_id,q.modes_json FROM adaptive_assignments a
    JOIN adaptive_questions q ON q.id=a.question_id AND q.version=a.question_version
    WHERE a.user_id=? AND a.mode='placement'`).all(f.me.id);
  assert.equal(answers.length,12);
  assert.ok(answers.every(row=>row.skill_id==='linear-equations'));
  assert.ok(answers.some(row=>!JSON.parse(row.modes_json).includes('placement')));
  assert.equal(f.db.sqlite.prepare('SELECT count(*) n FROM adaptive_questions').get().n,before);
  assert.equal((await f.call('learning/track?curriculum=kg-2026-12-ru&grade=7&courseId=algebra-basics')).data.status,'ready');
  const next=await f.call('next-task?courseId=algebra-basics');
  assert.equal(next.data.question.skillId,'linear-equations');
  const submission=f.answerFor(next.data);
  assert.equal((await f.call('submit?courseId=algebra-basics',{body:submission})).status,200);
  assert.equal((await f.call('submit?courseId=algebra-basics',{body:submission})).status,200);
  const transfers=(await f.call('learning/synergy')).data.adaptiveMaterialEvents;
  assert.deepEqual(new Set(transfers.map(event=>event.target_skill_id)),new Set(['starter:sat-linear','starter:ort-linear']));
  assert.equal(transfers.length,2);
  const inferred=(await f.call('learning/progress')).data.skills.filter(skill=>['starter:sat-linear','starter:ort-linear'].includes(skill.skill_id));
  assert.ok(inferred.every(skill=>skill.mastery_score<80 && skill.directly_assessed===0));
  const grade8=await f.student('verified-grade-eight');
  const grade8Selection=await f.call('learning/selection?courseId=algebra-basics',{
    user:grade8,method:'PUT',body:{curriculumId:'kg-2026-12-ru',grade:8},
  });
  assert.equal(grade8Selection.status,200);
  let priorSkill=null, probeCount=0;
  for (let step=0;step<12;step++) {
    const diagnostic=await f.call('diagnostic?courseId=algebra-basics',{user:grade8});
    assert.equal(diagnostic.status,200);
    const skill=diagnostic.data.task.question.skillId;
    assert.ok(['factor-quadratics','quadratic-equations','linear-equations'].includes(skill));
    if (skill==='linear-equations') {
      assert.equal(priorSkill,'quadratic-equations');
      probeCount++;
    }
    const response=await f.call('diagnostic/answer?courseId=algebra-basics',{
      user:grade8,body:f.answerFor(diagnostic.data.task,{correct:false}),
    });
    assert.equal(response.status,200);
    priorSkill=skill;
  }
  const grade8Result=(await f.call('diagnostic?courseId=algebra-basics',{user:grade8})).data;
  assert.equal(grade8Result.status,'completed');
  assert.equal(probeCount,1);
  assert.ok(grade8Result.result.measured<=grade8Result.result.total);
  const grade8Track=await f.call('learning/track?curriculum=kg-2026-12-ru&grade=8&courseId=algebra-basics',{user:grade8});
  assert.ok(grade8Track.data.prerequisites.some(skill=>skill.id==='linear-equations'));
  const noGap=await f.student('verified-grade-eight-no-gap');
  assert.equal((await f.call('learning/selection?courseId=algebra-basics',{
    user:noGap,method:'PUT',body:{curriculumId:'kg-2026-12-ru',grade:8},
  })).status,200);
  const observed=new Set();
  for (let step=0;step<12;step++) {
    const diagnostic=await f.call('diagnostic?courseId=algebra-basics',{user:noGap});
    observed.add(diagnostic.data.task.question.skillId);
    assert.equal((await f.call('diagnostic/answer?courseId=algebra-basics',{
      user:noGap,body:f.answerFor(diagnostic.data.task),
    })).status,200);
  }
  assert.deepEqual(observed,new Set(['factor-quadratics','quadratic-equations']));
  const noGapResult=(await f.call('diagnostic?courseId=algebra-basics',{user:noGap})).data.result;
  assert.deepEqual(noGapResult.prerequisitesMeasured,[]);
});

test('starter microsteps check answers once, record weaknesses and hold constructed answers for review', async t => {
  const f = await fixture(t);
  seedLearningTaxonomy(f.db.sqlite);
  seedLearningStarters(f.db.sqlite);
  assert.equal((await f.call('learning/next?skill=starter:math',{user:null})).status,401);
  assert.equal((await f.call('learning/next?skill=starter:missing')).status,404);
  const path = 'learning/next?skill=starter:math';
  const steps = (await f.call(path)).data.items;
  assert.deepEqual(steps.map(item=>item.kind),['lesson','example','practice','practice','practice']);
  assert.equal(JSON.stringify(steps).includes('"answer"'),false);
  f.db.sqlite.prepare(`INSERT INTO learning_skill_mappings(source_skill_id,target_skill_id,relation,source_url,status)
    VALUES ('starter:math','starter:sat-math','equivalent','https://example.test/spec','verified')`).run();
  const submission = {materialId:'starter:math:practice',submissionId:crypto.randomUUID(),answer:1};
  const wrong = await f.call('learning/attempt',{body:submission});
  assert.equal(wrong.data.correct,false);
  assert.equal(wrong.data.expectedAnswer,'4');
  assert.equal(wrong.data.recovery.practice.length,2);
  assert.equal(wrong.data.recovery.theory.kind,'lesson');
  assert.equal(JSON.stringify(wrong.data.recovery).includes('"answer"'),false);
  assert.equal((await f.call('learning/attempt',{body:submission})).status,200);
  let progress = (await f.call('learning/progress')).data.skills.find(s=>s.skill_id==='starter:math');
  assert.equal(progress.mastery_score,35);
  assert.equal(progress.error_count,1);
  assert.ok(progress.next_review_day);
  const transferred = (await f.call('learning/progress')).data.skills.find(s=>s.skill_id==='starter:sat-math');
  assert.equal(transferred.mastery_score,35);
  assert.equal(transferred.directly_assessed,0);
  const right = {materialId:submission.materialId,submissionId:crypto.randomUUID(),answer:0};
  await f.call('learning/attempt',{body:right});
  await f.call('learning/attempt',{body:{...right,submissionId:crypto.randomUUID()}});
  progress = (await f.call('learning/progress')).data.skills.find(s=>s.skill_id==='starter:math');
  assert.equal(progress.mastery_score,45);
  assert.equal((await f.call('learning/daily')).data.reviews.length,0);
  f.advance(86400);
  const due = (await f.call('learning/daily')).data.reviews;
  assert.equal(due.length,1);
  assert.equal(due[0].skillId,'starter:math');
  assert.equal(JSON.stringify(due).includes('"answer"'),false);
  assert.equal((await f.call('learning/attempt',{body:{...right,submissionId:submission.submissionId}})).status,409);
  const other = await f.student('material-other');
  assert.deepEqual((await f.call('learning/progress',{user:other})).data.skills,[]);
  const writing = await f.call('learning/attempt',{body:{materialId:'starter:ielts-writing:practice',submissionId:crypto.randomUUID(),answer:'Dear librarian, please consider opening on Thursday evening.'}});
  assert.equal(writing.data.gradingStatus,'pending');
  assert.equal(writing.data.correct,undefined);
  const audio = (await f.call('learning/next?skill=starter:ielts-listening')).data.items.find(item=>item.kind==='practice');
  assert.equal(audio.content.audio,'/media/learning/library-workshop.wav');
});

test('verified prerequisite locks both material delivery and grading until mastery', async t => {
  const f=await fixture(t);
  seedLearningTaxonomy(f.db.sqlite);
  seedLearningStarters(f.db.sqlite);
  f.db.sqlite.prepare(`INSERT INTO learning_skill_prerequisites(skill_id,prerequisite_id,status)
    VALUES ('starter:geometry','starter:math','verified')`).run();
  const blocked = await f.call('learning/next?skill=starter:geometry');
  assert.equal(blocked.data.status,'locked');
  assert.equal(blocked.data.blockedBy[0].id,'starter:math');
  assert.equal((await f.call('learning/attempt',{body:{materialId:'starter:geometry:practice',submissionId:crypto.randomUUID(),answer:0}})).status,409);
  assert.throws(()=>f.db.sqlite.prepare(`INSERT INTO learning_skill_prerequisites(skill_id,prerequisite_id,status)
    VALUES ('starter:math','starter:geometry','verified')`).run());
  f.db.sqlite.prepare(`INSERT INTO learning_user_skill_progress(user_id,skill_id,mastery_score,error_count,updated_at)
    VALUES (?,'starter:math',80,0,?)`).run(f.me.id,start);
  assert.equal((await f.call('learning/next?skill=starter:geometry')).data.status,'ready');
});

test('daily task records server time and opens theory after the first mistake', async t => {
  const f = await fixture(t);
  await f.placement(false);
  for (let step = 0; step < 1; step++) {
    const next = await f.call('next-task');
    assert.equal(next.data.mode, 'practice');
    assert.equal(next.data.theory, null);
    const body = f.answerFor(next.data, { correct: false });
    f.advance(39);
    const result = await f.call('submit', { body });
    assert.equal(result.status, 200);
    assert.equal(result.data.elapsedSeconds, 39);
    assert.equal(result.data.correct, false);
    assert.ok(result.data.theory.text);
    const review = f.db.sqlite.prepare('SELECT next_review_day,error_count FROM adaptive_weakness_reviews WHERE user_id=? AND skill_id=?').get(f.me.id,result.data.skillId);
    assert.equal(review.next_review_day, Math.floor(f.currentTime() / day) + 1);
    assert.equal(review.error_count, 1);
  }
  for (let step = 0; step < 3; step++) {
    const { data } = await f.call('next-task');
    assert.equal(data.mode, 'recovery');
    assert.ok(data.question.difficulty <= 3);
    assert.ok(data.theory.text);
    const result = await f.call('submit', { body: f.answerFor(data) });
    assert.equal(result.status, 200);
    assert.equal(result.data.recovery?.correctStreak ?? 3, step + 1);
  }
  assert.equal((await f.call('daily-plan')).data.completed, 4);
  assert.equal((await f.call('next-task')).data.mode, 'practice');
});

test('due reviews and recent gaps yield 2/6/2, with clear handling for an empty bank', async t => {
  const f = await fixture(t);
  await f.placement();
  const ordinal = Math.floor(f.currentTime() / day);
  // Model a returning learner with two past-due skills and two recent gaps.
  f.db.sqlite.prepare('DELETE FROM adaptive_skill_progress WHERE user_id=?').run(f.me.id);
  const mastered = f.db.sqlite.prepare(`INSERT INTO adaptive_skill_progress
    (user_id,course_id,skill_id,mastery_score,review_due_day,updated_at) VALUES (?,'algebra-basics',?,95,?,?)`);
  for (const id of ['linear-equations', 'factor-quadratics']) mastered.run(f.me.id, id, ordinal, f.currentTime());
  const gap = f.db.sqlite.prepare(`INSERT INTO adaptive_topic_progress
    (user_id,course_id,topic_id,wrong_streak,last_wrong_day,last_wrong_skill_id)
    VALUES (?,'algebra-basics',?,1,?,?)`);
  for (const id of ['quadratic-equations', 'sign-intervals']) gap.run(f.me.id, 'algebra-' + id, ordinal, id);
  const { data: plan } = await f.call('daily-plan');
  assert.deepEqual(plan.blocks.map(block => block.remaining), [2, 6, 2]);
  assert.equal(plan.slots.length, 10);
  const { data: review } = await f.call('next-task');
  assert.equal(review.mode, 'review');
  const result = await f.call('submit', { body: f.answerFor(review) });
  assert.equal(result.status, 200);
  assert.equal(f.db.sqlite.prepare('SELECT review_due_day FROM adaptive_skill_progress WHERE user_id=? AND skill_id=?')
    .get(f.me.id, review.question.skillId).review_due_day, ordinal + 4);
  f.db.sqlite.exec('UPDATE adaptive_questions SET is_active=0');
  assert.equal((await f.call('daily-plan')).data.status, 'insufficient_bank');
  assert.equal((await f.call('next-task')).data.error, 'insufficient_bank');
  const newStudent = await f.student('empty-bank-student');
  assert.equal((await f.call('diagnostic', { user: newStudent })).status, 409);
  assert.equal(f.db.sqlite.prepare('SELECT COUNT(*) AS count FROM adaptive_enrollments WHERE user_id=?').get(newStudent.id).count, 0);
});

test('course preference is account-scoped and explicit course filters isolate each workflow', async t => {
  const f = await fixture(t);
  const other = await f.student('adaptive-pref-other');
  importCourse(f.db.sqlite, ort);
  const catalogue = (await f.call('courses')).data;
  assert.equal(catalogue.selectedCourseId, 'algebra-basics');
  assert.equal(catalogue.courses.length, 7);
  assert.deepEqual(catalogue.courses.filter(item => item.status === 'active').map(item => item.id), ['algebra-basics', 'ort']);
  const choose = (courseId, options = {}) => f.call('courses', { method: 'PUT', body: { courseId }, ...options });
  assert.equal((await choose('ort', { csrf: false })).status, 403);
  assert.equal((await choose('unknown')).status, 404);
  assert.equal((await choose('ort')).data.selectedCourseId, 'ort');
  assert.equal((await f.call('courses')).data.selectedCourseId, 'ort');
  assert.equal((await f.call('courses', { user: other })).data.selectedCourseId, 'algebra-basics');
  assert.equal((await f.call('daily-plan')).data.courseId, 'ort');
  assert.equal((await f.call('daily-plan?course_id=algebra-basics')).data.courseId, 'algebra-basics');
  assert.equal((await f.call('progress-map?courseId=ort&course_id=algebra-basics')).status, 400);
  assert.equal((await f.call('next-task?courseId=geometry')).status, 404);

  const algebraFirst = (await f.call('diagnostic?courseId=algebra-basics')).data;
  const ortFirst = (await f.call('diagnostic')).data;
  assert.notEqual(algebraFirst.task.assignmentId, ortFirst.task.assignmentId);
  assert.equal((await f.call('diagnostic/answer?courseId=ort', { body: f.answerFor(algebraFirst.task) })).status, 404);
  assert.equal((await f.call('progress-map?courseId=algebra-basics')).data.revision, 0);
  const summary = await f.placement(true, 'ort');
  const ortPlan = (await f.call('daily-plan')).data;
  const algebraPlan = (await f.call('daily-plan?courseId=algebra-basics')).data;
  assert.equal(ortPlan.diagnosticStatus, 'completed');
  assert.equal(ortPlan.slots.length, 10);
  assert.equal(algebraPlan.diagnosticStatus, 'active');
  assert.equal(summary.correct, 12);
  assert.equal(summary.measured, 6);
  assert.equal(summary.nextSkill.id, ortPlan.slots[0].skillId);
  assert.ok(summary.mastered.some(skill => skill.id === 'ort:word-problems'));
  assert.equal((await f.call('progress-map')).data.revision, 12);
  assert.equal((await f.call('progress-map?courseId=algebra-basics')).data.revision, 0);
  assert.equal((await f.call('diagnostic?courseId=algebra-basics')).data.task.assignmentId, algebraFirst.task.assignmentId);
  assert.equal((await f.call('next-task?courseId=algebra-basics')).data.status, 'diagnostic_required');

  const exercise = (await f.call('next-task')).data;
  const body = f.answerFor(exercise);
  assert.equal((await f.call('submit?courseId=algebra-basics', { body })).status, 404);
  assert.equal((await f.call('submit?courseId=ort', { body })).status, 200);
  assert.deepEqual((await f.call('diagnostic?courseId=ort')).data.result, summary);
  assert.equal((await f.call('daily-plan?courseId=ort')).data.completed, 1);
  assert.equal((await f.call('daily-plan?courseId=algebra-basics')).data.completed, 0);
});

test('interrupted or twenty-minute attempts skip timing statistics without losing grading', async t => {
  const f = await fixture(t);
  await f.placement(false);
  for (const [wallSeconds, interrupted, timed] of [[27, true, null], [1200, false, null], [70, false, 70]]) {
    const task = (await f.call('next-task')).data;
    assert.equal(task.resumed, false);
    assert.equal((await f.call('next-task')).data.resumed, true);
    f.advance(wallSeconds);
    const body = { ...f.answerFor(task), timingInterrupted: interrupted, elapsedSeconds: 0 };
    const { data } = await f.call('submit', { body });
    assert.equal(data.correct, true);
    assert.equal(data.elapsedSeconds, timed);
    const saved = f.db.sqlite.prepare('SELECT elapsed_seconds FROM adaptive_attempts WHERE assignment_id=?').get(task.assignmentId);
    assert.equal(saved.elapsed_seconds, timed);
  }
});

test('a JSON update keeps the exact question versions used in an open diagnostic', async t => {
  const f = await fixture(t);
  importCourse(f.db.sqlite, ort);
  const opened = (await f.call('diagnostic?courseId=ort')).data;
  const previous = f.db.sqlite.prepare('SELECT question_id,question_version FROM adaptive_assignments WHERE id=?').get(opened.task.assignmentId);
  const version2 = structuredClone(ort);
  const edited = version2.diagnostic.find(question => 'ort:' + question.code === previous.question_id);
  edited.prompt += ' Ответь числом.';
  edited.answer = '99999';
  assert.equal(importCourse(f.db.sqlite, version2).revised, 1);
  const resumed = (await f.call('diagnostic?courseId=ort')).data;
  assert.equal(resumed.task.assignmentId, opened.task.assignmentId);
  assert.equal(resumed.task.question.prompt, opened.task.question.prompt);
  assert.equal((await f.call('diagnostic/answer?courseId=ort', { body: f.answerFor(resumed.task) })).data.correct, true);
  const newStudent = await f.student('adaptive-new-course-version');
  const started = (await f.call('diagnostic?courseId=ort', { user: newStudent })).data;
  assert.equal(started.task.question.prompt, edited.prompt);
  assert.equal(f.db.sqlite.prepare('SELECT question_version FROM adaptive_assignments WHERE id=?').get(started.task.assignmentId).question_version,
    previous.question_version + 1);
});

test('versioned task payloads include combined context without exposing an answer key', async t => {
  const f = await fixture(t);
  const course = structuredClone(ort);
  const context = {
    passage: 'A reading passage.\n\nSecond paragraph.',
    description: String.raw`A line passes through \(0,4\).`,
    audio: { src: '/media/test/track.mp3', label: 'Listening clip' },
  };
  for (const item of course.diagnostic) item.context = context;
  importCourse(f.db.sqlite, course);
  const { status, data } = await f.call('diagnostic?courseId=ort');
  assert.equal(status, 200);
  assert.deepEqual(data.task.question.context, context);
  assert.equal(data.task.question.answer, undefined);
  assert.equal(data.task.question.grading, undefined);
});
