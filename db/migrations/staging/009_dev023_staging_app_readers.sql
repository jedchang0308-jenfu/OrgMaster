-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core, orgmaster_contract
-- contract-impact: readers for staging ProJet and FMS applications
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
  THEN RAISE EXCEPTION 'STAGING_AI_READERS_TARGET_INVALID'; END IF;
END;
$target$;

-- Ledger extension
ALTER TABLE orgmaster_core.staging_schema_migrations DROP CONSTRAINT staging_migration_name_pair_v8;
ALTER TABLE orgmaster_core.staging_schema_migrations ADD CONSTRAINT staging_migration_name_pair_v9 CHECK (
 (version='dev024-staging-orgmaster-001' AND name='001_dev024_first_admin_employee.sql') OR
 (version='dev024-staging-erp-admin-002' AND name='002_dev024_erp_administration_catalog.sql') OR
 (version='dev024-staging-lifecycle-003' AND name='003_dev024_staging_lifecycle_workloads.sql') OR
 (version='dev024-staging-relationship-fence-004' AND name='004_dev024_projed_relationship_statement_fence.sql') OR
 (version='dev024-staging-managed-readiness-005' AND name='005_dev024_staging_managed_readiness.sql') OR
 (version='dev024-staging-mainline-006' AND name='006_dev024_mainline_20261210.sql') OR
 (version='dev024-staging-catalog-007' AND name='007_dev024_legacy_system_catalog_repair.sql') OR
 (version='dev024-staging-erp-visibility-008' AND name='008_dev024_erp_portal_visibility.sql') OR
 (version='dev023-staging-app-readers-009' AND name='009_dev023_staging_app_readers.sql'));

-- Reuse 096_dev057_target_login_readers point readers only.
CREATE FUNCTION orgmaster_core.read_target_app_administration_v1(p_principal text,p_employee text,p_app text)
RETURNS TABLE(grant_payload jsonb,definition jsonb,administration_version bigint,published_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $reader$
 WITH publication AS MATERIALIZED (SELECT orgmaster_core.read_administration_publication_v1() AS payload),
 candidates AS MATERIALIZED (
   SELECT item AS grant_payload,(payload#>>'{policy,administration,version}')::bigint AS administration_version,
     (payload->>'publishedAt')::timestamptz AS published_at
   FROM publication CROSS JOIN LATERAL jsonb_path_query(payload#>'{policy,administration,grants}',
     '$[*] ? (@.principalId == $principal && @.applicationId == $app)',
     jsonb_build_object('principal',p_principal,'app',p_app)) item
   WHERE item->>'roleCode'='application_system_admin' AND item->>'status'='active'
     AND item->>'subjectKind'='principal' AND item->>'basis'='manual' AND item#>>'{scope,kind}'='global'
     AND (p_employee IS NULL OR item->>'employeeId'=p_employee)
     AND (item->>'validFrom')::timestamptz<=CURRENT_TIMESTAMP
     AND (item->>'validTo' IS NULL OR (item->>'validTo')::timestamptz>CURRENT_TIMESTAMP)
 )
 SELECT c.grant_payload,d.binding,c.administration_version,c.published_at
 FROM candidates c
 CROSS JOIN LATERAL (SELECT orgmaster_core.effective_app_admin_definition_v1(p_app,c.grant_payload->'catalogBinding') AS binding) d
 WHERE p_app IN ('projed','grease-trap','financial-management-system') AND d.binding IS NOT NULL
   AND orgmaster_core.administrative_catalog_current_v1(p_app,c.grant_payload->'catalogBinding')
   AND EXISTS (SELECT 1 FROM orgmaster_core.read_ai_pdm_principal_accounts_v1(p_principal,NULL,NULL,false) account
     WHERE account.employee_status='active' AND account.account_type IN ('human_personal','human_privileged')
     HAVING count(DISTINCT account.employee_id)=1 AND count(DISTINCT account.account_type)=1
       AND min(account.employee_id)=c.grant_payload->>'employeeId')
   AND EXISTS (SELECT FROM orgmaster_core.v_current_workspace_employees_v1 staff
     WHERE staff.employee_status='active' AND staff.employee_id=c.grant_payload->>'employeeId')
   AND NOT EXISTS (SELECT FROM orgmaster_core.fms_lifecycle_targets target
     JOIN orgmaster_core.principal_lifecycle_delivery_v2 delivery ON delivery.event_id=target.event_id
     WHERE target.principal_id=p_principal AND delivery.status<>'completed'
       AND orgmaster_core.lifecycle_blocks_application_v1(delivery.event_id,p_principal,p_app));
$reader$;
REVOKE ALL ON FUNCTION orgmaster_core.read_target_app_administration_v1(text,text,text) FROM PUBLIC;

CREATE FUNCTION orgmaster_contract.read_projed_application_administrators_v1(p_principal text,p_employee text)
RETURNS SETOF orgmaster_contract.v_projed_application_administrators_v1
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $reader$
 SELECT 'orgmaster.projed-application-administrators.v1'::text,administration_version,
   (grant_payload->>'id')::uuid,'projed'::text,p_principal,grant_payload->>'employeeId',
   grant_payload->>'roleCode',grant_payload->>'subjectKind',grant_payload->>'basis',
   grant_payload#>>'{scope,kind}',grant_payload->>'status',(grant_payload->>'validFrom')::timestamptz,
   (grant_payload->>'validTo')::timestamptz,definition->>'catalogVersion',definition->>'contentSha256',
   definition->>'stableRoleId',definition->>'roleDefinitionHash',published_at
 FROM orgmaster_core.read_target_app_administration_v1(p_principal,p_employee,'projed');
$reader$;
REVOKE ALL ON FUNCTION orgmaster_contract.read_projed_application_administrators_v1(text,text) FROM PUBLIC;

-- Reuse 137_projed_employee_name point readers only.
CREATE FUNCTION orgmaster_contract.read_projed_employee_name_v1(p_principal text,p_google_subject text)
RETURNS TABLE(employee_id text,employee_name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $body$
 SELECT r.employee_id, p.employee_name
 FROM orgmaster_contract.read_projed_employee_relationship_v1(p_principal,p_google_subject) r
 JOIN orgmaster_contract.v_principal_display_profiles_v1 p
   ON p.principal_id=r.principal_id AND p.employee_id=r.employee_id
 WHERE r.status='ACTIVE' AND (r.valid_until IS NULL OR r.valid_until>now())
$body$;
REVOKE ALL ON FUNCTION orgmaster_contract.read_projed_employee_name_v1(text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION orgmaster_contract.read_projed_employee_name_v1(text,text) TO jenfu_orgmaster_runtime;

-- Reuse 138_dev070_unified_platform_super_admin point readers only.
CREATE FUNCTION orgmaster_core.super_admin_apps_v1()
RETURNS TABLE(app text, binding jsonb, reader name)
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
 SELECT a, jsonb_build_object('catalogVersion',v,'contentSha256',h,
     'roleDefinitionHash',h,'stableRoleId',r), login::name
 FROM (VALUES
 ('orgmaster','orgmaster.administration.2026-12-01.v2','7f0b21f1b38013c2464e0ce9979f5132169f4a27bd4658262c079508cbb64b29','role-orgmaster-admin','jenfu_orgmaster_runtime'),
 ('ai-pdm','ai-pdm.administration.2026-12-01.v2','cb5faa69f9adf0055f0ee9fb2dd72840a94823d18a802ff8f6b8654355e630e4','role-application-system-admin','jenfu_ai_pdm_runtime'),
 ('financial-management-system','financial-management-system.administration.2026-12-01.v2','698500503ea4ae83c8e4faad3822af38335f926c1d1b24bf537d655e064dbb07','fms-full-catalog-administration','fms_runtime'),
 ('projed','projed.administration.2026-12-03.v1','220d80443398909c4250e4d02e1b19ba7b4c6e03d06d11dd7daba6435a97f35c','projed-full-application-administration','jenfu_projed_runtime'),
 ('grease-trap','grease-trap.administration.2026-12-03.v1','e3794ad997e3aef8497f9ae77c3f1d48d389dc4bd25ec54e8f054e44b736d785','grease-trap-full-application-administration','jenfu_grease_trap_runtime'),
 ('erp-hcm','erp-hcm.expenses.v1','8c64585572da7c57a55d52afd94714a1a43f2549a5c8bf18fa35f6128e64c723','role-erp-administrator','jenfu_erp_runtime')
 ) x(a,v,h,r,login);
$$;
REVOKE ALL ON FUNCTION orgmaster_core.super_admin_apps_v1() FROM PUBLIC;

CREATE FUNCTION orgmaster_core.super_admin_for_app_v1(p_principal text,p_app text)
RETURNS TABLE(publication jsonb,grant_payload jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 WITH roots AS MATERIALIZED (
   SELECT g.*,count(*) OVER (PARTITION BY g.grant_payload->>'principalId') AS n
   FROM orgmaster_core.v_effective_administrative_grants_v1 g
   WHERE g.grant_payload->>'roleCode'='platform_super_admin'
     AND (p_principal IS NULL OR g.grant_payload->>'principalId'=p_principal)
 )
 SELECT r.publication, r.grant_payload || jsonb_build_object(
   'roleCode','application_system_admin','applicationId',a.app,
   'scope',jsonb_build_object('kind','global'),'catalogBinding',a.binding)
 FROM roots r CROSS JOIN orgmaster_core.super_admin_apps_v1() a
 WHERE r.n=1 AND (p_app IS NULL OR a.app=p_app)
   AND NOT EXISTS (
     SELECT FROM orgmaster_contract.v_principal_lifecycle_targets_v2 t
     JOIN orgmaster_core.principal_lifecycle_delivery_v2 d ON d.event_id=t.event_id::uuid
     WHERE t.principal_id=r.grant_payload->>'principalId' AND d.status<>'completed'
       AND orgmaster_core.lifecycle_blocks_application_v1(d.event_id,t.principal_id,a.app));
$$;
REVOKE ALL ON FUNCTION orgmaster_core.super_admin_for_app_v1(text,text) FROM PUBLIC;

CREATE FUNCTION orgmaster_contract.read_platform_super_admin_v1(p_principal text,p_employee text,p_application text)
RETURNS TABLE(contract_version text,principal_id text,employee_id text,application_id text,
 grant_id uuid,administration_version bigint,role_code text,valid_from timestamptz,valid_until timestamptz)
LANGUAGE sql STABLE STRICT SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT 'orgmaster.platform-super-admin.v1'::text,p_principal,p_employee,p_application,
   (g.grant_payload->>'id')::uuid,(g.publication#>>'{policy,administration,version}')::bigint,
   'platform_super_admin'::text,(g.grant_payload->>'validFrom')::timestamptz,
   (g.grant_payload->>'validTo')::timestamptz
 FROM orgmaster_core.super_admin_for_app_v1(p_principal,p_application) g
 JOIN orgmaster_core.super_admin_apps_v1() a ON a.app=p_application
 WHERE g.grant_payload->>'employeeId'=p_employee
   AND EXISTS (
     SELECT FROM pg_roles role WHERE pg_has_role(session_user,role.oid,'MEMBER')
       AND (role.rolname=a.reader OR role.rolname='jenfu_platform_runtime'
       OR (a.app='projed' AND role.rolname IN('projed_runtime','projed_runtime_disposable'))
       OR (a.app='erp-hcm' AND role.rolname='jenfu_erp_authority_reader')));
$$;
REVOKE ALL ON FUNCTION orgmaster_contract.read_platform_super_admin_v1(text,text,text) FROM PUBLIC;

DO $roles$ BEGIN
 IF (SELECT count(*) FROM pg_roles WHERE rolname IN ('fms_runtime','projed_runtime_disposable') AND NOT rolcanlogin AND NOT rolsuper AND NOT rolbypassrls)<>2 THEN
   RAISE EXCEPTION 'AI_STAGING_READER_ROLE_INVALID';
 END IF;
END $roles$;
GRANT USAGE ON SCHEMA orgmaster_contract TO fms_runtime,projed_runtime_disposable;
GRANT SELECT ON orgmaster_contract.v_fms_catalog_binding_v1 TO fms_runtime;
GRANT EXECUTE ON FUNCTION orgmaster_contract.read_fms_principal_admission_v2(text,text) TO fms_runtime;
GRANT EXECUTE ON FUNCTION orgmaster_contract.read_fms_authority_for_principal_v4(text,text) TO fms_runtime;
GRANT EXECUTE ON FUNCTION orgmaster_contract.is_fms_authority_publication_ready_v1() TO fms_runtime;
GRANT EXECUTE ON FUNCTION orgmaster_contract.read_fms_session_display_profile_v1(text,text,text,text) TO fms_runtime;
GRANT EXECUTE ON FUNCTION orgmaster_contract.read_fms_authority_for_principal_v5(text,text) TO fms_runtime;
GRANT EXECUTE ON FUNCTION orgmaster_contract.read_platform_super_admin_v1(text,text,text) TO fms_runtime;
GRANT EXECUTE ON FUNCTION orgmaster_contract.read_fms_candidate_authorities_v5(text) TO fms_runtime;
GRANT EXECUTE ON FUNCTION orgmaster_contract.is_fms_revocation_platform_caller_v1(text,text) TO fms_runtime;
GRANT EXECUTE ON FUNCTION orgmaster_contract.read_fms_authority_session_boundary_v1(text,text,text,text,timestamptz) TO fms_runtime;
GRANT EXECUTE ON FUNCTION orgmaster_contract.read_fms_session_publication_epoch_v1() TO fms_runtime;
GRANT EXECUTE ON FUNCTION orgmaster_contract.read_fms_reviewer_snapshot_v2() TO fms_runtime;
GRANT EXECUTE ON FUNCTION orgmaster_contract.read_fms_session_publication_v2(uuid,uuid) TO fms_runtime;
GRANT EXECUTE ON FUNCTION orgmaster_contract.read_projed_application_administrators_v1(text,text) TO projed_runtime_disposable;
GRANT EXECUTE ON FUNCTION orgmaster_contract.read_projed_employee_relationship_v1(text,text) TO projed_runtime_disposable;
GRANT EXECUTE ON FUNCTION orgmaster_contract.read_projed_employee_name_v1(text,text) TO projed_runtime_disposable;
GRANT EXECUTE ON FUNCTION orgmaster_contract.read_projed_external_qualification_v1(text,text) TO projed_runtime_disposable;
GRANT EXECUTE ON FUNCTION orgmaster_contract.read_projed_calendar_principal_v1(text) TO projed_runtime_disposable;
