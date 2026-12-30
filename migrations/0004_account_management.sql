-- Replace only the nickname column: never rebuild/drop the users parent table,
-- which would invoke cascades on identities, sessions and saved progress.
DROP TRIGGER users_profile_version;
DROP INDEX users_username_unique;
ALTER TABLE users ADD COLUMN username_next TEXT CHECK (
  username_next IS NULL OR (
    length(username_next) BETWEEN 2 AND 32
    AND username_next = trim(username_next)
    AND username_next = lower(username_next)
    AND instr(username_next, '  ') = 0
  )
);
UPDATE users SET username_next = username;
ALTER TABLE users DROP COLUMN username;
ALTER TABLE users RENAME COLUMN username_next TO username;
CREATE UNIQUE INDEX users_username_unique ON users(username COLLATE NOCASE)
  WHERE username IS NOT NULL;
CREATE TRIGGER users_profile_version
AFTER UPDATE OF username, display_name, role, status, password_hash ON users
WHEN NEW.profile_version = OLD.profile_version AND (
  NEW.username IS NOT OLD.username OR NEW.display_name IS NOT OLD.display_name
  OR NEW.role IS NOT OLD.role OR NEW.status IS NOT OLD.status
  OR NEW.password_hash IS NOT OLD.password_hash
)
BEGIN
  UPDATE users SET profile_version = OLD.profile_version + 1 WHERE id = NEW.id;
END;

-- Historical administrative/content events survive removal of a former actor.
-- Changing child columns avoids rebuilding tables or changing event IDs.
ALTER TABLE audit_log ADD COLUMN actor_next TEXT REFERENCES users(id) ON DELETE SET NULL;
UPDATE audit_log SET actor_next = actor_id;
ALTER TABLE audit_log DROP COLUMN actor_id;
ALTER TABLE audit_log RENAME COLUMN actor_next TO actor_id;

ALTER TABLE guide_revisions ADD COLUMN actor_next TEXT REFERENCES users(id) ON DELETE SET NULL;
UPDATE guide_revisions SET actor_next = actor_id;
ALTER TABLE guide_revisions DROP COLUMN actor_id;
ALTER TABLE guide_revisions RENAME COLUMN actor_next TO actor_id;

ALTER TABLE lesson_guides ADD COLUMN author_next TEXT REFERENCES users(id) ON DELETE SET NULL;
UPDATE lesson_guides SET author_next = updated_by;
ALTER TABLE lesson_guides DROP COLUMN updated_by;
ALTER TABLE lesson_guides RENAME COLUMN author_next TO updated_by;

-- Keep a minimal identity snapshot in the audit only; never copy emails,
-- passwords, provider identities, birth dates, notes or learning records.
CREATE TRIGGER users_delete_cleanup BEFORE DELETE ON users
BEGIN
  UPDATE audit_log SET metadata_json = json_set(
    CASE WHEN json_valid(metadata_json) THEN CASE WHEN json_type(metadata_json) = 'object' THEN metadata_json ELSE '{}' END ELSE '{}' END,
    '$.actorSnapshot', json_object('id', OLD.id, 'username', OLD.username, 'name', OLD.display_name)
  ) WHERE actor_id = OLD.id;
  UPDATE audit_log SET metadata_json = json_set(
    CASE WHEN json_valid(metadata_json) THEN CASE WHEN json_type(metadata_json) = 'object' THEN metadata_json ELSE '{}' END ELSE '{}' END,
    '$.targetSnapshot', json_object('id', OLD.id, 'username', OLD.username, 'name', OLD.display_name)
  ) WHERE target_id = OLD.id AND action NOT LIKE 'guide.%';
  DELETE FROM telegram_challenges WHERE user_id = OLD.id OR telegram_id IN
    (SELECT subject FROM identities WHERE user_id = OLD.id AND provider = 'telegram');
END;
