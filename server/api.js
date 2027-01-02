import { HttpError, json, readJson } from './http.js';
import { sessionInfo, getSession, checkMutation, logout, rateLimit, dailyAddressLimit, clientIp } from './auth.js';
import { usernameAuth, usernameAvailable, accountCredentials } from './username-auth.js';
import { accountProgress } from './progress.js';
import { handleAdmin, publicGuides } from './admin.js';
import { requestPolicy, authorizeRequest } from './request-policy.js';
import { tutorMessage } from './tutor.js';
import { handleSocial } from './social.js';
import { publicStudent } from './public-profile.js';
import { createReport, handleReportsAdmin } from './reports.js';

async function dispatch(request, env, policy, {now, fetchImpl, bodyTimeoutMs}) {
  if (policy.id==='guides') return publicGuides(env);
  if (!env.ACCOUNTS_DB) throw new HttpError(503,'accounts_unavailable');
  const time=now();
  if (policy.id==='session') return sessionInfo(request,env,time);
  if (policy.id==='username-available') return usernameAvailable(request,env,{url:new URL(request.url),now:time});
  const user=await getSession(request,env,time);
  authorizeRequest(policy,user);
  const adaptive=policy.id.startsWith('adaptive-');
  const issuance=policy.id==='adaptive-diagnostic'||policy.id==='adaptive-next-task';
  if (issuance) await checkMutation(request,env,user,{allowMissingOrigin:true});
  let body=null;
  if (!['GET','HEAD'].includes(request.method)) {
    await checkMutation(request,env,user);
    if(policy.id!=='chat-attachment-upload')body=await readJson(request,policy.maxBodyBytes,{timeoutMs:bodyTimeoutMs});
  }
  const ctx={url:new URL(request.url),body,user,now:time,clock:now,fetchImpl,request,
    bodyTimeoutMs:policy.id==='chat-attachment-upload'?Math.max(bodyTimeoutMs,45000):bodyTimeoutMs};
  if (policy.id==='admin-reports'||policy.id==='admin-report') return handleReportsAdmin(request,env,ctx);
  if (policy.access==='admin') return handleAdmin(request,env,ctx);
  if (adaptive) {
    if (!env.ADAPTIVE_API) throw new HttpError(503,'adaptive_unavailable','Адаптивная тренировка пока недоступна.');
    const expectedUser=request.headers.get('x-account-id');
    if (expectedUser!==null && expectedUser!==user.id) throw new HttpError(409,'account_changed','Аккаунт изменился. Откройте тренировку заново.');
    await rateLimit(env,`adaptive:${policy.id}:${user.id}`,90,60000,time);
    if (policy.id==='adaptive-classroom-join') {
      await rateLimit(env,`classroom:join:${user.id}`,10,60000,time);
      await rateLimit(env,`classroom:join:day:${user.id}`,40,86400000,time);
      await rateLimit(env,`classroom:join:ip:${clientIp(request)}`,30,60000,time);
      await dailyAddressLimit(request,env,'classroom-join',200,time);
    }
    return env.ADAPTIVE_API({route:policy.id,method:request.method,url:ctx.url,user,body,now:now()});
  }
  if (policy.id==='progress') return accountProgress(request,env,ctx);
  if (policy.id.startsWith('chat-') || policy.id==='rating') return handleSocial(request,env,ctx);
  if (policy.id==='public-student') return publicStudent(env,ctx);
  if (policy.id==='reports') return createReport(request,env,ctx);
  if (policy.id==='credentials') return accountCredentials(request,env,ctx);
  if (policy.id==='tutor') return tutorMessage(request,env,ctx);
  if (policy.id==='register'||policy.id==='login') return usernameAuth(request,env,ctx);
  if (policy.id==='logout') return logout(request,env,ctx);
  throw new HttpError(404,'not_found');
}

export function createApiHandler({now=Date.now,fetchImpl=globalThis.fetch,logger=record=>console.error(JSON.stringify(record)),bodyTimeoutMs=15000}={}) {
  return async function handleApi(request,env={}) {
    const requestId=crypto.randomUUID();
    let policy, response;
    try {
      const url=new URL(request.url);
      policy=requestPolicy(url.pathname);
      if (!policy.methods.includes(request.method)) throw new HttpError(405,'method_not_allowed');
      response=await dispatch(request,env,policy,{now,fetchImpl,bodyTimeoutMs});
    } catch(error) {
      if (error instanceof HttpError) response=json({error:error.code,message:error.message,
        ...(error.details&&typeof error.details==='object'?{fields:error.details}:{}),
        ...(error.retryAfter?{retryAfter:error.retryAfter}:{})},error.status,{
        ...(error.status===429?{'Retry-After':String(error.retryAfter||60)}:{}),
        ...(error.status===405&&policy?{Allow:policy.methods.join(', ')}:{}),
      });
      else {
        // Never log exceptions, SQL, URLs, query parameters, bodies or identities.
        try { logger({event:'api_error',requestId,route:policy?.id||'unknown',code:'server_error'}); } catch {}
        response=json({error:'server_error',message:'Сервис временно недоступен. Попробуйте позже.'},500);
      }
    }
    response.headers.set('X-Request-Id',requestId);
    return response;
  };
}
export const handleApi=createApiHandler();
