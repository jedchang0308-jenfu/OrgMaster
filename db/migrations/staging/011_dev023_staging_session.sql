-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core, orgmaster_contract
-- contract-impact: non-caching identity and session readers for the staging OrgMaster runtime
-- compatibility: backward-compatible
-- governance-review: OrgMaster DEV-057 / Platform DEV-023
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
  THEN RAISE EXCEPTION 'STAGING_AI_SESSION_TARGET_INVALID'; END IF;
END;
$target$;

-- Ledger extension
ALTER TABLE orgmaster_core.staging_schema_migrations DROP CONSTRAINT staging_migration_name_pair_v10;
ALTER TABLE orgmaster_core.staging_schema_migrations ADD CONSTRAINT staging_migration_name_pair_v11 CHECK (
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
 (version='dev023-staging-session-011' AND name='011_dev023_staging_session.sql'));

-- Preserve DEV-024's two legacy portal visibility paths. Only the native
-- runtime needs the 111 signature. Keep every matching candidate so that
-- the repository can reject ambiguous identities before making a session.
CREATE FUNCTION orgmaster_contract.read_orgmaster_session_principals_for_identity_v1(p_issuer text,p_subject text)
RETURNS SETOF orgmaster_contract.v_orgmaster_session_principals_v2
LANGUAGE sql STABLE STRICT SECURITY INVOKER SET search_path=pg_catalog AS $identity$
 SELECT account.* FROM orgmaster_contract.v_orgmaster_session_principals_v2 account
 WHERE account.principal_issuer=p_issuer AND account.principal_subject=p_subject;
$identity$;
REVOKE ALL ON FUNCTION orgmaster_contract.read_orgmaster_session_principals_for_identity_v1(text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION orgmaster_contract.read_orgmaster_session_principals_for_identity_v1(text,text) TO jenfu_orgmaster_runtime;

-- 101's uncached decision and live Platform epoch. No generation tables,
-- trigger changes, or positive-decision cache on this staging baseline.
CREATE FUNCTION orgmaster_core.read_session_admission_snapshot_v1(p_session uuid)
RETURNS TABLE(admission_valid boolean,principal_id text,auth_epoch bigint,revoked_before timestamptz)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $snapshot$
DECLARE session_row orgmaster_core.app_sessions%ROWTYPE;
  valid boolean:=false; candidates bigint; matching bigint;
BEGIN
  SELECT * INTO session_row FROM orgmaster_core.app_sessions WHERE id=p_session AND app_id='orgmaster';
  IF NOT FOUND THEN RETURN QUERY SELECT false,NULL::text,NULL::bigint,NULL::timestamptz; RETURN; END IF;
  IF session_row.revoked_at IS NOT NULL OR session_row.expires_at<=clock_timestamp()
  OR session_row.session_schema_version<>2 OR session_row.epoch_kind<>'principal' THEN
  RETURN QUERY SELECT false,state.principal_id,state.auth_epoch,state.revoked_before
    FROM platform_contract.read_principal_auth_state_v3(session_row.principal_id) state; RETURN;
  END IF;
  -- Canonical ambiguity is checked for the provider pair, not merely EXISTS
  -- for a previously selected Principal/Employee. A new conflicting alias
  -- must fail just as resolveActivePrincipal does.
  SELECT count(*),count(*) FILTER(WHERE account.principal_id=session_row.principal_id
    AND account.employee_id=session_row.employee_id AND account.employee_status='active'
    AND account.contract_version='orgmaster.session-principal.v2'
    AND account.mapping_version BETWEEN 1 AND 9007199254740991 AND account.published_at IS NOT NULL)
    INTO candidates,matching FROM orgmaster_contract.v_orgmaster_session_principals_v2 account
    WHERE account.principal_issuer=session_row.identity_issuer AND account.principal_subject=session_row.identity_subject;
  valid:=candidates=1 AND matching=1;
  -- This point reader remains live.
  -- Global logout/identity revocation does not rely on a local source trigger.
  RETURN QUERY SELECT valid,state.principal_id,state.auth_epoch,state.revoked_before
  FROM platform_contract.read_principal_auth_state_v3(session_row.principal_id) state;
END;
$snapshot$;
REVOKE ALL ON FUNCTION orgmaster_core.read_session_admission_snapshot_v1(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION orgmaster_core.read_session_admission_snapshot_v1(uuid) TO jenfu_orgmaster_runtime;
