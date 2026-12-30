-- Registration intent does not itself grant classroom permissions.
ALTER TABLE users ADD COLUMN registration_type TEXT NOT NULL DEFAULT 'student' CHECK (registration_type IN ('student','teacher'));
CREATE TABLE teacher_access_requests (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('pending','approved','revoked')),
  requested_at INTEGER NOT NULL,
  reviewed_at INTEGER,
  reviewed_by TEXT REFERENCES users(id) ON DELETE SET NULL
);
CREATE INDEX teacher_requests_pending ON teacher_access_requests(status,requested_at);
