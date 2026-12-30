-- This supplements, rather than rewrites, existing mastered-skill schedules.
CREATE TABLE adaptive_weakness_reviews (
  user_id TEXT NOT NULL,
  course_id TEXT NOT NULL,
  skill_id TEXT NOT NULL,
  next_review_day INTEGER NOT NULL,
  interval_stage INTEGER NOT NULL DEFAULT 0 CHECK(interval_stage BETWEEN 0 AND 3),
  ease_factor REAL NOT NULL DEFAULT 2.5 CHECK(ease_factor BETWEEN 1.3 AND 2.5),
  error_count INTEGER NOT NULL DEFAULT 1 CHECK(error_count >= 1),
  updated_at INTEGER NOT NULL,
  PRIMARY KEY(user_id,course_id,skill_id),
  FOREIGN KEY(user_id,course_id) REFERENCES adaptive_enrollments(user_id,course_id) ON DELETE CASCADE,
  FOREIGN KEY(course_id,skill_id) REFERENCES adaptive_skills(course_id,id)
);
CREATE INDEX adaptive_weakness_due ON adaptive_weakness_reviews(user_id,course_id,next_review_day);
