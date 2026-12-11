-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core, orgmaster_contract
-- contract-impact: preserve employee relationship fences for upsert and nested statements
-- compatibility: backward-compatible
-- governance-review: DEV-057
BEGIN;
SET LOCAL ROLE jenfu_orgmaster_migrator;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';

-- INSERT ... ON CONFLICT DO UPDATE runs INSERT and UPDATE statement triggers
-- at the same depth. Separate both operation and relation, while retaining the
-- same before/after pair and nested depth. The existing mutex, comparison,
-- revocation and missing-before-snapshot rejection remain byte-for-byte intact.
DO $fence$
DECLARE body text:=pg_get_functiondef('orgmaster_core.fence_projed_employee_relationships_v1()'::regprocedure);
  original text:=$prior$snapshot_key text:='orgmaster.employee_relationship_before_'||pg_trigger_depth()::text;$prior$;
  replacement text:=$next$snapshot_key text:='orgmaster.employee_relationship_before_'||TG_RELID::text||'_'||TG_OP||'_'||pg_trigger_depth()::text;$next$;
BEGIN
  IF strpos(body,original)=0 THEN RAISE EXCEPTION 'MANAGED_REFRESH_RELATIONSHIP_FENCE_PREDECESSOR_DRIFT'; END IF;
  EXECUTE replace(body,original,replacement);
END;
$fence$;
COMMIT;
