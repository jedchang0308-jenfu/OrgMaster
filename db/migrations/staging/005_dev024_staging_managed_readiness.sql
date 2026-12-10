-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core, orgmaster_contract
-- contract-impact: additive staging managed-login readiness read for Platform migration
-- compatibility: backward-compatible
-- governance-review: ORGMASTER/JENFU DEV-024 staging identity admission
-- Staging-only forward migration; excluded from the production release manifest.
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
  OR (SELECT count(*) FROM orgmaster_core.staging_schema_migrations)<>4
  OR (SELECT count(*) FROM orgmaster_core.staging_schema_migrations WHERE
       (version='dev024-staging-orgmaster-001' AND name='001_dev024_first_admin_employee.sql') OR
       (version='dev024-staging-erp-admin-002' AND name='002_dev024_erp_administration_catalog.sql') OR
       (version='dev024-staging-lifecycle-003' AND name='003_dev024_staging_lifecycle_workloads.sql') OR
       (version='dev024-staging-relationship-fence-004' AND name='004_dev024_projed_relationship_statement_fence.sql'))<>4
  OR NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='orgmaster_core.staging_schema_migrations'::regclass
       AND conname='staging_migration_name_pair_v4' AND contype='c')
 THEN RAISE EXCEPTION 'STAGING_MANAGED_READINESS_TARGET_INVALID'; END IF;
END $target$;
SELECT pg_advisory_xact_lock(hashtext('dev024-staging-managed-readiness'),hashtext(current_database()));

ALTER TABLE orgmaster_core.staging_schema_migrations DROP CONSTRAINT staging_migration_name_pair_v4;
ALTER TABLE orgmaster_core.staging_schema_migrations ADD CONSTRAINT staging_migration_name_pair_v5 CHECK (
 (version='dev024-staging-orgmaster-001' AND name='001_dev024_first_admin_employee.sql') OR
 (version='dev024-staging-erp-admin-002' AND name='002_dev024_erp_administration_catalog.sql') OR
 (version='dev024-staging-lifecycle-003' AND name='003_dev024_staging_lifecycle_workloads.sql') OR
 (version='dev024-staging-relationship-fence-004' AND name='004_dev024_projed_relationship_statement_fence.sql') OR
 (version='dev024-staging-managed-readiness-005' AND name='005_dev024_staging_managed_readiness.sql'));

CREATE FUNCTION orgmaster_contract.read_managed_login_readiness_v1()
RETURNS TABLE(
 contract_version text,
 admission_enabled boolean,
 admission_revision bigint,
 required_consumer_ids text[],
 unverified_consumer_ids text[],
 pending_invalidation_count bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog
AS $function$
 WITH required AS (
  SELECT 'platform'::text AS application_id
  UNION SELECT 'orgmaster'::text
  UNION
  SELECT application_id FROM orgmaster_core.managed_identity_invalidation_applications
   WHERE status='active'
 ), admission AS (
  SELECT authority.admission_enabled,authority.revision
   FROM orgmaster_core.managed_identity_admission_authority authority WHERE authority.singleton=true
 ), preflight AS (
  SELECT result.pending_invalidation_count
   FROM orgmaster_core.read_managed_identity_activation_preflight_v1() result
 )
 SELECT 'orgmaster.managed-login-readiness.v1'::text,
  admission.admission_enabled,
  admission.revision,
  COALESCE((SELECT array_agg(required.application_id ORDER BY required.application_id) FROM required),ARRAY[]::text[]),
  COALESCE((SELECT array_agg(required.application_id ORDER BY required.application_id)
   FROM required
   WHERE NOT EXISTS (
    SELECT 1 FROM orgmaster_core.managed_identity_invalidation_applications app
    WHERE app.application_id=required.application_id AND app.status='active' AND app.support_state='verified'
   )),ARRAY[]::text[]),
  preflight.pending_invalidation_count::bigint
 FROM admission CROSS JOIN preflight;
$function$;
ALTER FUNCTION orgmaster_contract.read_managed_login_readiness_v1() OWNER TO jenfu_orgmaster_migrator;
REVOKE ALL ON FUNCTION orgmaster_contract.read_managed_login_readiness_v1() FROM PUBLIC,jenfu_orgmaster_runtime,jenfu_platform_runtime,jenfu_ai_pdm_runtime;
GRANT EXECUTE ON FUNCTION orgmaster_contract.read_managed_login_readiness_v1() TO jenfu_orgmaster_migrator,jenfu_platform_migrator;
