-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core, orgmaster_contract
-- contract-impact: stage isolated ERP readers without cutting over the v1 consumer
-- compatibility: backward-compatible
-- governance-review: OrgMaster DEV-075 / Platform DEV-023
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
  THEN RAISE EXCEPTION 'STAGING_ERP_READERS_TARGET_INVALID'; END IF;
  IF (SELECT count(*) FROM orgmaster_core.staging_schema_migrations) <> 25
    OR NOT EXISTS (SELECT FROM orgmaster_core.staging_schema_migrations WHERE version='dev075-staging-admin-reader-025')
  THEN RAISE EXCEPTION 'STAGING_ERP_READERS_LEDGER_DRIFT'; END IF;
END;
$target$;

-- Ledger extension
ALTER TABLE orgmaster_core.staging_schema_migrations DROP CONSTRAINT staging_migration_name_pair_v25;
ALTER TABLE orgmaster_core.staging_schema_migrations ADD CONSTRAINT staging_migration_name_pair_v26 CHECK (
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
 (version='dev023-staging-workspace-012' AND name='012_dev023_staging_workspace.sql') OR
 (version='dev023-staging-notification-013' AND name='013_dev023_staging_notification.sql') OR
 (version='dev023-staging-fms-projection-014' AND name='014_dev023_staging_fms_projection.sql') OR
 (version='dev023-staging-withdrawal-receipt-015' AND name='015_dev023_staging_withdrawal_receipt.sql') OR
 (version='dev023-staging-release-016' AND name='016_dev023_staging_release_jfs9001.sql') OR
 (version='dev023-staging-scoped-login-017' AND name='017_dev023_staging_scoped_login.sql') OR
 (version='dev075-staging-login-plans-018' AND name='018_dev075_staging_login_plans.sql') OR
 (version='dev075-staging-governance-019' AND name='019_dev075_staging_current_governance.sql') OR
 (version='dev075-staging-portal-020' AND name='020_dev075_staging_portal_readers.sql') OR
 (version='dev075-staging-pdm-021' AND name='021_dev075_staging_pdm_readers.sql') OR
 (version='dev075-staging-relationship-022' AND name='022_dev075_staging_relationship_fence.sql') OR
 (version='dev075-staging-directory-023' AND name='023_dev075_staging_user_directory.sql') OR
 (version='dev075-staging-portal-admin-024' AND name='024_dev075_staging_portal_admin.sql') OR
 (version='dev075-staging-admin-reader-025' AND name='025_dev075_staging_admin_reader.sql') OR
 (version='dev075-staging-erp-readers-026' AND name='026_dev075_staging_erp_readers.sql'));

-- Compile with scripts/lib/dev075-staging-governance.mjs. A bare SQL file
-- cannot advance the ledger or silently omit its required owner sources.
DO $$ BEGIN RAISE EXCEPTION 'STAGING_ERP_READERS_REQUIRES_OWNER_BUNDLE'; END $$;
