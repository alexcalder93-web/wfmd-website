-- Department portal: notices, leave requests, certificates, restricted incidents and Doctor of the Month.
-- Run once in the production wfmd-roster D1 database after migration 0006.

CREATE TABLE IF NOT EXISTS department_notices (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'General'
    CHECK (category IN ('General', 'Training', 'Operations', 'Recruitment', 'Events')),
  pinned INTEGER NOT NULL DEFAULT 0 CHECK (pinned IN (0, 1)),
  created_by_discord_id TEXT NOT NULL,
  created_by_name TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_department_notices_sort
ON department_notices(pinned DESC, created_at DESC);

CREATE TABLE IF NOT EXISTS loa_requests (
  id TEXT PRIMARY KEY,
  roster_id TEXT NOT NULL,
  discord_user_id TEXT NOT NULL,
  character_name TEXT NOT NULL,
  requested_until TEXT NOT NULL,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Pending'
    CHECK (status IN ('Pending', 'Approved', 'Rejected', 'Withdrawn')),
  reviewed_by_discord_id TEXT NOT NULL DEFAULT '',
  reviewed_by_name TEXT NOT NULL DEFAULT '',
  reviewed_at TEXT,
  review_note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_loa_requests_status
ON loa_requests(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_loa_requests_member
ON loa_requests(discord_user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS certificates (
  id TEXT PRIMARY KEY,
  certificate_number TEXT NOT NULL UNIQUE,
  roster_id TEXT NOT NULL,
  recipient_name TEXT NOT NULL,
  certificate_type TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  issue_date TEXT NOT NULL,
  issued_by_discord_id TEXT NOT NULL,
  issued_by_name TEXT NOT NULL,
  created_at TEXT NOT NULL,
  revoked_at TEXT,
  revoked_by_name TEXT NOT NULL DEFAULT '',
  revoke_reason TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_certificates_recipient
ON certificates(roster_id, issue_date DESC);

CREATE TABLE IF NOT EXISTS incidents (
  id TEXT PRIMARY KEY,
  reference_number TEXT NOT NULL UNIQUE,
  incident_date TEXT NOT NULL,
  category TEXT NOT NULL,
  severity TEXT NOT NULL CHECK (severity IN ('Low', 'Moderate', 'Serious', 'Critical')),
  subject_roster_id TEXT NOT NULL DEFAULT '',
  subject_name TEXT NOT NULL DEFAULT '',
  reporter_name TEXT NOT NULL,
  summary TEXT NOT NULL,
  details TEXT NOT NULL,
  action_taken TEXT NOT NULL DEFAULT '',
  follow_up TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'Open'
    CHECK (status IN ('Open', 'Under Review', 'Resolved')),
  created_by_discord_id TEXT NOT NULL,
  created_by_name TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_by_discord_id TEXT NOT NULL,
  updated_by_name TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_incidents_status
ON incidents(status, incident_date DESC);

CREATE TABLE IF NOT EXISTS dotm_cycles (
  id TEXT PRIMARY KEY,
  month_label TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'Nominations'
    CHECK (status IN ('Nominations', 'Voting', 'Closed')),
  winner_roster_id TEXT NOT NULL DEFAULT '',
  winner_name TEXT NOT NULL DEFAULT '',
  winner_vote_count INTEGER NOT NULL DEFAULT 0,
  created_by_discord_id TEXT NOT NULL,
  created_by_name TEXT NOT NULL,
  created_at TEXT NOT NULL,
  closed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_dotm_cycles_status
ON dotm_cycles(status, created_at DESC);

CREATE TABLE IF NOT EXISTS dotm_nominations (
  id TEXT PRIMARY KEY,
  cycle_id TEXT NOT NULL,
  nominator_discord_id TEXT NOT NULL,
  nominator_name TEXT NOT NULL,
  nominee_roster_id TEXT NOT NULL,
  nominee_name TEXT NOT NULL,
  reason TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE(cycle_id, nominator_discord_id)
);
CREATE INDEX IF NOT EXISTS idx_dotm_nominations_cycle
ON dotm_nominations(cycle_id, nominee_roster_id);

CREATE TABLE IF NOT EXISTS dotm_votes (
  id TEXT PRIMARY KEY,
  cycle_id TEXT NOT NULL,
  voter_discord_id TEXT NOT NULL,
  voter_name TEXT NOT NULL,
  nominee_roster_id TEXT NOT NULL,
  nominee_name TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE(cycle_id, voter_discord_id)
);
CREATE INDEX IF NOT EXISTS idx_dotm_votes_cycle
ON dotm_votes(cycle_id, nominee_roster_id);
