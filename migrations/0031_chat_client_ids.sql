-- A message carries the sender's own id for it, so a retried or repeated send
-- returns the message already stored instead of adding a second copy.
ALTER TABLE chat_messages ADD COLUMN client_id TEXT;
CREATE UNIQUE INDEX chat_messages_client_id ON chat_messages(sender_id, client_id) WHERE client_id IS NOT NULL;
