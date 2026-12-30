import test from 'node:test';
import assert from 'node:assert/strict';
import { lessons } from '../dist/content.js';
import { createD1 } from './helpers/d1.js';
import { seedLearningTaxonomy } from '../server/learning-taxonomy.js';
import { seedLearningStarters } from '../server/learning-starters.js';
import { seedLegacyCatalog } from '../server/legacy-catalog.js';
import { seedCurriculumCandidates } from '../server/curriculum-candidates.js';
import { seedLearningSynergies } from '../server/learning-synergy-seed.js';
import { seedKgMathStandard } from '../server/kg-math-standard-seed.js';
import { seedAdaptive } from '../server/adaptive/seed.ts';
import { starterLessons } from '../content/starter-lessons.mjs';
import { starterExtras } from '../content/starter-extras.mjs';
import { existsSync, readFileSync } from 'node:fs';
import { generateQuantitative, quantitativeSubjects, saveQuantitative } from '../scripts/generate-quantitative.mjs';
import { generateBatch, saveLanguageBatch } from '../scripts/generate-language.mjs';
import { fillLanguageTarget } from '../scripts/generate-language-to-target.mjs';
import { fillLanguageCatalog, planLanguageCatalog } from '../scripts/generate-language-catalog.mjs';
import { buildCourseGraph, buildDailyPlan, scheduleWeaknessReview } from '../server/adaptive/engine.ts';

test('taxonomy seed is repeatable and preserves editorial decisions', t => {
  const db = createD1(); t.after(() => db.close());
  db.sqlite.exec('PRAGMA foreign_keys=ON');
  const first = seedLearningTaxonomy(db.sqlite);
  assert.deepEqual(first, seedLearningTaxonomy(db.sqlite));
  assert.equal(first.learning_grade_levels, 161);
  assert.ok(first.learning_micro_skills >= 40);
  db.sqlite.prepare("UPDATE learning_topics SET status='verified' WHERE id='sat-math:algebra:linear'").run();
  seedLearningTaxonomy(db.sqlite);
  assert.equal(db.sqlite.prepare("SELECT status FROM learning_topics WHERE id='sat-math:algebra:linear'").get().status, 'verified');
  assert.equal(db.sqlite.prepare("SELECT count(*) AS n FROM learning_grade_levels WHERE status='verified'").get().n, 0);
  assert.equal(db.sqlite.prepare("SELECT count(*) AS n FROM learning_topics WHERE module_id='iga:iga-2026'").get().n,2);
  assert.equal(db.sqlite.prepare("SELECT kind FROM learning_materials WHERE id='ref-nct-history'").get().kind,'reference');
  assert.equal(db.sqlite.prepare("SELECT kind FROM learning_materials WHERE id='ref-iga-2026'").get().kind,'reference');
});

test('original starter lessons have three linked steps and a real listening asset', t => {
  const db = createD1(); t.after(() => db.close());
  db.sqlite.exec('PRAGMA foreign_keys=ON');
  seedLearningTaxonomy(db.sqlite);
  const materialCount = starterLessons.reduce((sum,lesson)=>sum+3+starterExtras[lesson.code ?? lesson.subject].length,0);
  for (const lesson of starterLessons) for (const [prompt,options,answer,solution] of starterExtras[lesson.code ?? lesson.subject]) {
    assert.ok(prompt && solution.length);
    if (options) { assert.equal(new Set(options).size,4); assert.ok(answer>=0 && answer<4); }
    else assert.ok(lesson.rubric?.length);
  }
  assert.deepEqual(seedLearningStarters(db.sqlite),{skills:starterLessons.length,materials:materialCount});
  seedLearningStarters(db.sqlite);
  assert.equal(db.sqlite.prepare("SELECT count(*) AS n FROM learning_materials WHERE id LIKE 'starter:%'").get().n,materialCount);
  assert.equal(db.sqlite.prepare("SELECT count(*) AS n FROM learning_material_micro_skills WHERE material_id LIKE 'starter:%'").get().n,materialCount);
  assert.ok(existsSync(new URL('../dist/media/learning/library-workshop.wav',import.meta.url)));
});

test('seeded micro-skill mappings preserve source evidence and editorial overrides', t => {
  const db = createD1(); t.after(() => db.close());
  db.sqlite.exec('PRAGMA foreign_keys=ON');
  seedLearningTaxonomy(db.sqlite); seedLearningStarters(db.sqlite);
  assert.deepEqual(seedLearningSynergies(db.sqlite),{mappings:4});
  assert.equal(db.sqlite.prepare("SELECT count(*) n FROM learning_skill_mappings WHERE status='verified'").get().n,4);
  assert.equal(db.sqlite.prepare('SELECT count(*) n FROM learning_mapping_evidence').get().n,8);
  db.sqlite.prepare("UPDATE learning_skill_mappings SET status='archived' WHERE source_skill_id='starter:math' AND target_skill_id='starter:sat-linear'").run();
  seedLearningSynergies(db.sqlite);
  assert.equal(db.sqlite.prepare("SELECT status FROM learning_skill_mappings WHERE source_skill_id='starter:math' AND target_skill_id='starter:sat-linear'").get().status,'archived');
});

test('official 7–8 mathematics content lines link the live course and starter material', t => {
  const db=createD1(); t.after(()=>db.close());
  db.sqlite.exec('PRAGMA foreign_keys=ON');
  seedAdaptive(db.sqlite); seedLearningTaxonomy(db.sqlite); seedLearningStarters(db.sqlite);
  const report=seedKgMathStandard(db.sqlite);
  assert.deepEqual(report,{modules:8,topics:16,skills:3});
  assert.deepEqual(seedKgMathStandard(db.sqlite),report);
  const skill='kg12:math:7:algebra:linear-equations:skill';
  assert.equal(db.sqlite.prepare('SELECT count(*) n FROM learning_material_micro_skills WHERE skill_id=?').get(skill).n,5);
  assert.equal(db.sqlite.prepare("SELECT count(*) n FROM learning_adaptive_skill_links WHERE learning_skill_id=? AND status='verified'").get(skill).n,1);
  assert.equal(db.sqlite.prepare("SELECT status FROM learning_modules WHERE id='kg12:math:7:algebra'").get().status,'verified');
});

test('existing textbook lessons are linked without asserting Kyrgyz curriculum equivalence', t => {
  const db = createD1(); t.after(() => db.close());
  db.sqlite.exec('PRAGMA foreign_keys=ON');
  const first = seedLegacyCatalog(db.sqlite);
  assert.equal(first.lessons,lessons.length);
  assert.ok(first.modules>0);
  assert.deepEqual(seedLegacyCatalog(db.sqlite),first);
  assert.equal(db.sqlite.prepare('SELECT count(*) AS n FROM curriculum_skill_mappings').get().n,0);
  assert.equal(db.sqlite.prepare("SELECT count(*) AS n FROM learning_grade_levels WHERE curriculum_id='ahabito-textbooks'").get().n,new Set(lessons.map(lesson=>`${lesson.subject}-${lesson.grade}`)).size);
  assert.equal(db.sqlite.prepare("SELECT count(*) AS n FROM learning_legacy_lesson_links WHERE legacy_lesson_id='algebra-7-linear-equations'").get().n,1);
});

test('historical Kyrgyz outlines stay draft and do not activate current grade mappings', t => {
  const db = createD1(); t.after(() => db.close());
  db.sqlite.exec('PRAGMA foreign_keys=ON');
  seedAdaptive(db.sqlite);
  seedLearningTaxonomy(db.sqlite);
  assert.deepEqual(seedCurriculumCandidates(db.sqlite),{candidates:3,verified:3,outlines:3});
  seedCurriculumCandidates(db.sqlite);
  assert.equal(db.sqlite.prepare("SELECT count(*) AS n FROM curriculum_skill_mappings WHERE curriculum_id='kg-2026-11-ru' AND status='verified'").get().n,0);
  assert.equal(db.sqlite.prepare("SELECT count(*) AS n FROM curriculum_skill_mappings WHERE status='draft'").get().n,3);
  assert.equal(db.sqlite.prepare("SELECT count(*) AS n FROM curriculum_skill_mappings WHERE curriculum_id='kg-2026-12-ru' AND status='verified'").get().n,3);
  assert.equal(db.sqlite.prepare("SELECT count(*) AS n FROM learning_topics WHERE module_id='kg12-biology7-2025' AND status='draft'").get().n,5);
});

test('scope migration preserves the active diagnostic without attaching older unscoped results', t => {
  const db=createD1({throughMigration:25}); t.after(()=>db.close());
  db.sqlite.exec('PRAGMA foreign_keys=ON');
  seedAdaptive(db.sqlite);
  db.sqlite.prepare("INSERT INTO users(id,display_name,status,created_at,last_seen_at) VALUES ('scope-user','Test','active',1,1)").run();
  db.sqlite.prepare(`INSERT INTO adaptive_enrollments(user_id,course_id,time_zone,scope_json,created_at)
    VALUES ('scope-user','algebra-basics','Asia/Bishkek','{}',1)`).run();
  db.sqlite.prepare(`INSERT INTO adaptive_curriculum_scopes(user_id,course_id,curriculum_id,grade,updated_at)
    VALUES ('scope-user','algebra-basics','kg-2026-12-ru',7,1000)`).run();
  const placement=db.sqlite.prepare(`INSERT INTO adaptive_placements(id,user_id,course_id,catalog_version,bank_snapshot_json,status,started_at,ended_at)
    VALUES (?,'scope-user','algebra-basics',1,?,?,?,?)`);
  const bank=JSON.stringify({skills:['linear-equations'],versions:[]});
  placement.run('old-global',bank,'completed',500,600);
  placement.run('active-scoped',bank,'active',2000,null);
  db.sqlite.exec(readFileSync(new URL('../migrations/0026_placement_scope_identity.sql',import.meta.url),'utf8'));
  const rows=db.sqlite.prepare('SELECT id,bank_snapshot_json FROM adaptive_placements ORDER BY id').all();
  assert.equal(JSON.parse(rows.find(row=>row.id==='active-scoped').bank_snapshot_json).scopeKey,'kg-2026-12-ru:7');
  assert.equal(JSON.parse(rows.find(row=>row.id==='old-global').bank_snapshot_json).scopeKey,undefined);
});

test('quantitative templates produce distinct prompts and correct answers for all 10,000 variants', () => {
  for (const subject of quantitativeSubjects) {
    const prompts = new Set();
    for (let serial = 0; serial < 10000; serial++) {
      const item = generateQuantitative(subject, serial);
      prompts.add(item.prompt);
      const { a, b, variant } = item.parameters;
      const expected = {
        math:[b,b,a+b,b], geometry:[a*b,2*(a+b),a*b,3*a*b],
        physics:[a*b,a,a*b,a], chemistry:[a*b,b,a+b,a*b],
        'sat-math':[a*b,2*(a+b),b,a], ort:[a*b,a*b,a,b],
      }[subject][variant];
      assert.equal(Number(item.options[item.answer]), expected, `${subject} ${serial}`);
    }
    assert.equal(prompts.size, 10000, subject);
  }
});

test('batch generation is atomic, deduplicated and remains unpublished', t => {
  const db = createD1(); t.after(() => db.close());
  db.sqlite.exec('PRAGMA foreign_keys=ON');
  seedLearningTaxonomy(db.sqlite);
  db.sqlite.prepare(`INSERT INTO learning_micro_skills(id,topic_id,title,position,source_url)
    VALUES ('generated:physics','physics:school-programme:foundation','Previous generator',1001,'https://example.test')`).run();
  assert.deepEqual(saveQuantitative(db.sqlite, 'physics', 0, 5), { subject: 'physics', requested: 5, inserted: 5 });
  assert.equal(saveQuantitative(db.sqlite, 'physics', 0, 5).inserted, 0);
  assert.equal(db.sqlite.prepare("SELECT count(*) AS n FROM learning_materials WHERE subject_id='physics' AND status='draft'").get().n, 5);
  assert.equal(db.sqlite.prepare("SELECT count(*) AS n FROM learning_material_micro_skills WHERE skill_id LIKE 'generated:physics:%'").get().n, 5);
  assert.throws(() => saveQuantitative(db.sqlite, 'physics', 9999, 2));
  assert.equal(db.sqlite.prepare("SELECT count(*) AS n FROM learning_materials WHERE subject_id='physics'").get().n, 5);
});

test('language generation validates, deduplicates and requires a rights review before publication', async t => {
  const db = createD1(); t.after(() => db.close());
  db.sqlite.exec('PRAGMA foreign_keys=ON');
  seedLearningTaxonomy(db.sqlite);
  const item = { prompt:'Which word best completes this original sentence?', options:['a','b','c','d'], answer:1,
    solution:['The second option fits the sentence.'], distractorExplanations:['No.','Yes.','No.','No.'], difficulty:2 };
  const topicId = 'sat-verbal:craft:structure';
  const seen = [];
  const result = await generateBatch({ db:db.sqlite, topicId, apiKey:'test-key', baseUrl:'https://example.test/v1', model:'test-model',
    fetchImpl:async (url, options) => {
      seen.push([String(url),JSON.parse(options.body)]);
      return new Response(JSON.stringify({choices:[{message:{content:JSON.stringify({items:[item]})}}]}));
    } });
  assert.equal(seen.length, 1);
  assert.equal(result.inserted, 1);
  assert.equal(saveLanguageBatch(db.sqlite, topicId, {items:[item]}).inserted, 0);
  assert.equal(saveLanguageBatch(db.sqlite, topicId, {items:[{...item,answer:2}]}).conflicts, 1);
  assert.throws(() => saveLanguageBatch(db.sqlite, topicId, {items:[{...item,answer:4}]}));
  assert.throws(() => saveLanguageBatch(db.sqlite, topicId, {items:[item]},'unknown-skill'));
  assert.throws(() => db.sqlite.prepare("UPDATE learning_materials SET status='published' WHERE source_id='ahabito-ai'").run());
  assert.equal(db.sqlite.prepare("SELECT count(*) AS n FROM learning_materials WHERE source_id='ahabito-ai' AND status='draft'").get().n, 1);
  const writing = { responseType:'constructed', prompt:'Write a letter to your local community about a new library.',
    rubric:['Address the task','Organise ideas'], sampleApproach:['Explain the purpose of the letter.'], difficulty:2 };
  assert.equal(saveLanguageBatch(db.sqlite, 'ielts-writing:writing:general', {items:[writing]}).inserted,1);
  assert.throws(() => saveLanguageBatch(db.sqlite, 'ielts-writing:writing:general', {items:[item]}));
});

test('language batch job reaches an exact bounded target and resumes from persisted drafts', async t => {
  const db=createD1(); t.after(()=>db.close());
  db.sqlite.exec('PRAGMA foreign_keys=ON');
  seedLearningTaxonomy(db.sqlite);
  let calls=0;
  const fetchImpl=async()=>{
    const batch=calls++;
    const items=Array.from({length:5},(_,index)=>({
      prompt:`An original sentence for sample ${batch}-${index}: which option fits?`,options:['a','b','c','d'],answer:1,
      solution:['The second option fits.'],distractorExplanations:['No.','Yes.','No.','No.'],difficulty:2,
    }));
    return new Response(JSON.stringify({choices:[{message:{content:JSON.stringify({items})}}]}));
  };
  const options={db:db.sqlite,topicId:'sat-verbal:craft:structure',target:7,maxBatches:2,
    apiKey:'test',baseUrl:'https://example.test/v1',model:'test',fetchImpl,log:()=>{}};
  assert.deepEqual(await fillLanguageTarget(options),{status:'target_reached',count:7,target:7,batches:2});
  assert.equal(calls,2);
  assert.deepEqual(await fillLanguageTarget(options),{status:'target_reached',count:7,target:7,batches:0});
  assert.equal(calls,2);
  assert.equal(db.sqlite.prepare("SELECT count(*) n FROM learning_materials WHERE source_id='ahabito-ai' AND status='draft'").get().n,7);
  assert.deepEqual(await fillLanguageTarget({...options,target:20,maxBatches:1}),{status:'batch_limit',count:12,target:20,batches:1});
});

test('language target counts newly linked materials once even when already saved elsewhere', async t => {
  const db=createD1(); t.after(()=>db.close());
  db.sqlite.exec('PRAGMA foreign_keys=ON');
  seedLearningTaxonomy(db.sqlite);
  const item={prompt:'A short original sentence that checks a transition.',options:['a','b','c','d'],answer:0,
    solution:['The first choice fits.'],distractorExplanations:['Yes.','No.','No.','No.'],difficulty:1};
  const source='sat-verbal:information:evidence', target='sat-verbal:craft:structure';
  assert.equal(saveLanguageBatch(db.sqlite,source,{items:[item]}).inserted,1);
  const fetchImpl=async()=>new Response(JSON.stringify({choices:[{message:{content:JSON.stringify({items:[item,item]})}}]}));
  const result=await fillLanguageTarget({db:db.sqlite,topicId:target,target:1,maxBatches:1,
    apiKey:'test',baseUrl:'https://example.test/v1',model:'test',fetchImpl,log:()=>{}});
  assert.deepEqual(result,{status:'target_reached',count:1,target:1,batches:1});
  assert.equal(db.sqlite.prepare("SELECT count(*) n FROM learning_materials WHERE source_id='ahabito-ai'").get().n,1);
});

test('catalog generator distributes a bounded target and resumes across supported subjects', async t => {
  const db=createD1(); t.after(()=>db.close());
  db.sqlite.exec('PRAGMA foreign_keys=ON');
  seedLearningTaxonomy(db.sqlite);
  const plan=planLanguageCatalog(db.sqlite,24);
  assert.equal(plan.reduce((sum,task)=>sum+task.target,0),24);
  assert.ok(!plan.some(task=>task.subject==='ielts-listening'));
  let calls=0;
  const fetchImpl=async(_url,options)=>{
    const text=JSON.parse(options.body).messages[0].content;
    const n=calls++;
    const item=/ielts-writing|ielts-speaking/.test(text)
      ? {responseType:'constructed',prompt:`Write an original response for situation number ${n}.`,rubric:['Address task','Organise ideas'],sampleApproach:['Give an example.'],difficulty:1}
      : {responseType:'choice',prompt:`Choose the answer to original exercise number ${n}.`,options:['a','b','c','d'],answer:0,
        solution:['The first answer is correct.'],distractorExplanations:['Yes.','No.','No.','No.'],difficulty:1};
    return new Response(JSON.stringify({choices:[{message:{content:JSON.stringify({items:[item]})}}]}));
  };
  const options={db:db.sqlite,target:24,apiKey:'test',baseUrl:'https://example.test/v1',model:'test',fetchImpl,log:()=>{}};
  assert.equal((await fillLanguageCatalog({...options,maxBatches:4})).status,'batch_limit');
  const done=await fillLanguageCatalog({...options,maxBatches:100});
  assert.equal(done.status,'target_reached');
  assert.equal(done.stored,24);
  assert.equal(db.sqlite.prepare("SELECT count(DISTINCT subject_id) n FROM learning_materials WHERE source_id='ahabito-ai'").get().n,8);
  assert.equal((await fillLanguageCatalog({...options,maxBatches:1})).batches,0);
});

test('catalog generator overlaps requests without exceeding per-topic targets', async t => {
  const db=createD1(); t.after(()=>db.close());
  db.sqlite.exec('PRAGMA foreign_keys=ON');
  seedLearningTaxonomy(db.sqlite);
  let active=0, peak=0, calls=0;
  const fetchImpl=async(_url,options)=>{
    const n=calls++, text=JSON.parse(options.body).messages[0].content;
    active++; peak=Math.max(peak,active);
    await new Promise(resolve=>setTimeout(resolve,5));
    active--;
    const items=Array.from({length:5},(_,i)=>/ielts-writing|ielts-speaking/.test(text)
      ? {responseType:'constructed',prompt:`Write a thoughtful original response for case ${n}-${i}.`,rubric:['Address task','Organise ideas'],sampleApproach:['Give an example.'],difficulty:1}
      : {responseType:'choice',prompt:`Choose the correct answer for original case ${n}-${i}.`,options:['a','b','c','d'],answer:0,
        solution:['The first answer fits.'],distractorExplanations:['Yes.','No.','No.','No.'],difficulty:1});
    return new Response(JSON.stringify({choices:[{message:{content:JSON.stringify({items})}}]}));
  };
  const result=await fillLanguageCatalog({db:db.sqlite,target:50,maxBatches:100,concurrency:4,
    apiKey:'test',baseUrl:'https://example.test/v1',model:'test',fetchImpl,log:()=>{}});
  assert.equal(peak,4);
  assert.equal(result.status,'target_reached');
  assert.equal(result.stored,50);
  assert.equal(db.sqlite.prepare("SELECT count(*) n FROM learning_materials WHERE source_id='ahabito-ai'").get().n,50);
});

test('catalog generator waits for in-flight requests before reporting a failure', async t => {
  const db=createD1(); t.after(()=>db.close());
  db.sqlite.exec('PRAGMA foreign_keys=ON');
  seedLearningTaxonomy(db.sqlite);
  let active=0, calls=0;
  const fetchImpl=async()=>{
    const n=calls++; active++;
    try {
      if (n===0) throw new Error('network unavailable');
      await new Promise(resolve=>setTimeout(resolve,5));
      return new Response('unavailable',{status:503});
    } finally { active--; }
  };
  await assert.rejects(fillLanguageCatalog({db:db.sqlite,target:50,maxBatches:20,concurrency:4,
    apiKey:'test',baseUrl:'https://example.test/v1',model:'test',fetchImpl,log:()=>{}}),/network unavailable/);
  assert.equal(active,0);
  assert.equal(calls,4);
});

test('catalog generator retries temporary provider failures within the request budget', async t => {
  const db=createD1(); t.after(()=>db.close());
  db.sqlite.exec('PRAGMA foreign_keys=ON');
  seedLearningTaxonomy(db.sqlite);
  let calls=0, waits=0;
  const item={prompt:'Which of the following statements is the correct original answer?',options:['a','b','c','d'],answer:0,
    solution:['The first answer fits.'],distractorExplanations:['Yes.','No.','No.','No.'],difficulty:1};
  const fetchImpl=async()=>++calls===1 ? new Response('limited',{status:429})
    : new Response(JSON.stringify({choices:[{message:{content:JSON.stringify({items:[item]})}}]}));
  const options={db:db.sqlite,target:1,maxBatches:2,concurrency:1,apiKey:'test',baseUrl:'https://example.test/v1',
    model:'test',fetchImpl,sleepImpl:async()=>{waits++;},log:()=>{}};
  const result=await fillLanguageCatalog(options);
  assert.equal(result.status,'target_reached');
  assert.equal(result.batches,2);
  assert.equal(calls,2);
  assert.equal(waits,1);
  calls=0; waits=0;
  const limited=await fillLanguageCatalog({...options,target:10,maxBatches:1});
  assert.equal(limited.status,'batch_limit');
  assert.equal(calls,1);
  assert.equal(waits,0);
});

test('weakness reviews stay due after early practice and follow 1, 3, 7 and 14 day intervals', () => {
  let review = scheduleWeaknessReview(null, false, 100);
  assert.equal(review.nextReviewDay, 101);
  assert.deepEqual(scheduleWeaknessReview(review, true, 100), review);
  review = scheduleWeaknessReview(review, true, 101);
  assert.equal(review.nextReviewDay, 104);
  review = scheduleWeaknessReview(review, true, 104);
  assert.equal(review.nextReviewDay, 111);
  review = scheduleWeaknessReview(review, true, 111);
  assert.equal(review.nextReviewDay, 125);
  review = scheduleWeaknessReview(review, false, 125);
  assert.equal(review.nextReviewDay, 126);
  assert.equal(review.errorCount, 2);
});

test('due weaknesses enter the plan and active recovery survives a full daily quota', () => {
  const graph = buildCourseGraph('test',[{id:'a',topicId:'topic',prerequisiteIds:[],validationDifficulty:3,theoryRef:'a'}]);
  const completed = {review:0,focus:0,gap:0};
  let progress = {skills:{a:{score:90,reviewStage:0,reviewDueDay:12}},topics:{}};
  let plan = buildDailyPlan({graph,progress,orderedTargetIds:['a'],studyDay:10,completed,weaknessDueSkillIds:['a']});
  assert.equal(plan[0].mode,'review');
  progress = {skills:{a:{score:40,reviewStage:0,reviewDueDay:null}},topics:{topic:{wrongStreak:1,lastWrongDay:10,
    lastWrongSkillId:'a',recovery:{sourceSkillId:'a',maxDifficulty:2,correctStreak:0}}}};
  plan = buildDailyPlan({graph,progress,orderedTargetIds:['a'],studyDay:10,completed:{review:2,focus:6,gap:2}});
  assert.equal(plan[0].mode,'recovery');
});
