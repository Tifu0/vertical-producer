-- SQLite cannot change a CHECK, so the table is rebuilt. The batches point at it by name, and the deferred
-- foreign keys are checked at COMMIT, when the campaigns are back.
PRAGMA defer_foreign_keys = ON;
CREATE TEMP TABLE campaigns_copy AS SELECT * FROM campaigns;
DROP TABLE campaigns;

CREATE TABLE campaigns (
  id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL REFERENCES profiles(id),
  mode TEXT NOT NULL CHECK (mode IN ('source_clip','zero_source','story')),
  objective TEXT NOT NULL CHECK (objective IN ('repurpose','app_promo','organic_growth','lead_gen')),
  title TEXT NOT NULL,
  brief_json TEXT NOT NULL CHECK (json_valid(brief_json)),
  attribution_code TEXT UNIQUE,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','archived')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
) STRICT;
INSERT INTO campaigns SELECT * FROM campaigns_copy;
DROP TABLE campaigns_copy;
