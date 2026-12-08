-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core, orgmaster_contract
-- contract-impact: orgmaster.principal-employee-relationship.v1 (session fencing)
-- compatibility: additive
-- governance-review: DEV-057 / ProJED DEV-139
-- Lifecycle delivery changes affect only the principals frozen in that event.
-- Avoid recomputing every ProJED relationship twice on each lifecycle claim.
BEGIN;
SET LOCAL ROLE jenfu_orgmaster_migrator;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';

DROP TRIGGER IF EXISTS projed_employee_relationship_before_v1
 ON orgmaster_core.principal_lifecycle_delivery_v2;
DROP TRIGGER IF EXISTS projed_employee_relationship_after_v1
 ON orgmaster_core.principal_lifecycle_delivery_v2;

CREATE FUNCTION orgmaster_core.invalidate_projed_lifecycle_delivery_sessions_v1()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $body$
DECLARE lifecycle_event_id text; session_target record;
BEGIN
 IF TG_OP='UPDATE' AND ((OLD.status='completed')=(NEW.status='completed')) THEN
  RETURN NULL;
 END IF;

 PERFORM pg_advisory_xact_lock(hashtextextended('projed:runtime-transaction:v1',0));
 lifecycle_event_id:=CASE WHEN TG_OP='DELETE' THEN OLD.event_id::text ELSE NEW.event_id::text END;
 FOR session_target IN
  SELECT DISTINCT admission.google_subject
  FROM orgmaster_contract.v_principal_lifecycle_targets_v2 target
  JOIN orgmaster_core.projed_principal_admissions admission
   ON admission.principal_id=target.principal_id
    AND admission.google_subject=target.principal_subject
    AND admission.status='active'
  WHERE target.event_id=lifecycle_event_id
   AND target.principal_issuer='https://accounts.google.com'
 LOOP
  IF to_regprocedure('projed_contract.invalidate_google_sessions_v1(text)') IS NULL THEN
   RAISE EXCEPTION 'PROJED_REVOCATION_CONTRACT_UNAVAILABLE';
  END IF;
  PERFORM projed_contract.invalidate_google_sessions_v1(session_target.google_subject);
 END LOOP;
 RETURN NULL;
END;
$body$;
REVOKE ALL ON FUNCTION orgmaster_core.invalidate_projed_lifecycle_delivery_sessions_v1() FROM PUBLIC;

CREATE TRIGGER projed_employee_lifecycle_delivery_sessions_v1
 AFTER INSERT OR UPDATE OR DELETE ON orgmaster_core.principal_lifecycle_delivery_v2
 FOR EACH ROW EXECUTE FUNCTION orgmaster_core.invalidate_projed_lifecycle_delivery_sessions_v1();

COMMIT;
