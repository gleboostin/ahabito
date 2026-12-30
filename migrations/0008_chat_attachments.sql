-- Attachments stay private in R2. D1 stores only the authorized message link
-- and minimal metadata needed to validate a download.
ALTER TABLE chat_messages ADD COLUMN attachment_id TEXT;

CREATE TABLE chat_attachments (
  id TEXT PRIMARY KEY,
  message_id INTEGER NOT NULL UNIQUE REFERENCES chat_messages(id) ON DELETE CASCADE,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  recipient_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  object_key TEXT NOT NULL UNIQUE,
  file_name TEXT NOT NULL,
  media_type TEXT NOT NULL CHECK (media_type IN ('image/jpeg','image/png','image/gif','image/webp','application/pdf')),
  size_bytes INTEGER NOT NULL CHECK (size_bytes BETWEEN 1 AND 8388608),
  created_at INTEGER NOT NULL,
  CHECK (owner_id <> recipient_id)
);
CREATE INDEX chat_attachments_owner ON chat_attachments(owner_id, created_at DESC);
CREATE INDEX chat_attachments_recipient ON chat_attachments(recipient_id, created_at DESC);

-- Keep a retryable list if R2 is temporarily unavailable during message or
-- account deletion. Object keys are never exposed by the API.
CREATE TABLE chat_attachment_cleanup (
  object_key TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL
);
CREATE INDEX chat_attachment_cleanup_created ON chat_attachment_cleanup(created_at);
