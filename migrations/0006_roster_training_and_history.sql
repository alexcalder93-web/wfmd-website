-- Run once in the production wfmd-roster D1 database after migrations 0001 through 0005.
-- Adds departmental assignment, service dates, Academy checklist and human editor attribution.
ALTER TABLE roster ADD COLUMN assigned_office TEXT NOT NULL DEFAULT '';
ALTER TABLE roster ADD COLUMN joined_department_at TEXT;
ALTER TABLE roster ADD COLUMN last_promoted_at TEXT;
ALTER TABLE roster ADD COLUMN training_checklist_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE roster ADD COLUMN last_edited_by TEXT NOT NULL DEFAULT '';
ALTER TABLE roster ADD COLUMN last_edited_at TEXT;

CREATE INDEX IF NOT EXISTS idx_roster_joined_department_at
ON roster(joined_department_at);

CREATE INDEX IF NOT EXISTS idx_roster_last_promoted_at
ON roster(last_promoted_at);

-- Backfill the last known human editor from prior roster add/update audit entries.
-- Historical joining and promotion dates are intentionally left blank unless entered
-- by department leadership from a confirmed record.
UPDATE roster
SET
  last_edited_by = COALESCE((
    SELECT actor_discord_name
    FROM audit_log
    WHERE target_id = roster.id
      AND action IN ('Added roster entry', 'Updated roster entry')
    ORDER BY datetime(created_at) DESC, id DESC
    LIMIT 1
  ), ''),
  last_edited_at = (
    SELECT created_at
    FROM audit_log
    WHERE target_id = roster.id
      AND action IN ('Added roster entry', 'Updated roster entry')
    ORDER BY datetime(created_at) DESC, id DESC
    LIMIT 1
  );
