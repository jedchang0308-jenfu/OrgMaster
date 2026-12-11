-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core, orgmaster_contract
-- contract-impact: isolate current relationship snapshots per statement trigger event
-- compatibility: backward-compatible
-- governance-review: ORGMASTER/DEV-057, JENFU/DEV-024 staging first administrator
-- Staging-only forward repair; applied 088 and 001 remain immutable.
SET LOCAL ROLE jenfu_orgmaster_migrator;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';

DO $target$
BEGIN
 IF current_database()<>'jenfu_stg'
  OR SESSION_USER::text<>'dev010-stg-orgmaster-migrator@jenfu-platform-nonprod.iam'
  OR current_setting('server_version_num')::integer<>170010
  OR shobj_description((SELECT oid FROM pg_database WHERE datname=current_database()),'pg_database')
     IS DISTINCT FROM 'JENFU_ENVIRONMENT=staging;DEV=DEV-010;SLICE=N1C'
  OR (SELECT count(*) FROM orgmaster_core.staging_schema_migrations
       WHERE (version='dev024-staging-orgmaster-001' AND name='001_dev024_first_admin_employee.sql')
          OR (version='dev024-staging-erp-admin-002' AND name='002_dev024_erp_administration_catalog.sql')
          OR (version='dev024-staging-lifecycle-003' AND name='003_dev024_staging_lifecycle_workloads.sql'))<>3
 THEN RAISE EXCEPTION 'STAGING_RELATIONSHIP_FENCE_TARGET_INVALID'; END IF;
END $target$;
SELECT pg_advisory_xact_lock(hashtext('dev024-staging-relationship-fence'),hashtext(current_database()));

ALTER TABLE orgmaster_core.staging_schema_migrations DROP CONSTRAINT staging_migration_name_pair_v3;
ALTER TABLE orgmaster_core.staging_schema_migrations ADD CONSTRAINT staging_migration_name_pair_v4 CHECK (
 (version='dev024-staging-orgmaster-001' AND name='001_dev024_first_admin_employee.sql') OR
 (version='dev024-staging-erp-admin-002' AND name='002_dev024_erp_administration_catalog.sql') OR
 (version='dev024-staging-lifecycle-003' AND name='003_dev024_staging_lifecycle_workloads.sql') OR
 (version='dev024-staging-relationship-fence-004' AND name='004_dev024_projed_relationship_statement_fence.sql'));

-- An UPSERT invokes both INSERT and UPDATE statement triggers at the same
-- depth. The previous key let the UPDATE AFTER event consume INSERT's snapshot.
-- Relation + operation distinguish those events; nested trigger statements
-- have a greater pg_trigger_depth(), including the same relation/operation.
-- Only the key changes. Keep mutex, qualification, comparison, native session
-- invalidation, missing-snapshot refusal, cleanup, function OID and ACL intact.
DO $fence$
DECLARE body text:=pg_get_functiondef('orgmaster_core.fence_projed_employee_relationships_v1()'::regprocedure);
 needle constant text:='DECLARE snapshot_key text:=''orgmaster.employee_relationship_before_''||pg_trigger_depth()::text;';
 replacement constant text:='DECLARE snapshot_key text:=''orgmaster.employee_relationship_before_''||TG_RELID::text||''_''||TG_OP||''_''||pg_trigger_depth()::text;';
BEGIN
 IF length(body)-length(replace(body,needle,''))<>length(needle)
  OR strpos(body,replacement)<>0
  OR strpos(body,'PROJED_EMPLOYEE_RELATIONSHIP_FENCE_MISSING')=0
  OR strpos(body,'PERFORM projed_contract.invalidate_google_sessions_v1(target.subject);')=0
 THEN RAISE EXCEPTION 'STAGING_RELATIONSHIP_FENCE_PREDECESSOR_DRIFT'; END IF;
 EXECUTE replace(body,needle,replacement);
END $fence$;
