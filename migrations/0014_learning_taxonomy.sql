-- Editorial taxonomy is distinct from the live adaptive graph. A taxonomy
-- entry is not an assertion that a particular school standard has been verified.
CREATE TABLE learning_grade_levels (
  id TEXT PRIMARY KEY,
  curriculum_id TEXT NOT NULL REFERENCES curriculum_versions(id),
  subject_id TEXT NOT NULL REFERENCES learning_subjects(id),
  grade INTEGER NOT NULL CHECK (grade BETWEEN 1 AND 12),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','verified','archived')),
  UNIQUE (curriculum_id, subject_id, grade)
);
CREATE TABLE learning_modules (
  id TEXT PRIMARY KEY,
  subject_id TEXT NOT NULL REFERENCES learning_subjects(id),
  grade_level_id TEXT REFERENCES learning_grade_levels(id),
  title TEXT NOT NULL,
  position INTEGER NOT NULL CHECK (position >= 0),
  source_url TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','verified','archived'))
);
CREATE INDEX learning_modules_subject ON learning_modules(subject_id,grade_level_id,position);
CREATE TABLE learning_topics (
  id TEXT PRIMARY KEY,
  module_id TEXT NOT NULL REFERENCES learning_modules(id),
  title TEXT NOT NULL,
  position INTEGER NOT NULL CHECK (position >= 0),
  source_url TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','verified','archived')),
  UNIQUE(module_id, position)
);
CREATE TABLE learning_micro_skills (
  id TEXT PRIMARY KEY,
  topic_id TEXT NOT NULL REFERENCES learning_topics(id),
  title TEXT NOT NULL,
  position INTEGER NOT NULL CHECK (position >= 0),
  source_url TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','verified','archived')),
  UNIQUE(topic_id, position)
);
CREATE TABLE learning_skill_mappings (
  source_skill_id TEXT NOT NULL REFERENCES learning_micro_skills(id),
  target_skill_id TEXT NOT NULL REFERENCES learning_micro_skills(id),
  relation TEXT NOT NULL CHECK (relation IN ('equivalent','prerequisite','related')),
  source_url TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','verified','archived')),
  CHECK(source_skill_id <> target_skill_id),
  PRIMARY KEY(source_skill_id,target_skill_id,relation)
);
CREATE TABLE learning_adaptive_skill_links (
  learning_skill_id TEXT NOT NULL REFERENCES learning_micro_skills(id),
  course_id TEXT NOT NULL,
  skill_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','verified','archived')),
  PRIMARY KEY(learning_skill_id,course_id,skill_id),
  FOREIGN KEY(course_id,skill_id) REFERENCES adaptive_skills(course_id,id)
);

ALTER TABLE learning_materials ADD COLUMN difficulty INTEGER CHECK (difficulty BETWEEN 1 AND 5);
ALTER TABLE learning_materials ADD COLUMN solution_json TEXT CHECK (solution_json IS NULL OR json_valid(solution_json));
ALTER TABLE learning_materials ADD COLUMN distractors_json TEXT CHECK (distractors_json IS NULL OR json_valid(distractors_json));
ALTER TABLE learning_materials ADD COLUMN generator_json TEXT CHECK (generator_json IS NULL OR json_valid(generator_json));
CREATE TABLE learning_material_micro_skills (
  material_id TEXT NOT NULL REFERENCES learning_materials(id),
  skill_id TEXT NOT NULL REFERENCES learning_micro_skills(id),
  PRIMARY KEY(material_id,skill_id)
);
CREATE INDEX learning_materials_by_skill ON learning_material_micro_skills(skill_id,material_id);

INSERT INTO material_sources(id,title,publisher,rights_status) VALUES
 ('ahabito-original','Авторские материалы Ahabito','Ahabito','original'),
 ('ahabito-ai','Материалы, созданные моделью','Ahabito','unknown');
