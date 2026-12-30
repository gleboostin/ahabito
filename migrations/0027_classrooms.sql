-- Teacher access is granted to an existing account by an administrator.
CREATE TABLE classroom_teachers (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  granted_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  granted_at INTEGER NOT NULL
);
CREATE TABLE classrooms (
  id TEXT PRIMARY KEY,
  teacher_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 100),
  grade INTEGER NOT NULL CHECK(grade BETWEEN 7 AND 11),
  code_hash TEXT NOT NULL UNIQUE,
  code_expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX classrooms_teacher ON classrooms(teacher_id,created_at);
CREATE TABLE classroom_members (
  classroom_id TEXT NOT NULL REFERENCES classrooms(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK(status IN ('pending','active','rejected')),
  requested_at INTEGER NOT NULL,
  approved_at INTEGER,
  PRIMARY KEY(classroom_id,user_id)
);
CREATE INDEX classroom_members_user ON classroom_members(user_id,status);
CREATE TABLE classroom_assignments (
  id TEXT PRIMARY KEY,
  classroom_id TEXT NOT NULL REFERENCES classrooms(id) ON DELETE CASCADE,
  teacher_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 150),
  skill_id TEXT NOT NULL REFERENCES learning_micro_skills(id),
  kind TEXT NOT NULL CHECK(kind IN ('lesson','homework')),
  created_at INTEGER NOT NULL
);
CREATE INDEX classroom_assignments_class ON classroom_assignments(classroom_id,created_at);
CREATE TABLE classroom_assignment_items (
  assignment_id TEXT NOT NULL REFERENCES classroom_assignments(id) ON DELETE CASCADE,
  material_id TEXT NOT NULL REFERENCES learning_materials(id),
  position INTEGER NOT NULL CHECK(position>=0),
  content_hash TEXT NOT NULL,
  PRIMARY KEY(assignment_id,material_id),
  UNIQUE(assignment_id,position)
);
CREATE TABLE classroom_attempts (
  assignment_id TEXT NOT NULL,
  material_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  submission_id TEXT NOT NULL,
  PRIMARY KEY(assignment_id,user_id,submission_id),
  FOREIGN KEY(assignment_id,material_id) REFERENCES classroom_assignment_items(assignment_id,material_id),
  FOREIGN KEY(user_id,submission_id) REFERENCES learning_item_attempts(user_id,submission_id)
);
CREATE INDEX classroom_attempts_report ON classroom_attempts(assignment_id,user_id,material_id);
