-- Teacher sign-up keeps an optional school name next to the access request.
ALTER TABLE teacher_access_requests ADD COLUMN school TEXT;
-- Failed sign-ins are counted per (account, client address) pair, so another
-- address cannot lock the owner out. Keys are hashes; no identifiers are stored.
CREATE TABLE login_failures (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  last_failed_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX login_failures_expiry ON login_failures(expires_at);
