CREATE TABLE learning_skill_prerequisites (
  skill_id TEXT NOT NULL REFERENCES learning_micro_skills(id),
  prerequisite_id TEXT NOT NULL REFERENCES learning_micro_skills(id),
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','verified','archived')),
  CHECK(skill_id <> prerequisite_id),
  PRIMARY KEY(skill_id,prerequisite_id)
);
CREATE INDEX learning_prerequisite_reverse ON learning_skill_prerequisites(prerequisite_id,skill_id);
CREATE TRIGGER learning_prerequisites_no_cycle_insert BEFORE INSERT ON learning_skill_prerequisites
WHEN NEW.status='verified' AND EXISTS (
  WITH RECURSIVE ancestors(id) AS (
    SELECT NEW.prerequisite_id UNION
    SELECT p.prerequisite_id FROM learning_skill_prerequisites p JOIN ancestors a ON p.skill_id=a.id WHERE p.status='verified'
  ) SELECT 1 FROM ancestors WHERE id=NEW.skill_id
)
BEGIN SELECT RAISE(ABORT,'learning prerequisite cycle'); END;
CREATE TRIGGER learning_prerequisites_no_cycle_update BEFORE UPDATE ON learning_skill_prerequisites
WHEN NEW.status='verified' AND EXISTS (
  WITH RECURSIVE ancestors(id) AS (
    SELECT NEW.prerequisite_id UNION
    SELECT p.prerequisite_id FROM learning_skill_prerequisites p JOIN ancestors a ON p.skill_id=a.id
      WHERE p.status='verified' AND NOT (p.skill_id=OLD.skill_id AND p.prerequisite_id=OLD.prerequisite_id)
  ) SELECT 1 FROM ancestors WHERE id=NEW.skill_id
)
BEGIN SELECT RAISE(ABORT,'learning prerequisite cycle'); END;
