# Account-service operations

## Publish

Use the existing preview project and its separate D1/KDF resources first. Run
the complete test/build commands before deployment. Apply additive migrations
before publishing consumers of new tables. Verify login, progress, CSRF failures,
student/admin separation and response headers with disposable test accounts.
Never reset a real student's password or delete a real account as a smoke test.

After migration 0005, rebuild existing reporting summaries from the admin panel.
The update is bounded to ten rows per click; repeat while the pending count is
nonzero. It changes only the derived cache. If a record exceeds the validation
budget, investigate it separately instead of dropping its history or increasing
limits blindly.

Publish the same tested source to production. Check its HTML fingerprint and API
responses, then remove or block disposable fixtures and revoke their sessions.
Git push alone does not publish this Direct Upload Pages project.

## Investigate an error

Ask for the time, screen and `X-Request-Id`, not a password, cookie or token. Match
the ID in Cloudflare logs. API diagnostics contain a route category, not the
student's payload. For account changes, inspect the administrative audit record
and current session/status separately. Do not paste raw database exports into
issue trackers.

## Access incident

Block the affected student and revoke sessions through the admin panel. A reset
of their password revokes earlier sessions. Administrator accounts are protected
from student-management actions; use authenticated operator access for an admin
incident. Rotate only implicated secrets through provider secret stores, deploy
the matching configuration, and verify old sessions/keys are rejected.

## Recovery

Retain the previous successful Pages deployment ID before releasing. If code
regresses, redeploy that source while investigating. Additive database tables can
remain when old code is restored; do not run destructive down migrations against
live accounts. Verify registration, sign-in and a disposable progress write after
rollback. Database recovery is separate from code rollback: use Cloudflare D1's
provider recovery controls and check foreign keys and account counts before
reopening writes. No automated disaster-recovery exercise is claimed here.

Review dependency updates and hosting limits periodically. The application does
not claim unlimited traffic, automatic DDoS immunity or a formal compliance
certification.
