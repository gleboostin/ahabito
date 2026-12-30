import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { z } from 'zod';
import { openRailwayDatabase } from '../server/railway-runtime.js';

const generatedItem = z.strictObject({
  responseType: z.literal('choice').default('choice'),
  prompt: z.string().trim().min(20).max(3000),
  options: z.array(z.string().trim().min(1).max(600)).length(4),
  answer: z.number().int().min(0).max(3),
  solution: z.array(z.string().trim().min(1).max(1000)).min(1).max(8),
  distractorExplanations: z.array(z.string().trim().min(1).max(1000)).length(4),
  difficulty: z.number().int().min(1).max(5),
}).superRefine((item, ctx) => {
  if (new Set(item.options.map(option => option.toLocaleLowerCase())).size !== 4)
    ctx.addIssue({ code: 'custom', message: 'Options must be distinct' });
});
const constructedItem = z.strictObject({
  responseType: z.literal('constructed'), prompt: z.string().trim().min(20).max(3000),
  rubric: z.array(z.string().trim().min(1).max(1000)).min(2).max(8),
  sampleApproach: z.array(z.string().trim().min(1).max(1000)).min(1).max(8),
  difficulty: z.number().int().min(1).max(5),
});
const batchSchema = z.strictObject({ items: z.array(z.union([generatedItem,constructedItem])).min(1).max(5) });
const allowedSubjects = new Set(['russian','general-english','biology','sat-verbal','ielts-listening','ielts-reading','ielts-writing','ielts-speaking','ort']);

export function saveLanguageBatch(db, topicId, output, skillId = null) {
  const topic = db.prepare(`SELECT t.id,t.title,t.source_url,m.subject_id FROM learning_topics t
    JOIN learning_modules m ON m.id=t.module_id WHERE t.id=? AND t.status<>'archived'`).get(topicId);
  if (!topic || !allowedSubjects.has(topic.subject_id)) throw new Error('Unknown or unsupported topic');
  if (skillId && !db.prepare('SELECT 1 FROM learning_micro_skills WHERE id=? AND topic_id=?').get(skillId,topicId))
    throw new Error('Skill does not belong to topic');
  const parsed = batchSchema.parse(output);
  const constructed = topic.subject_id === 'ielts-writing' || topic.subject_id === 'ielts-speaking';
  if (parsed.items.some(item => (item.responseType === 'constructed') !== constructed))
    throw new Error('Response type does not match the requested skill');
  const insert = db.prepare(`INSERT OR IGNORE INTO learning_materials
    (id,subject_id,source_id,kind,title,language,status,content_json,created_at,difficulty,solution_json,distractors_json,generator_json)
    VALUES (?,?,'ahabito-ai','practice',?,?,'draft',?,?,?,?,?,?)`);
  const link = db.prepare('INSERT OR IGNORE INTO learning_material_topics(material_id,topic_id) VALUES (?,?)');
  const skillLink = db.prepare('INSERT OR IGNORE INTO learning_material_micro_skills(material_id,skill_id) VALUES (?,?)');
  const existing = db.prepare('SELECT content_json FROM learning_materials WHERE id=?');
  const counted = db.prepare(`SELECT 1 FROM learning_material_topics t WHERE t.material_id=? AND t.topic_id=?
    AND (? IS NULL OR EXISTS (SELECT 1 FROM learning_material_micro_skills s WHERE s.material_id=t.material_id AND s.skill_id=?))`);
  let inserted = 0, conflicts = 0, newlyCounted = 0;
  db.exec('BEGIN IMMEDIATE');
  try {
    for (const item of parsed.items) {
      const normalized = item.prompt.normalize('NFKC').toLocaleLowerCase().replace(/\s+/g, ' ').trim();
      const fingerprint = createHash('sha256').update(`${topic.subject_id}\0${normalized}`).digest('hex');
      const data = item.responseType === 'constructed' ? { prompt:item.prompt, responseType:item.responseType, rubric:item.rubric }
        : { prompt:item.prompt, responseType:item.responseType, options:item.options, answer:item.answer };
      const id = `ai:${fingerprint}`;
      const content = JSON.stringify(data);
      const old = existing.get(id);
      if (old && old.content_json !== content) { conflicts++; continue; }
      const wasCounted = Boolean(counted.get(id,topicId,skillId,skillId));
      inserted += Number(insert.run(id, topic.subject_id, item.prompt.slice(0,160),
        /^(sat-verbal|general-english|ielts-)/.test(topic.subject_id) ? 'en' : 'ru', content, Date.now(), item.difficulty,
        JSON.stringify(item.responseType === 'constructed' ? item.sampleApproach : item.solution),
        item.responseType === 'constructed' ? null : JSON.stringify(item.distractorExplanations),
        JSON.stringify({ topicId, skillId, specification: topic.source_url, generator: 'llm-v1', reviewRequired: true })).changes);
      link.run(id, topicId);
      if (skillId) skillLink.run(id,skillId);
      if (!wasCounted) newlyCounted++;
    }
    db.exec('COMMIT');
  } catch (error) { db.exec('ROLLBACK'); throw error; }
  return { accepted: parsed.items.length, inserted, conflicts, newlyCounted };
}

export async function generateBatch({ db, topicId, skillId = null, apiKey, baseUrl, model, fetchImpl = fetch, maxItems = 5 }) {
  if (!Number.isInteger(maxItems) || maxItems < 1 || maxItems > 5) throw new Error('maxItems must be 1..5');
  const topic = db.prepare(`SELECT t.title,t.source_url,m.subject_id FROM learning_topics t
    JOIN learning_modules m ON m.id=t.module_id WHERE t.id=? AND t.status<>'archived'`).get(topicId);
  if (!topic || !allowedSubjects.has(topic.subject_id)) throw new Error('Unknown or unsupported topic');
  const skill = skillId ? db.prepare('SELECT title FROM learning_micro_skills WHERE id=? AND topic_id=?').get(skillId,topicId) : null;
  if (skillId && !skill) throw new Error('Skill does not belong to topic');
  if (!apiKey || !model || !baseUrl) throw new Error('AI_API_KEY, AI_MODEL and AI_BASE_URL are required');
  const endpoint = new URL(baseUrl.replace(/\/$/, '') + '/chat/completions');
  if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password) throw new Error('AI_BASE_URL must be HTTPS without credentials');
  const constructed = topic.subject_id === 'ielts-writing' || topic.subject_id === 'ielts-speaking';
  const shape = constructed
    ? '{"items":[{"responseType":"constructed","prompt":"...","rubric":["...","..."],"sampleApproach":["..."],"difficulty":1}]}. Do not assign a band score.'
    : '{"items":[{"responseType":"choice","prompt":"...","options":["...","...","...","..."],"answer":0,' +
      '"solution":["..."],"distractorExplanations":["...","...","...","..."],"difficulty":1}]}. ' +
      'The answer is the zero-based option index. Explain each distractor and ensure exactly one correct answer.';
  const prompt = `Create five new practice questions for ${topic.subject_id}, topic ${topic.title}${skill ? `, skill ${skill.title}` : ''}. Specification reference: ${topic.source_url}. ` +
    'Do not reproduce official questions or copyrighted passages. Use invented examples; do not claim official scores. ' +
    'Return only JSON: ' + shape;
  const response = await fetchImpl(endpoint, { method:'POST', redirect:'error', signal:AbortSignal.timeout(90000),
    headers:{ 'Content-Type':'application/json', Authorization:`Bearer ${apiKey}` },
    body:JSON.stringify({ model, messages:[{ role:'user', content:prompt }], temperature:0.7 }) });
  if (!response.ok) {
    const error = new Error(`Generator service returned HTTP ${response.status}`);
    error.status = response.status;
    throw error;
  }
  const result = await response.json();
  const text = result?.choices?.[0]?.message?.content;
  if (typeof text !== 'string' || text.length > 100000) throw new Error('Invalid model response');
  const output = batchSchema.parse(JSON.parse(text));
  if (output.items.some(item => (item.responseType === 'constructed') !== constructed))
    throw new Error('Response type does not match the requested skill');
  return saveLanguageBatch(db, topicId, {items:output.items.slice(0,maxItems)}, skillId);
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const [topicId, batchesValue, skillId] = process.argv.slice(2);
  const batches = Number(batchesValue);
  if (!process.env.DATABASE_PATH || !Number.isInteger(batches) || batches < 1 || batches > 2000)
    throw new Error('Set DATABASE_PATH and provide topic id plus batch count 1..2000');
  const db = openRailwayDatabase(process.env.DATABASE_PATH);
  try {
    for (let i=0;i<batches;i++) {
      const result = await generateBatch({ db:db.raw, topicId, skillId, apiKey:process.env.AI_API_KEY,
        baseUrl:process.env.AI_BASE_URL, model:process.env.AI_MODEL });
      console.log(JSON.stringify({ batch:i+1, ...result }));
    }
  } finally { db.close(); }
}
