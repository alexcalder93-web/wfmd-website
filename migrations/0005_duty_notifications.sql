-- Run once in the production wfmd-roster D1 database after migrations 0001 through 0004.
-- Stores the exact Discord announcement for each roster entry so the Worker can
-- keep one On Duty message per doctor and delete it when that doctor goes Off Duty.
CREATE TABLE IF NOT EXISTS duty_notification_messages (
  roster_id TEXT PRIMARY KEY,
  discord_user_id TEXT NOT NULL,
  channel_id TEXT NOT NULL,
  message_id TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_duty_notification_messages_channel
ON duty_notification_messages(channel_id);
