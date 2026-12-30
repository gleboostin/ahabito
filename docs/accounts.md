# Accounts and administration

Ahabito now uses nickname and password registration and sign-in only. Google, email-code and Telegram sign-in routes are disabled. Telegram still opens the Mini App. Cloudflare Pages Functions stores accounts, sessions, progress, and published lesson explanations in D1. Local browser progress is not an account.

## Required configuration

Apply all migrations in `migrations/` in numeric order to the intended D1 database and bind that database to Pages Functions as `ACCOUNTS_DB`. Use `npm run db:migrate:local`, `db:migrate:preview` or `db:migrate:production` for the intended environment; do not stop after the original account/username migrations. Use separate databases and provider credentials for production and previews. Set `APP_ORIGIN` to the fixed HTTPS origin of that environment, without a path or trailing slash; preview origins must match their own configuration.

Enable Cloudflare's `nodejs_compat` support for native `node:crypto`. Cloudflare enables Node compatibility by default for compatibility dates from `2026-08-04`; earlier dates require the flag explicitly. Keep the deployment's compatibility date and flags intentional. [Cloudflare Node crypto documentation](https://developers.cloudflare.com/workers/runtime-apis/nodejs/crypto/)

| Setting | Purpose |
| --- | --- |
| `ACCOUNTS_DB` | D1 binding with the accounts migration applied. |
| `APP_ORIGIN` | Fixed HTTPS application origin used for mutation checks. |
| `PASSWORD_AUTH_ENABLED` | Nickname/password authentication is enabled only by the exact string `true`; missing or other values keep them disabled. Enable only after the runtime checks below. |
| `PASSWORD_KDF_URL` | Exact HTTPS Supabase endpoint: `https://<project-ref>.supabase.co/functions/v1/ahabito-kdf`. The project reference must contain 20 lowercase letters/digits. |
| `PASSWORD_PEPPER` | Cloudflare-only secret: 32 random bytes encoded as canonical unpadded base64url (43 characters). Never give it to Supabase. |
| `KDF_SERVICE_KEY` | A different random 32-byte base64url secret, shared only between Cloudflare and the Supabase KDF function. |
| `TELEGRAM_BOT_TOKEN` | Telegram bot secret. |
| `TELEGRAM_BOT_USERNAME` | Bot username for the Mini App; not an account identity. |
| `TELEGRAM_WEBHOOK_SECRET` | Secret expected in Telegram's webhook header; configure the same secret when registering the webhook. |

Store tokens and API secrets through Cloudflare's secret management. Do not put them in source, committed configuration, screenshots, or logs. Set the nonsecret origin, username, and feature flag separately in each deployment environment.

## Password runtime check

The implemented password path delegates derivation to the dedicated Supabase function, using native scrypt with `N=32768`, `r=8`, `p=3`, a random 18-byte salt, and a 32-byte derived key. Hosted setup is required before enabling this path. The native call sets `maxmem=64*1024*1024`; that is an allocation ceiling, while the profile's principal memory requirement is approximately 32 MiB. Cloudflare first computes HMAC-SHA256 with `PASSWORD_PEPPER` over `JSON.stringify(['ahabito-password', 1, salt, password])`. Supabase receives only this salt-bound prehash and the salt inside an encrypted envelope. Raw passwords and the pepper stay in Cloudflare. The verifier does not accept reduced-cost parameters. [OWASP password storage guidance](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html), [Node scrypt options](https://nodejs.org/api/crypto.html#cryptoscryptpassword-salt-keylen-options-callback)

Stored credentials use `scrypt-hmac-sha256-v1$32768$8$3$<24-character salt>$<64-character hex key>`. Old direct-input `scrypt$…` hashes are not silently reinterpreted or upgraded. Invalid/unknown credentials perform a dummy remote derivation before authentication fails. There is no local KDF fallback when Supabase is unavailable. Protect and back up the pepper: changing or losing it requires an explicit credential migration or password resets; rotating the transport key alone does not change stored password hashes.

`server/password-runtime.js` retains the original native runtime diagnostic probes, independent of the live remote authentication wrapper:

```js
import { probePasswordRuntime } from './server/password-runtime.js';

await probePasswordRuntime({ algorithm: 'scrypt' });
await probePasswordRuntime({ algorithm: 'pbkdf2-sha256' }); // Exactly 600,000 iterations.
```

Run one probe per invocation in a protected temporary deployment with the same account plan, compatibility settings, and runtime as the application. There is no public probe route in the application. Inspect `supported` and `correct`, then inspect invocation **CPU time** in Cloudflare logs. Remove the temporary probe when finished.

A Cloudflare preview probe on **2026-11-04** returned `iteration_limit` for PBKDF2-SHA256 at 600,000 iterations and a correct scrypt result with HTTP 200. Its `wallMs` was zero because the runtime clock did not advance during that work. That result establishes algorithm correctness in that preview; CPU suitability and production enablement still require separate verification.

Workers Free documents a 10 ms CPU budget per HTTP request. A successful isolated invocation, a zero wall-time reading, or a local Node benchmark does not establish that sustained password operations fit that budget. Check CPU usage for registration, login, and authenticated credential updates before setting `PASSWORD_AUTH_ENABLED=true`. Keep the feature disabled if the deployed plan cannot support the approved workload. [Cloudflare CPU and memory limits](https://developers.cloudflare.com/workers/platform/limits/)

Subsequent remote tail measurements reported 223–247 ms CPU with `outcome: ok` for the scrypt probe and an actual application login. Pages Functions have the same published pricing and inclusions as Workers, so there is no separate documented Pages Free CPU allowance. The account dashboard was subsequently checked and confirms Workers Free with a 10 ms CPU limit. Cloudflare permits occasional CPU overruns through per-isolate flexibility but terminates consistently excessive requests; it publishes no numeric safe grace budget. These results establish runtime compatibility, not sustained Free-plan capacity. No native-crypto accounting exemption was found in the official documentation; the workerd implementation executes scrypt synchronously. The owner chose free Supabase offload without weakening password parameters or changing subscriptions. [Workers pricing, including Pages Functions](https://developers.cloudflare.com/workers/platform/pricing/), [CPU flexibility](https://developers.cloudflare.com/workers/platform/limits/#cpu-time), [workerd scrypt](https://github.com/cloudflare/workerd/blob/main/src/node/internal/crypto_scrypt.ts)

The current workerd source caps PBKDF2 at 100,000 iterations and scrypt cost `N*r*p` at `2^20`; the scrypt profile above has cost `786432`. There is **no fallback to 100,000-iteration PBKDF2**. Native Argon2 is not supported by the documented Workers crypto API. Existing production password hashes are not automatically migrated; plan and test any future migration explicitly. [Workerd limits](https://github.com/cloudflare/workerd/blob/main/src/workerd/io/limit-enforcer.h), [Cloudflare crypto support](https://developers.cloudflare.com/workers/runtime-apis/nodejs/crypto/)

## Supabase password service setup

The implementation is in `supabase/functions/ahabito-kdf/index.ts`, with the handler and protocol in `supabase/functions/_shared/`. `server/password-service.js` is the Cloudflare caller. Accounts, legacy identities, sessions, roles, progress and lesson edits remain in D1; no Supabase Auth or database migration is required for this service.

1. Create or select an owner-controlled **Free** Supabase project and record its project reference and region. Do not add paid resources as part of this setup.
2. Generate two independent cryptographically random 32-byte secrets and encode them as unpadded base64url. Store `PASSWORD_PEPPER` only in Cloudflare, and `KDF_SERVICE_KEY` in both platforms' secret stores. Do not paste either into source, command arguments or logs.
3. In Supabase's Edge Function secrets, add only `KDF_SERVICE_KEY`. Deploy from this repository with an authenticated Supabase CLI:

   ```sh
   npx --yes supabase@3.0.0 functions deploy ahabito-kdf --remote=YOUR_PROJECT_REF --use-api
   ```

   `supabase/config.toml` sets this function's `verify_jwt=false` because its dedicated encrypted protocol authenticates each request. Do not remove that authentication or replace it with a public anonymous key. If using CLI secret upload, use a private, mode-0600 environment file outside the repository containing only the service key, and `npx --yes supabase@3.0.0 secrets set --env-file /private/path/kdf-service.env --remote=YOUR_PROJECT_REF`. CLI v3 uses `--remote`, replacing the earlier `--project-ref` flag.
4. Configure Cloudflare's `PASSWORD_KDF_URL`, `PASSWORD_PEPPER` and `KDF_SERVICE_KEY`. Keep `PASSWORD_AUTH_ENABLED="false"` until the hosted checks below pass. Preview and production should have distinct credentials and preferably distinct function/project endpoints.
5. Test the encrypted service using a non-user test password, then exercise real preview nickname registration, password sign-in and authenticated credential updates. Inspect both Supabase CPU/memory and remaining Cloudflare CPU; moving scrypt does not automatically prove the rest of the handler fits its plan.

The protocol derives independent request/response AES-256-GCM keys from the service key using HKDF-SHA256. Authenticated context includes version, method, canonical endpoint path, a random 128-bit request ID and timestamp; responses additionally bind the exact encrypted request. Envelopes expire after 30 seconds and allow at most 5 seconds of future clock skew. Bodies are capped at 4096 bytes. A valid pure-derivation request can be repeated within its lifetime; this is bounded replay, not a claim of persistent nonce deduplication, and does not issue an account session. The function permits one in-flight derivation per isolate to bound memory.

Both inputs and derived keys are encrypted because Supabase documents invocation logs containing request and response bodies. Neither endpoint logs decrypted values, and the service key is never sent as a bearer header. HTTP errors, malformed replies, wrong response bindings, quota failures and the caller's eight-second deadline produce `503 passwords_unavailable`; there are no automatic retries or weaker fallbacks. Existing D1 account/IP limits run before derivation. Authenticated credential updates preserve the old credential when derivation fails. A successful atomic update revokes older sessions. Session insertion rechecks the exact authenticated password hash, preventing a slow old-password login from creating a new session after a concurrent credential update. [Supabase logging](https://supabase.com/docs/guides/functions/logging)

Supabase Free currently allows 2 seconds CPU per request, 256 MB memory, a 150-second worker lifetime and 500,000 Edge Function invocations per month. Failed calls also count toward the invocation allowance. Low-activity projects may pause after about a week and require owner resumption in the dashboard; Edge-only requests are not documented as a guarantee against pausing. No synthetic keepalive is configured. During an outage or pause, password entry fails visibly while existing D1 sessions can continue. [Runtime limits](https://supabase.com/docs/guides/functions/limits), [invocation accounting](https://supabase.com/docs/guides/platform/manage-your-usage/edge-function-invocations), [project pausing](https://supabase.com/docs/guides/platform/free-project-pausing)

Local tests cover native known vectors, encrypted request/response binding, tampering, expiry, size limits, transport deadlines and credential/session race behavior. On 2026-11-05 both hosted functions passed five native known-answer vectors, rejected wrong-key, tampered, expired and unauthenticated envelopes, and passed the application password hash/verification path using a disposable test password. These checks used the deployed service directly, without adding a diagnostic route. Supabase runtime CPU/memory evidence, remaining Cloudflare CPU and actual preview authentication are separate activation checks; successful responses alone do not complete them.

| Environment | Free Supabase project | Project reference |
| --- | --- | --- |
| Production | `ahabito-passwords` | `<production-project-ref>` |
| Preview | `ahabito-passwords-preview` | `<preview-project-ref>` |

Both projects belong to the owner's Ahabito organization and use Mumbai (`ap-south-1`) for the project database, with independent credentials. The service endpoint is `https://<project-ref>.supabase.co/functions/v1/ahabito-kdf`. Edge Functions route independently of the database region; the initial direct probes reported execution in `eu-central-1`. The service does not use the Supabase database. Data API exposure is disabled in both projects and was verified through CLI configuration readback. Production's service key was also tested against preview and rejected.

To disable the Data API on a new KDF-only project, use a separate minimal configuration with `[api]` and `enabled = false`, inspect `npx --yes supabase@3.0.0 config diff --remote=YOUR_PROJECT_REF --workdir /private/path/kdf-config`, then run the corresponding `config push`. Only the declared `api.enabled` setting should change. Check readback afterward: a provider timeout may still be followed by successful application, so do not assume the setting's final state from the error alone.

## Authentication behavior

- `POST /api/auth/username/register` accepts `{username,password}` and creates an active student account and session directly. No email, confirmation code, Google or Telegram identity is needed.
- `POST /api/auth/username/login` accepts the same fields. Nicknames accept 2–32 characters: Latin or Cyrillic letters, digits, spaces, underscores, hyphens and periods. The shared browser/server helper applies Unicode NFKC, trims and collapses whitespace, and lowercases the canonical lookup value; readable display casing is preserved on registration. A unique database index arbitrates concurrent registrations. New passwords set through public registration or credential changes require 12–128 characters. Login/current-password verification accepts existing nonempty credentials up to 128 characters, including explicitly operator-provisioned credentials. The remote KDF strength is unchanged; there are no nickname-specific exceptions.
- `POST /api/account/credentials` lets an authenticated legacy user choose a nickname and password while keeping the same user ID, role and progress. If a password already exists, its current value must be verified. Updating credentials revokes previous sessions and issues a replacement. Nicknames are never linked to existing Telegram handles or emails automatically.
- Existing authenticated sessions continue to work. Legacy users have a nullable nickname until they configure it from their account. Newly registering an equal-looking nickname does not grant another person's progress or administrator role.
- Old email, Google and Telegram sign-in routes return `410 provider_unavailable`. The Telegram webhook has no account-authentication hook, so old confirmation buttons cannot create identities or sessions.
- Automatic password recovery is not part of this version. An authenticated administrator can explicitly reset a student password using the protected action documented below; there is no public email/code recovery endpoint. A nickname alone is not proof of account ownership.

Sessions are opaque, server-revocable tokens stored in Secure, HttpOnly cookies; the database stores their hashes. JSON mutations require the configured origin and `X-CSRF-Token` obtained from `/api/auth/session`. Private account and administration responses use `Cache-Control: no-store`. Registration and sign-in retain persistent request/account rate limits. KDF failures produce an explicit error instead of a weaker password fallback.

Apply `0002_usernames.sql` after the original accounts migration in both environments. It adds nullable unique nicknames without deleting legacy account data. All new accounts are students; no client-controlled administrator promotion exists.

## Progress and lesson editing

`GET /api/account/progress` returns `{userId,state,revision}` for the authenticated account. Send `X-Account-Id` with the identity for which the client loaded its local state; an account mismatch returns `409 account_changed`. Saves send `{state,expectedRevision}`. A stale revision returns `409 revision_conflict`; reload or explicitly reconcile the current account's state instead of blindly retrying an overwrite.

The server reconstructs the supported learning-state fields and validates course evidence. Account ownership, email, role, and account status come from the authenticated database record, never from progress JSON or browser profile fields. GET returns already-canonical stored state without replaying every transcript. Invalid draft aliases and duplicate legacy drafts are filtered before save validation. Reads and writes have persistent per-account rate limits; stale writes are rejected before expensive replay.

Long valid histories still require CPU planning. A local Node 24 benchmark measured roughly 1.5–1.9 ms for an ordinary draft/completed lesson, versus 224 ms for one valid 10,001-event retry history under the request-size limit. These are local measurements, not Cloudflare CPU results. Request byte limits and rate limits alone do not bound the cost of one valid transcript; measure representative and long histories on the deployed plan before promising free-plan capacity.

Every admin API checks the current role and active status. Blocking a student revokes their sessions; administrators cannot block administrator accounts through that endpoint. Lesson publication validates section count and text limits, preserves curriculum metadata, uses version comparison to prevent lost edits, and records immutable revisions and an audit entry. `/api/content/guides` exposes the published explanations and content revision publicly.

## User administration

Apply `0003_admin_management.sql` to each environment before deploying the expanded admin API. It adds `users.profile_version`, a trigger that also tracks nickname/name/role/status changes made by existing writers, audit metadata and pagination indexes. It preserves existing users, passwords, sessions, progress and earlier audit rows. The local SQLite test adapter applies migrations in order automatically.

The user directory supports `q`, `status` (`active`, `blocked`, `pending`), `role` (`student`, `admin`), `grade` (`7`–`11` or `none`) and cursor pagination, with 50 rows per page. A missing saved grade stays `null`; no assumed grade is shown. Dates are Unix milliseconds. `lastSeenAt` means recent activity, not the last password login: session reads update it periodically.

`GET /api/admin/users/:id` returns account details, `sessions.activeCount`, safe per-lesson progress summaries and `capabilities`. Only unexpired sessions count as active. Lesson status is `completed`, `in_progress` or `not_started`; completion requires verified full-course evidence. Old short-lesson results do not imply completion of the expanded course. No password/hash, session token, raw answer, note, draft or transcript appears in the response.

`PATCH /api/admin/users/:id/profile` accepts `{username,displayName,grade,expectedProfileVersion,expectedProgressRevision}`. Nickname rules match registration; a legacy null nickname can remain null but an existing nickname cannot be cleared. Display names are trimmed and limited to 40 characters. Grades are 7–11; null only preserves an already absent grade. Both version tokens come from the detail response. The conditional account update, progress write and audit event run in one D1 transaction. A concurrent profile or learner save returns `409 user_changed` or `409 revision_conflict`; reload before applying a deliberate edit.

Profile edits preserve the original stored learning state, including drafts, notes, course evidence and historical assessment grades. Only the chosen grade and the learner profile/setup name and grade are updated. Existing progress revisions advance even for a name-only edit, preventing an older learner save from undoing it. After a grade change, the learner model may stop treating an older-grade diagnostic as the current assessment; its original stored answers are not rewritten as though they were taken at the new grade.

The existing status endpoint remains `PATCH /api/admin/users/:id` with `{status}`. `POST /api/admin/users/:id/revoke-sessions` with `{}` removes all of the student's sessions without blocking the account; `revokedSessions` reports how many were still active. Administrators and the acting account are protected from profile edits, blocking and session revocation through these endpoints. Own credentials remain in the separate password-confirmed account flow. No role promotion, password inspection or standalone progress reset endpoint is provided. Password replacement and explicit account deletion use the additional protected actions below.

`GET /api/admin/audit?cursor=&targetId=&action=` returns `{entries,nextCursor,total}`. Entries include the actor, target, action, timestamp, allowed field changes and bounded event metadata (revoked session count or guide versions). Metadata is projected through an explicit allowlist; arbitrary legacy metadata is never returned. Names resolve to the current account record, while before/after edited names remain in the event changes. Guide targets use lesson titles. Status/profile/session/guide mutations and their audit records are atomic, and write predicates recheck the active administrator and session so an in-flight revocation or demotion wins.

Apply `0004_account_management.sql` before deploying flexible nicknames and the additional account actions. It replaces the nickname column in place after copying existing values, without rebuilding the `users` parent table or invoking its child cascades. Every existing canonical ASCII nickname remains unchanged. Historical actor foreign keys become nullable with `ON DELETE SET NULL`; content and audit rows survive removal of a former actor. The migration was tested in a transaction against populated users and all related tables, including unchanged hashes, sessions, identities, saved progress, guides and audit records, followed by `PRAGMA foreign_key_check`.

`POST /api/admin/users/:id/reset-password` accepts `{password,expectedProfileVersion}`. New passwords must contain 12–128 characters. This uses the same encrypted remote scrypt derivation and requires password authentication to be enabled; no weaker fallback exists. Persistent IP/administrator rate limits run before derivation. After derivation, the transaction rechecks the administrator's current role/session and the target's original version, status and password hash. A successful reset advances the profile version and revokes all target sessions, email registrations/codes, Google pending logins, and linked Telegram challenges. It returns refreshed detail plus the number of previously active `revokedSessions`; neither password nor hash is returned, logged or audited. Saved progress, identity and account status remain unchanged. An account without a nickname must receive one first (`username_required`); blocked accounts remain blocked.

`POST /api/admin/users/:id/delete` accepts `{confirmation,expectedProfileVersion}`. Confirmation must exactly equal the target's canonical nickname or stable user ID. This permanently removes the student account, credentials, provider identities, sessions, pending login records and saved learning state. The audit insert, guarded delete, foreign-key actions and cleanup trigger share one transaction. A stale version, changed target, administrator demotion, expired/revoked session or failed cleanup prevents deletion. Administrator and acting accounts remain protected.

Deletion deliberately preserves administrative audit history with a minimal snapshot containing only the deleted actor/target ID, nickname and display name. It does not copy email, birth date, provider IDs, passwords, tokens, answers, notes or progress. Published lesson explanations and their revisions remain available; their deleted actor foreign keys become null. Audit DTOs identify these retained snapshots with `deleted:true`, and new action keys are `user.password_reset` and `user.deleted`. Unlinked expiry-only protocol/rate-limit hashes have no recoverable user profile and retain their existing expiry cleanup; no unrelated account's pending login state is removed.

The unique nickname index arbitrates races on the canonical stored value. Existing ASCII names and compatibility equivalents (such as full-width letters) resolve to the same identity; a second registration cannot claim that account. Latin/Cyrillic lookalikes are not silently merged. Every application nickname writer and login uses `dist/username.js`; SQLite's limited built-in Unicode case handling is not relied on for canonicalization.

Admin reporting still verifies saved completion evidence and the overview scans saved progress. These reports have not been demonstrated to fit the Free CPU budget for large account counts or unusually long histories; the existing capacity limitation applies to administration as well.

## Granting administrator access

All newly created accounts are students. There is no automatic first-user administrator, client role switch, or public promotion endpoint.

Launch status, 2026-11-05: the owner's administrator role was granted only after explicit confirmation of the Telegram identity and verification of its active production database record. This does not enable password providers or grant privileges to any future registration.

For future grants, independently confirm the intended operator and their exact database user ID; a nickname alone is not proof of ownership. The following constrained query applies to an already-verified legacy identity, such as the existing owner account. Replace the placeholder only after confirming the target:

```sql
UPDATE users
SET role = 'admin'
WHERE id = 'REPLACE_WITH_VERIFIED_USER_ID'
  AND status = 'active'
  AND (
    email_verified_at IS NOT NULL
    OR EXISTS (
      SELECT 1 FROM identities
      WHERE identities.user_id = users.id
        AND identities.provider = 'telegram'
    )
  );
```

Check that exactly the intended row changed and record the administrative grant in the operational audit. Never promote an account based only on a browser-supplied name, role, or unverified email address.

## Deployment and verification

1. Create/select the environment's D1 database, apply the migration once, and attach `ACCOUNTS_DB`.
2. Configure the fixed origin, Node compatibility, encrypted KDF credentials and the optional Telegram bot webhook. Keep password authentication disabled until hosted verification passes.
3. Run `npm test` using Node 24, which provides the real `node:sqlite` test adapter. Run the production build and check provider availability in the intended preview.
4. Complete remote password correctness and CPU checks. Enable the password flag only when the intended runtime and plan pass them.
5. Exercise nickname registration, sign-in, wrong passwords, logout, legacy credential setup, account switching, cross-device revision conflicts, and the administrator access boundary. Promote only the verified operator.

Configuration instructions above apply to future deployments. The dated launch record below describes the verified production deployment.

For the exact local setup, environment names, migration commands, and deployment branches in this repository, see [deployment.md](deployment.md). `.env.example` is a safe local template to copy to ignored `.dev.vars`; `npm run dev:pages` runs the API and local D1, while `npm start` and `npm run preview` serve static files only.

## Launch status — 2026-11-05

The owner changed the requested account system to nickname/password only. Google and Gmail configuration is no longer part of the active registration flow; Telegram remains the Mini App entry point. Existing D1 users, roles and progress are retained. The confirmed owner Telegram account was granted administrator status before this change.

Two Free Supabase projects host the encrypted KDF and have passed hosted correctness and tampering checks. The Data API is disabled. The production dashboard export records shutdown CPU of 13–24 ms and approximately 10.6–10.9 MB retained memory for the tested isolates; these are platform shutdown counters, not peak native allocation measurements. The production nickname flow was then verified independently with a disposable student account.

Production deployment `6ec29d0f-d328-4590-a413-cdc02e392b9d` serves nickname/password registration and login with `PASSWORD_AUTH_ENABLED=true`. Migration `0002_usernames.sql` was applied to both databases. All four pre-existing production user IDs, roles and statuses were preserved. Google/Gmail configuration was removed, the unused Gmail sending grant revoked, and the Telegram webhook now only operates the bot interface.

Hosted preview and production checks passed registration, case-insensitive login, wrong-password rejection, duplicate nickname rejection, progress save/reload, credential changes, old-session revocation, logout, retired-provider 410 responses and student access denial for admin APIs. The API uses manual redirect handling because Workerd does not support `redirect: "error"`; 3xx KDF replies fail closed and are never followed. Disposable QA accounts are blocked and their sessions revoked after checking.

Cloudflare production tail samples reported 10 ms CPU for registration, 8–15 ms for successful logins, and 11 ms for a credential update; preview repeated logins ranged from 4–11 ms. All sampled outcomes were `ok`. Some samples exceed the published 10 ms Free limit, including ordinary session/progress requests; this is **not a sustained-load capacity guarantee**. The service relies on observed runtime flexibility for occasional overruns and needs further capacity work before a high-traffic launch. Password parameters were not weakened, and no paid subscription was enabled.
