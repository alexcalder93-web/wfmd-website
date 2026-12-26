-- Discord announcement delivery tracking for department notices.
-- Run once in the production wfmd-roster D1 database after migration 0007.

ALTER TABLE department_notices
ADD COLUMN discord_channel_id TEXT NOT NULL DEFAULT '';

ALTER TABLE department_notices
ADD COLUMN discord_message_id TEXT NOT NULL DEFAULT '';

ALTER TABLE department_notices
ADD COLUMN discord_posted_at TEXT;

ALTER TABLE department_notices
ADD COLUMN discord_post_error TEXT NOT NULL DEFAULT '';
