# Backend architecture

Ahabito uses a single Cloudflare Pages API with D1 storage. Password derivation
is the only separate service, on Supabase. Both remain on their existing free
plans. This separation avoids adding network calls to ordinary learning writes.

## Request path

`Functions → request-policy → session/CSRF → bounded JSON → domain handler → D1`

- `server/request-policy.js` owns the allowlist of API paths, methods, access
  levels and input byte limits. Unknown routes and unsupported methods fail
  before body parsing. Private routes reject anonymous callers before parsing.
- `server/http.js` limits both bytes and total body-read time (15 seconds).
  A stalled cancellation hook cannot keep the handler waiting indefinitely.
- `server/api.js` dispatches to account, learning and administration domains.
  An initial authentication check is admission, not a guarantee that a session
  will still be valid after an asynchronous operation.
- Durable sensitive writes must check the original session, active account,
  resource owner and expected revision in their SQL mutation. Credentials and
  admin actions also bind their target/version. No client role or user ID grants
  authority.

## Learning state

Learning remains compatible with both course transcript versions. The replay
engine reconstructs answers from legal events; stored scores and private replay
indexes are never accepted as proof. Private in-memory indexes avoid repeatedly
scanning and copying the growing answer history. The public immutable API and
20,000-event per-course limit remain unchanged.

`server/progress-budget.js` checks the cumulative transcript work before replay
(40,000 work units, accounting for two validation passes). An over-budget input
returns `413 progress_too_complex` without changing the saved state. This is a
bounded admission rule, not a claim that every accepted history fits the free
provider's CPU allowance. Unchanged-transcript reuse is not implemented yet.

`server/progress-summary.js` derives reporting data from validated state.
Migration `0005_progress_summaries.sql` adds a separate cache keyed by owner,
progress revision and validator version. Normal writes save state and summary in
one guarded transaction. A database trigger invalidates stale summaries after
other progress updates. Admin profile edits may carry a revision-matched summary
because they do not change answers. Overview queries aggregate cached counts
without loading all histories.

Old records are rebuilt one at a time through the admin-only, rate-limited
`POST /api/admin/progress-summaries/rebuild`. The admin button processes at most
10 rows per click and supports cancellation. Until rebuilding finishes, the UI
labels counts as incomplete instead of presenting unknown completion as zero.
Backfill checks both current admin authority and the source state/revision at
commit; it never rewrites learner progress.

Progress writes use optimistic revisions. A conflict does not overwrite the
other device's data. The browser keeps separate account caches and conflict
backups; these are application namespaces, not security isolation between people
sharing the same browser profile. After a remote state replacement, an open
lesson is recreated from the saved draft; if the draft has been removed, the
application returns home rather than silently starting a new attempt.

## Password boundary

Cloudflare receives the password over HTTPS, derives a salted peppered prehash,
and sends an authenticated encrypted envelope to the configured Supabase KDF.
The pepper stays in Cloudflare. Supabase receives no original password or learner
profile. Fixed scrypt parameters, response binding, URL validation and timeouts
remain in place; an outage must never activate a weaker hash fallback.

## Responses and diagnostics

Private API responses are `no-store`. Fingerprinted public assets remain
immutable-cacheable; HTML revalidates so new code is discovered.

Every API response carries a server-generated `X-Request-Id`. Unexpected failures
log only that ID, a fixed route category and a fixed error code. Exception text,
SQL, URL query parameters, user identifiers, request bodies and secrets are not
included. Administrators retain the existing separate action audit trail.

The document CSP allows the local bundles and the Telegram SDK, blocks inline
executable scripts and `eval`, and permits Telegram Web framing. Inline styles
remain allowed because the current visual components use them. The policy does
not isolate Telegram's SDK from the application's JavaScript; it is still a
trusted third-party script.

Cloudflare applies `_headers` only to static responses, so API headers are set
in code as well: https://developers.cloudflare.com/pages/configuration/headers/ .
Telegram integration follows its SDK interface:
https://core.telegram.org/bots/webapps .

## Verification and limits

Run `npm ci`, `npm test` and `npm run build` with Node 24. GitHub checks run these
without deployment credentials, with read-only repository permission and pinned
action revisions. Preview and production databases/KDF endpoints are separate.

Local adversarial tests cover delayed requests crossing session revocation,
history replay work, conflict handling and browser reconnect behavior. Local
timings are not Cloudflare CPU guarantees. A source review and passing tests do
not prove absence of all bugs, protect compromised operator accounts, or replace
production monitoring and recovery drills.
