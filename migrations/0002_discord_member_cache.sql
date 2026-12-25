-- Run once in the wfmd-roster D1 database after migration 0001.
-- Caches Discord member role lookups and honours Discord Retry-After cooldowns.
CREATE TABLE IF NOT EXISTS discord_member_cache (
  guild_id TEXT NOT NULL,
  discord_user_id TEXT NOT NULL,
  display_name TEXT NOT NULL DEFAULT '',
  roles_json TEXT NOT NULL DEFAULT '[]',
  checked_at INTEGER NOT NULL DEFAULT 0,
  retry_after INTEGER NOT NULL DEFAULT 0,
  status_code INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (guild_id, discord_user_id)
);

CREATE INDEX IF NOT EXISTS idx_discord_member_cache_checked
ON discord_member_cache(guild_id, checked_at);
