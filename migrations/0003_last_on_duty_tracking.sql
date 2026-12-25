-- Run once in the production wfmd-roster D1 database after migrations 0001 and 0002.
-- Existing rows start with NULL: Discord does not expose historical ON DUTY role changes.
ALTER TABLE roster ADD COLUMN last_on_duty_at INTEGER;

CREATE INDEX IF NOT EXISTS idx_roster_last_on_duty
ON roster(last_on_duty_at);
