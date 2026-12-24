-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core, orgmaster_contract
-- contract-impact: orgmaster.projed-external-notification-readback.v1
-- compatibility: backward-compatible
-- governance-review: OrgMaster DEV-074 / Platform DEV-023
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
  THEN RAISE EXCEPTION 'STAGING_NOTIFICATION_TARGET_INVALID'; END IF;
END;
$target$;

-- Ledger extension
ALTER TABLE orgmaster_core.staging_schema_migrations DROP CONSTRAINT staging_migration_name_pair_v12;
ALTER TABLE orgmaster_core.staging_schema_migrations ADD CONSTRAINT staging_migration_name_pair_v13 CHECK (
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
 (version='dev023-staging-notification-013' AND name='013_dev023_staging_notification.sql'));

-- Same readback as 123, retaining 069's Google-only workload predicate.
CREATE FUNCTION orgmaster_contract.read_projed_external_notification_v1(p_request jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE source orgmaster_core.projed_external_requests_v1%ROWTYPE; action text:=p_request->>'action';
 notification_id text:=p_request->>'requestId'; evidence_kind text; notification_hash text; expected_keys text[];
BEGIN
 IF NOT EXISTS(SELECT 1 FROM orgmaster_core.workload_principal_bindings binding
  JOIN orgmaster_core.principal_publication_permissions permission ON permission.principal_id=binding.principal_id
  WHERE binding.db_session_user=SESSION_USER::text AND binding.owner='orgmaster' AND binding.enabled
  AND binding.provider_issuer='https://accounts.google.com' AND length(binding.provider_subject)>0
  AND permission.enabled AND permission.purpose='projed-principal-publication')
 THEN RAISE EXCEPTION 'EXTERNAL_EXECUTOR_INVALID'; END IF;
 IF p_request->>'contractVersion' IS DISTINCT FROM 'orgmaster.projed-external-qualification.v1'
  OR action IS NULL OR action NOT IN('submit','bind','withdraw')
  OR notification_id IS NULL OR notification_id !~* '^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$'
 THEN RAISE EXCEPTION 'EXTERNAL_REQUEST_INVALID'; END IF;
 expected_keys:=ARRAY['contractVersion','action','requestId']||CASE action
  WHEN 'submit' THEN ARRAY['invitationId','inviterPrincipalId','boardId','role','expiresAt','contactEmail','company','note']
  WHEN 'bind' THEN ARRAY['principalId','googleSubject'] ELSE ARRAY[]::text[] END;
 IF jsonb_typeof(p_request)<>'object' OR NOT(p_request ?& expected_keys)
  OR (SELECT count(*) FROM jsonb_object_keys(p_request))<>cardinality(expected_keys)
  OR EXISTS(SELECT 1 FROM jsonb_each(p_request) field WHERE jsonb_typeof(field.value)<>'string')
 THEN RAISE EXCEPTION 'EXTERNAL_REQUEST_INVALID'; END IF;
 SELECT * INTO source FROM orgmaster_core.projed_external_requests_v1 r WHERE r.request_id=notification_id::uuid;
 IF FOUND THEN
  IF action='submit' AND source.original_request=p_request THEN evidence_kind:='immutable_original_request';
  ELSIF action='bind' AND source.principal_id IS NOT NULL AND source.principal_id=p_request->>'principalId'
    AND source.google_subject=p_request->>'googleSubject' THEN evidence_kind:='once_bound_identity';
  ELSIF action='withdraw' AND source.status='WITHDRAWN' THEN evidence_kind:='irreversible_withdrawal'; END IF;
 END IF;
 IF evidence_kind IS NULL THEN
  RETURN jsonb_build_object('contractVersion','orgmaster.projed-external-qualification.v1','requestId',notification_id,'action',action,'state','unknown');
 END IF;
 notification_hash:=orgmaster_core.administration_sha256_v1(p_request);
 RETURN jsonb_build_object('contractVersion','orgmaster.projed-external-qualification.v1','requestId',notification_id,'action',action,'state','received',
  'evidenceId','orgmaster.projed-external-notification:'||notification_id||':'||action||':'||notification_hash,
  'notificationSha256',notification_hash,'evidenceKind',evidence_kind);
END $fn$;
REVOKE ALL ON FUNCTION orgmaster_contract.read_projed_external_notification_v1(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION orgmaster_contract.read_projed_external_notification_v1(jsonb) TO jenfu_orgmaster_runtime;
