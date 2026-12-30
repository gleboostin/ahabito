-- SQLite schema implemented by migrations 0011 and 0012.

CREATE TABLE adaptive_courses (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  catalog_version INTEGER NOT NULL DEFAULT 1 CHECK (catalog_version >= 1),
  status TEXT NOT NULL CHECK (status IN ('draft', 'active', 'archived'))
);

CREATE TABLE adaptive_modules (
  id TEXT PRIMARY KEY,
  course_id TEXT NOT NULL REFERENCES adaptive_courses(id),
  title TEXT NOT NULL,
  position INTEGER NOT NULL CHECK (position >= 0),
  grade INTEGER CHECK (grade BETWEEN 7 AND 11),
  UNIQUE (course_id, id),
  UNIQUE (course_id, position)
);

CREATE TABLE adaptive_topics (
  id TEXT PRIMARY KEY,
  course_id TEXT NOT NULL,
  module_id TEXT NOT NULL,
  title TEXT NOT NULL,
  position INTEGER NOT NULL CHECK (position >= 0),
  UNIQUE (course_id, id),
  UNIQUE (module_id, position),
  FOREIGN KEY (course_id, module_id) REFERENCES adaptive_modules(course_id, id)
);

CREATE TABLE adaptive_skills (
  id TEXT PRIMARY KEY,
  course_id TEXT NOT NULL,
  topic_id TEXT NOT NULL,
  title TEXT NOT NULL,
  position INTEGER NOT NULL CHECK (position >= 0),
  validation_difficulty INTEGER NOT NULL CHECK (validation_difficulty BETWEEN 1 AND 10),
  theory_ref TEXT NOT NULL,
  theory_text TEXT NOT NULL,
  UNIQUE (course_id, id),
  UNIQUE (course_id, topic_id, id),
  UNIQUE (topic_id, position),
  FOREIGN KEY (course_id, topic_id) REFERENCES adaptive_topics(course_id, id)
);

CREATE TABLE adaptive_prerequisites (
  course_id TEXT NOT NULL,
  skill_id TEXT NOT NULL,
  prerequisite_id TEXT NOT NULL CHECK (prerequisite_id <> skill_id),
  PRIMARY KEY (course_id, skill_id, prerequisite_id),
  FOREIGN KEY (course_id, skill_id) REFERENCES adaptive_skills(course_id, id),
  FOREIGN KEY (course_id, prerequisite_id) REFERENCES adaptive_skills(course_id, id)
);
CREATE INDEX adaptive_prerequisites_reverse ON adaptive_prerequisites(course_id, prerequisite_id);

CREATE TABLE adaptive_questions (
  id TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version >= 1),
  course_id TEXT NOT NULL,
  skill_id TEXT NOT NULL,
  difficulty INTEGER NOT NULL CHECK (typeof(difficulty) = 'integer' AND difficulty BETWEEN 1 AND 10),
  time_limit INTEGER NOT NULL CHECK (typeof(time_limit) = 'integer' AND time_limit > 0), -- expected seconds
  answer_type TEXT NOT NULL CHECK (answer_type IN ('choice', 'equivalence', 'rubric')),
  prompt_json TEXT NOT NULL CHECK (json_valid(prompt_json) AND json_type(prompt_json) = 'object'),
  grading_json TEXT NOT NULL CHECK (json_valid(grading_json) AND json_type(grading_json) = 'object'),
  modes_json TEXT NOT NULL CHECK (json_valid(modes_json) AND json_type(modes_json) = 'array'),
  source_ref TEXT,
  is_active INTEGER NOT NULL DEFAULT 0 CHECK (is_active IN (0, 1)),
  PRIMARY KEY (id, version),
  UNIQUE (course_id, skill_id, id, version),
  FOREIGN KEY (course_id, skill_id) REFERENCES adaptive_skills(course_id, id)
);
CREATE UNIQUE INDEX adaptive_questions_active_version ON adaptive_questions(id) WHERE is_active = 1;
CREATE INDEX adaptive_questions_pool ON adaptive_questions(course_id, skill_id, difficulty) WHERE is_active = 1;

CREATE TABLE adaptive_enrollments (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  course_id TEXT NOT NULL REFERENCES adaptive_courses(id),
  time_zone TEXT NOT NULL,
  scope_json TEXT NOT NULL CHECK (json_valid(scope_json) AND json_type(scope_json) = 'object'),
  revision INTEGER NOT NULL DEFAULT 0 CHECK (revision >= 0),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, course_id)
);

CREATE TABLE adaptive_skill_progress (
  user_id TEXT NOT NULL,
  course_id TEXT NOT NULL,
  skill_id TEXT NOT NULL,
  mastery_score REAL NOT NULL CHECK (mastery_score BETWEEN 0 AND 100),
  review_stage INTEGER NOT NULL DEFAULT 0 CHECK (review_stage BETWEEN 0 AND 4),
  review_due_day INTEGER,
  updated_at INTEGER NOT NULL,
  CHECK ((mastery_score >= 85 AND review_due_day IS NOT NULL)
      OR (mastery_score < 85 AND review_due_day IS NULL AND review_stage = 0)),
  PRIMARY KEY (user_id, course_id, skill_id),
  FOREIGN KEY (user_id, course_id) REFERENCES adaptive_enrollments(user_id, course_id) ON DELETE CASCADE,
  FOREIGN KEY (course_id, skill_id) REFERENCES adaptive_skills(course_id, id)
);
CREATE INDEX adaptive_skill_reviews ON adaptive_skill_progress(user_id, course_id, review_due_day)
  WHERE review_due_day IS NOT NULL;

CREATE TABLE adaptive_topic_progress (
  user_id TEXT NOT NULL,
  course_id TEXT NOT NULL,
  topic_id TEXT NOT NULL,
  wrong_streak INTEGER NOT NULL CHECK (wrong_streak >= 0),
  last_wrong_day INTEGER,
  last_wrong_skill_id TEXT,
  recovery_skill_id TEXT,
  recovery_max_difficulty INTEGER CHECK (recovery_max_difficulty BETWEEN 1 AND 3),
  recovery_correct_streak INTEGER NOT NULL DEFAULT 0 CHECK (recovery_correct_streak BETWEEN 0 AND 2),
  CHECK ((recovery_skill_id IS NULL AND recovery_max_difficulty IS NULL AND recovery_correct_streak = 0)
      OR (recovery_skill_id IS NOT NULL AND recovery_max_difficulty IS NOT NULL)),
  PRIMARY KEY (user_id, course_id, topic_id),
  FOREIGN KEY (user_id, course_id) REFERENCES adaptive_enrollments(user_id, course_id) ON DELETE CASCADE,
  FOREIGN KEY (course_id, topic_id) REFERENCES adaptive_topics(course_id, id),
  FOREIGN KEY (course_id, topic_id, last_wrong_skill_id) REFERENCES adaptive_skills(course_id, topic_id, id),
  FOREIGN KEY (course_id, topic_id, recovery_skill_id) REFERENCES adaptive_skills(course_id, topic_id, id)
);

CREATE TABLE adaptive_placements (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  course_id TEXT NOT NULL,
  target_count INTEGER NOT NULL DEFAULT 12 CHECK (target_count BETWEEN 10 AND 15),
  catalog_version INTEGER NOT NULL CHECK (catalog_version >= 1),
  bank_snapshot_json TEXT NOT NULL CHECK (json_valid(bank_snapshot_json) AND json_type(bank_snapshot_json) = 'object'),
  status TEXT NOT NULL CHECK (status IN ('active', 'completed', 'abandoned')),
  started_at INTEGER NOT NULL,
  ended_at INTEGER,
  CHECK ((status = 'active' AND ended_at IS NULL) OR (status <> 'active' AND ended_at IS NOT NULL)),
  UNIQUE (user_id, course_id, id),
  FOREIGN KEY (user_id, course_id) REFERENCES adaptive_enrollments(user_id, course_id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX adaptive_one_placement ON adaptive_placements(user_id, course_id) WHERE status = 'active';

CREATE TABLE adaptive_daily_plans (
  user_id TEXT NOT NULL,
  course_id TEXT NOT NULL,
  study_day INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, course_id, study_day),
  FOREIGN KEY (user_id, course_id) REFERENCES adaptive_enrollments(user_id, course_id) ON DELETE CASCADE
);

CREATE TABLE adaptive_assignments (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  course_id TEXT NOT NULL,
  skill_id TEXT NOT NULL,
  question_id TEXT NOT NULL,
  question_version INTEGER NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('placement', 'practice', 'review', 'recovery')),
  placement_id TEXT,
  plan_study_day INTEGER,
  plan_block TEXT CHECK (plan_block IN ('review', 'focus', 'gap')),
  recovery_topic_id TEXT,
  status TEXT NOT NULL CHECK (status IN ('issued', 'submitted', 'expired')),
  engine_version TEXT NOT NULL,
  issued_at INTEGER NOT NULL,
  CHECK ((mode = 'placement' AND placement_id IS NOT NULL AND plan_study_day IS NULL AND plan_block IS NULL)
      OR (mode <> 'placement' AND placement_id IS NULL AND plan_study_day IS NOT NULL AND plan_block IS NOT NULL)),
  CHECK (mode <> 'review' OR plan_block = 'review'),
  CHECK (mode <> 'practice' OR plan_block IN ('focus', 'gap')),
  CHECK ((mode = 'recovery' AND recovery_topic_id IS NOT NULL AND plan_block = 'gap')
      OR (mode <> 'recovery' AND recovery_topic_id IS NULL)),
  UNIQUE (user_id, course_id, id),
  UNIQUE (placement_id, question_id),
  UNIQUE (user_id, course_id, plan_study_day, question_id),
  FOREIGN KEY (user_id, course_id) REFERENCES adaptive_enrollments(user_id, course_id) ON DELETE CASCADE,
  FOREIGN KEY (course_id, skill_id, question_id, question_version)
    REFERENCES adaptive_questions(course_id, skill_id, id, version),
  FOREIGN KEY (user_id, course_id, placement_id) REFERENCES adaptive_placements(user_id, course_id, id) ON DELETE CASCADE,
  FOREIGN KEY (user_id, course_id, plan_study_day)
    REFERENCES adaptive_daily_plans(user_id, course_id, study_day) ON DELETE CASCADE,
  FOREIGN KEY (course_id, recovery_topic_id) REFERENCES adaptive_topics(course_id, id)
);
CREATE UNIQUE INDEX adaptive_one_open_assignment ON adaptive_assignments(user_id, course_id) WHERE status = 'issued';

CREATE TABLE adaptive_attempts (
  user_id TEXT NOT NULL,
  course_id TEXT NOT NULL,
  assignment_id TEXT NOT NULL,
  submission_id TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  response_json TEXT NOT NULL CHECK (json_valid(response_json)),
  submitted_at INTEGER NOT NULL,
  elapsed_seconds REAL CHECK (elapsed_seconds >= 0),
  grading_status TEXT NOT NULL CHECK (grading_status IN ('pending', 'graded', 'unscored')),
  graded_at INTEGER,
  grader_version TEXT,
  correct INTEGER CHECK (correct IN (0, 1)),
  mastery_before REAL CHECK (mastery_before BETWEEN 0 AND 100),
  mastery_after REAL CHECK (mastery_after BETWEEN 0 AND 100),
  feedback_json TEXT CHECK (json_valid(feedback_json)),
  CHECK ((grading_status = 'graded' AND graded_at IS NOT NULL AND grader_version IS NOT NULL
      AND correct IS NOT NULL AND mastery_before IS NOT NULL AND mastery_after IS NOT NULL AND feedback_json IS NOT NULL)
      OR (grading_status <> 'graded' AND correct IS NULL AND mastery_before IS NULL AND mastery_after IS NULL)),
  PRIMARY KEY (assignment_id),
  UNIQUE (user_id, course_id, submission_id),
  FOREIGN KEY (user_id, course_id, assignment_id)
    REFERENCES adaptive_assignments(user_id, course_id, id) ON DELETE CASCADE
);
CREATE INDEX adaptive_attempts_history ON adaptive_attempts(user_id, course_id, submitted_at DESC);

CREATE TABLE adaptive_preferences (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  course_id TEXT NOT NULL REFERENCES adaptive_courses(id),
  updated_at INTEGER NOT NULL
);

ALTER TABLE adaptive_placements ADD COLUMN result_json TEXT
  CHECK (result_json IS NULL OR (json_valid(result_json) AND json_type(result_json) = 'object'));

INSERT OR IGNORE INTO adaptive_courses(id,title,status) VALUES
  ('algebra-basics','Алгебра','draft'),
  ('ort','ОРТ: Математика и Аналогии','draft'),
  ('geometry','Геометрия','draft'),
  ('sat-math','SAT Math','draft'),
  ('sat-verbal','SAT Verbal','draft'),
  ('ielts','IELTS','draft'),
  ('nct','НЦТ','draft');
