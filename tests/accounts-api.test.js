import test from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { createD1 } from './helpers/d1.js';
import { createApiHandler } from '../server/api.js';
import { passwordHash, sha256, randomToken } from '../server/crypto.js';
import { signIn } from '../server/auth.js';
import { lessons } from '../dist/content.js';
import { freshState } from '../dist/model.js';
import { cleanLearningState } from '../server/progress.js';
import { createKdfHandler } from '../supabase/functions/_shared/kdf-handler.js';

const ORIGIN='https://learn.example.test', PASSWORD='correct horse battery staple';
const KDF_ENV={PASSWORD_KDF_URL:'https://abcdefghijklmnopqrst.supabase.co/functions/v1/ahabito-kdf',PASSWORD_PEPPER:Buffer.alloc(32,7).toString('base64url'),KDF_SERVICE_KEY:Buffer.alloc(32,9).toString('base64url')};
const kdfHandler=createKdfHandler();
const localKdf=(url,init)=>kdfHandler(new Request(url,init),{KDF_SERVICE_KEY:KDF_ENV.KDF_SERVICE_KEY});
const HASH=await passwordHash(PASSWORD,KDF_ENV,localKdf);
function fixture(options={}) {
  const db=options.db||createD1(), mails=[], upstream=[];
  let timestamp=1800000000000;
  const env={...KDF_ENV,ACCOUNTS_DB:db,APP_ORIGIN:ORIGIN,PASSWORD_AUTH_ENABLED:'true',RESEND_API_KEY:'mail-test-secret',MAIL_FROM:'Ahabito <auth@example.test>',TELEGRAM_BOT_TOKEN:'1234:telegram-secret',TELEGRAM_BOT_USERNAME:'AhabitoTestBot',TELEGRAM_WEBHOOK_SECRET:'webhook_test',GOOGLE_CLIENT_ID:'google-client',GOOGLE_CLIENT_SECRET:'google-secret'};
  let googleProfile={sub:'google-subject-1',email:'google@example.test',email_verified:true,name:'Google learner'};
  let kdfFailure=false,kdfAdvance=0,kdfAfter=null;
  const fetchImpl=async (url,init={})=>{
    upstream.push({url,init});
    if(url===KDF_ENV.PASSWORD_KDF_URL) {
      if(kdfFailure)return Response.json({error:'service_unavailable'},{status:503});
      const response=await localKdf(url,init);timestamp+=kdfAdvance;if(kdfAfter)await kdfAfter();return response;
    }
    if(url==='https://api.resend.com/emails') {mails.push(JSON.parse(init.body));return Response.json({id:'mail'});}
    if(url==='https://api.brevo.com/v3/smtp/email') {const payload=JSON.parse(init.body);mails.push({...payload,text:payload.textContent});return Response.json({messageId:'brevo-mail'});}
    if(url==='https://oauth2.googleapis.com/token') return Response.json({access_token:'trusted-access-token',token_type:'Bearer'});
    if(url==='https://openidconnect.googleapis.com/v1/userinfo') return Response.json(googleProfile);
    if(url.startsWith('https://api.telegram.org/')) return Response.json({ok:true});
    throw new Error('Unexpected upstream request');
  };
  const api=createApiHandler({now:()=>timestamp,fetchImpl});
  function browser() {
    const jar=new Map(); let csrf='';
    function accept(response) {for(const header of response.headers.getSetCookie()){const [pair]=header.split(';');const i=pair.indexOf('=');jar.set(pair.slice(0,i),pair.slice(i+1));}}
    async function call(path,method='GET',body=undefined,extraHeaders={}) {
      const headers={cookie:[...jar].map(([k,v])=>`${k}=${v}`).join('; '),...(!['GET','HEAD'].includes(method)?{'content-type':'application/json',origin:ORIGIN,'x-csrf-token':csrf}:{}),...extraHeaders};
      const response=await api(new Request(`${ORIGIN}${path}`,{method,headers,...(body!==undefined?{body:JSON.stringify(body)}:{})}),env);
      accept(response);
      const data=response.headers.get('content-type')?.includes('application/json')?await response.json():null;
      if(data?.csrfToken) csrf=data.csrfToken;
      return {response,data,status:response.status};
    }
    return {jar,call,accept,get csrf(){return csrf;},boot:()=>call('/api/auth/session')};
  }
  async function seed(id='student-a',role='student',status='active',email=`${id}@example.test`) {
    await db.prepare('INSERT INTO users(id,display_name,email,email_verified_at,password_hash,role,status,created_at,last_seen_at) VALUES(?,?,?,?,?,?,?,?,?)').bind(id,`Name ${id}`,email,timestamp,HASH,role,status,timestamp,timestamp).run();
    return db.prepare('SELECT * FROM users WHERE id=?').bind(id).first();
  }
  async function logged(user) {const b=browser();b.accept(await signIn(user,env,timestamp));await b.boot();return b;}
  return {db,env,api,browser,seed,logged,mails,upstream,fetchImpl,get now(){return timestamp;},advance:ms=>timestamp+=ms,setGoogle:p=>googleProfile=p,setKdfFailure:value=>kdfFailure=value,advanceDuringKdf:ms=>kdfAdvance=ms,afterKdf:callback=>kdfAfter=callback};
}
async function register(f,b,username='New_Student') {
  await b.boot();
  return b.call('/api/auth/username/register','POST',{username,password:PASSWORD,role:'admin',email:'ignored@example.test',status:'blocked'});
}

test('session and nickname mutations enforce same-origin JSON and CSRF with private no-store responses',async()=>{
  const f=fixture(),b=f.browser();
  const boot=await b.boot();assert.equal(boot.data.user,null);assert.equal(boot.data.csrfToken.length,43);assert.equal(boot.response.headers.get('cache-control'),'no-store');
  assert.deepEqual(boot.data.providers,{username:true,telegram:false,emailLogin:false,email:false,google:false,tutor:false});
  for(const [headers,status] of [[{'x-csrf-token':''},403],[{origin:'https://attacker.test'},403],[{'content-type':'text/plain'},415]]) {
    assert.equal((await b.call('/api/auth/username/register','POST',{username:'student',password:PASSWORD},headers)).status,status);
  }
  assert.equal((await b.call('/api/admin/users')).status,401);
  assert.equal((await b.call('/api/account/credentials','POST',{username:'owner',password:PASSWORD})).status,401);
  assert.equal((await f.db.prepare('SELECT COUNT(*) AS n FROM users').first()).n,0);f.db.close();
});

test('nickname registration immediately authenticates a student with a strong salted hash and no provider requests',async()=>{
  const f=fixture(),b=f.browser(),result=await register(f,b,'  New_Student  ');
  assert.equal(result.status,201);assert.equal(result.data.user.username,'new_student');assert.equal(result.data.user.displayName,'New_Student');
  assert.equal(result.data.user.role,'student');assert.equal(result.data.user.status,'active');assert.equal(result.data.user.hasPassword,true);assert.equal(result.data.user.email,null);
  const row=await f.db.prepare('SELECT * FROM users').first();assert.equal(row.email_verified_at,null);assert.equal(row.email,null);assert.equal(row.telegram_username,null);
  assert.match(row.password_hash,/^scrypt-hmac-sha256-v1\$32768\$8\$3\$[A-Za-z0-9_-]{24}\$[a-f0-9]{64}$/);assert.notEqual(row.password_hash,PASSWORD);
  assert.equal((await b.boot()).data.user.id,row.id);assert.equal(f.mails.length,0);assert.ok(f.upstream.every(item=>item.url===KDF_ENV.PASSWORD_KDF_URL));
  assert.equal((await f.db.prepare('SELECT COUNT(*) AS n FROM identities').first()).n,0);
  assert.equal(JSON.stringify(result.data).includes('password_hash'),false);
  const cookies=result.response.headers.getSetCookie().join(' ');for(const flag of ['HttpOnly','Secure','SameSite=Lax','Path=/'])assert.ok(cookies.includes(flag));
  assert.equal((await b.call('/api/admin/overview')).status,403);f.db.close();
});

test('nickname validation rejects unsupported scripts, invalid lengths and punctuation before password derivation',async()=>{
  const f=fixture(),b=f.browser();await b.boot();
  for(const username of [null,123,'a','a'.repeat(33),'用户','العربية','user/name','user@example.test','🙂🙂','x\u0000name']) {
    const result=await b.call('/api/auth/username/register','POST',{username,password:PASSWORD});assert.equal(result.status,400);assert.equal(result.data.error,'invalid_username');
  }
  for(const password of ['', 'a'.repeat(11),'a'.repeat(129),null])assert.equal((await b.call('/api/auth/username/register','POST',{username:'student',password})).data.error,'invalid_password');
  assert.equal(f.upstream.length,0);assert.equal((await register(f,b,'a_1')).status,201);f.db.close();
});

test('operator-provisioned shorter passwords can log in and authorize a change while public new-password policy stays strict',async()=>{
  const f=fixture(),owner=await f.seed('provisioned-owner','admin'),existingPassword='short_pw';
  const hash=await passwordHash(existingPassword,f.env,f.fetchImpl);
  await f.db.prepare('UPDATE users SET username=?,password_hash=?,email=NULL,email_verified_at=NULL WHERE id=?').bind('provisioned_owner',hash,owner.id).run();
  const b=f.browser();await b.boot();
  const rejected=await b.call('/api/auth/username/register','POST',{username:'new_short_password',password:existingPassword});assert.equal(rejected.status,400);assert.equal(rejected.data.error,'invalid_password');
  const login=await b.call('/api/auth/username/login','POST',{username:'PROVISIONED_OWNER',password:existingPassword});assert.equal(login.status,200);assert.equal(login.data.user.id,owner.id);assert.equal(login.data.user.role,'admin');
  const shortNew=await b.call('/api/account/credentials','POST',{username:'provisioned_owner',password:existingPassword,currentPassword:existingPassword});assert.equal(shortNew.status,400);assert.equal(shortNew.data.error,'invalid_password');
  assert.equal((await b.call('/api/account/credentials','POST',{username:'provisioned_owner',password:PASSWORD,currentPassword:'bad_pass'})).status,401);
  const changed=await b.call('/api/account/credentials','POST',{username:'provisioned_owner',password:PASSWORD,currentPassword:existingPassword});assert.equal(changed.status,200);assert.equal(changed.data.user.id,owner.id);assert.equal(changed.data.user.role,'admin');
  await b.call('/api/auth/logout','POST',{});await b.boot();
  assert.equal((await b.call('/api/auth/username/login','POST',{username:'provisioned_owner',password:existingPassword})).status,401);
  assert.equal((await b.call('/api/auth/username/login','POST',{username:'provisioned_owner',password:PASSWORD})).status,200);
  assert.equal((await f.db.prepare('SELECT COUNT(*) AS n FROM users').first()).n,1);f.db.close();
});

test('existing-password verification rejects empty, non-string and oversized values before KDF but accepts bounded short input',async()=>{
  const f=fixture(),b=f.browser();await b.boot();
  for(const password of ['',null,42,'x'.repeat(129)]) {
    const result=await b.call('/api/auth/username/login','POST',{username:'unknown_user',password});assert.equal(result.status,400);assert.equal(result.data.error,'invalid_password');
  }
  assert.equal(f.upstream.length,0);
  assert.equal((await b.call('/api/auth/username/login','POST',{username:'unknown_user',password:'x'})).status,401);
  assert.equal(f.upstream.length,1);f.db.close();
});

test('nickname uniqueness is case-insensitive, database-enforced and safe against a registration race',async()=>{
  const f=fixture(),first=f.browser(),second=f.browser();assert.equal((await register(f,first,'MixedCase')).status,201);
  const conflict=await register(f,second,'mixedCASE');assert.equal(conflict.status,409);assert.equal(conflict.data.error,'username_taken');
  assert.equal((await f.db.prepare('SELECT COUNT(*) AS n FROM users').first()).n,1);
  assert.throws(()=>f.db.sqlite.exec("INSERT INTO users(id,display_name,username,role,status,created_at,last_seen_at) VALUES('sql','SQL','mixedcase','student','active',1,1)"));
  f.afterKdf(async()=>{f.afterKdf(null);await f.db.prepare("INSERT INTO users(id,display_name,username,role,status,created_at,last_seen_at) VALUES('winner','Winner','raced_name','student','active',?,?)").bind(f.now,f.now).run();});
  const raced=await register(f,second,'Raced_Name');assert.equal(raced.status,409);assert.equal(raced.data.error,'username_taken');
  assert.equal((await second.boot()).data.user,null);f.db.close();
});

test('nickname login accepts any letter case, rejects wrong passwords and delays guessing per account and address',async()=>{
  const f=fixture(),registered=f.browser();await register(f,registered,'Case_User');const b=f.browser();await b.boot();
  assert.equal((await b.call('/api/auth/username/login','POST',{username:'CASE_USER',password:PASSWORD})).status,200);
  await b.call('/api/auth/logout','POST',{});await b.boot();
  const calls=f.upstream.length;
  assert.equal((await b.call('/api/auth/username/login','POST',{username:'unknown_name',password:PASSWORD})).status,401);assert.equal(f.upstream.length,calls+1);
  for(let i=0;i<5;i++)assert.equal((await b.call('/api/auth/username/login','POST',{username:'case_user',password:'wrong but sufficiently long'})).status,401);
  const limited=await b.call('/api/auth/username/login','POST',{username:'CASE_USER',password:PASSWORD});assert.equal(limited.status,429);assert.equal(limited.data.error,'rate_limited');
  assert.ok(limited.data.retryAfter>0);assert.equal((await b.boot()).data.user,null);
  // The owner on another address is not slowed by someone else's guesses.
  const owner=f.browser();await owner.boot();
  assert.equal((await owner.call('/api/auth/username/login','POST',{username:'case_user',password:PASSWORD},{'cf-connecting-ip':'203.0.113.9'})).status,200);
  f.advance(3000);assert.equal((await b.call('/api/auth/username/login','POST',{username:'case_user',password:PASSWORD})).status,200);f.db.close();
});

test('nickname registration limits apply to an existing normalized name without changing its owner',async()=>{
  const f=fixture(),b=f.browser();await register(f,b,'reserved');
  for(let i=0;i<4;i++)assert.equal((await register(f,f.browser(),'RESERVED')).status,409);
  assert.equal((await register(f,f.browser(),'reserved')).status,429);assert.equal((await f.db.prepare('SELECT COUNT(*) AS n FROM users').first()).n,1);f.db.close();
});

test('retired email, Google and Telegram routes cannot authenticate or call any provider',async()=>{
  const f=fixture(),b=f.browser();await b.boot();
  const routes=['register','login','verify-email','resend-verification','forgot-password','reset-password','google/start','google/callback','google/complete','telegram/init','telegram/start','telegram/poll'];
  for(const path of routes) {
    const method=path.endsWith('/start')||path.endsWith('/callback')?'GET':'POST';
    const response=await b.call('/api/auth/'+path,method,method==='GET'?undefined:{username:'student',email:'a@example.test',password:PASSWORD,initData:'anything'});
    assert.equal(response.status,410,path);assert.equal(response.data.error,'provider_unavailable');assert.equal(response.response.headers.get('cache-control'),'no-store');
  }
  assert.equal(f.upstream.length,0);assert.equal((await f.db.prepare('SELECT COUNT(*) AS n FROM users').first()).n,0);f.db.close();
});

test('password feature flag disables nickname mutation while existing sessions and progress remain accessible',async()=>{
  const f=fixture(),owner=await f.seed(),existing=await f.logged(owner),guest=f.browser();
  for(const flag of [undefined,false,'false','TRUE',1]) {
    f.env.PASSWORD_AUTH_ENABLED=flag;const boot=await guest.boot();assert.equal(boot.data.providers.username,false);assert.equal(boot.data.googlePending,null);
    for(const path of ['register','login'])assert.equal((await guest.call('/api/auth/username/'+path,'POST',{username:'student',password:PASSWORD})).data.error,'passwords_unavailable');
    assert.equal((await existing.call('/api/account/credentials','POST',{username:'student',password:PASSWORD,currentPassword:PASSWORD})).data.error,'passwords_unavailable');
    assert.equal((await existing.boot()).data.user.id,owner.id);assert.equal((await existing.call('/api/account/progress')).status,200);
  }
  assert.equal(f.upstream.length,0);f.db.close();
});

test('a provider handle never claims or links a nickname account',async()=>{
  const f=fixture();const owner=await f.seed('telegram-owner','admin');await f.db.prepare('UPDATE users SET telegram_username=?,password_hash=NULL,email=NULL,email_verified_at=NULL WHERE id=?').bind('fggggggys',owner.id).run();
  await f.db.prepare('INSERT INTO identities(provider,subject,user_id) VALUES(?,?,?)').bind('telegram','8906052538',owner.id).run();
  const b=f.browser();const created=await register(f,b,'fggggggys');assert.equal(created.status,201);assert.notEqual(created.data.user.id,owner.id);assert.equal(created.data.user.role,'student');
  const unchanged=await f.db.prepare('SELECT * FROM users WHERE id=?').bind(owner.id).first();assert.equal(unchanged.username,null);assert.equal(unchanged.role,'admin');
  assert.equal((await f.db.prepare('SELECT user_id FROM identities').first()).user_id,owner.id);f.db.close();
});

test('legacy session migration and first nickname setup preserve owner ID, admin role, identities and progress',async()=>{
  const db=createD1({throughMigration:1}),token=randomToken(),csrf=randomToken(),now=1800000000000;
  await db.prepare("INSERT INTO users(id,display_name,telegram_username,role,status,created_at,last_seen_at) VALUES('owner','Owner','fggggggys','admin','active',?,?)").bind(now,now).run();
  await db.prepare("INSERT INTO identities(provider,subject,user_id) VALUES('telegram','verified-subject','owner')").run();
  await db.prepare('INSERT INTO sessions(token_hash,user_id,csrf_hash,created_at,expires_at) VALUES(?,?,?,?,?)').bind(await sha256(token),'owner',await sha256(csrf),now,now+86400000).run();
  await db.prepare('INSERT INTO progress(user_id,state_json,revision,updated_at) VALUES(?,?,?,?)').bind('owner',JSON.stringify({...freshState(),grade:9}),7,now).run();
  await db.exec(readFileSync(new URL('../migrations/0002_usernames.sql',import.meta.url),'utf8'));
  for (const name of ['0003_admin_management.sql','0004_account_management.sql','0005_progress_summaries.sql']) {
    await db.exec(readFileSync(new URL(`../migrations/${name}`,import.meta.url),'utf8'));
  }
  const f=fixture({db}),b=f.browser();b.jar.set('__Host-ahabito_session',token);b.jar.set('__Host-ahabito_csrf',csrf);
  const before=await b.boot();assert.equal(before.data.user.id,'owner');assert.equal(before.data.user.username,null);assert.equal(before.data.user.hasPassword,false);
  const oldBrowser=f.browser();for(const [key,value] of b.jar)oldBrowser.jar.set(key,value);
  const updated=await b.call('/api/account/credentials','POST',{username:'Owner_Login',password:PASSWORD,role:'student',userId:'not-owner'});
  assert.equal(updated.status,200);assert.equal(updated.data.user.id,'owner');assert.equal(updated.data.user.username,'owner_login');assert.equal(updated.data.user.role,'admin');assert.equal(updated.data.user.hasPassword,true);
  assert.equal((await oldBrowser.boot()).data.user,null);assert.equal((await b.call('/api/admin/overview')).status,200);
  const progress=(await b.call('/api/account/progress')).data;assert.equal(progress.revision,7);assert.equal(progress.state.grade,9);assert.equal(progress.userId,'owner');
  assert.equal((await db.prepare('SELECT user_id FROM identities').first()).user_id,'owner');
  assert.equal((await db.prepare('SELECT actor_id FROM audit_log WHERE action=?').bind('account_credentials_updated').first()).actor_id,'owner');
  const login=f.browser();await login.boot();assert.equal((await login.call('/api/auth/username/login','POST',{username:'OWNER_LOGIN',password:PASSWORD})).data.user.id,'owner');f.db.close();
});

test('changing existing credentials requires the current password and revokes every prior session',async()=>{
  const f=fixture(),b=f.browser();const first=await register(f,b,'before_name'),other=await f.logged(await f.db.prepare('SELECT * FROM users WHERE id=?').bind(first.data.user.id).first());
  assert.equal((await b.call('/api/account/credentials','POST',{username:'after_name',password:PASSWORD})).data.error,'current_password_required');
  assert.equal((await b.call('/api/account/credentials','POST',{username:'after_name',password:PASSWORD,currentPassword:'wrong long current password'})).status,401);
  const oldToken=b.jar.get('__Host-ahabito_session'),nextPassword='new password with enough length';
  const changed=await b.call('/api/account/credentials','POST',{username:'after_name',password:nextPassword,currentPassword:PASSWORD});assert.equal(changed.status,200);assert.equal(changed.data.user.id,first.data.user.id);
  assert.notEqual(b.jar.get('__Host-ahabito_session'),oldToken);assert.equal((await other.boot()).data.user,null);
  const fresh=f.browser();await fresh.boot();assert.equal((await fresh.call('/api/auth/username/login','POST',{username:'before_name',password:PASSWORD})).status,401);
  assert.equal((await fresh.call('/api/auth/username/login','POST',{username:'after_name',password:PASSWORD})).status,401);
  assert.equal((await fresh.call('/api/auth/username/login','POST',{username:'after_name',password:nextPassword})).status,200);f.db.close();
});

test('credential collision and KDF outage leave the existing account and sessions unchanged',async()=>{
  const f=fixture(),b=f.browser(),other=f.browser();await register(f,b,'original');await register(f,other,'occupied');
  const token=b.jar.get('__Host-ahabito_session');
  const accountChanged=await b.call('/api/account/credentials','POST',{username:'available',password:PASSWORD,currentPassword:PASSWORD},{'X-Account-Id':'different-user'});
  assert.equal(accountChanged.status,409);assert.equal(accountChanged.data.error,'account_changed');
  const collision=await b.call('/api/account/credentials','POST',{username:'OCCUPIED',password:PASSWORD,currentPassword:PASSWORD});assert.equal(collision.status,409);assert.equal(collision.data.error,'username_taken');
  f.setKdfFailure(true);const failed=await b.call('/api/account/credentials','POST',{username:'available',password:PASSWORD,currentPassword:PASSWORD});assert.equal(failed.status,503);
  const guest=f.browser();assert.equal((await register(f,guest,'outage')).status,503);
  assert.equal((await b.boot()).data.user.username,'original');assert.equal(b.jar.get('__Host-ahabito_session'),token);assert.equal((await f.db.prepare('SELECT COUNT(*) AS n FROM users').first()).n,2);f.db.close();
});

test('logout or session expiry during remote derivation prevents a credential update',async()=>{
  for(const expire of [false,true]) {
    const f=fixture(),owner=await f.seed('old-owner','admin');await f.db.prepare('UPDATE users SET password_hash=NULL WHERE id=?').bind(owner.id).run();
    const b=await f.logged(await f.db.prepare('SELECT * FROM users WHERE id=?').bind(owner.id).first());
    if(expire)f.advanceDuringKdf(31*86400000);else f.afterKdf(()=>f.db.prepare('DELETE FROM sessions WHERE user_id=?').bind(owner.id).run());
    const result=await b.call('/api/account/credentials','POST',{username:'cannot_write',password:PASSWORD});assert.equal(result.status,401);assert.equal(result.data.error,'credentials_changed');
    const current=await f.db.prepare('SELECT * FROM users WHERE id=?').bind(owner.id).first();assert.equal(current.username,null);assert.equal(current.password_hash,null);assert.equal(current.role,'admin');f.db.close();
  }
});

test('a concurrent password change or blocked account cannot acquire a session from a slow login',async()=>{
  const f=fixture(),b=f.browser();const registration=await register(f,b,'race_user');await b.call('/api/auth/logout','POST',{});await b.boot();
  f.afterKdf(async()=>{f.afterKdf(null);await f.db.prepare('UPDATE users SET password_hash=? WHERE id=?').bind('changed-credential',registration.data.user.id).run();});
  const changed=await b.call('/api/auth/username/login','POST',{username:'race_user',password:PASSWORD});assert.equal(changed.status,401);assert.equal(changed.data.error,'credentials_changed');
  await f.db.prepare("UPDATE users SET password_hash=?,status='blocked' WHERE id=?").bind(HASH,registration.data.user.id).run();
  assert.equal((await b.call('/api/auth/username/login','POST',{username:'race_user',password:PASSWORD})).data.error,'account_blocked');
  assert.equal((await f.db.prepare('SELECT COUNT(*) AS n FROM sessions').first()).n,0);f.db.close();
});

test('a competing credential update wins atomically without the losing update revoking its new session',async()=>{
  for(const firstSetup of [true,false]) {
    const f=fixture(),owner=await f.seed('concurrent-owner','admin');
    if(firstSetup)await f.db.prepare('UPDATE users SET password_hash=NULL WHERE id=?').bind(owner.id).run();
    const b=await f.logged(await f.db.prepare('SELECT * FROM users WHERE id=?').bind(owner.id).first());
    let winner;
    f.afterKdf(async()=>{
      f.afterKdf(null);
      winner=await b.call('/api/account/credentials','POST',{username:'winning_name',password:PASSWORD,...(!firstSetup?{currentPassword:PASSWORD}:{})});
    });
    const loser=await b.call('/api/account/credentials','POST',{username:'losing_name',password:PASSWORD,...(!firstSetup?{currentPassword:PASSWORD}:{})});
    assert.equal(winner.status,200);assert.equal(loser.status,401);assert.equal(loser.data.error,'credentials_changed');
    assert.equal((await b.boot()).data.user.username,'winning_name');assert.equal((await b.call('/api/account/progress')).status,200);
    assert.equal((await f.db.prepare('SELECT COUNT(*) AS n FROM sessions').first()).n,1);
    assert.equal((await f.db.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action='account_credentials_updated'").first()).n,1);f.db.close();
  }
});

test('a nickname claimed during credential derivation leaves the original identity and session intact',async()=>{
  const f=fixture(),owner=await f.seed('setup-owner');await f.db.prepare('UPDATE users SET password_hash=NULL WHERE id=?').bind(owner.id).run();
  const b=await f.logged(await f.db.prepare('SELECT * FROM users WHERE id=?').bind(owner.id).first()),token=b.jar.get('__Host-ahabito_session');
  f.afterKdf(async()=>{
    f.afterKdf(null);
    await f.db.prepare("INSERT INTO users(id,display_name,username,role,status,created_at,last_seen_at) VALUES('racing-student','Student','claimed_name','student','active',?,?)").bind(f.now,f.now).run();
  });
  const result=await b.call('/api/account/credentials','POST',{username:'claimed_name',password:PASSWORD});assert.equal(result.status,409);assert.equal(result.data.error,'username_taken');
  const current=(await b.boot()).data.user;assert.equal(current.id,owner.id);assert.equal(current.username,null);assert.equal(current.hasPassword,false);assert.equal(b.jar.get('__Host-ahabito_session'),token);
  assert.equal((await f.db.prepare('SELECT COUNT(*) AS n FROM audit_log').first()).n,0);f.db.close();
});

test('blocking during login or credential derivation prevents a replacement session and credential mutation',async()=>{
  for(const credentials of [false,true]) {
    const f=fixture(),b=f.browser(),created=await register(f,b,'block_race');
    if(!credentials){await b.call('/api/auth/logout','POST',{});await b.boot();}
    f.afterKdf(async()=>{
      f.afterKdf(null);
      await f.db.batch([f.db.prepare("UPDATE users SET status='blocked' WHERE id=?").bind(created.data.user.id),f.db.prepare('DELETE FROM sessions WHERE user_id=?').bind(created.data.user.id)]);
    });
    const result=await b.call(credentials?'/api/account/credentials':'/api/auth/username/login','POST',credentials?{username:'forbidden_name',password:PASSWORD,currentPassword:PASSWORD}:{username:'block_race',password:PASSWORD});
    assert.equal(result.status,credentials?401:403);
    assert.equal((await f.db.prepare('SELECT username FROM users WHERE id=?').bind(created.data.user.id).first()).username,'block_race');
    assert.equal((await f.db.prepare('SELECT COUNT(*) AS n FROM sessions').first()).n,0);assert.equal((await b.boot()).data.user,null);f.db.close();
  }
});
test('progress belongs to session owner, removes browser privilege fields, and CAS prevents lost updates',async()=>{
  const f=fixture(),a=await f.seed('owner-a'),other=await f.seed('owner-b'),one=await f.logged(a),two=await f.logged(other);
  assert.deepEqual((await one.call('/api/account/progress')).data,{userId:a.id,state:null,revision:0});
  const state={...freshState(),grade:9,role:'admin',userId:other.id,email:'private@example.test',progress:{unknown:{completedAt:f.now,dueAt:f.now}}};
  const saved=await one.call('/api/account/progress','PUT',{state,expectedRevision:0,userId:other.id});assert.equal(saved.status,200);assert.equal(saved.data.userId,a.id);assert.equal(saved.data.revision,1);assert.equal(saved.data.state.role,undefined);assert.equal(saved.data.state.email,undefined);assert.deepEqual(saved.data.state.progress,{});
  assert.equal((await two.call('/api/account/progress')).data.state,null);
  assert.equal((await one.call('/api/account/progress','PUT',{state:{...state,grade:11},expectedRevision:0})).status,409);
  assert.equal((await one.call('/api/account/progress','PUT',{state:{version:0},expectedRevision:0})).data.error,'revision_conflict','Stale writes must fail before any learning-state validation work');
  assert.equal((await one.call('/api/account/progress')).data.state.grade,9);
  assert.equal((await one.call('/api/account/progress/owner-b')).status,404);
  assert.equal((await one.call('/api/admin/users/owner-b')).status,403);
  const teacher=await f.seed('admin','admin'),admin=await f.logged(teacher);assert.equal((await admin.call('/api/admin/users/owner-b')).status,200);
  assert.equal((await admin.call('/api/admin/users/owner-a','PATCH',{status:'blocked'})).status,200);
  assert.equal((await one.call('/api/account/progress')).status,401);f.db.close();
});

test('progress identity header rejects a browser-tab account switch before reading or mutating another account',async()=>{
  const f=fixture(),a=await f.seed('tab-a'),other=await f.seed('tab-b'),one=await f.logged(a),two=await f.logged(other);
  const state={...freshState(),grade:11};
  const saved=await two.call('/api/account/progress','PUT',{state,expectedRevision:0},{'X-Account-Id':other.id});
  assert.equal(saved.data.userId,other.id);
  // Cookies switch globally after another tab signs in; this tab still expects A.
  for(const [name,value] of two.jar)one.jar.set(name,value);
  const rejected=await one.call('/api/account/progress','GET',undefined,{'X-Account-Id':a.id});
  assert.equal(rejected.status,409);assert.equal(rejected.data.error,'account_changed');assert.equal(rejected.data.state,undefined);
  // Even after a session refresh supplies the new CSRF token, the old account
  // identity guard must reject an attempted A-state write into B.
  await one.boot();
  const write=await one.call('/api/account/progress','PUT',{state:{...state,grade:7},expectedRevision:1},{'X-Account-Id':a.id});
  assert.equal(write.status,409);assert.equal(write.data.error,'account_changed');
  const current=await two.call('/api/account/progress','GET',undefined,{'X-Account-Id':other.id});
  assert.equal(current.data.userId,other.id);assert.equal(current.data.state.grade,11);assert.equal(current.data.revision,1);f.db.close();
});

test('progress transcript work is rate-limited per account without throttling another learner',async()=>{
  const f=fixture(),a=await f.seed('busy-a'),other=await f.seed('busy-b'),one=await f.logged(a),two=await f.logged(other);
  for(let i=0;i<120;i++)assert.equal((await one.call('/api/account/progress','PUT',{state:{version:0},expectedRevision:0})).status,400);
  const limited=await one.call('/api/account/progress','PUT',{state:freshState(),expectedRevision:0});assert.equal(limited.status,429);
  assert.equal((await two.call('/api/account/progress','PUT',{state:freshState(),expectedRevision:0})).status,200);
  assert.equal((await f.db.prepare('SELECT COUNT(*) AS n FROM progress WHERE user_id=?').bind(a.id).first()).n,0);
  f.advance(60001);assert.equal((await one.call('/api/account/progress','PUT',{state:freshState(),expectedRevision:0})).status,200);f.db.close();
});

test('progress prunes invalid draft aliases, preserves legacy migration, and projects answer records',()=>{
  const lesson=lessons[0];
  const draft={lessonId:lesson.id,mode:'learn',bank:'base',step:1,answers:[{correct:false,helped:true,password:'never-store',role:'admin'}],updatedAt:1};
  const aliased=Object.fromEntries(Array.from({length:200},(_,i)=>[`alias-${i}`,draft]));
  const canonical=cleanLearningState({...freshState(),drafts:{...aliased,[lesson.id]:draft},draft});
  assert.deepEqual(Object.keys(canonical.drafts),[lesson.id]);
  assert.deepEqual(canonical.drafts[lesson.id].answers,[{correct:false,helped:true}]);
  assert.deepEqual(canonical.draft,canonical.drafts[lesson.id]);
  const legacy=cleanLearningState({...freshState(),drafts:aliased,draft});
  assert.deepEqual(legacy,canonical,'Removing duplicate replay must not remove legacy-only saved work');
});

test('sessions expire and logout revokes the server token rather than only hiding client state',async()=>{
  const f=fixture(),u=await f.seed(),b=await f.logged(u),saved=b.jar.get('__Host-ahabito_session');
  assert.equal((await f.db.prepare('SELECT token_hash FROM sessions').first()).token_hash,await sha256(saved));
  await b.call('/api/auth/logout','POST',{});b.jar.set('__Host-ahabito_session',saved);assert.equal((await b.boot()).data.user,null);
  const newer=await f.logged(u);f.advance(31*86400000);assert.equal((await newer.boot()).data.user,null);f.db.close();
});

test('Cyrillic nickname registration preserves readable casing and uses one normalized identity for login and collisions', async () => {
  const f=fixture(), first=f.browser();
  const created=await register(f,first,'  Анна   Иванова ');
  assert.equal(created.status,201);assert.equal(created.data.user.username,'анна иванова');assert.equal(created.data.user.displayName,'Анна Иванова');
  const collision=await register(f,f.browser(),'АННА ИВАНОВА');assert.equal(collision.status,409);assert.equal(collision.data.error,'username_taken');
  await first.call('/api/auth/logout','POST',{});await first.boot();
  const logged=await first.call('/api/auth/username/login','POST',{username:'  аНнА  иВаНоВа ',password:PASSWORD});
  assert.equal(logged.status,200);assert.equal(logged.data.user.id,created.data.user.id);
  assert.equal((await f.db.prepare('SELECT COUNT(*) AS n FROM users').first()).n,1);f.db.close();
});

test('Unicode compatibility equivalents cannot take over an existing ASCII nickname', async () => {
  const f=fixture(), first=f.browser(), original=await register(f,first,'Existing_Name');
  const second=f.browser(), collision=await register(f,second,'Ｅｘｉｓｔｉｎｇ＿Ｎａｍｅ');
  assert.equal(collision.status,409);assert.equal(collision.data.error,'username_taken');
  const wrong=await second.call('/api/auth/username/login','POST',{username:'Ｅｘｉｓｔｉｎｇ＿Ｎａｍｅ',password:'incorrect password'});assert.equal(wrong.status,401);
  const logged=await second.call('/api/auth/username/login','POST',{username:'Ｅｘｉｓｔｉｎｇ＿Ｎａｍｅ',password:PASSWORD});
  assert.equal(logged.status,200);assert.equal(logged.data.user.id,original.data.user.id);f.db.close();
});
