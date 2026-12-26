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
