import { lessons } from '../dist/content.js';
import { readState } from '../dist/model.js';
import { HttpError, json } from './http.js';
import { rateLimit } from './auth.js';
import { assertProgressBudget } from './progress-budget.js';
import { summaryStatement } from './progress-summary.js';

const lessonIds=new Set(lessons.map(lesson=>lesson.id));

export function cleanLearningState(input) {
  if (!input || Array.isArray(input) || typeof input !== 'object' || input.version !== 1) throw new HttpError(400,'invalid_progress');
  // Reject aliases before the model reader, which otherwise replays a draft
  // before checking that its map key matches the lesson ID. Keep legacy-only
  // drafts; omit only an exact duplicate of an existing per-lesson draft.
  const drafts=Object.fromEntries(Object.entries(input.drafts || {}).filter(([id,value])=>lessonIds.has(id)&&value?.lessonId===id));
  const legacy=input.draft;
  const duplicateLegacy=legacy && drafts[legacy.lessonId] && JSON.stringify(legacy)===JSON.stringify(drafts[legacy.lessonId]);
  const prepared={...input,drafts,draft:duplicateLegacy?null:legacy};
  assertProgressBudget(prepared);
  const state = readState(JSON.stringify(prepared),lessons);
  // readState validates the curriculum and reconstructs learning fields. Legacy
  // answer records need an extra projection because the local reader keeps them.
  for (const draft of Object.values(state.drafts)) draft.answers=draft.answers.map(answer=>({correct:answer.correct,helped:answer.helped}));
  if (state.draft) state.draft.answers=state.draft.answers.map(answer=>({correct:answer.correct,helped:answer.helped}));
  return state;
}
export async function accountProgress(request,env,{user,body,now,clock=()=>now}) {
  if (!user) throw new HttpError(401,'authentication_required');
  const expectedUser=request.headers.get('x-account-id');
  if (expectedUser!==null && expectedUser!==user.id) throw new HttpError(409,'account_changed','Аккаунт изменился в другой вкладке. Обновите страницу.');
  const db=env.ACCOUNTS_DB;
  if (request.method==='GET') {
    await rateLimit(env,`progress-read:${user.id}`,180,60000,now);
    const row=await db.prepare('SELECT state_json,revision FROM progress WHERE user_id=?').bind(user.id).first();
    // The sole writer stores canonical state below. Replaying every saved course
    // transcript again on a read is costly and cannot add any new validation.
    return json({userId:user.id,state:row?JSON.parse(row.state_json):null,revision:row?.revision||0});
  }
  if (request.method!=='PUT') throw new HttpError(405,'method_not_allowed');
  // Persisted account-scoped limits precede transcript replay and survive isolates.
  // The allowance accommodates the client's 600 ms debounce and active practice.
  await rateLimit(env,`progress-write:${user.id}`,120,60000,now);
  if (!Number.isSafeInteger(body.expectedRevision)||body.expectedRevision<0||body.expectedRevision>=Number.MAX_SAFE_INTEGER) throw new HttpError(400,'invalid_revision');
  const conflict=revision=>json({error:'revision_conflict',message:'Прогресс обновлён на другом устройстве. Загрузите его перед сохранением.',userId:user.id,revision},409);
  const current=await db.prepare('SELECT revision FROM progress WHERE user_id=?').bind(user.id).first();
  if ((current?.revision||0)!==body.expectedRevision) return conflict(current?.revision||0);
  const state=cleanLearningState(body.state), serialized=JSON.stringify(state);
  if (new TextEncoder().encode(serialized).length>900000) throw new HttpError(413,'payload_too_large');
  const expected=body.expectedRevision;
  const committedAt=clock();
  // Entry authentication precedes streamed input and validation. Bind the
  // original token to an active user again inside the write, so revocation,
  // blocking and expiry win even when a request was already in flight.
  const authorized=`EXISTS(SELECT 1 FROM sessions s JOIN users u ON u.id=s.user_id
    WHERE s.token_hash=? AND s.user_id=? AND s.expires_at>? AND u.status='active')`;
  const result=await db.batch([db.prepare(`INSERT INTO progress(user_id,state_json,revision,updated_at)
    SELECT ?,?,?,? WHERE (?=0 OR EXISTS(SELECT 1 FROM progress WHERE user_id=?)) AND ${authorized}
    ON CONFLICT(user_id) DO UPDATE SET state_json=excluded.state_json,revision=excluded.revision,updated_at=excluded.updated_at
    WHERE progress.revision=? AND ${authorized} RETURNING revision`)
    .bind(user.id,serialized,expected+1,committedAt,expected,user.id,user.token_hash||'',user.id,committedAt,
      expected,user.token_hash||'',user.id,committedAt),
    summaryStatement(db,{userId:user.id,revision:expected+1,state,now:committedAt,afterWrite:true}),
  ]);
  const row=result[0].results[0];
  if (!row) {
    if (!await db.prepare(`SELECT 1 AS allowed WHERE ${authorized}`).bind(user.token_hash||'',user.id,clock()).first()) {
      throw new HttpError(401,'authentication_required','Сессия завершилась. Войдите ещё раз.');
    }
    const latest=await db.prepare('SELECT revision FROM progress WHERE user_id=?').bind(user.id).first();
    return conflict(latest?.revision||0);
  }
  return json({userId:user.id,state,revision:row.revision});
}
