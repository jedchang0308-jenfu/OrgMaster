-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core, orgmaster_contract
-- contract-impact: consumes projed_contract.v_external_withdrawal_receipts_v1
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
  THEN RAISE EXCEPTION 'STAGING_WITHDRAWAL_TARGET_INVALID'; END IF;
END;
$target$;

-- Ledger extension
ALTER TABLE orgmaster_core.staging_schema_migrations DROP CONSTRAINT staging_migration_name_pair_v14;
ALTER TABLE orgmaster_core.staging_schema_migrations ADD CONSTRAINT staging_migration_name_pair_v15 CHECK (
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
 (version='dev023-staging-withdrawal-receipt-015' AND name='015_dev023_staging_withdrawal_receipt.sql'));

DO $preflight$
DECLARE
  receipt regclass := to_regclass('projed_contract.v_external_withdrawal_receipts_v1');
BEGIN
  IF NOT EXISTS (SELECT FROM orgmaster_core.staging_schema_migrations
    WHERE version='dev023-staging-fms-projection-014' AND name='014_dev023_staging_fms_projection.sql')
  THEN RAISE EXCEPTION 'STAGING_WITHDRAWAL_PREDECESSOR_REQUIRED'; END IF;
  IF receipt IS NULL OR NOT EXISTS (
    SELECT FROM pg_catalog.pg_attribute a JOIN pg_catalog.pg_class c ON c.oid=a.attrelid
    WHERE c.oid=receipt AND c.relkind='v' AND a.attname='request_id'
      AND a.atttypid='uuid'::regtype AND NOT a.attisdropped
  ) THEN RAISE EXCEPTION 'STAGING_WITHDRAWAL_VIEW_REQUIRED'; END IF;
  IF NOT has_table_privilege(current_user, receipt, 'SELECT')
  THEN RAISE EXCEPTION 'STAGING_WITHDRAWAL_SELECT_REQUIRED'; END IF;
  PERFORM request_id FROM projed_contract.v_external_withdrawal_receipts_v1 LIMIT 0;
END;
$preflight$;

-- An active grant must never be published as withdrawn while ProJet still
-- accepts the old sessions. Pending invitations confer no resource access.
CREATE FUNCTION orgmaster_core.require_projed_withdrawal_receipt_v1()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  IF to_regclass('projed_contract.v_external_withdrawal_receipts_v1') IS NULL THEN
    RAISE EXCEPTION 'PROJED_REVOCATION_CONTRACT_UNAVAILABLE';
  END IF;
  IF OLD.invitation_id IS DISTINCT FROM OLD.request_id::text OR NOT EXISTS (
    SELECT 1 FROM projed_contract.v_external_withdrawal_receipts_v1
    WHERE request_id=OLD.request_id
  ) THEN
    RAISE EXCEPTION 'EXTERNAL_CONFLICT';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION orgmaster_core.require_projed_withdrawal_receipt_v1() FROM PUBLIC;
CREATE TRIGGER require_projed_withdrawal_receipt_v1
BEFORE UPDATE OF status ON orgmaster_core.projed_external_requests_v1
FOR EACH ROW WHEN (OLD.status='ACTIVE' AND NEW.status='WITHDRAWN')
EXECUTE FUNCTION orgmaster_core.require_projed_withdrawal_receipt_v1();
