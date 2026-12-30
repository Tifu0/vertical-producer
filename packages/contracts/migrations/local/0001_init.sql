PRAGMA foreign_keys = ON;

CREATE TABLE profiles (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  brand_kit_json TEXT NOT NULL CHECK (json_valid(brand_kit_json)),
  voice_config_json TEXT NOT NULL CHECK (json_valid(voice_config_json)),   -- per language
  audio_policy_json TEXT NOT NULL CHECK (json_valid(audio_policy_json)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
) STRICT;

CREATE TABLE campaigns (
  id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL REFERENCES profiles(id),
  mode TEXT NOT NULL CHECK (mode IN ('source_clip','zero_source')),
  objective TEXT NOT NULL CHECK (objective IN ('repurpose','app_promo','organic_growth','lead_gen')),
  title TEXT NOT NULL,
  brief_json TEXT NOT NULL CHECK (json_valid(brief_json)),
  attribution_code TEXT UNIQUE,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','archived')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
) STRICT;

CREATE TABLE content_batches (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id),
  source_ref TEXT,
  source_sha256 TEXT,
  status TEXT NOT NULL DEFAULT 'generating'
    CHECK (status IN ('generating','in_review','approved','discarded')),
  winner_variant_id TEXT REFERENCES variants(id),
  quota_json TEXT CHECK (quota_json IS NULL OR json_valid(quota_json)),    -- quota before and after
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  CHECK ((status = 'approved') = (winner_variant_id IS NOT NULL))
) STRICT;

CREATE TABLE variants (
  id TEXT PRIMARY KEY,
  batch_id TEXT NOT NULL REFERENCES content_batches(id),
  variant_slot INTEGER NOT NULL CHECK (variant_slot IN (1,2,3)),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  locale TEXT NOT NULL DEFAULT 'es' CHECK (locale IN ('es','en')),
  derived_from TEXT REFERENCES variants(id),
  visual_archetype TEXT NOT NULL,
  hook_strategy TEXT NOT NULL,
  manifest_json TEXT NOT NULL CHECK (json_valid(manifest_json)),
  manifest_sha256 TEXT NOT NULL,
  mp4_path TEXT,
  mp4_sha256 TEXT,
  duration_sec REAL,
  framejam_review_id TEXT,
  ai_facts_json TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(ai_facts_json)),
  disclosure_json TEXT NOT NULL CHECK (json_valid(disclosure_json)),
  qa_report_json TEXT CHECK (qa_report_json IS NULL OR json_valid(qa_report_json)),
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft','qa_failed','ready_review','superseded','rejected','winner')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  UNIQUE (batch_id, variant_slot, locale, version),
  CHECK ((locale = 'es') = (derived_from IS NULL)),
  CHECK (status NOT IN ('ready_review','winner') OR (mp4_sha256 IS NOT NULL AND qa_report_json IS NOT NULL))
) STRICT;

CREATE UNIQUE INDEX ux_variants_one_winner ON variants(batch_id, locale) WHERE status = 'winner';
CREATE INDEX ix_batches_campaign ON content_batches(campaign_id, created_at);
CREATE INDEX ix_batches_source ON content_batches(source_sha256) WHERE source_sha256 IS NOT NULL;
CREATE INDEX ix_variants_taxonomy ON variants(hook_strategy, visual_archetype);   -- v2
