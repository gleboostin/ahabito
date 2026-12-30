CREATE TABLE adaptive_to_learning_transfer_events (
  source_assignment_id TEXT NOT NULL REFERENCES adaptive_assignments(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  source_course_id TEXT NOT NULL,
  source_skill_id TEXT NOT NULL,
  target_skill_id TEXT NOT NULL REFERENCES learning_micro_skills(id),
  mastery_delta REAL NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY(source_assignment_id,target_skill_id)
);
CREATE INDEX adaptive_to_learning_user ON adaptive_to_learning_transfer_events(user_id,created_at DESC);
