import { HttpError, cookie, setCookie, appendCookies } from './http.js';
import { randomToken, sha256, equal, passwordHash, verifyPassword } from './crypto.js';
import { appOrigin, providers, identityUser, signIn, authLimit, normalizedEmail, googlePending, GOOGLE_PENDING_COOKIE, validatePassword, requirePasswordAuth } from './auth.js';

const OAUTH_COOKIE = '__Host-ahabito_oauth';
function redirect(origin, error = null) {
  const url = new URL('/', origin);
  if (error) url.searchParams.set('auth_error', error);
  url.hash = 'account';
  return new Response(null, {status:302,headers:{Location:url.href,'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
}
export async function googleAuth(request, env, {url, body, now, clock=()=>now, fetchImpl}) {
  requirePasswordAuth(env);
  if (!providers(env).google) throw new HttpError(503, 'google_unavailable');
  const origin = appOrigin(request, env), redirectUri = `${origin}/api/auth/google/callback`;
  if (url.pathname.endsWith('/complete')) {
    validatePassword(body.password);
    const pending = await googlePending(request,env,now);
    if (!pending) throw new HttpError(401,'google_challenge_expired');
    await authLimit(request,env,'google-password',pending.id,now,8);
    const attempt = await env.ACCOUNTS_DB.prepare('UPDATE google_logins SET attempts=attempts+1 WHERE token_hash=? AND expires_at>? AND attempts<5 RETURNING user_id').bind(pending.pending_hash,now).first();
    if (!attempt) throw new HttpError(401,'google_challenge_expired');
    if (pending.password_hash && !await verifyPassword(body.password,pending.password_hash,env,fetchImpl)) throw new HttpError(401,'invalid_credentials');
    const newHash = pending.password_hash || await passwordHash(body.password,env,fetchImpl);
    const finishedAt=clock();
    const consumed = await env.ACCOUNTS_DB.prepare('DELETE FROM google_logins WHERE token_hash=? AND expires_at>? RETURNING user_id').bind(pending.pending_hash,finishedAt).first();
    if (!consumed) throw new HttpError(401,'google_challenge_expired');
    if (!pending.password_hash) {
      const result = await env.ACCOUNTS_DB.prepare('UPDATE users SET password_hash=? WHERE id=? AND password_hash IS NULL RETURNING id').bind(newHash,pending.id).first();
      // Another browser may have completed the first-password flow meanwhile.
      if (!result) throw new HttpError(409,'password_already_set');
    }
    return appendCookies(await signIn(pending,env,finishedAt,null,{expectedPasswordHash:newHash}),[setCookie(GOOGLE_PENDING_COOKIE,'',0)]);
  }
  if (url.pathname.endsWith('/start')) {
    if (request.headers.get('sec-fetch-site') === 'cross-site') throw new HttpError(403, 'origin_rejected');
    await authLimit(request, env, 'google-start', null, now);
    const state = randomToken(), verifier = randomToken(48), binding = randomToken();
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
    const challenge = btoa(String.fromCharCode(...new Uint8Array(digest))).replaceAll('+','-').replaceAll('/','_').replaceAll('=','');
    await env.ACCOUNTS_DB.prepare('INSERT INTO oauth_states(state_hash,binding_hash,verifier,expires_at) VALUES(?,?,?,?)').bind(await sha256(state), await sha256(binding), verifier, now+600000).run();
    await env.ACCOUNTS_DB.prepare('DELETE FROM oauth_states WHERE expires_at<?').bind(now).run();
    const target = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    target.search = new URLSearchParams({client_id:env.GOOGLE_CLIENT_ID,redirect_uri:redirectUri,response_type:'code',scope:'openid email profile',state,code_challenge:challenge,code_challenge_method:'S256',prompt:'select_account'}).toString();
    return appendCookies(new Response(null,{status:302,headers:{Location:target.href,'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}}),[setCookie(OAUTH_COOKIE,binding,600)]);
  }
  const state = url.searchParams.get('state'), binding = cookie(request,OAUTH_COOKIE);
  if (!/^[A-Za-z0-9_-]{43}$/.test(state||'') || !/^[A-Za-z0-9_-]{43}$/.test(binding)) throw new HttpError(400,'invalid_oauth_state');
  const entry = await env.ACCOUNTS_DB.prepare('DELETE FROM oauth_states WHERE state_hash=? AND binding_hash=? AND expires_at>? RETURNING verifier').bind(await sha256(state),await sha256(binding),now).first();
  if (!entry) throw new HttpError(400,'invalid_oauth_state');
  const cleared = response => appendCookies(response,[setCookie(OAUTH_COOKIE,'',0)]);
  if (url.searchParams.has('error')) return cleared(redirect(origin,'google_cancelled'));
  const code = url.searchParams.get('code');
  if (!code || code.length > 4096) return cleared(redirect(origin,'google_failed'));
  try {
    const tokenResponse = await fetchImpl('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({code,client_id:env.GOOGLE_CLIENT_ID,client_secret:env.GOOGLE_CLIENT_SECRET,redirect_uri:redirectUri,grant_type:'authorization_code',code_verifier:entry.verifier}).toString(),signal:AbortSignal.timeout(10000)});
    if (!tokenResponse.ok) throw new Error('token_exchange_failed');
    const token = await tokenResponse.json();
    if (typeof token.access_token !== 'string' || !equal(String(token.token_type).toLowerCase(),'bearer')) throw new Error('invalid_token');
    // Trusted HTTPS userinfo, retrieved with the token issued by Google's server-side
    // authorization-code exchange. No browser-supplied claims or unsigned ID token is used.
    const profileResponse = await fetchImpl('https://openidconnect.googleapis.com/v1/userinfo',{headers:{Authorization:`Bearer ${token.access_token}`},signal:AbortSignal.timeout(10000)});
    if (!profileResponse.ok) throw new Error('userinfo_failed');
    const profile = await profileResponse.json();
    if (typeof profile.sub !== 'string' || !profile.sub || profile.sub.length>255 || profile.email_verified !== true) throw new Error('unverified_identity');
    const email = normalizedEmail(profile.email);
    const user = await identityUser(env,'google',profile.sub,{email,name:typeof profile.name==='string'&&profile.name.trim()?profile.name.trim():email.split('@')[0]},now);
    const pendingToken=randomToken();
    await env.ACCOUNTS_DB.prepare('INSERT INTO google_logins(token_hash,user_id,expires_at) VALUES(?,?,?)').bind(await sha256(pendingToken),user.id,now+600000).run();
    await env.ACCOUNTS_DB.prepare('DELETE FROM google_logins WHERE expires_at<?').bind(now).run();
    return cleared(appendCookies(redirect(origin),[setCookie(GOOGLE_PENDING_COOKIE,pendingToken,600)]));
  } catch (error) {
    return cleared(redirect(origin,error instanceof HttpError && ['account_exists','account_blocked'].includes(error.code)?error.code:'google_failed'));
  }
}
