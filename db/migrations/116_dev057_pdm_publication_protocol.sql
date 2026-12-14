-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core
-- contract-impact: retain the PDM intent protocol across delivery and readback
-- compatibility: backward-compatible
-- governance-review: DEV-057
BEGIN;
SET LOCAL ROLE jenfu_orgmaster_migrator;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

-- All earlier intents are v1, including undecided and cancelled operations.
-- Only new ordinary assignments may opt in. The runtime cannot switch an
-- existing intent's protocol on retry or when a configuration changes.
ALTER TABLE orgmaster_core.pdm_session_publication_v1
  ADD COLUMN preserve_sessions boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT pdm_preserving_publication_scope CHECK (
    NOT preserve_sessions OR (NOT owner_delivery AND cardinality(principal_ids)>0)
  );
GRANT INSERT (preserve_sessions) ON orgmaster_core.pdm_session_publication_v1 TO jenfu_orgmaster_runtime;
COMMIT;
