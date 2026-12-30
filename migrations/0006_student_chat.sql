-- Student-to-student chat is opt-in. Existing accounts stay hidden until they
-- enable discoverability themselves.
ALTER TABLE users ADD COLUMN chat_discoverable INTEGER NOT NULL DEFAULT 0
  CHECK (chat_discoverable IN (0, 1));

CREATE TABLE chat_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sender_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  recipient_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 2000),
  created_at INTEGER NOT NULL,
  CHECK (sender_id <> recipient_id)
);
CREATE INDEX chat_messages_sender_thread ON chat_messages(sender_id, recipient_id, id DESC);
CREATE INDEX chat_messages_recipient_thread ON chat_messages(recipient_id, sender_id, id DESC);

CREATE TABLE chat_blocks (
  blocker_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (blocker_id, blocked_id),
  CHECK (blocker_id <> blocked_id)
);
CREATE INDEX chat_blocks_blocked ON chat_blocks(blocked_id, blocker_id);
