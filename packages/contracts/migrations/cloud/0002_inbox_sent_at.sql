-- Track when a TikTok draft entered the inbox separately from retry scheduling.
ALTER TABLE publish_jobs ADD COLUMN inbox_sent_at TEXT;
