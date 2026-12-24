-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core, orgmaster_contract
-- contract-impact: orgmaster FMS v5 inherited platform administrator read projection
-- compatibility: backward-compatible
-- governance-review: OrgMaster DEV-070 / Platform DEV-023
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
  THEN RAISE EXCEPTION 'STAGING_FMS_PROJECTION_TARGET_INVALID'; END IF;
END;
$target$;

-- Ledger extension
ALTER TABLE orgmaster_core.staging_schema_migrations DROP CONSTRAINT staging_migration_name_pair_v13;
ALTER TABLE orgmaster_core.staging_schema_migrations ADD CONSTRAINT staging_migration_name_pair_v14 CHECK (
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
 (version='dev023-staging-fms-projection-014' AND name='014_dev023_staging_fms_projection.sql'));

-- v5 FMS proofs require matching protected catalog operations. Index rows
-- contain direct grants only. Overlay the inherited grant on the read path,
-- keeping the artifact, existing employee checks and catalog predicates intact.
CREATE FUNCTION orgmaster_core.fms_login_admin_v1(p_principal text,p_at timestamptz)
RETURNS SETOF jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT grant_payload FROM orgmaster_core.super_admin_for_app_v1(p_principal,'financial-management-system')
 WHERE (grant_payload->>'validFrom')::timestamptz<=p_at;
$$;
REVOKE ALL ON FUNCTION orgmaster_core.fms_login_admin_v1(text,timestamptz) FROM PUBLIC;
DO $fms$
DECLARE body text; reader regprocedure;
 needle constant text:='AND kind=''admin_grant'' AND lookup_key=p_principal_id';
 proof constant text:='JOIN orgmaster_core.fms_artifact_facts g USING(batch_id)';
BEGIN
 FOREACH reader IN ARRAY ARRAY[
   'orgmaster_core.read_fms_authority_at_v1(text,text,timestamptz)'::regprocedure,
   'orgmaster_core.read_fms_planned_authority_at_v1(text,text,timestamptz)'::regprocedure]
 LOOP
  body:=pg_get_functiondef(reader);
  IF strpos(body,needle)=0 THEN RAISE EXCEPTION 'ADMIN_FMS_AUTHORITY_DRIFT'; END IF;
  EXECUTE replace(body,needle,needle||$overlay$
     AND NOT EXISTS(SELECT FROM orgmaster_core.fms_login_admin_v1(p_principal_id,p_at))
     UNION ALL SELECT * FROM orgmaster_core.fms_login_admin_v1(p_principal_id,p_at)
  $overlay$);
 END LOOP;
 body:=pg_get_functiondef('orgmaster_core.fms_full_access_proof_v1(text,text,timestamptz,jsonb)'::regprocedure);
 IF strpos(body,proof)=0 THEN RAISE EXCEPTION 'ADMIN_FMS_PROOF_DRIFT'; END IF;
 EXECUTE replace(body,proof,$overlay$
 CROSS JOIN LATERAL (
   SELECT f.artifact_key,f.kind,f.lookup_key,f.fact FROM orgmaster_core.fms_artifact_facts f
   WHERE f.batch_id=source.batch_id AND f.lookup_key=p_principal AND f.kind='admin_grant'
    AND NOT EXISTS(SELECT FROM orgmaster_core.fms_login_admin_v1(p_principal,p_at))
   UNION ALL SELECT 'orgmaster-governance.v3.json','admin_grant',p_principal,g
   FROM orgmaster_core.fms_login_admin_v1(p_principal,p_at) g
 ) g $overlay$);
END $fms$;

-- Keep the 077 point reader authoritative. Direct-only candidate and reviewer
-- indexes must also enumerate inherited grants and evaluate their expiration.
DO $enumerate$
DECLARE body text; anchor text;
BEGIN
 body:=pg_get_functiondef('orgmaster_contract.read_fms_candidate_authorities_v5(text)'::regprocedure);
 anchor:='WHERE candidate.application_id=p_application_id AND p_application_id=''financial-management-system''';
 IF array_length(string_to_array(body,anchor),1) IS DISTINCT FROM 2 THEN RAISE EXCEPTION 'STAGING_FMS_CANDIDATES_DRIFT'; END IF;
 EXECUTE replace(body,anchor,anchor||$union$
   UNION
   SELECT grant_payload->>'principalId' FROM orgmaster_core.super_admin_for_app_v1(NULL,'financial-management-system')
   WHERE p_application_id='financial-management-system'
 $union$);
 body:=pg_get_functiondef('orgmaster_core.read_fms_session_impact_v1(timestamptz,text[])'::regprocedure);
 anchor:='SELECT DISTINCT link.principal_id FROM linked link';
 IF array_length(string_to_array(body,anchor),1) IS DISTINCT FROM 2 THEN RAISE EXCEPTION 'STAGING_FMS_IMPACT_DRIFT'; END IF;
 EXECUTE replace(body,anchor,$union$
    SELECT g.grant_payload->>'principalId' AS principal_id
    FROM orgmaster_core.super_admin_for_app_v1(NULL,'financial-management-system') g
    WHERE p_principal_ids IS NULL OR (g.grant_payload->>'principalId')=ANY(p_principal_ids)
    UNION
    $union$||anchor);
 body:=pg_get_functiondef('orgmaster_core.read_fms_authority_timeline_v1(text,timestamptz)'::regprocedure);
 anchor:='SELECT fact FROM links';
 IF array_length(string_to_array(body,anchor),1) IS DISTINCT FROM 2 THEN RAISE EXCEPTION 'STAGING_FMS_TIMELINE_DRIFT'; END IF;
 EXECUTE replace(body,anchor,anchor||$union$
  UNION ALL
  SELECT grant_payload FROM orgmaster_core.super_admin_for_app_v1(p_principal_id,'financial-management-system')
 $union$);
END $enumerate$;
