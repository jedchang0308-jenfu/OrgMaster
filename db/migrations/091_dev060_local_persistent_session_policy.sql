-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core
-- contract-impact: versioned local persistent session qualification; formal sessions retain fixed expiry
-- compatibility: additive
-- governance-review: ORGMASTER/DEV-060, JENFU/DEV-021
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';
SET LOCAL ROLE jenfu_orgmaster_migrator;

ALTER TABLE orgmaster_core.app_sessions
 ADD COLUMN local_persistent boolean NOT NULL DEFAULT false,
 ADD COLUMN local_policy_version text;
ALTER TABLE orgmaster_core.app_sessions
 ADD CONSTRAINT app_sessions_local_persistence_policy_v1 CHECK (
   (NOT local_persistent AND local_policy_version IS NULL)
   OR (local_persistent AND local_policy_version='jenfu.local-session-policy.v1'
     AND identity_issuer IN ('urn:orgmaster:standalone','urn:jenfu:local-principal-sandbox'))
 );

DO $fence$
DECLARE original text := pg_get_functiondef('orgmaster_core.assert_administration_session_v1(jsonb,text,boolean)'::regprocedure);
        patch text;
BEGIN
 patch := replace(original, 'OR session_row.expires_at<=clock_timestamp()',
   'OR (session_row.expires_at<=clock_timestamp() AND NOT (session_row.local_persistent AND session_row.local_policy_version=''jenfu.local-session-policy.v1''))');
 IF patch=original THEN RAISE EXCEPTION 'LOCAL_PERSISTENCE_WRITER_SOURCE_MISMATCH'; END IF;
 EXECUTE patch;
END $fence$;
COMMIT;
