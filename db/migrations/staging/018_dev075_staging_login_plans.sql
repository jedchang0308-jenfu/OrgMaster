-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core, orgmaster_contract
-- contract-impact: login plan settings and private release notice only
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
  THEN RAISE EXCEPTION 'STAGING_LOGIN_PLANS_TARGET_INVALID'; END IF;
  IF (SELECT count(*) FROM orgmaster_core.staging_schema_migrations) <> 17
    OR NOT EXISTS (SELECT FROM orgmaster_core.staging_schema_migrations WHERE version='dev023-staging-scoped-login-017')
  THEN RAISE EXCEPTION 'STAGING_LOGIN_PLANS_LEDGER_DRIFT'; END IF;
END;
$target$;

-- Ledger extension
ALTER TABLE orgmaster_core.staging_schema_migrations DROP CONSTRAINT staging_migration_name_pair_v17;
ALTER TABLE orgmaster_core.staging_schema_migrations ADD CONSTRAINT staging_migration_name_pair_v18 CHECK (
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
 (version='dev075-staging-login-plans-018' AND name='018_dev075_staging_login_plans.sql'));

-- Match the two function-local planner settings without replacing any reader.
DO $accounts_plan$
DECLARE target regprocedure:='orgmaster_core.evaluate_pdm_accounts_v1(text,text,text,boolean,timestamptz,boolean)'::regprocedure;
BEGIN
 IF NOT EXISTS(SELECT FROM pg_proc p JOIN pg_language l ON l.oid=p.prolang
   WHERE p.oid=target AND pg_get_userbyid(p.proowner)='jenfu_orgmaster_migrator'
     AND l.lanname='sql' AND p.prosecdef AND p.provolatile='s'
     AND 'search_path=pg_catalog'=ANY(p.proconfig)
     AND NOT EXISTS(SELECT FROM unnest(p.proconfig) setting WHERE setting LIKE 'plan_cache_mode=%'))
 THEN RAISE EXCEPTION 'DEV057_ACCOUNTS_PLAN_PREDECESSOR_DRIFT'; END IF;
 ALTER FUNCTION orgmaster_core.evaluate_pdm_accounts_v1(text,text,text,boolean,timestamptz,boolean)
   SET plan_cache_mode=force_custom_plan;
END;
$accounts_plan$;
DO $mapping_plan$
BEGIN
 IF NOT EXISTS (SELECT FROM pg_proc p JOIN pg_language l ON l.oid=p.prolang
   WHERE p.oid='orgmaster_core.read_employee_mapping_candidates_v1(text,timestamptz,boolean)'::regprocedure
     AND pg_get_userbyid(p.proowner)='jenfu_orgmaster_migrator'
     AND l.lanname='sql' AND p.prosecdef AND p.provolatile='s'
     AND 'search_path=pg_catalog'=ANY(p.proconfig)
     AND NOT EXISTS(SELECT FROM unnest(p.proconfig) setting WHERE setting LIKE 'join_collapse_limit=%'))
 THEN RAISE EXCEPTION 'STAGING_MAPPING_PLAN_PREDECESSOR_DRIFT'; END IF;
END;
$mapping_plan$;
ALTER FUNCTION orgmaster_core.read_employee_mapping_candidates_v1(text,timestamptz,boolean)
  SET join_collapse_limit=4;

-- Identical to owner migration 142. No active notice and no runtime writes.
CREATE TABLE orgmaster_core.release_notice_v1 (
  singleton boolean PRIMARY KEY CHECK (singleton),
  generation bigint NOT NULL CHECK (generation >= 0),
  owner_ref text CHECK (owner_ref ~ '^[a-f0-9]{64}$'),
  event_id uuid,
  scope text CHECK (scope IN ('all','writes')),
  starts_at timestamptz,
  updated_at timestamptz NOT NULL,
  expires_at timestamptz,
  CHECK ((owner_ref IS NULL AND event_id IS NULL AND expires_at IS NULL AND scope IS NULL AND starts_at IS NULL)
      OR (owner_ref IS NOT NULL AND event_id IS NOT NULL AND scope IS NOT NULL AND starts_at IS NOT NULL
          AND expires_at IS NOT NULL AND starts_at < expires_at AND expires_at > updated_at
          AND expires_at <= updated_at + interval '24 hours'))
);
INSERT INTO orgmaster_core.release_notice_v1(singleton,generation,updated_at) VALUES (true,0,clock_timestamp());
REVOKE ALL ON orgmaster_core.release_notice_v1 FROM PUBLIC, jenfu_orgmaster_runtime;
GRANT SELECT (event_id,scope,starts_at,updated_at,expires_at) ON orgmaster_core.release_notice_v1 TO jenfu_orgmaster_runtime;
