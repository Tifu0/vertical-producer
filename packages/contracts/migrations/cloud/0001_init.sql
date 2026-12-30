CREATE TABLE social_accounts (
  id TEXT PRIMARY KEY,                       -- our own id, never TikTok's open_id
  profile_id TEXT NOT NULL,
  platform TEXT NOT NULL CHECK (platform IN ('youtube','instagram','tiktok','x')),
  locale TEXT NOT NULL CHECK (locale IN ('es','en')),
  publish_mode TEXT NOT NULL CHECK (publish_mode IN ('official_api','tiktok_inbox','manual')),
  external_account_id TEXT,
  handle TEXT NOT NULL,
  oauth_scopes TEXT NOT NULL DEFAULT '',
  access_token_enc TEXT,
  refresh_token_enc TEXT,
  prev_refresh_token_enc TEXT,
  access_expires_at TEXT,
  refresh_expires_at TEXT,
  token_version INTEGER NOT NULL DEFAULT 1,
  refresh_lease_until TEXT,                  -- prevents two simultaneous rotations
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','needs_reauth','paused')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  UNIQUE (platform, handle),
  CHECK (publish_mode = 'manual' OR external_account_id IS NOT NULL)
) STRICT;

CREATE TABLE publish_jobs (
  id TEXT PRIMARY KEY,
  variant_id TEXT NOT NULL,                  -- lives in the local database
  social_account_id TEXT NOT NULL REFERENCES social_accounts(id),
  idempotency_key TEXT NOT NULL UNIQUE,
  executor TEXT NOT NULL CHECK (executor IN ('cloud','local','manual')),
  scheduled_at TEXT NOT NULL,
  payload_json TEXT NOT NULL CHECK (json_valid(payload_json)),
  creative_tags_json TEXT NOT NULL CHECK (json_valid(creative_tags_json)),   -- v2
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN
    ('queued','preparing','processing','publishing','published','inbox_sent','manual_pending','needs_check','failed','cancelled')),
  lease_owner TEXT,
  lease_until TEXT,
  next_attempt_at TEXT NOT NULL,
  attempt_count INTEGER NOT NULL DEFAULT 0,
  remote_upload_ref TEXT,                    -- container_id, publish_id or upload session
  remote_post_id TEXT,
  remote_post_url TEXT,
  error_class TEXT CHECK (error_class IN ('transient','auth','permanent','ambiguous')),
  last_error TEXT,                           -- no tokens or signed URLs
  published_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  CHECK (status <> 'published' OR published_at IS NOT NULL)
) STRICT;

CREATE INDEX ix_jobs_due ON publish_jobs(executor, next_attempt_at)
  WHERE status IN ('queued','preparing','processing','publishing');
CREATE INDEX ix_jobs_account ON publish_jobs(social_account_id, published_at);

CREATE TABLE analytics_snapshots (
  id TEXT PRIMARY KEY,
  publish_job_id TEXT NOT NULL REFERENCES publish_jobs(id),
  captured_at TEXT NOT NULL,
  hours_since_publish INTEGER NOT NULL CHECK (hours_since_publish >= 0),
  views_raw INTEGER,
  engaged_views INTEGER,
  avg_watch_sec REAL,
  avg_watch_pct REAL,
  likes INTEGER, comments INTEGER, shares INTEGER, saves INTEGER,
  attributed_conversions INTEGER,
  metric_schema_version TEXT NOT NULL,
  raw_response_json TEXT CHECK (raw_response_json IS NULL OR json_valid(raw_response_json)),
  UNIQUE (publish_job_id, hours_since_publish, metric_schema_version)
) STRICT;
