-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core
-- contract-impact: private revision-aware workspace snapshot reader for the staging OrgMaster runtime
-- compatibility: backward-compatible
-- governance-review: OrgMaster DEV-020 / Platform DEV-023
SET LOCAL ROLE jenfu_orgmaster_migrator;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';
DO $target$
BEGIN
  IF current_database() <> 'jenfu_stg'
    OR SESSION_USER::text <> 'dev010-stg-orgmaster-migrator@jenfu-platform-nonprod.iam'
    OR current_setting('server_version_num')::integer <> 170012
    OR shobj_description((SELECT oid FROM pg_database WHERE datname=current_database()), 'pg_database')
      IS DISTINCT FROM 'JENFU_ENVIRONMENT=staging;DEV=DEV-010;SLICE=N1C'
    OR NOT pg_has_role(SESSION_USER, 'jenfu_orgmaster_migrator', 'MEMBER')
    OR pg_has_role(SESSION_USER, 'jenfu_orgmaster_runtime', 'MEMBER')
  THEN RAISE EXCEPTION 'STAGING_WORKSPACE_TARGET_INVALID'; END IF;
END;
$target$;

-- Ledger extension
ALTER TABLE orgmaster_core.staging_schema_migrations DROP CONSTRAINT staging_migration_name_pair_v11;
ALTER TABLE orgmaster_core.staging_schema_migrations ADD CONSTRAINT staging_migration_name_pair_v12 CHECK (
 (version='dev024-staging-orgmaster-001' AND name='001_dev024_first_admin_employee.sql') OR
 (version='dev024-staging-erp-admin-002' AND name='002_dev024_erp_administration_catalog.sql') OR
 (version='dev024-staging-lifecycle-003' AND name='003_dev024_staging_lifecycle_workloads.sql') OR
 (version='dev024-staging-relationship-fence-004' AND name='004_dev024_projed_relationship_statement_fence.sql') OR
 (version='dev024-staging-managed-readiness-005' AND name='005_dev024_staging_managed_readiness.sql') OR
 (version='dev024-staging-mainline-006' AND name='006_dev024_mainline_20261210.sql') OR
 (version='dev024-staging-catalog-007' AND name='007_dev024_legacy_system_catalog_repair.sql') OR
 (version='dev024-staging-erp-visibility-008' AND name='008_dev024_erp_portal_visibility.sql') OR
 (version='dev023-staging-app-readers-009' AND name='009_dev023_staging_app_readers.sql') OR
 (version='dev023-staging-ai-login-010' AND name='010_dev023_staging_ai_login.sql') OR
 (version='dev023-staging-session-011' AND name='011_dev023_staging_session.sql') OR
 (version='dev023-staging-workspace-012' AND name='012_dev023_staging_workspace.sql'));

-- Reuse the complete, read-only 098 reader inside the staging owner transaction.
-- Revision metadata already changes atomically with payload in the fenced writer.
-- This reader adds no second persisted summary and no read-side writes. A process
-- validates cold/changed bodies once with the existing document parser, retaining
-- both valid and invalid results by immutable content hash. The manifest is small
-- and always returned; every row comes from the same active-batch snapshot.
CREATE FUNCTION orgmaster_core.read_workspace_summary_v1(p_known_revisions text[])
RETURNS TABLE (artifact_key text, artifact_kind text, revision text, payload jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog
AS $function$
  WITH active_batch AS MATERIALIZED (
    SELECT batch.id
      FROM orgmaster_core.persistence_authority authority
      JOIN orgmaster_core.persistence_batches batch
        ON batch.id = authority.active_batch_id AND batch.status = 'active'
     WHERE authority.singleton = true
  ), manifest AS MATERIALIZED (
    SELECT artifact.*
      FROM active_batch batch
      JOIN orgmaster_core.persistence_artifacts artifact ON artifact.batch_id = batch.id
     WHERE artifact.artifact_key = 'orgmaster-workspace.v1.json'
       AND artifact.artifact_kind = 'workspace-manifest'
  ), requested_keys AS MATERIALIZED (
    SELECT DISTINCT 'orgmaster-versions/' || (entry->>'id') || '.json' AS artifact_key
      FROM manifest
      CROSS JOIN LATERAL jsonb_array_elements(
        CASE WHEN jsonb_typeof(manifest.payload->'entries') = 'array'
          THEN manifest.payload->'entries' ELSE '[]'::jsonb END
      ) entry
     WHERE entry->>'id' ~ '^[A-Za-z0-9-]{1,80}$'
  )
  SELECT manifest.artifact_key, manifest.artifact_kind,
         trim(manifest.canonical_sha256), manifest.payload FROM manifest
  UNION ALL
  SELECT artifact.artifact_key, artifact.artifact_kind,
         trim(artifact.canonical_sha256),
         CASE WHEN trim(artifact.canonical_sha256) = ANY(coalesce(p_known_revisions, ARRAY[]::text[]))
           THEN NULL::jsonb ELSE artifact.payload END
    FROM active_batch batch
    JOIN requested_keys requested ON true
    JOIN orgmaster_core.persistence_artifacts artifact
      ON artifact.batch_id = batch.id AND artifact.artifact_key = requested.artifact_key;
$function$;
ALTER FUNCTION orgmaster_core.read_workspace_summary_v1(text[]) OWNER TO jenfu_orgmaster_migrator;
REVOKE ALL ON FUNCTION orgmaster_core.read_workspace_summary_v1(text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION orgmaster_core.read_workspace_summary_v1(text[]) TO jenfu_orgmaster_runtime;
