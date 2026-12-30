-- Existing identities keep their IDs, sessions and progress. An authenticated
-- owner must explicitly choose a nickname; provider handles are never copied.
ALTER TABLE users ADD COLUMN username TEXT CHECK (
  username IS NULL OR (
    length(username) BETWEEN 3 AND 24
    AND username = lower(username)
    AND username NOT GLOB '*[^a-z0-9_]*'
  )
);
CREATE UNIQUE INDEX users_username_unique ON users(username COLLATE NOCASE)
  WHERE username IS NOT NULL;
