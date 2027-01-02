-- Who may start or continue a private conversation with a learner. New
-- accounts only hear from classmates and their teachers; `everyone` is the old
-- «discoverable» switch, `nobody` closes new messages entirely.
ALTER TABLE users ADD COLUMN chat_privacy TEXT NOT NULL DEFAULT 'classmates'
  CHECK (chat_privacy IN ('classmates', 'everyone', 'nobody'));
UPDATE users SET chat_privacy = 'everyone' WHERE chat_discoverable = 1;
-- chat_discoverable stays the «listed for everyone» flag older code reads.
CREATE TRIGGER users_chat_discoverable_insert AFTER INSERT ON users WHEN NEW.chat_discoverable = 1
BEGIN UPDATE users SET chat_privacy = 'everyone' WHERE id = NEW.id; END;
CREATE TRIGGER users_chat_discoverable_update AFTER UPDATE OF chat_discoverable ON users
  WHEN NEW.chat_discoverable <> OLD.chat_discoverable
BEGIN
  UPDATE users SET chat_privacy = CASE WHEN NEW.chat_discoverable = 1 THEN 'everyone'
    WHEN NEW.chat_privacy = 'everyone' THEN 'classmates' ELSE NEW.chat_privacy END WHERE id = NEW.id;
END;

-- A learner's report about another account, with the conversation as it was
-- when reported, so a moderator sees the context even if messages are deleted.
CREATE TABLE user_reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  reporter_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  target_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  message_id INTEGER,
  source TEXT NOT NULL CHECK (source IN ('chat', 'profile')),
  reason TEXT NOT NULL CHECK (reason IN ('spam', 'scam', 'harassment', 'inappropriate', 'personal_data', 'other')),
  details TEXT NOT NULL DEFAULT '',
  context_json TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved', 'dismissed')),
  created_at INTEGER NOT NULL,
  reviewed_at INTEGER,
  reviewed_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  resolution TEXT
);
CREATE INDEX user_reports_queue ON user_reports(status, created_at);
CREATE INDEX user_reports_target ON user_reports(target_id, status);
CREATE UNIQUE INDEX user_reports_open_pair ON user_reports(reporter_id, target_id) WHERE status = 'open';
CREATE INDEX chat_messages_sender_time ON chat_messages(sender_id, created_at);
