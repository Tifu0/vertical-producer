-- A variant that fails QA is corrected in its own row: it only gets a new version once Germán has seen it.
ALTER TABLE variants ADD COLUMN qa_failures INTEGER NOT NULL DEFAULT 0 CHECK (qa_failures >= 0);
