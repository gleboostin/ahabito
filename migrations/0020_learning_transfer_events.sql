CREATE TABLE learning_skill_transfer_events (
  user_id TEXT NOT NULL,
  submission_id TEXT NOT NULL,
  source_skill_id TEXT NOT NULL REFERENCES learning_micro_skills(id),
  target_skill_id TEXT NOT NULL REFERENCES learning_micro_skills(id),
  mastery_delta REAL NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY(user_id,submission_id,source_skill_id,target_skill_id),
  FOREIGN KEY(user_id,submission_id) REFERENCES learning_item_attempts(user_id,submission_id) ON DELETE CASCADE
);
CREATE INDEX learning_skill_transfer_user ON learning_skill_transfer_events(user_id,created_at DESC);
