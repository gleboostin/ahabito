CREATE TABLE adaptive_transfer_events (
  source_assignment_id TEXT NOT NULL REFERENCES adaptive_assignments(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  source_course_id TEXT NOT NULL,
  source_skill_id TEXT NOT NULL,
  target_course_id TEXT NOT NULL,
  target_skill_id TEXT NOT NULL,
  mastery_delta REAL NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY(source_assignment_id,target_course_id,target_skill_id),
  FOREIGN KEY(user_id,target_course_id) REFERENCES adaptive_enrollments(user_id,course_id) ON DELETE CASCADE,
  FOREIGN KEY(target_course_id,target_skill_id) REFERENCES adaptive_skills(course_id,id)
);
CREATE INDEX adaptive_transfer_by_user ON adaptive_transfer_events(user_id,target_course_id,created_at DESC);
