CREATE TABLE learning_material_topics (
  material_id TEXT NOT NULL REFERENCES learning_materials(id) ON DELETE CASCADE,
  topic_id TEXT NOT NULL REFERENCES learning_topics(id),
  PRIMARY KEY(material_id,topic_id)
);
CREATE INDEX learning_materials_by_topic ON learning_material_topics(topic_id,material_id);
