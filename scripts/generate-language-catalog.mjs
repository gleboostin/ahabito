import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { openRailwayDatabase } from '../server/railway-runtime.js';
import { generateBatch } from './generate-language.mjs';

// Listening is excluded: text-only questions cannot substitute for audio.
const subjects = ['biology','general-english','ielts-reading','ielts-speaking',
  'ielts-writing','ort','russian','sat-verbal'];

function divide(total, index, count) {
  return Math.floor(total / count) + (index < total % count ? 1 : 0);
}

export function planLanguageCatalog(db, target) {
  if (!Number.isInteger(target) || target < 1 || target > 1000000)
    throw new Error('target must be 1..1000000');
  const topics = db.prepare(`SELECT m.subject_id,t.id FROM learning_topics t
    JOIN learning_modules m ON m.id=t.module_id WHERE t.status<>'archived'
    ORDER BY m.subject_id,t.id`).all().filter(row => subjects.includes(row.subject_id));
  const represented = subjects.filter(subject => topics.some(row => row.subject_id === subject));
  if (represented.length !== subjects.length) throw new Error('Seed all supported subjects before generation');
  // generator_json identifies the first requested topic, so one material cannot
  // inflate the total by being linked to more than one topic.
  const counts = new Map(db.prepare(`SELECT json_extract(generator_json,'$.topicId') topic, count(*) n
    FROM learning_materials WHERE source_id='ahabito-ai' AND json_valid(generator_json)
    GROUP BY topic`).all().map(row => [row.topic,Number(row.n)]));
  return represented.flatMap((subject, subjectIndex) => {
    const group = topics.filter(row => row.subject_id === subject);
    const subjectTarget = divide(target,subjectIndex,represented.length);
    return group.map((topic,index) => ({subject,topicId:topic.id,
      target:divide(subjectTarget,index,group.length),count:counts.get(topic.id) ?? 0,idle:0}));
  });
}

// Run one writer for this catalog. Committed batches survive interruption.
export async function fillLanguageCatalog({db,target,maxBatches,concurrency=5,retryLimit=3,apiKey,baseUrl,model,fetchImpl=fetch,
  sleepImpl=ms=>new Promise(resolve=>setTimeout(resolve,ms)),log=console.log}) {
  if (!Number.isInteger(maxBatches) || maxBatches < 1 || maxBatches > 1000000)
    throw new Error('maxBatches must be 1..1000000');
  if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 16)
    throw new Error('concurrency must be 1..16');
  if (!Number.isInteger(retryLimit) || retryLimit < 0 || retryLimit > 8)
    throw new Error('retryLimit must be 0..8');
  if (!apiKey || !baseUrl || !model) throw new Error('AI_API_KEY, AI_BASE_URL and AI_MODEL are required');
  const plan=planLanguageCatalog(db,target);
  let batches=0, cursor=0, failure=null;
  const busy=new Set();
  function claim() {
    if (failure || batches>=maxBatches) return null;
    for (let i=0; i<plan.length; i++) {
      const index=(cursor+i)%plan.length, task=plan[index];
      if (busy.has(task.topicId) || task.count>=task.target || task.idle>=10) continue;
      cursor=(index+1)%plan.length;
      busy.add(task.topicId);
      return {task,batch:++batches};
    }
    return null;
  }
  async function worker() {
    for (;;) {
      const claimed=claim();
      if (!claimed) return;
      const {task}=claimed;
      try {
        let batch=claimed.batch;
        for (let retry=0; ; retry++) {
          try {
            const result=await generateBatch({db,topicId:task.topicId,apiKey,baseUrl,model,fetchImpl,
              maxItems:Math.min(5,task.target-task.count)});
            task.count+=result.inserted;
            task.idle=result.inserted ? 0 : task.idle+1;
            log(JSON.stringify({batch,subject:task.subject,topic:task.topicId,
              inserted:result.inserted,topicCount:task.count,topicTarget:task.target}));
            break;
          } catch (error) {
            const transient=[429,500,502,503,504].includes(error?.status) ||
              error?.name==='TimeoutError' || error?.name==='TypeError';
            if (!transient || retry>=retryLimit) throw error;
            if (failure || batches>=maxBatches) break;
            const delay=Math.min(30000,1000*2**retry)+Math.floor(Math.random()*250);
            log(JSON.stringify({batch,topic:task.topicId,retry:retry+1,delayMs:delay,status:error?.status ?? 'network'}));
            await sleepImpl(delay);
            if (failure || batches>=maxBatches) break;
            batch=++batches;
          }
        }
      } catch (error) { failure ??= error; }
      finally { busy.delete(task.topicId); }
    }
  }
  // SQLite writes happen synchronously; network requests overlap. Always await
  // every worker before closing the database, including when one request fails.
  await Promise.all(Array.from({length:concurrency},worker));
  if (failure) throw failure;
  const complete=plan.every(task=>task.count>=task.target);
  return {status:complete?'target_reached':batches>=maxBatches?'batch_limit':'no_new_materials',
    target,stored:plan.reduce((sum,task)=>sum+task.count,0),batches,topics:plan.length};
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const [targetValue,batchesValue,concurrencyValue='5']=process.argv.slice(2);
  if (!process.env.DATABASE_PATH) throw new Error('Set DATABASE_PATH to an explicitly selected migrated database');
  const db=openRailwayDatabase(process.env.DATABASE_PATH);
  try {
    const result=await fillLanguageCatalog({db:db.raw,target:Number(targetValue),maxBatches:Number(batchesValue),concurrency:Number(concurrencyValue),
      apiKey:process.env.AI_API_KEY,baseUrl:process.env.AI_BASE_URL,model:process.env.AI_MODEL});
    console.log(JSON.stringify(result));
    if (result.status!=='target_reached') process.exitCode=2;
  } finally { db.close(); }
}
