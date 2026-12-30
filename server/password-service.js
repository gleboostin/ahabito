import { HttpError } from './http.js';
import { validSecret, sealRequest, openResponse } from '../supabase/functions/_shared/password-protocol.js';

const encoder=new TextEncoder();
const HASH_PREFIX='scrypt-hmac-sha256-v1$32768$8$3$';
const HASH_PATTERN=/^scrypt-hmac-sha256-v1\$32768\$8\$3\$([A-Za-z0-9_-]{24})\$([a-f0-9]{64})$/;
const DUMMY_SALT='YWg1dW5rbm93bi1hY2NvdW50';
const TIMEOUT_MS=8000;
const MAX_RESPONSE_BYTES=4096;

function unavailable() { return new HttpError(503,'passwords_unavailable','Сервис входа по паролю временно недоступен. Попробуйте позже.'); }
// The KDF accepts bounded existing/operator-provisioned credentials. Public
// registration and password changes enforce their stricter policy at the API.
function validatePasswordInput(password) {
  if(typeof password!=='string'||password.length<1||password.length>128)throw new HttpError(400,'invalid_password');
}
function saltToken() {
  const bytes=crypto.getRandomValues(new Uint8Array(18));
  return btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_');
}
function secretBytes(value) {
  return Uint8Array.from(atob(value.replaceAll('-','+').replaceAll('_','/')+'='),character=>character.charCodeAt(0));
}
function same(left,right) {
  let difference=left.length^right.length;
  for(let i=0;i<Math.max(left.length,right.length);i++)difference|=(left.charCodeAt(i)||0)^(right.charCodeAt(i)||0);
  return difference===0;
}
export function validPasswordServiceUrl(value) {
  if(typeof value!=='string')return false;
  try {
    const url=new URL(value);
    return url.protocol==='https:'&&!url.username&&!url.password&&!url.port&&!url.search&&!url.hash
      &&/^[a-z0-9]{20}\.supabase\.co$/.test(url.hostname)
      &&url.pathname==='/functions/v1/ahabito-kdf';
  }catch{return false;}
}
function serviceConfig(env) {
  if(!env||!validPasswordServiceUrl(env.PASSWORD_KDF_URL)||!validSecret(env.PASSWORD_PEPPER)
    ||!validSecret(env.KDF_SERVICE_KEY)||same(env.PASSWORD_PEPPER,env.KDF_SERVICE_KEY))throw unavailable();
  return {url:env.PASSWORD_KDF_URL,pepper:env.PASSWORD_PEPPER,serviceKey:env.KDF_SERVICE_KEY};
}

/** The pepper never leaves Cloudflare. Salt binding prevents prehash correlation. */
export async function passwordPrehash(password,salt,pepper) {
  validatePasswordInput(password);
  if(!/^[A-Za-z0-9_-]{24}$/.test(salt||'')||!validSecret(pepper))throw unavailable();
  const key=await crypto.subtle.importKey('raw',secretBytes(pepper),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const digest=await crypto.subtle.sign('HMAC',key,encoder.encode(JSON.stringify(['ahabito-password',1,salt,password])));
  return [...new Uint8Array(digest)].map(byte=>byte.toString(16).padStart(2,'0')).join('');
}

async function boundedJson(response) {
  if(!response.ok||!/^application\/json(?:\s*;|$)/i.test(response.headers.get('content-type')||''))throw unavailable();
  if(Number(response.headers.get('content-length'))>MAX_RESPONSE_BYTES||!response.body)throw unavailable();
  const reader=response.body.getReader(),chunks=[];let size=0;
  try {
    while(true) {
      const {done,value}=await reader.read();if(done)break;
      size+=value.byteLength;
      if(size>MAX_RESPONSE_BYTES){await reader.cancel();throw unavailable();}
      chunks.push(value);
    }
  }finally{reader.releaseLock();}
  const bytes=new Uint8Array(size);let offset=0;
  for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
  return JSON.parse(new TextDecoder().decode(bytes));
}

// Node hosts (Railway) have no Workers CPU cap, so they run the identical scrypt
// profile in-process via env.PASSWORD_KDF. The output format is unchanged, so
// hashes stay interchangeable with the Supabase service for the same pepper.
async function deriveInProcess(password,salt,env) {
  let stage='config';
  try {
    if(!validSecret(env.PASSWORD_PEPPER))throw unavailable();
    stage='prehash';
    const prehash=await passwordPrehash(password,salt,env.PASSWORD_PEPPER);
    stage='derive';
    const key=await env.PASSWORD_KDF(prehash,salt);
    if(typeof key!=='string'||!/^[a-f0-9]{64}$/.test(key))throw unavailable();
    return key;
  }catch{
    console.warn('password_service_failure',{stage,upstreamStatus:null});
    throw unavailable();
  }
}

async function derive(password,salt,env,fetchImpl) {
  if(typeof env?.PASSWORD_KDF==='function')return deriveInProcess(password,salt,env);
  let stage='config',upstreamStatus=null,timeout;
  try {
    const config=serviceConfig(env);
    stage='prehash';
    const prehash=await passwordPrehash(password,salt,config.pepper);
    stage='seal_request';
    const {envelope,context}=await sealRequest(config.serviceKey,{prehash,salt});
    const controller=new AbortController();
    // Race as well as abort: a misbehaving/custom transport must not prevent the
    // login operation from terminating after the deadline.
    const deadline=new Promise((_,reject)=>{timeout=setTimeout(()=>{stage='timeout';controller.abort();reject(unavailable());},TIMEOUT_MS);});
    const result=await Promise.race([deadline,(async()=>{
      stage='fetch';
      const response=await fetchImpl(config.url,{method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json'},
        // Workerd supports manual/follow, not the standard "error" mode.
        // Manual leaves every redirect for boundedJson to reject as non-2xx.
        body:JSON.stringify(envelope),redirect:'manual',cache:'no-store',signal:controller.signal});
      upstreamStatus=Number.isInteger(response.status)&&response.status>=100&&response.status<=599?response.status:null;
      stage='read_response';
      const responseBody=await boundedJson(response);
      stage='open_response';
      const payload=await openResponse(config.serviceKey,responseBody,context);
      stage='validate_response';
      if(!payload||Array.isArray(payload)||Object.keys(payload).length!==1||typeof payload.key!=='string'||!/^[a-f0-9]{64}$/.test(payload.key))throw unavailable();
      return payload.key;
    })()]);
    return result;
  }catch{
    // Operational categories only: never log exceptions, URLs, credentials,
    // request/response envelopes, derived values or user-supplied data.
    console.warn('password_service_failure',{stage,upstreamStatus});
    throw unavailable();
  }
  finally{clearTimeout(timeout);}
}

/** Only the encrypted, peppered remote format is accepted; there is no local fallback. */
export async function passwordHash(password,env,fetchImpl=globalThis.fetch) {
  validatePasswordInput(password);
  const salt=saltToken();
  return `${HASH_PREFIX}${salt}$${await derive(password,salt,env,fetchImpl)}`;
}
export async function verifyPassword(password,encoded,env,fetchImpl=globalThis.fetch) {
  validatePasswordInput(password);
  const parsed=typeof encoded==='string'&&encoded.match(HASH_PATTERN);
  // Unknown accounts, legacy direct-input hashes and malformed parameters all
  // do the same approved derivation before returning an authentication failure.
  const key=await derive(password,parsed?parsed[1]:DUMMY_SALT,env,fetchImpl);
  return !!parsed&&same(key,parsed[2]);
}
