-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core, orgmaster_contract
-- contract-impact: orgmaster.principal-employee-relationship.v1
-- compatibility: additive
-- Existing explicit ProJED links remain valid.
-- governance-review: DEV-057 / ProJED DEV-139
BEGIN;
SET LOCAL ROLE jenfu_orgmaster_migrator;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';

-- One authority for administrative classification and login-time compilation.
-- Immutable personal Principals are related to employment, never rewritten.
CREATE FUNCTION orgmaster_contract.read_principal_employee_relationship_v1(p_principal text)
RETURNS TABLE(contract_version text,principal_id text,employee_id text,status text,
 relationship_source text,revision bigint,valid_until timestamptz,observed_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $body$
 WITH native AS MATERIALIZED (
  SELECT DISTINCT mapping.employee_id,mapping.mapping_version
  FROM orgmaster_contract.v_active_principal_mappings_v1 mapping
  WHERE mapping.principal_id=p_principal AND mapping.employee_status='active'
 ), confirmed AS MATERIALIZED (
  SELECT DISTINCT link.employee_id,link.revision
  FROM orgmaster_contract.v_projed_principal_admissions_v1 admission
  CROSS JOIN LATERAL orgmaster_contract.read_projed_employee_link_v1(p_principal,admission.google_subject) link
  WHERE admission.principal_id=p_principal AND link.status='ACTIVE'
 ), relationships AS (
  SELECT employee_id,mapping_version AS revision FROM native
  UNION ALL SELECT employee_id,revision FROM confirmed
 ), summary AS (
  SELECT count(DISTINCT employee_id) AS count,min(employee_id) AS employee_id,max(revision) AS revision FROM relationships
 ), deadlines AS (
  -- A future effective link can change or conflict with today's relationship.
  -- Bound the login snapshot by the next published start OR end boundary.
  SELECT min(boundary.at) AS valid_until
  FROM orgmaster_core.persistence_authority authority
  JOIN orgmaster_core.persistence_artifacts artifact ON artifact.batch_id=authority.active_batch_id
   AND artifact.artifact_key='orgmaster-governance.v3.json'
  CROSS JOIN LATERAL jsonb_array_elements(artifact.payload->'publishedVersions') version(value)
  CROSS JOIN LATERAL jsonb_array_elements(version.value#>'{policy,identityLinks}') link(value)
  CROSS JOIN LATERAL (VALUES ((link.value->>'validFrom')::timestamptz),
   ((link.value->>'validTo')::timestamptz)) boundary(at)
  WHERE authority.singleton AND version.value->>'id'=artifact.payload->>'activePolicyVersionId'
   AND link.value->>'principalId'=p_principal AND link.value->>'status'='active'
   AND boundary.at>CURRENT_TIMESTAMP
 )
 SELECT 'orgmaster.principal-employee-relationship.v1',p_principal,
  CASE WHEN summary.count=1 THEN summary.employee_id END,
  CASE WHEN summary.count=1 THEN 'ACTIVE' WHEN summary.count=0 THEN 'NONE' ELSE 'CONFLICT' END,
  CASE WHEN summary.count=1 THEN CASE WHEN EXISTS(SELECT FROM native) THEN 'CENTRAL' ELSE 'CONFIRMED_LINK' END END,
  summary.revision,CASE WHEN summary.count=1 THEN deadlines.valid_until END,transaction_timestamp()
 FROM summary CROSS JOIN deadlines;
$body$;
REVOKE ALL ON FUNCTION orgmaster_contract.read_principal_employee_relationship_v1(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION orgmaster_contract.read_principal_employee_relationship_v1(text) TO jenfu_orgmaster_runtime;
DO $acl$
BEGIN
 IF EXISTS(SELECT FROM pg_roles WHERE rolname='projed_runtime_disposable') THEN
  GRANT USAGE ON SCHEMA orgmaster_contract TO projed_runtime_disposable;
 END IF;
END $acl$;

CREATE FUNCTION orgmaster_contract.read_projed_employee_relationship_v1(p_principal text,p_google_subject text)
RETURNS TABLE(contract_version text,principal_id text,google_subject text,employee_id text,status text,
 relationship_source text,revision bigint,valid_until timestamptz,observed_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $body$
 SELECT 'orgmaster.projed-employee-relationship.v1',relationship.principal_id,admission.google_subject,
  relationship.employee_id,relationship.status,relationship.relationship_source,relationship.revision,
  relationship.valid_until,relationship.observed_at
 FROM orgmaster_contract.read_principal_employee_relationship_v1(p_principal) relationship
 JOIN orgmaster_core.projed_principal_admissions admission ON admission.principal_id=relationship.principal_id
  AND admission.google_subject=p_google_subject AND admission.status='active'
 JOIN orgmaster_core.principal_subjects_v2 pair ON pair.principal_id=admission.principal_id
  AND pair.principal_issuer='https://accounts.google.com' AND pair.principal_subject=admission.google_subject;
$body$;
REVOKE ALL ON FUNCTION orgmaster_contract.read_projed_employee_relationship_v1(text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION orgmaster_contract.read_projed_employee_relationship_v1(text,text) TO jenfu_orgmaster_runtime;
DO $acl$
BEGIN
 IF EXISTS(SELECT FROM pg_roles WHERE rolname='projed_runtime_disposable') THEN
  GRANT EXECUTE ON FUNCTION orgmaster_contract.read_projed_employee_relationship_v1(text,text) TO projed_runtime_disposable;
 END IF;
END $acl$;

-- Same transaction and app mutex as login completion. Compare effective
-- employment, not revisions/display changes, and invalidate only changed people.
-- Depth-scoped snapshots preserve nested owner statements without a cache table.
CREATE FUNCTION orgmaster_core.fence_projed_employee_relationships_v1()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $body$
DECLARE snapshot_key text:='orgmaster.employee_relationship_before_'||pg_trigger_depth()::text;
 before_state jsonb; after_state jsonb; target record;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('projed:runtime-transaction:v1',0));
 SELECT COALESCE(jsonb_object_agg(admission.google_subject,jsonb_build_object(
  'principalId',admission.principal_id,'employeeId',relationship.employee_id,
  'status',relationship.status,'validUntil',relationship.valid_until)),'{}'::jsonb)
 INTO after_state FROM orgmaster_core.projed_principal_admissions admission
 CROSS JOIN LATERAL orgmaster_contract.read_principal_employee_relationship_v1(admission.principal_id) relationship
 WHERE admission.status='active';
 IF TG_WHEN='BEFORE' THEN
  PERFORM set_config(snapshot_key,after_state::text,true);
 ELSE
  before_state:=nullif(current_setting(snapshot_key,true),'')::jsonb;
  IF before_state IS NULL THEN RAISE EXCEPTION 'PROJED_EMPLOYEE_RELATIONSHIP_FENCE_MISSING'; END IF;
  FOR target IN SELECT COALESCE(prior_entry.key,current_entry.key) AS subject
   FROM jsonb_each(before_state) prior_entry FULL JOIN jsonb_each(after_state) current_entry USING(key)
   WHERE prior_entry.value IS DISTINCT FROM current_entry.value
  LOOP
   IF to_regprocedure('projed_contract.invalidate_google_sessions_v1(text)') IS NULL THEN
    RAISE EXCEPTION 'PROJED_REVOCATION_CONTRACT_UNAVAILABLE';
   END IF;
   PERFORM projed_contract.invalidate_google_sessions_v1(target.subject);
  END LOOP;
  PERFORM set_config(snapshot_key,'',true);
 END IF;
 RETURN NULL;
END;
$body$;
REVOKE ALL ON FUNCTION orgmaster_core.fence_projed_employee_relationships_v1() FROM PUBLIC;
DO $triggers$
DECLARE relation text;
BEGIN
 FOREACH relation IN ARRAY ARRAY['persistence_artifacts','persistence_authority','persistence_batches',
  'managed_daily_identities','managed_identity_observations','managed_identity_admission_authority',
  'managed_identity_lifecycle_outbox','principal_lifecycle_delivery_v2'] LOOP
  EXECUTE format('CREATE TRIGGER projed_employee_relationship_before_v1 BEFORE INSERT OR UPDATE OR DELETE ON orgmaster_core.%I FOR EACH STATEMENT EXECUTE FUNCTION orgmaster_core.fence_projed_employee_relationships_v1()',relation);
  EXECUTE format('CREATE TRIGGER projed_employee_relationship_after_v1 AFTER INSERT OR UPDATE OR DELETE ON orgmaster_core.%I FOR EACH STATEMENT EXECUTE FUNCTION orgmaster_core.fence_projed_employee_relationships_v1()',relation);
 END LOOP;
END $triggers$;
-- Invalidate pre-upgrade employee snapshots once, without touching identities,
-- memberships, roles, tasks, records or invitations. Re-login compiles normally.
DO $upgrade$
DECLARE subject text;
BEGIN
 FOR subject IN SELECT DISTINCT admission.google_subject
  FROM orgmaster_core.projed_principal_admissions admission
  CROSS JOIN LATERAL orgmaster_contract.read_principal_employee_relationship_v1(admission.principal_id) relationship
  WHERE admission.status='active' AND relationship.status='ACTIVE'
 LOOP
  IF to_regprocedure('projed_contract.invalidate_google_sessions_v1(text)') IS NULL THEN
   RAISE EXCEPTION 'PROJED_REVOCATION_CONTRACT_UNAVAILABLE';
  END IF;
  PERFORM projed_contract.invalidate_google_sessions_v1(subject);
 END LOOP;
END $upgrade$;
COMMIT;
