-- Add a derived cache without rewriting or deleting any existing progress.
-- A revision/version match is required before consuming a cached summary.
CREATE TABLE progress_summaries (
  user_id TEXT PRIMARY KEY REFERENCES progress(user_id) ON DELETE CASCADE,
  progress_revision INTEGER NOT NULL,
  validator_version INTEGER NOT NULL,
  completed_count INTEGER NOT NULL CHECK(completed_count >= 0),
  summary_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

-- Every writer, including administrative profile edits and operator repairs,
-- invalidates the cache. The owning write transaction may install a new one.
CREATE TRIGGER progress_summary_invalidate
AFTER UPDATE OF state_json, revision ON progress
BEGIN
  DELETE FROM progress_summaries WHERE user_id = NEW.user_id;
END;
