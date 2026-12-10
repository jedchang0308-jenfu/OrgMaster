-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core, orgmaster_contract
-- contract-impact: correct staging workload OIDC subjects for the existing v1 contract
-- compatibility: backward-compatible
-- governance-review: ORGMASTER/DEV-057, JENFU/DEV-024 test integration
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
          OR (version='dev024-staging-erp-admin-002' AND name='002_dev024_erp_administration_catalog.sql'))<>2
 THEN RAISE EXCEPTION 'STAGING_LIFECYCLE_WORKLOAD_TARGET_INVALID'; END IF;
END $target$;
SELECT pg_advisory_xact_lock(hashtext('dev024-staging-lifecycle-workloads'),hashtext(current_database()));

ALTER TABLE orgmaster_core.staging_schema_migrations DROP CONSTRAINT staging_migration_name_pair_v2;
ALTER TABLE orgmaster_core.staging_schema_migrations ADD CONSTRAINT staging_migration_name_pair_v3 CHECK (
 (version='dev024-staging-orgmaster-001' AND name='001_dev024_first_admin_employee.sql') OR
 (version='dev024-staging-erp-admin-002' AND name='002_dev024_erp_administration_catalog.sql') OR
 (version='dev024-staging-lifecycle-003' AND name='003_dev024_staging_lifecycle_workloads.sql'));

-- 031's production subjects were retained when the staging login names were
-- transformed. Read back both real staging service accounts before this apply.
-- The exact two existing bindings advance once; no new identity is created.
DO $binding$
DECLARE changed integer;
BEGIN
 UPDATE orgmaster_core.workload_principal_bindings binding
 SET provider_subject=expected.actual_subject,binding_version=binding.binding_version+1
 FROM (VALUES
  ('principal-workload:orgmaster-managed-identity-lifecycle','orgmaster','managed-identity-lifecycle',
   'dev010-stg-orgmaster-runtime@jenfu-platform-nonprod.iam','109928765105400231333','115705907875929824238'),
  ('principal-workload:platform-principal-lifecycle-invalidation','platform','principal-lifecycle-invalidation',
   'dev010-stg-platform-runtime@jenfu-platform-nonprod.iam','101029748006912113815','105366197582286091124')
 ) expected(principal_id,owner,purpose,db_login,old_subject,actual_subject)
 WHERE binding.principal_id=expected.principal_id AND binding.owner=expected.owner
  AND binding.purpose=expected.purpose AND binding.db_session_user=expected.db_login
  AND binding.provider_issuer='https://accounts.google.com'
  AND binding.provider_subject=expected.old_subject AND binding.binding_version=1 AND binding.enabled;
 GET DIAGNOSTICS changed=ROW_COUNT;
 IF changed<>2 THEN RAISE EXCEPTION 'STAGING_LIFECYCLE_WORKLOAD_PREDECESSOR_DRIFT'; END IF;
END $binding$;
