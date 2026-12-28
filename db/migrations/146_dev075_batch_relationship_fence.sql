-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core, orgmaster_contract
-- contract-impact: batch the existing ProJet revocation snapshot without changing grants
-- compatibility: backward-compatible
-- governance-review: DEV-075
BEGIN;
SET LOCAL ROLE jenfu_orgmaster_migrator;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';

-- Replace the snapshot read only. Keep the mutex, nested/upsert snapshot keys,
-- before/after comparison, missing-proof rejection and one invalidation per subject.
DO $fence$
DECLARE
 body text:=replace(pg_get_functiondef('orgmaster_core.fence_projed_employee_relationships_v1()'::regprocedure),E'\r\n',E'\n');
 old_read constant text:=$old$SELECT COALESCE(jsonb_object_agg(admission.google_subject,jsonb_build_object(
  'principalId',admission.principal_id,'employeeId',relationship.employee_id,
  'status',relationship.status,'validUntil',relationship.valid_until)),'{}'::jsonb)
 INTO after_state FROM orgmaster_core.projed_principal_admissions admission
 CROSS JOIN LATERAL orgmaster_contract.read_principal_employee_relationship_v1(admission.principal_id) relationship
 WHERE admission.status='active';$old$;
 new_read constant text:=$new$WITH active AS MATERIALIZED (
  SELECT google_subject,principal_id FROM orgmaster_core.projed_principal_admissions WHERE status='active'
 ), relationships AS MATERIALIZED (
  SELECT * FROM orgmaster_contract.read_principal_employee_relationships_v1(ARRAY(SELECT DISTINCT principal_id FROM active))
 )
 SELECT CASE WHEN count(*)=count(relationship.principal_id) AND count(*)=(SELECT count(*) FROM active)
 THEN COALESCE(jsonb_object_agg(admission.google_subject,jsonb_build_object(
  'principalId',admission.principal_id,'employeeId',relationship.employee_id,
  'status',relationship.status,'validUntil',relationship.valid_until)),'{}'::jsonb) END
 INTO after_state FROM active admission LEFT JOIN relationships relationship USING(principal_id);
 IF after_state IS NULL THEN RAISE EXCEPTION 'PROJED_EMPLOYEE_RELATIONSHIP_BATCH_INCOMPLETE'; END IF;$new$;
BEGIN
 IF to_regprocedure('orgmaster_contract.read_principal_employee_relationships_v1(text[])') IS NULL
  OR length(body)-length(replace(body,old_read,''))<>length(old_read)
  OR strpos(body,'TG_RELID::text')=0 OR strpos(body,'TG_OP')=0
  OR strpos(body,'projed:runtime-transaction:v1')=0
  OR strpos(body,'PROJED_EMPLOYEE_RELATIONSHIP_FENCE_MISSING')=0
  OR strpos(body,'PERFORM projed_contract.invalidate_google_sessions_v1(target.subject);')=0
 THEN RAISE EXCEPTION 'PROJED_RELATIONSHIP_BATCH_PREDECESSOR_DRIFT'; END IF;
 EXECUTE replace(body,old_read,new_read);
END;
$fence$;
COMMIT;
