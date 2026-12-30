-- Profile versions cover every writer, including the existing credential flow.
ALTER TABLE users ADD COLUMN profile_version INTEGER NOT NULL DEFAULT 0;
CREATE TRIGGER users_profile_version
AFTER UPDATE OF username, display_name, role, status ON users
WHEN NEW.profile_version = OLD.profile_version AND (
  NEW.username IS NOT OLD.username OR NEW.display_name IS NOT OLD.display_name
  OR NEW.role IS NOT OLD.role OR NEW.status IS NOT OLD.status
)
BEGIN
  UPDATE users SET profile_version = OLD.profile_version + 1 WHERE id = NEW.id;
END;

ALTER TABLE audit_log ADD COLUMN metadata_json TEXT NOT NULL DEFAULT '{}';
CREATE INDEX users_created_page ON users(created_at DESC, id DESC);
CREATE INDEX users_status_role ON users(status, role);
CREATE INDEX audit_created_page ON audit_log(created_at DESC, id DESC);
CREATE INDEX audit_target_page ON audit_log(target_id, created_at DESC, id DESC);
CREATE INDEX audit_action_page ON audit_log(action, created_at DESC, id DESC);
