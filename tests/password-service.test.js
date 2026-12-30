import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {passwordHash,verifyPassword,passwordPrehash,validPasswordServiceUrl} from '../server/password-service.js';
import {createKdfHandler} from '../supabase/functions/_shared/kdf-handler.js';
import {openRequest,sealResponse} from '../supabase/functions/_shared/password-protocol.js';

const password='A distinctive secure password 🔐';
const env={PASSWORD_KDF_URL:'https://abcdefghijklmnopqrst.supabase.co/functions/v1/ahabito-kdf',PASSWORD_PEPPER:Buffer.alloc(32,31).toString('base64url'),KDF_SERVICE_KEY:Buffer.alloc(32,47).toString('base64url')};
const handler=createKdfHandler();
const unavailable=error=>error.status===503&&error.code==='passwords_unavailable';
const fetchService=(url,init)=>handler(new Request(url,init),{KDF_SERVICE_KEY:env.KDF_SERVICE_KEY});

test('pepper prehash has an unambiguous versioned domain, salt binding and a Cloudflare-only key',async()=>{
  const salt='YWg1cGFzc3dvcmQtcHJvYmUx';
  const expected=createHmac('sha256',Buffer.from(env.PASSWORD_PEPPER,'base64url')).update(JSON.stringify(['ahabito-password',1,salt,password])).digest('hex');
  assert.equal(await passwordPrehash(password,salt,env.PASSWORD_PEPPER),expected);
  assert.notEqual(await passwordPrehash(password,'AAAAAAAAAAAAAAAAAAAAAAAA',env.PASSWORD_PEPPER),expected);
  assert.notEqual(await passwordPrehash(password,salt,env.KDF_SERVICE_KEY),expected);
});

test('low-level KDF supports bounded existing credentials without weakening the fixed hash profile',async()=>{
  const existing='test1234',salt='YWg1cGFzc3dvcmQtcHJvYmUx';
  const hash=await passwordHash(existing,env,fetchService);
  assert.match(hash,/^scrypt-hmac-sha256-v1\$32768\$8\$3\$[A-Za-z0-9_-]{24}\$[a-f0-9]{64}$/);
  assert.equal(await verifyPassword(existing,hash,env,fetchService),true);
  assert.equal(await verifyPassword('test1235',hash,env,fetchService),false);
  assert.match(await passwordPrehash('x',salt,env.PASSWORD_PEPPER),/^[a-f0-9]{64}$/);
  assert.match(await passwordPrehash('x'.repeat(128),salt,env.PASSWORD_PEPPER),/^[a-f0-9]{64}$/);
  let calls=0;const unused=async()=>{calls++;throw new Error('Invalid input must not reach the service');};
  const invalid=error=>error.status===400&&error.code==='invalid_password';
  for(const value of ['',null,42,'x'.repeat(129)]) {
    await assert.rejects(passwordHash(value,env,unused),invalid);
    await assert.rejects(verifyPassword(value,hash,env,unused),invalid);
    await assert.rejects(passwordPrehash(value,salt,env.PASSWORD_PEPPER),invalid);
  }
  assert.equal(calls,0);
});

test('password wrappers run real fixed-profile remote scrypt and never expose raw inputs or derived keys in HTTP logs',async()=>{
  const requests=[],responses=[];
  const transport=async(url,init)=>{
    requests.push({url,headers:init.headers,body:init.body,redirect:init.redirect});
    const response=await fetchService(url,init);responses.push(await response.clone().text());return response;
  };
  const hash=await passwordHash(password,env,transport);
  assert.match(hash,/^scrypt-hmac-sha256-v1\$32768\$8\$3\$[A-Za-z0-9_-]{24}\$[a-f0-9]{64}$/);
  assert.equal(await verifyPassword(password,hash,env,transport),true);
  assert.equal(await verifyPassword('A different secure password',hash,env,transport),false);
  const salt=hash.split('$')[4],key=hash.split('$')[5],prehash=await passwordPrehash(password,salt,env.PASSWORD_PEPPER);
  const traffic=JSON.stringify({requests,responses});
  for(const secret of [password,prehash,key,env.PASSWORD_PEPPER,env.KDF_SERVICE_KEY])assert.equal(traffic.includes(secret),false);
  assert.ok(requests.every(request=>request.redirect==='manual'&&!('Authorization' in request.headers)));
  assert.equal((await openRequest(env.KDF_SERVICE_KEY,JSON.parse(requests[0].body))).payload.prehash,prehash);
  assert.notEqual(hash,await passwordHash(password,env,transport),'Each stored password uses a fresh 18-byte salt');
});

test('legacy and malformed hashes perform remote dummy work but cannot silently acquire pepper semantics',async()=>{
  let calls=0;
  const transport=async(url,init)=>{calls++;return fetchService(url,init);};
  for(const invalid of [null,'scrypt$32768$8$3$YWg1cGFzc3dvcmQtcHJvYmUx$'+'0'.repeat(64),'scrypt-hmac-sha256-v1$16384$8$3$YWg1cGFzc3dvcmQtcHJvYmUx$'+'0'.repeat(64)])assert.equal(await verifyPassword(password,invalid,env,transport),false);
  assert.equal(calls,3);
});

test('configuration rejects untrusted URLs, missing keys and reuse of the password pepper as a service key before fetching',async()=>{
  let calls=0;const transport=()=>{calls++;throw new Error('must not fetch');};
  const invalidUrls=['http://abcdefghijklmnopqrst.supabase.co/functions/v1/ahabito-kdf','https://evil.example/functions/v1/ahabito-kdf','https://abcdefghijklmnopqrst.supabase.co.evil.example/functions/v1/ahabito-kdf','https://user@abcdefghijklmnopqrst.supabase.co/functions/v1/ahabito-kdf','https://abcdefghijklmnopqrst.supabase.co/functions/v1/other','https://abcdefghijklmnopqrst.supabase.co/functions/v1/ahabito-kdf?mode=weak','https://abcdefghijklmnopqrst.supabase.co:8443/functions/v1/ahabito-kdf'];
  for(const url of invalidUrls){assert.equal(validPasswordServiceUrl(url),false);await assert.rejects(passwordHash(password,{...env,PASSWORD_KDF_URL:url},transport),unavailable);}
  for(const config of [{...env,PASSWORD_PEPPER:''},{...env,KDF_SERVICE_KEY:'bad'},{...env,KDF_SERVICE_KEY:env.PASSWORD_PEPPER}])await assert.rejects(passwordHash(password,config,transport),unavailable);
  assert.equal(validPasswordServiceUrl(env.PASSWORD_KDF_URL),true);assert.equal(calls,0);
});

test('service outages, body overflows, non-JSON and malformed authenticated replies fail closed without local derivation',async()=>{
  for(const response of [Response.json({error:'quota_exceeded'},{status:402}),Response.json({error:'unavailable'},{status:503}),new Response('<html>resume project</html>',{headers:{'content-type':'text/html'}}),new Response('x'.repeat(4097),{headers:{'content-type':'application/json'}})])await assert.rejects(passwordHash(password,env,async()=>response),unavailable);
  await assert.rejects(passwordHash(password,env,async()=>{throw new Error('sensitive upstream text');}),error=>unavailable(error)&&!error.message.includes('sensitive'));
  const badPayload=async(_url,init)=>{
    const {context}=await openRequest(env.KDF_SERVICE_KEY,JSON.parse(init.body));
    return Response.json(await sealResponse(env.KDF_SERVICE_KEY,{key:'0'.repeat(64),unexpected:true},context));
  };
  await assert.rejects(passwordHash(password,env,badPayload),unavailable);
});

test('replaying a prior successful service reply against a new request is rejected',async()=>{
  let saved;
  await passwordHash(password,env,async(url,init)=>{const response=await fetchService(url,init);saved=await response.clone().text();return response;});
  await assert.rejects(passwordHash(password,env,async()=>new Response(saved,{headers:{'content-type':'application/json'}})),unavailable);
});

test('the Workerd-compatible manual redirect mode rejects every redirect without following its destination',async()=>{
  for(const status of [301,302,303,307,308]) {
    let calls=0;
    await assert.rejects(passwordHash(password,env,async(url,init)=>{
      calls++;assert.equal(url,env.PASSWORD_KDF_URL);assert.equal(init.redirect,'manual');
      return new Response(null,{status,headers:{Location:'https://untrusted.example.test/collect'}});
    }),unavailable);
    assert.equal(calls,1);
  }
});

test('the eight-second deadline aborts the transport and cannot hang on an unresponsive provider',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  let arrived,signal;
  const entered=new Promise(resolve=>{arrived=resolve;});
  const operation=passwordHash(password,env,async(_url,init)=>{signal=init.signal;arrived();return new Promise(()=>{});});
  const rejected=assert.rejects(operation,unavailable);
  await entered;t.mock.timers.tick(8000);await rejected;assert.equal(signal.aborted,true);
});

test('operational failure logs contain only a fixed stage and numeric status, never secrets or upstream data',async t=>{
  const entries=[];t.mock.method(console,'warn',(...entry)=>entries.push(entry));
  await assert.rejects(passwordHash(password,{...env,PASSWORD_PEPPER:''},fetchService),unavailable);
  const sensitive=[password,env.PASSWORD_PEPPER,env.KDF_SERVICE_KEY,'upstream-private-body'];
  await assert.rejects(passwordHash(password,env,async()=>{throw new Error(sensitive.join(' '));}),unavailable);
  await assert.rejects(passwordHash(password,env,async()=>Response.json({error:sensitive.join(' ')},{status:401})),unavailable);
  await assert.rejects(passwordHash(password,env,async()=>Response.json({private:sensitive.join(' ')})),unavailable);
  assert.deepEqual(entries,[
    ['password_service_failure',{stage:'config',upstreamStatus:null}],
    ['password_service_failure',{stage:'fetch',upstreamStatus:null}],
    ['password_service_failure',{stage:'read_response',upstreamStatus:401}],
    ['password_service_failure',{stage:'open_response',upstreamStatus:200}],
  ]);
  const serialized=JSON.stringify(entries);for(const value of sensitive)assert.equal(serialized.includes(value),false);
  assert.equal(serialized.includes(env.PASSWORD_KDF_URL),false);
});
