import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { openRailwayDatabase } from '../server/railway-runtime.js';
import { generateBatch } from './generate-language.mjs';

function countMaterials(db,topicId,skillId) {
  return Number(db.prepare(`SELECT count(DISTINCT m.id) AS n FROM learning_materials m
    JOIN learning_material_topics t ON t.material_id=m.id
    WHERE t.topic_id=? AND m.source_id='ahabito-ai' AND (? IS NULL OR EXISTS
      (SELECT 1 FROM learning_material_micro_skills s WHERE s.material_id=m.id AND s.skill_id=?))`)
    .get(topicId,skillId,skillId).n);
}

// The explicit batch limit bounds cost. On restart the count is read from the
// database; already saved and deduplicated material is never regenerated to fill
// an in-memory counter. Model output always remains a draft.
export async function fillLanguageTarget({db,topicId,skillId=null,target,maxBatches,apiKey,baseUrl,model,fetchImpl=fetch,log=console.log}) {
  if (!Number.isInteger(target) || target<1 || target>1000000 || !Number.isInteger(maxBatches) || maxBatches<1 || maxBatches>1000000)
    throw new Error('target and maxBatches must be 1..1000000');
  let count=countMaterials(db,topicId,skillId), batches=0, idle=0;
  while (count<target && batches<maxBatches) {
    const previous=count;
    const result=await generateBatch({db,topicId,skillId,apiKey,baseUrl,model,fetchImpl,maxItems:Math.min(5,target-count)});
    batches++;
    count+=result.newlyCounted;
    idle=count>previous ? 0 : idle+1;
    log(JSON.stringify({batch:batches,total:count,target,inserted:result.inserted,conflicts:result.conflicts}));
    if (idle>=10) return {status:'no_new_materials',count,target,batches};
  }
  return {status:count>=target ? 'target_reached' : 'batch_limit',count,target,batches};
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const [topicId,targetValue,maxBatchesValue,skillId] = process.argv.slice(2);
  if (!process.env.DATABASE_PATH || !topicId) throw new Error('Set DATABASE_PATH and provide topic, target, maximum batches and optional skill id');
  const db=openRailwayDatabase(process.env.DATABASE_PATH);
  try {
    const result=await fillLanguageTarget({db:db.raw,topicId,skillId:skillId || null,target:Number(targetValue),
      maxBatches:Number(maxBatchesValue),apiKey:process.env.AI_API_KEY,baseUrl:process.env.AI_BASE_URL,model:process.env.AI_MODEL});
    console.log(JSON.stringify(result));
    if (result.status!=='target_reached') process.exitCode=2;
  } finally { db.close(); }
}
