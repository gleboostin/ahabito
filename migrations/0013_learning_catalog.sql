-- Catalogue and editorial records are independent of the existing active adaptive courses.
-- No content is published by this migration.
CREATE TABLE learning_sections (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  position INTEGER NOT NULL UNIQUE
);

CREATE TABLE learning_subjects (
  id TEXT PRIMARY KEY,
  section_id TEXT NOT NULL REFERENCES learning_sections(id),
  title TEXT NOT NULL,
  position INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','archived')),
  UNIQUE (section_id, position)
);

CREATE TABLE curriculum_versions (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  jurisdiction TEXT NOT NULL,
  school_system_years INTEGER CHECK (school_system_years IN (11,12)),
  school_year TEXT,
  language TEXT NOT NULL DEFAULT 'ru',
  source_url TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('draft','verified','archived'))
);

-- Links are explicit: a single course can support multiple standards and grades.
CREATE TABLE curriculum_skill_mappings (
  curriculum_id TEXT NOT NULL REFERENCES curriculum_versions(id),
  course_id TEXT NOT NULL,
  skill_id TEXT NOT NULL,
  grade INTEGER NOT NULL CHECK (grade BETWEEN 1 AND 12),
  reference TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('draft','verified')),
  PRIMARY KEY (curriculum_id, course_id, skill_id, grade),
  FOREIGN KEY (course_id,skill_id) REFERENCES adaptive_skills(course_id,id)
);
CREATE INDEX curriculum_skills_by_grade ON curriculum_skill_mappings(curriculum_id,grade,course_id,status);

CREATE TABLE learning_course_links (
  subject_id TEXT NOT NULL REFERENCES learning_subjects(id),
  course_id TEXT NOT NULL REFERENCES adaptive_courses(id),
  PRIMARY KEY (subject_id,course_id)
);

CREATE TABLE material_sources (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  url TEXT,
  publisher TEXT NOT NULL,
  rights_status TEXT NOT NULL CHECK (rights_status IN ('unknown','link_only','licensed','original','public_domain')),
  license_ref TEXT,
  CHECK (rights_status <> 'licensed' OR license_ref IS NOT NULL)
);

-- A material can be instruction, a worked example, a practice question or an external reference.
-- External sources default to link-only until reuse is documented.
CREATE TABLE learning_materials (
  id TEXT PRIMARY KEY,
  subject_id TEXT NOT NULL REFERENCES learning_subjects(id),
  source_id TEXT NOT NULL REFERENCES material_sources(id),
  kind TEXT NOT NULL CHECK (kind IN ('lesson','example','practice','review','mock','reference')),
  title TEXT NOT NULL,
  language TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','reviewed','published','archived')),
  content_json TEXT CHECK (content_json IS NULL OR json_valid(content_json)),
  source_url TEXT,
  created_at INTEGER NOT NULL,
  CHECK (status <> 'published' OR (content_json IS NOT NULL OR source_url IS NOT NULL))
);
CREATE INDEX learning_materials_browse ON learning_materials(subject_id,status,kind);
CREATE TABLE learning_material_skills (
  material_id TEXT NOT NULL REFERENCES learning_materials(id),
  course_id TEXT NOT NULL,
  skill_id TEXT NOT NULL,
  PRIMARY KEY(material_id,course_id,skill_id),
  FOREIGN KEY(course_id,skill_id) REFERENCES adaptive_skills(course_id,id)
);

CREATE TABLE mock_tests (
  id TEXT PRIMARY KEY,
  subject_id TEXT NOT NULL REFERENCES learning_subjects(id),
  source_id TEXT NOT NULL REFERENCES material_sources(id),
  title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','reviewed','published','archived')),
  is_official INTEGER NOT NULL DEFAULT 0 CHECK (is_official IN (0,1)),
  format_version TEXT NOT NULL
);
CREATE TABLE mock_sections (
  id TEXT PRIMARY KEY,
  mock_id TEXT NOT NULL REFERENCES mock_tests(id),
  title TEXT NOT NULL,
  position INTEGER NOT NULL,
  time_limit_seconds INTEGER CHECK (time_limit_seconds > 0),
  UNIQUE(mock_id,position)
);
CREATE TABLE mock_questions (
  section_id TEXT NOT NULL REFERENCES mock_sections(id),
  position INTEGER NOT NULL,
  question_id TEXT NOT NULL,
  question_version INTEGER NOT NULL,
  PRIMARY KEY(section_id,position),
  UNIQUE(section_id,question_id),
  FOREIGN KEY(question_id,question_version) REFERENCES adaptive_questions(id,version)
);

INSERT INTO learning_sections(id,title,position) VALUES
 ('school','Школьные предметы',1),('sat','SAT',2),('ielts','IELTS',3),('state-exams','Государственные экзамены',4);
INSERT INTO learning_subjects(id,section_id,title,position) VALUES
 ('chemistry','school','Химия',1),('russian','school','Русский язык',2),
 ('math','school','Математика',3),('geometry','school','Геометрия',4),
 ('general-english','school','General English',5),('biology','school','Биология',6),('physics','school','Физика',7),
 ('sat-verbal','sat','SAT Verbal',1),('sat-math','sat','SAT Math',2),
 ('ielts-listening','ielts','Listening',1),('ielts-reading','ielts','Reading',2),
 ('ielts-writing','ielts','Writing',3),('ielts-speaking','ielts','Speaking',4),
 ('nct','state-exams','НЦТ',1),('ort','state-exams','ОРТ',2);
INSERT INTO curriculum_versions(id,title,jurisdiction,school_system_years,school_year,language,source_url,status) VALUES
 ('kg-2026-11-ru','Кыргызстан: 11-летняя программа, 2026–2027','KG',11,'2026-2027','ru','https://edu.gov.kg/organizations/21/posts/5149/','draft'),
 ('kg-2026-12-ru','Кыргызстан: 12-летняя программа, 2026–2027','KG',12,'2026-2027','ru','https://edu.gov.kg/organizations/21/posts/5149/','draft');

-- Publishing requires a known basis for reuse; link-only sources cannot supply copied content.
CREATE TRIGGER learning_materials_rights_insert BEFORE INSERT ON learning_materials
WHEN NEW.status='published' AND (
  (SELECT rights_status FROM material_sources WHERE id=NEW.source_id)='unknown'
  OR ((SELECT rights_status FROM material_sources WHERE id=NEW.source_id)='link_only'
      AND (NEW.content_json IS NOT NULL OR NEW.source_url IS NULL))
)
BEGIN SELECT RAISE(ABORT,'material source rights do not permit publication'); END;
CREATE TRIGGER learning_materials_rights_update BEFORE UPDATE ON learning_materials
WHEN NEW.status='published' AND (
  (SELECT rights_status FROM material_sources WHERE id=NEW.source_id)='unknown'
  OR ((SELECT rights_status FROM material_sources WHERE id=NEW.source_id)='link_only'
      AND (NEW.content_json IS NOT NULL OR NEW.source_url IS NULL))
)
BEGIN SELECT RAISE(ABORT,'material source rights do not permit publication'); END;
-- Avoid changing the terms underneath already published materials.
CREATE TRIGGER material_sources_rights_update BEFORE UPDATE OF rights_status ON material_sources
WHEN NEW.rights_status <> OLD.rights_status AND EXISTS (
  SELECT 1 FROM learning_materials WHERE source_id=OLD.id AND status='published'
)
BEGIN SELECT RAISE(ABORT,'archive or unpublish source materials before changing rights'); END;

-- Official resources are references only; their contents are not copied.
INSERT INTO material_sources(id,title,url,publisher,rights_status) VALUES
 ('kg-ministry','Предметные стандарты Кыргызстана','https://edu.gov.kg/legislations/30/','Министерство просвещения Кыргызской Республики','link_only'),
 ('tsoomo','Материалы подготовки к ОРТ','https://testing.kg/pages/abiturientam','ЦООМО','link_only'),
 ('college-board','SAT: официальная подготовка','https://satsuite.collegeboard.org/practice','College Board','link_only'),
 ('ielts-official','IELTS: официальная подготовка','https://ielts.org/take-a-test/preparation-resources/sample-test-questions/academic-test','IELTS','link_only');
INSERT INTO learning_materials(id,subject_id,source_id,kind,title,language,status,source_url,created_at) VALUES
 ('ref-kg-math','math','kg-ministry','reference','Предметные стандарты Кыргызской Республики','ru','published','https://edu.gov.kg/legislations/30/',0),
 ('ref-ort','ort','tsoomo','reference','Официальные материалы и брошюры ОРТ','ru','published','https://testing.kg/pages/abiturientam',0),
 ('ref-sat-bluebook','sat-math','college-board','reference','Официальные пробные SAT в Bluebook','en','published','https://satsuite.collegeboard.org/practice/practice-tests/bluebook',0),
 ('ref-sat-verbal-bank','sat-verbal','college-board','reference','Официальный банк вопросов SAT','en','published','https://satsuite.collegeboard.org/practice/student-question-bank',0),
 ('ref-ielts','ielts-reading','ielts-official','reference','Официальные примеры IELTS Academic','en','published','https://ielts.org/take-a-test/preparation-resources/sample-test-questions/academic-test',0);
