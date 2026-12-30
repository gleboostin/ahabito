-- Preserve in-progress and completed scoped diagnostics created before scope
-- identity was recorded. A scope chosen after the placement is never attached.
UPDATE adaptive_placements
SET bank_snapshot_json=json_set(bank_snapshot_json,'$.scopeKey',(
  SELECT s.curriculum_id || ':' || s.grade FROM adaptive_curriculum_scopes s
  WHERE s.user_id=adaptive_placements.user_id AND s.course_id=adaptive_placements.course_id
    AND s.updated_at<=adaptive_placements.started_at
))
WHERE json_type(bank_snapshot_json,'$.scopeKey') IS NULL AND EXISTS (
  SELECT 1 FROM adaptive_curriculum_scopes s
  WHERE s.user_id=adaptive_placements.user_id AND s.course_id=adaptive_placements.course_id
    AND s.updated_at<=adaptive_placements.started_at
);
