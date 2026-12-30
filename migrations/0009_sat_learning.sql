-- SAT is a separate programme owned by the same authenticated user.
CREATE TABLE sat_progress (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  state_json TEXT NOT NULL,
  revision INTEGER NOT NULL CHECK (revision >= 1),
  updated_at INTEGER NOT NULL
);

CREATE TABLE sat_attempts (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  unit_id TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('practice','homework','test')),
  payload_hash TEXT NOT NULL,
  request_nonce TEXT NOT NULL,
  results_json TEXT NOT NULL,
  total INTEGER NOT NULL CHECK (total BETWEEN 1 AND 30),
  correct INTEGER NOT NULL CHECK (correct BETWEEN 0 AND total),
  earned INTEGER NOT NULL DEFAULT 0 CHECK (earned BETWEEN 0 AND 300),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id,id)
);
CREATE INDEX sat_attempts_recent ON sat_attempts(user_id,created_at DESC,id);

CREATE TABLE sat_question_progress (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  question_id TEXT NOT NULL,
  unit_id TEXT NOT NULL,
  unit_ids_json TEXT NOT NULL CHECK (json_valid(unit_ids_json) AND json_type(unit_ids_json)='array'),
  correct INTEGER NOT NULL DEFAULT 0 CHECK (correct IN (0,1)),
  attempts INTEGER NOT NULL DEFAULT 1 CHECK (attempts >= 1),
  first_correct_at INTEGER,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id,question_id)
);
CREATE INDEX sat_question_progress_unit ON sat_question_progress(user_id,unit_id);
