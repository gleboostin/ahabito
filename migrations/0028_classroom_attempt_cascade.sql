-- Attempts are derived from account and assignment records: removing either
-- must not block the existing account or classroom deletion workflows.
CREATE TABLE classroom_attempts_new (
  assignment_id TEXT NOT NULL,
  material_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  submission_id TEXT NOT NULL,
  PRIMARY KEY(assignment_id,user_id,submission_id),
  FOREIGN KEY(assignment_id,material_id) REFERENCES classroom_assignment_items(assignment_id,material_id) ON DELETE CASCADE,
  FOREIGN KEY(user_id,submission_id) REFERENCES learning_item_attempts(user_id,submission_id) ON DELETE CASCADE
);
INSERT INTO classroom_attempts_new SELECT assignment_id,material_id,user_id,submission_id FROM classroom_attempts;
DROP TABLE classroom_attempts;
ALTER TABLE classroom_attempts_new RENAME TO classroom_attempts;
CREATE INDEX classroom_attempts_report ON classroom_attempts(assignment_id,user_id,material_id);
