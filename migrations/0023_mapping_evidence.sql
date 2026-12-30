CREATE TABLE learning_mapping_evidence (
  source_skill_id TEXT NOT NULL,
  target_skill_id TEXT NOT NULL,
  relation TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('school','exam')),
  source_url TEXT NOT NULL,
  description TEXT NOT NULL,
  PRIMARY KEY(source_skill_id,target_skill_id,relation,role,source_url),
  FOREIGN KEY(source_skill_id,target_skill_id,relation)
    REFERENCES learning_skill_mappings(source_skill_id,target_skill_id,relation) ON DELETE CASCADE
);
