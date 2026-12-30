CREATE TABLE learning_categories (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  position INTEGER NOT NULL UNIQUE
);
CREATE TABLE learning_category_sections (
  category_id TEXT NOT NULL REFERENCES learning_categories(id),
  section_id TEXT NOT NULL REFERENCES learning_sections(id),
  PRIMARY KEY(category_id,section_id),
  UNIQUE(section_id)
);
INSERT INTO learning_categories(id,title,position) VALUES
 ('school','Школа',1),('state','Государственные экзамены КР',2),('international','Международные экзамены',3);
INSERT INTO learning_category_sections(category_id,section_id) VALUES
 ('school','school'),('state','state-exams'),('international','sat'),('international','ielts');

INSERT INTO curriculum_versions(id,title,jurisdiction,school_system_years,school_year,language,source_url,status)
VALUES ('ahabito-textbooks','Действующая программа Ahabito по учебникам','Ahabito',NULL,NULL,'ru',
 'https://ahabito.up.railway.app/#plan','draft');
CREATE TABLE learning_legacy_lesson_links (
  topic_id TEXT PRIMARY KEY REFERENCES learning_topics(id),
  legacy_lesson_id TEXT NOT NULL UNIQUE
);
