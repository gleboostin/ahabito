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
