CREATE TABLE IF NOT EXISTS roster (
  id TEXT PRIMARY KEY,
  rank TEXT NOT NULL,
  character_name TEXT NOT NULL,
  telegram_number TEXT NOT NULL DEFAULT '',
  discord_name TEXT NOT NULL DEFAULT '',
  discord_user_id TEXT NOT NULL DEFAULT '',
  activity TEXT NOT NULL DEFAULT 'Active'
    CHECK (activity IN ('Active', 'Semi Active', 'Inactive', 'LOA', 'Suspended')),
  loa_end_date TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (
    (activity = 'LOA' AND loa_end_date IS NOT NULL) OR
    (activity <> 'LOA' AND loa_end_date IS NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_roster_sort ON roster(sort_order, rank);
CREATE INDEX IF NOT EXISTS idx_roster_discord_user ON roster(discord_user_id);

CREATE TABLE IF NOT EXISTS discord_sessions (
  session_hash TEXT PRIMARY KEY,
  discord_user_id TEXT NOT NULL,
  username TEXT NOT NULL DEFAULT '',
  global_name TEXT NOT NULL DEFAULT '',
  access_token TEXT NOT NULL,
  refresh_token TEXT NOT NULL,
  token_expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_discord_sessions_expiry ON discord_sessions(expires_at);

CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_discord_id TEXT NOT NULL,
  actor_discord_name TEXT NOT NULL,
  action TEXT NOT NULL,
  target_id TEXT NOT NULL DEFAULT '',
  target_name TEXT NOT NULL DEFAULT '',
  details_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);

-- Preserve the six departmental positions currently shown on the public roster.
INSERT OR IGNORE INTO roster
(id, rank, character_name, telegram_number, discord_name, discord_user_id, activity, loa_end_date, sort_order)
VALUES
('medical-director', 'Medical Director', 'Vacant', '', '', '', 'Inactive', NULL, 0),
('chief-doctor', 'Chief Doctor', 'Alex Mactavish', '', '', '', 'Active', NULL, 1),
('senior-doctor', 'Senior Doctor', 'Vacant', '', '', '', 'Inactive', NULL, 2),
('doctor', 'Doctor', 'Vacant', '', '', '', 'Inactive', NULL, 3),
('junior-doctor', 'Junior Doctor', 'Vacant', '', '', '', 'Inactive', NULL, 4),
('apprentice-doctor', 'Apprentice Doctor', 'Vacant', '', '', '', 'Inactive', NULL, 5);
