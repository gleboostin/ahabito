CREATE TABLE learning_user_skill_progress (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  skill_id TEXT NOT NULL REFERENCES learning_micro_skills(id),
  mastery_score REAL NOT NULL CHECK(mastery_score BETWEEN 0 AND 100),
  error_count INTEGER NOT NULL CHECK(error_count >= 0),
  next_review_day INTEGER,
  review_stage INTEGER NOT NULL DEFAULT 0 CHECK(review_stage BETWEEN 0 AND 3),
  ease_factor REAL NOT NULL DEFAULT 2.5 CHECK(ease_factor BETWEEN 1.3 AND 2.5),
  updated_at INTEGER NOT NULL,
  PRIMARY KEY(user_id,skill_id)
);
CREATE INDEX learning_user_reviews ON learning_user_skill_progress(user_id,next_review_day);
CREATE TABLE learning_item_attempts (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  submission_id TEXT NOT NULL,
  material_id TEXT NOT NULL REFERENCES learning_materials(id),
  payload_hash TEXT NOT NULL,
  response_json TEXT NOT NULL CHECK(json_valid(response_json)),
  grading_status TEXT NOT NULL CHECK(grading_status IN ('graded','pending')),
  correct INTEGER CHECK(correct IN (0,1)),
  feedback_json TEXT NOT NULL CHECK(json_valid(feedback_json)),
  submitted_at INTEGER NOT NULL,
  CHECK((grading_status='graded' AND correct IS NOT NULL) OR (grading_status='pending' AND correct IS NULL)),
  PRIMARY KEY(user_id,submission_id)
);
CREATE INDEX learning_attempts_user ON learning_item_attempts(user_id,submitted_at DESC);
