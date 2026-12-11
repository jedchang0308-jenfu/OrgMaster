-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core, orgmaster_contract
-- contract-impact: preserve final-state transaction fences with scoped reads
-- compatibility: backward-compatible
-- governance-review: DEV-057 / DEV-070
BEGIN;
SET LOCAL ROLE jenfu_orgmaster_migrator;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';

-- Enumerate a superset of current appointments, including future, retired and
-- otherwise ineligible grants. Existing fence rows remain a separate UNION so
-- removed appointments are still reconciled. Only the canonical evaluator
-- decides whether each candidate currently has access.
CREATE FUNCTION orgmaster_core.read_administration_fence_candidates_v1(p_app text)
RETURNS TABLE(principal_id text)
LANGUAGE sql STABLE STRICT SECURITY DEFINER SET search_path=pg_catalog AS $candidates$
 SELECT DISTINCT grant_row->>'principalId'
 FROM (SELECT orgmaster_core.read_administration_publication_v1() payload) publication
 CROSS JOIN LATERAL jsonb_path_query(
   COALESCE(publication.payload#>'{policy,administration,grants}','[]'::jsonb),
   '$[*] ? (@.applicationId == $app)',jsonb_build_object('app',p_app)) grant_row
 WHERE p_app IN ('projed','grease-trap') AND btrim(grant_row->>'principalId')<>'';
$candidates$;
REVOKE ALL ON FUNCTION orgmaster_core.read_administration_fence_candidates_v1(text) FROM PUBLIC;

CREATE FUNCTION orgmaster_core.read_grease_fence_roles_for_principal_v1(p_principal text)
RETURNS SETOF orgmaster_core.v_grease_trap_effective_roles_v2
LANGUAGE sql STABLE STRICT SECURITY DEFINER SET search_path=pg_catalog AS $roles$
 WITH employee AS MATERIALIZED (
   SELECT DISTINCT account.employee_id
   FROM orgmaster_core.read_ai_pdm_principal_accounts_v1(p_principal,NULL,NULL,false) account
   WHERE account.principal_id=p_principal AND account.employee_id IS NOT NULL
 )
 SELECT role.* FROM employee CROSS JOIN LATERAL
   orgmaster_core.read_grease_trap_roles_for_principal_v1(p_principal,employee.employee_id) role;
$roles$;
REVOKE ALL ON FUNCTION orgmaster_core.read_grease_fence_roles_for_principal_v1(text) FROM PUBLIC;

CREATE FUNCTION orgmaster_core.read_grease_fence_grants_for_principal_v1(p_principal text)
RETURNS SETOF orgmaster_core.v_grease_trap_effective_grants_v1
LANGUAGE sql STABLE STRICT SECURITY DEFINER SET search_path=pg_catalog AS $grants$
 SELECT principal_id,employee_id,max(assignment_version),
   CASE WHEN count(valid_until)=count(*) THEN max(valid_until) END,identities
 FROM orgmaster_core.read_grease_fence_roles_for_principal_v1(p_principal)
 GROUP BY principal_id,employee_id,identities;
$grants$;
REVOKE ALL ON FUNCTION orgmaster_core.read_grease_fence_grants_for_principal_v1(text) FROM PUBLIC;

-- Replace only the candidate/source reads. Keep the existing final-state
-- comparison, per-person lock, recheck, consumer revocation and fence writes.
DO $fences$
DECLARE body text; prior text;
BEGIN
 body:=pg_get_functiondef('orgmaster_core.refresh_projed_administrator_fences_v1()'::regprocedure);
 prior:='FOR target IN SELECT principal_id FROM orgmaster_contract.v_projed_application_administrators_v1';
 IF (length(body)-length(replace(body,prior,'')))/length(prior)<>1 THEN
   RAISE EXCEPTION 'PROJED_FENCE_CANDIDATE_PREDECESSOR_DRIFT'; END IF;
 body:=replace(body,prior,'FOR target IN SELECT principal_id FROM orgmaster_core.read_administration_fence_candidates_v1(''projed'')');
 prior:='FROM orgmaster_contract.v_projed_application_administrators_v1';
 IF (length(body)-length(replace(body,prior,'')))/length(prior)<>1 THEN
   RAISE EXCEPTION 'PROJED_FENCE_SNAPSHOT_PREDECESSOR_DRIFT'; END IF;
 body:=replace(body,prior,'FROM orgmaster_contract.read_projed_application_administrators_v1(target.principal_id,NULL)');
 EXECUTE body;

 body:=pg_get_functiondef('orgmaster_core.refresh_grease_trap_fences_v1()'::regprocedure);
 prior:='SELECT principal_id FROM orgmaster_contract.v_application_administrator_effective_grants_v2 WHERE application_id=''grease-trap''';
 IF (length(body)-length(replace(body,prior,'')))/length(prior)<>1 THEN
   RAISE EXCEPTION 'GREASE_FENCE_CANDIDATE_PREDECESSOR_DRIFT'; END IF;
 body:=replace(body,prior,'SELECT principal_id FROM orgmaster_core.read_administration_fence_candidates_v1(''grease-trap'')');
 prior:='FROM orgmaster_core.v_grease_trap_effective_grants_v1 grant_row';
 IF (length(body)-length(replace(body,prior,'')))/length(prior)<>2 THEN
   RAISE EXCEPTION 'GREASE_FENCE_SNAPSHOT_PREDECESSOR_DRIFT'; END IF;
 body:=replace(body,prior,'FROM orgmaster_core.read_grease_fence_grants_for_principal_v1(target.principal_id) grant_row');
 prior:='FROM orgmaster_core.v_grease_trap_effective_roles_v2 role';
 IF (length(body)-length(replace(body,prior,'')))/length(prior)<>2 THEN
   RAISE EXCEPTION 'GREASE_FENCE_ROLE_PREDECESSOR_DRIFT'; END IF;
 body:=replace(body,prior,'FROM orgmaster_core.read_grease_fence_roles_for_principal_v1(target.principal_id) role');
 EXECUTE body;
END;
$fences$;

-- These two App fences use delivery.event_id and status <> 'completed'.
-- Claim/retry lease metadata, including pending -> processing, cannot change
-- their snapshots. Match the existing 089 completion-boundary rule while
-- retaining INSERT, DELETE, event replacement and both completion directions.
DO $delivery_predecessor$
BEGIN
 IF (SELECT count(*) FROM pg_trigger WHERE
   tgrelid='orgmaster_core.principal_lifecycle_delivery_v2'::regclass AND NOT tgisinternal
   AND tgtype=28 AND tgenabled='O' AND (
     (tgname='grease_trap_identity_fence' AND tgfoid='orgmaster_core.sync_grease_trap_fences_v1()'::regprocedure)
     OR (tgname='projed_administrator_source_fence' AND tgfoid='orgmaster_core.queue_projed_administrator_fences_v1()'::regprocedure)
   ))<>2 THEN RAISE EXCEPTION 'LIFECYCLE_FENCE_TRIGGER_PREDECESSOR_DRIFT'; END IF;
END;
$delivery_predecessor$;
DROP TRIGGER grease_trap_identity_fence ON orgmaster_core.principal_lifecycle_delivery_v2;
CREATE TRIGGER grease_trap_identity_fence AFTER INSERT OR DELETE
 ON orgmaster_core.principal_lifecycle_delivery_v2 FOR EACH STATEMENT
 EXECUTE FUNCTION orgmaster_core.sync_grease_trap_fences_v1();
CREATE TRIGGER grease_trap_identity_delivery_update_fence AFTER UPDATE
 ON orgmaster_core.principal_lifecycle_delivery_v2 FOR EACH ROW
 WHEN (OLD.event_id IS DISTINCT FROM NEW.event_id OR
   (OLD.status='completed') IS DISTINCT FROM (NEW.status='completed'))
 EXECUTE FUNCTION orgmaster_core.sync_grease_trap_fences_v1();
DROP TRIGGER projed_administrator_source_fence ON orgmaster_core.principal_lifecycle_delivery_v2;
CREATE TRIGGER projed_administrator_source_fence AFTER INSERT OR DELETE
 ON orgmaster_core.principal_lifecycle_delivery_v2 FOR EACH STATEMENT
 EXECUTE FUNCTION orgmaster_core.queue_projed_administrator_fences_v1();
CREATE TRIGGER projed_administrator_delivery_update_fence AFTER UPDATE
 ON orgmaster_core.principal_lifecycle_delivery_v2 FOR EACH ROW
 WHEN (OLD.event_id IS DISTINCT FROM NEW.event_id OR
   (OLD.status='completed') IS DISTINCT FROM (NEW.status='completed'))
 EXECUTE FUNCTION orgmaster_core.queue_projed_administrator_fences_v1();
COMMIT;
