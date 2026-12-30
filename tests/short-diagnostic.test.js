import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createAdaptiveDraft, getAdaptiveState, answerAdaptive, evaluateAdaptive,
  sanitizeAdaptiveDraft, restoreAdaptiveResult, shortenAdaptiveDraft } from '../dist/adaptive.js';
import { readLearner } from '../dist/learner.js';

const epoch = 1_700_000_000_000;
function legacyDraft(count = 0) {
  let draft = createAdaptiveDraft(10,'both',epoch);
  delete draft.format;
  for (let index=0;index<count;index++) {
    const question = getAdaptiveState(draft).question;
    draft = answerAdaptive(draft,(question.answer+1)%question.options.length);
  }
  return draft;
}
const learnerFor = draft => ({onboarded:true,
  profile:{name:'Алия',grade:10,country:'',goal:'understand',focus:'both'},assessmentDraft:draft});

test('former 30-question results replay unchanged and do not acquire a quick marker', () => {
  const draft = legacyDraft(30);
  assert.equal(getAdaptiveState(draft).maxQuestions,30);
  const result = evaluateAdaptive(draft,epoch+60_000);
  assert.equal(result.total,30);
  assert.equal(result.format,undefined);
  // Snapshot produced by the published pre-shortening policy (15dcde6), not by
  // the new short selector. Includes the transcript, skill states and recommendations.
  assert.equal(createHash('sha256').update(JSON.stringify(result)).digest('hex'),
    '1e0457248604823c26e97108425adda09fa8741f908e6f1abcc49a22c3fdc1d2');
  assert.deepEqual(restoreAdaptiveResult(JSON.parse(JSON.stringify(result))),result);
  const learner=readLearner({...learnerFor(null),assessment:result});
  assert.deepEqual(learner.assessment,result);
});

test('legacy sessions with fewer than six answers keep every record and pending selection', () => {
  for (const count of [0,1,2,3,4,5]) {
    const old=legacyDraft(count);
    old.selected=2;
    const learner=readLearner(learnerFor(old));
    const migrated=learner.assessmentDraft;
    assert.equal(learner.assessment,null);
    assert.equal(migrated.format,'legacy-short');
    assert.equal(migrated.questionLimit,6);
    assert.equal(migrated.selected,2);
    assert.deepEqual(migrated.answers,old.answers);
    assert.equal(getAdaptiveState(migrated).question.id,getAdaptiveState(old).question.id);
    assert.deepEqual(sanitizeAdaptiveDraft(migrated),migrated);
    let resumed=migrated;
    while(!getAdaptiveState(resumed).complete) resumed=answerAdaptive(resumed,null,'unknown');
    assert.equal(resumed.answers.length,6);
    assert.deepEqual(resumed.answers.slice(0,count),old.answers);
    assert.ok(evaluateAdaptive(resumed,epoch+60_000));
  }
});

test('already long unfinished sessions finish at once without losing answered work', () => {
  for (const count of [6,8,24,29]) {
    const old=legacyDraft(count);
    old.selected=1;
    const learner=readLearner(learnerFor(old));
    assert.equal(learner.assessmentDraft,null);
    const result=learner.assessment;
    assert.equal(result.format,'legacy-short');
    assert.equal(result.questionLimit,count);
    assert.equal(result.total,count);
    assert.deepEqual(result.answers,old.answers);
    assert.deepEqual(restoreAdaptiveResult(result),result);
    const secondRead=readLearner(learner);
    assert.deepEqual(secondRead.assessment,result);
    assert.equal(secondRead.assessmentDraft,null);
    assert.deepEqual(answerAdaptive({...result,selected:null},0).answers,old.answers);
  }
});

test('unknown formats and forged limits cannot extend the quick test or create early results', () => {
  const quick=createAdaptiveDraft(10,'both',epoch);
  const migrated=shortenAdaptiveDraft(legacyDraft(5));
  for (const raw of [
    {...quick,format:'future'}, {...quick,format:null}, {...quick,questionLimit:30},
    {...quick,questionLimit:6}, {...migrated,questionLimit:5}, {...migrated,questionLimit:7},
    {...migrated,questionLimit:30}, {...migrated,questionLimit:31}, {...migrated,questionLimit:6.5},
    {...migrated,questionLimit:Infinity}, {...legacyDraft(3),questionLimit:6},
  ]) assert.equal(sanitizeAdaptiveDraft(raw),null);
  assert.equal(evaluateAdaptive(quick,epoch+60_000),null);
  const result=readLearner(learnerFor(legacyDraft(8))).assessment;
  assert.equal(restoreAdaptiveResult({...result,answers:result.answers.slice(0,-1)}),null);
  assert.equal(restoreAdaptiveResult({...result,questionLimit:9}),null);
});

test('short and completed legacy work are not repeatedly migrated or rescored on reload', () => {
  const quick=createAdaptiveDraft(8,'geometry',epoch);
  assert.deepEqual(shortenAdaptiveDraft(quick),quick);
  const oldComplete=legacyDraft(30);
  assert.deepEqual(shortenAdaptiveDraft(oldComplete),oldComplete);
  const old=legacyDraft(5), migrated=shortenAdaptiveDraft(old);
  assert.deepEqual(shortenAdaptiveDraft(migrated),migrated);
  assert.equal(old.format,undefined);
  assert.equal(old.answers.length,5);
});
