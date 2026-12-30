CREATE TABLE adaptive_curriculum_scopes (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  course_id TEXT NOT NULL REFERENCES adaptive_courses(id),
  curriculum_id TEXT NOT NULL REFERENCES curriculum_versions(id),
  grade INTEGER NOT NULL CHECK(grade BETWEEN 1 AND 12),
  updated_at INTEGER NOT NULL,
  PRIMARY KEY(user_id,course_id)
);
