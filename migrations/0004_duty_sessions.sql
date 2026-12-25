-- Run once in the production wfmd-roster D1 database after migrations 0001, 0002 and 0003.
-- Creates individual ON DUTY sessions and the latest observed Discord role state.
CREATE TABLE IF NOT EXISTS duty_sessions (
  session_id TEXT PRIMARY KEY,
  roster_id TEXT NOT NULL,
  discord_user_id TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  ended_at INTEGER,
  CHECK (ended_at IS NULL OR ended_at >= started_at)
);

CREATE INDEX IF NOT EXISTS idx_duty_sessions_roster_started
ON duty_sessions(roster_id, discord_user_id, started_at);

CREATE INDEX IF NOT EXISTS idx_duty_sessions_roster_ended
ON duty_sessions(roster_id, discord_user_id, ended_at);

CREATE TABLE IF NOT EXISTS duty_tracker_state (
  roster_id TEXT PRIMARY KEY,
  discord_user_id TEXT NOT NULL,
  is_on_duty INTEGER NOT NULL DEFAULT 0 CHECK (is_on_duty IN (0, 1)),
  current_session_id TEXT,
  tracking_started_at INTEGER NOT NULL,
  last_checked_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_duty_tracker_state_user
ON duty_tracker_state(discord_user_id);
