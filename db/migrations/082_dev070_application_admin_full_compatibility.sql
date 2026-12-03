-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core, orgmaster_contract
-- contract-impact: full App administrator compatibility and ProJED/grease-trap scoped readers
-- compatibility: additive readers, consumer-first activation
-- governance-review: ORGMASTER/DEV-070, JENFU/DEV-022, human decision 2026-12-03
BEGIN;
SET LOCAL ROLE jenfu_orgmaster_migrator;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';

-- Freeze the exact legacy appointments before changing their effective definition.
-- Delivery uses the existing lifecycle outbox and admission barrier.
SELECT pg_advisory_xact_lock(hashtext('dev070-administration'),hashtext(current_database()));
CREATE TABLE orgmaster_core.application_admin_definition_transitions_v1 (
 transition_id uuid PRIMARY KEY, event_id uuid NOT NULL UNIQUE,
 source_revision text NOT NULL, source_grants jsonb NOT NULL, intrinsic_facts jsonb NOT NULL,
 target_contract text NOT NULL CHECK(target_contract='orgmaster.administration-manifest.v4'),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
REVOKE ALL ON orgmaster_core.application_admin_definition_transitions_v1 FROM PUBLIC;
INSERT INTO orgmaster_core.application_admin_definition_transitions_v1
 (transition_id,event_id,source_revision,source_grants,intrinsic_facts,target_contract)
SELECT gen_random_uuid(),gen_random_uuid(),orgmaster_core.administration_sha256_v1(grants),
 grants,orgmaster_core.read_principal_lifecycle_facts_v2(),'orgmaster.administration-manifest.v4'
FROM (SELECT jsonb_agg(grant_payload ORDER BY grant_payload->>'id') grants
 FROM orgmaster_core.v_effective_administrative_grants_v1
 WHERE grant_payload->>'roleCode'='application_system_admin'
 AND grant_payload#>>'{catalogBinding,catalogVersion}' IN(
  'orgmaster.administration.2026-11-08.v1','ai-pdm.administration.2026-11-08.v1',
  'financial-management-system.administration.2026-11-08.v1')) source
WHERE grants IS NOT NULL;

CREATE FUNCTION orgmaster_core.effective_app_admin_definition_v1(app text,binding jsonb) RETURNS jsonb
LANGUAGE sql IMMUTABLE STRICT SET search_path=pg_catalog AS $definition$
 SELECT jsonb_build_object('catalogVersion',effective_version,'contentSha256',effective_hash,
  'stableRoleId',effective_profile,'roleDefinitionHash',effective_hash)
 FROM (VALUES
 ('orgmaster','orgmaster.administration.2026-12-01.v2','7f0b21f1b38013c2464e0ce9979f5132169f4a27bd4658262c079508cbb64b29','role-orgmaster-admin','orgmaster.administration.2026-12-01.v2','7f0b21f1b38013c2464e0ce9979f5132169f4a27bd4658262c079508cbb64b29','role-orgmaster-admin'),
('orgmaster','orgmaster.administration.2026-11-08.v1','aa36accdbe620b9cc8f11db51fa8fde94417b33ac4007c436d2dc7b20201737b','role-orgmaster-admin','orgmaster.administration.2026-12-01.v2','7f0b21f1b38013c2464e0ce9979f5132169f4a27bd4658262c079508cbb64b29','role-orgmaster-admin'),
('ai-pdm','ai-pdm.administration.2026-12-01.v2','cb5faa69f9adf0055f0ee9fb2dd72840a94823d18a802ff8f6b8654355e630e4','role-application-system-admin','ai-pdm.administration.2026-12-01.v2','cb5faa69f9adf0055f0ee9fb2dd72840a94823d18a802ff8f6b8654355e630e4','role-application-system-admin'),
('ai-pdm','ai-pdm.administration.2026-11-08.v1','a1f299753dc62591eafef37d49db692ab75bda808211bb3389d1a8933a5c6959','role-application-system-admin','ai-pdm.administration.2026-12-01.v2','cb5faa69f9adf0055f0ee9fb2dd72840a94823d18a802ff8f6b8654355e630e4','role-application-system-admin'),
('financial-management-system','financial-management-system.administration.2026-12-01.v2','698500503ea4ae83c8e4faad3822af38335f926c1d1b24bf537d655e064dbb07','fms-full-catalog-administration','financial-management-system.administration.2026-12-01.v2','698500503ea4ae83c8e4faad3822af38335f926c1d1b24bf537d655e064dbb07','fms-full-catalog-administration'),
('financial-management-system','financial-management-system.administration.2026-11-08.v1','c7c3f66834213b986dd02b9eb6c785c1c4a9d27f7df1d41c8481bcfd116a392d','fms-full-catalog-administration','financial-management-system.administration.2026-12-01.v2','698500503ea4ae83c8e4faad3822af38335f926c1d1b24bf537d655e064dbb07','fms-full-catalog-administration'),
('projed','projed.administration.2026-12-03.v1','220d80443398909c4250e4d02e1b19ba7b4c6e03d06d11dd7daba6435a97f35c','projed-full-application-administration','projed.administration.2026-12-03.v1','220d80443398909c4250e4d02e1b19ba7b4c6e03d06d11dd7daba6435a97f35c','projed-full-application-administration'),
('grease-trap','grease-trap.administration.2026-12-03.v1','e3794ad997e3aef8497f9ae77c3f1d48d389dc4bd25ec54e8f054e44b736d785','grease-trap-full-application-administration','grease-trap.administration.2026-12-03.v1','e3794ad997e3aef8497f9ae77c3f1d48d389dc4bd25ec54e8f054e44b736d785','grease-trap-full-application-administration')
 ) accepted(id,source_version,source_hash,source_profile,effective_version,effective_hash,effective_profile)
 WHERE accepted.id=app AND binding=jsonb_build_object('catalogVersion',source_version,
  'contentSha256',source_hash,'stableRoleId',source_profile,'roleDefinitionHash',source_hash);
$definition$;
REVOKE ALL ON FUNCTION orgmaster_core.effective_app_admin_definition_v1(text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION orgmaster_core.effective_app_admin_definition_v1(text,jsonb) TO jenfu_orgmaster_runtime,jenfu_platform_runtime,jenfu_ai_pdm_runtime;
CREATE OR REPLACE FUNCTION orgmaster_core.full_access_definition_v1(app text,binding jsonb) RETURNS boolean
LANGUAGE sql IMMUTABLE STRICT SET search_path=pg_catalog AS $fn$
 SELECT orgmaster_core.effective_app_admin_definition_v1(app,binding) IS NOT NULL;
$fn$;

-- Extend only administration's App enum. Ordinary business assignments retain their owner catalogs.
DO $apps$
DECLARE signature regprocedure; body text; old_apps text:='''orgmaster'',''ai-pdm'',''financial-management-system''';
 new_apps text:='''orgmaster'',''ai-pdm'',''financial-management-system'',''projed'',''grease-trap''';
BEGIN
 FOR signature IN SELECT unnest(ARRAY[
  'orgmaster_core.assert_administration_policy_v1(jsonb)'::regprocedure,
  'orgmaster_core.assert_administration_command_v1(jsonb)'::regprocedure,
  'orgmaster_core.submit_administration_command_private_v1(jsonb,text,text,jsonb)'::regprocedure])
 LOOP
  body:=pg_get_functiondef(signature);
  body:=replace(body,old_apps,new_apps);
  body:=replace(body,'BETWEEN 1 AND 3','BETWEEN 1 AND 5');
  body:=replace(body,'WHEN ''financial-management-system'' THEN ''fms-full-catalog-administration'' END',
   'WHEN ''financial-management-system'' THEN ''fms-full-catalog-administration'' WHEN ''projed'' THEN ''projed-full-application-administration'' WHEN ''grease-trap'' THEN ''grease-trap-full-application-administration'' END');
  EXECUTE body;
 END LOOP;
 body:=pg_get_viewdef('orgmaster_core.v_effective_administrative_grants_v1'::regclass,true);
 -- Deparsed IN predicates are arrays, so append the two exact new IDs to that array.
 body:=replace(body,'''financial-management-system''::text]', '''financial-management-system''::text, ''projed''::text, ''grease-trap''::text]');
 IF strpos(body,'''projed''::text')=0 OR strpos(body,'''grease-trap''::text')=0 THEN RAISE EXCEPTION 'APP_ADMIN_VIEW_PREDECESSOR_DRIFT'; END IF;
 EXECUTE 'CREATE OR REPLACE VIEW orgmaster_core.v_effective_administrative_grants_v1 WITH(security_barrier=true) AS '||body;
END $apps$;

CREATE VIEW orgmaster_contract.v_application_administrator_effective_grants_v2 WITH(security_barrier=true) AS
SELECT 'orgmaster.application-administrator-grants.v2'::text contract_version,
 source.administration_version,source.grant_id,source.application_id,source.principal_id,source.employee_id,
 source.role_code,source.subject_kind,source.target_principal_id,source.basis,source.scope_kind,source.scope_key,
 source.status,source.valid_from,source.valid_until,source.created_by_kind,source.created_by_id,source.reason,
 normalized.value->>'catalogVersion' catalog_version,normalized.value->>'contentSha256' catalog_content_sha256,
 normalized.value->>'stableRoleId' stable_role_id,normalized.value->>'roleDefinitionHash' role_definition_hash,
 source.published_at,source.catalog_version source_catalog_version,source.catalog_content_sha256 source_catalog_content_sha256,
 source.stable_role_id source_stable_role_id,source.role_definition_hash source_role_definition_hash
FROM orgmaster_contract.v_application_administrator_grants_v1 source
CROSS JOIN LATERAL(SELECT orgmaster_core.effective_app_admin_definition_v1(source.application_id,
 jsonb_build_object('catalogVersion',source.catalog_version,'contentSha256',source.catalog_content_sha256,
 'stableRoleId',source.stable_role_id,'roleDefinitionHash',source.role_definition_hash)) value) normalized
WHERE normalized.value IS NOT NULL;
REVOKE ALL ON orgmaster_contract.v_application_administrator_effective_grants_v2 FROM PUBLIC;
GRANT SELECT ON orgmaster_contract.v_application_administrator_effective_grants_v2 TO jenfu_orgmaster_runtime;

DO $pdm$
DECLARE signature regprocedure; body text; normalization text:=' CROSS JOIN LATERAL(SELECT orgmaster_core.effective_app_admin_definition_v1(''ai-pdm'',jsonb_build_object(''catalogVersion'',source.catalog_version,''contentSha256'',source.admin_catalog_sha256,''stableRoleId'',source.stable_role_id,''roleDefinitionHash'',source.role_definition_hash)) value) normalized';
BEGIN
 FOR signature IN SELECT unnest(ARRAY[
  'orgmaster_contract.read_ai_pdm_principal_effective_grants_v6(text,text)'::regprocedure,
  'orgmaster_contract.read_ai_pdm_principal_effective_grants_v6()'::regprocedure])
 LOOP
  body:=pg_get_functiondef(signature);
  IF strpos(body,'source.stable_role_id,source.role_code,source.catalog_version')=0 OR strpos(body,'source;')=0 THEN RAISE EXCEPTION 'APP_ADMIN_PDM_PREDECESSOR_DRIFT'; END IF;
  body:=replace(body,'source.stable_role_id,source.role_code,source.catalog_version',
   'COALESCE(normalized.value->>''stableRoleId'',source.stable_role_id),source.role_code,COALESCE(normalized.value->>''catalogVersion'',source.catalog_version)');
  body:=replace(body,'source.source_grant_id,source.admin_catalog_sha256,source.role_definition_hash',
   'source.source_grant_id,COALESCE(normalized.value->>''contentSha256'',source.admin_catalog_sha256),COALESCE(normalized.value->>''roleDefinitionHash'',source.role_definition_hash)');
  EXECUTE replace(body,'source;','source'||normalization||';');
 END LOOP;
END $pdm$;

DO $fms$
DECLARE body text:=pg_get_functiondef('orgmaster_core.fms_full_access_proof_v1(text,text,timestamptz,jsonb)'::regprocedure);
BEGIN
 body:=replace(body,'g.fact#>>''{catalogBinding,catalogVersion}''',
  '(orgmaster_core.effective_app_admin_definition_v1(''financial-management-system'',g.fact->''catalogBinding''))->>''catalogVersion''');
 body:=replace(body,'g.fact#>>''{catalogBinding,contentSha256}''',
  '(orgmaster_core.effective_app_admin_definition_v1(''financial-management-system'',g.fact->''catalogBinding''))->>''contentSha256''');
 body:=replace(body,'g.fact#>>''{catalogBinding,stableRoleId}''',
  '(orgmaster_core.effective_app_admin_definition_v1(''financial-management-system'',g.fact->''catalogBinding''))->>''stableRoleId''');
 EXECUTE body;
END $fms$;

CREATE FUNCTION orgmaster_contract.read_projed_application_administrators_v1()
RETURNS TABLE(contract_version text,administration_version bigint,grant_id uuid,application_id text,
 principal_id text,employee_id text,role_code text,subject_kind text,basis text,scope_kind text,status text,
 valid_from timestamptz,valid_until timestamptz,catalog_version text,catalog_content_sha256 text,
 stable_role_id text,role_definition_hash text,published_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $projed$
SELECT 'orgmaster.projed-application-administrators.v1'::text contract_version,administration_version,grant_id,
 application_id,principal_id,employee_id,role_code,subject_kind,basis,scope_kind,status,valid_from,valid_until,
 catalog_version,catalog_content_sha256,stable_role_id,role_definition_hash,published_at
FROM orgmaster_contract.v_application_administrator_effective_grants_v2 WHERE application_id='projed';
$projed$;
REVOKE ALL ON FUNCTION orgmaster_contract.read_projed_application_administrators_v1() FROM PUBLIC;
CREATE VIEW orgmaster_contract.v_projed_application_administrators_v1 WITH(security_barrier=true) AS
 SELECT * FROM orgmaster_contract.read_projed_application_administrators_v1();
REVOKE ALL ON orgmaster_contract.v_projed_application_administrators_v1 FROM PUBLIC;
DO $projed_acl$
DECLARE role_name text;
BEGIN
 FOR role_name IN SELECT rolname FROM pg_roles WHERE rolname IN('projed_runtime','jenfu_projed_runtime','projed_runtime_disposable')
 LOOP
  EXECUTE format('GRANT USAGE ON SCHEMA orgmaster_contract TO %I',role_name);
  EXECUTE format('GRANT SELECT ON orgmaster_contract.v_projed_application_administrators_v1 TO %I',role_name);
  EXECUTE format('GRANT EXECUTE ON FUNCTION orgmaster_contract.read_projed_application_administrators_v1() TO %I',role_name);
 END LOOP;
END $projed_acl$;

-- Existing grease-trap administrator qualifications remain one explicit App appointment source.
CREATE VIEW orgmaster_core.v_grease_trap_effective_roles_v2 WITH(security_barrier=true) AS
 SELECT * FROM orgmaster_core.v_grease_trap_effective_roles_v1
 UNION ALL
 SELECT 'administrator'::text,admin.principal_id,admin.employee_id,(publication.value->>'versionNumber')::bigint,
  LEAST(admin.valid_until,(SELECT min((link->>'validTo')::timestamptz)
    FROM jsonb_array_elements(COALESCE(publication.value#>'{policy,identityLinks}','[]'::jsonb)) link
    WHERE link->>'principalId'=admin.principal_id AND link->>'status'='active'
     AND (link->>'validFrom')::timestamptz<=CURRENT_TIMESTAMP
     AND (link->>'validTo' IS NULL OR (link->>'validTo')::timestamptz>CURRENT_TIMESTAMP))),
  (SELECT jsonb_agg(jsonb_build_array(account.principal_issuer,account.principal_subject,account.account_type)
    ORDER BY account.principal_issuer,account.principal_subject)
   FROM orgmaster_contract.v_active_principal_accounts_v1 account
   WHERE account.principal_id=admin.principal_id AND account.employee_id=admin.employee_id)
 FROM orgmaster_contract.v_application_administrator_effective_grants_v2 admin
 CROSS JOIN LATERAL(SELECT orgmaster_core.read_administration_publication_v1() value) publication
 WHERE admin.application_id='grease-trap';
REVOKE ALL ON orgmaster_core.v_grease_trap_effective_roles_v2 FROM PUBLIC;
CREATE OR REPLACE VIEW orgmaster_core.v_grease_trap_effective_grants_v1 WITH(security_barrier=true) AS
 SELECT principal_id,employee_id,max(assignment_version) assignment_version,
  CASE WHEN count(valid_until)=count(*) THEN max(valid_until) END valid_until,identities
 FROM orgmaster_core.v_grease_trap_effective_roles_v2 GROUP BY principal_id,employee_id,identities;

CREATE FUNCTION orgmaster_contract.read_grease_trap_grant_v2(p_principal text,p_employee text)
RETURNS TABLE(principal_id text,employee_id text,assignment_version bigint,valid_until timestamptz,
 application_admin boolean,definition_version text,definition_sha256 text,profile_id text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $grease$
 SELECT access.principal_id,access.employee_id,access.assignment_version,
  CASE WHEN admin.allowed THEN LEAST(access.valid_until,admin.valid_until) ELSE access.valid_until END,admin.allowed,
  CASE WHEN admin.allowed THEN 'grease-trap.administration.2026-12-03.v1' END,
  CASE WHEN admin.allowed THEN 'e3794ad997e3aef8497f9ae77c3f1d48d389dc4bd25ec54e8f054e44b736d785' END,
  CASE WHEN admin.allowed THEN 'grease-trap-full-application-administration' END
 FROM orgmaster_core.v_grease_trap_effective_grants_v1 access
 CROSS JOIN LATERAL(SELECT count(*)>0 allowed,
   CASE WHEN count(role.valid_until)=count(*) THEN max(role.valid_until) END valid_until
   FROM orgmaster_core.v_grease_trap_effective_roles_v2 role
   WHERE role.principal_id=access.principal_id AND role.employee_id=access.employee_id AND role.assignment_role='administrator') admin
 WHERE access.principal_id=p_principal AND access.employee_id=p_employee;
$grease$;
REVOKE ALL ON FUNCTION orgmaster_contract.read_grease_trap_grant_v2(text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION orgmaster_contract.read_grease_trap_grant_v2(text,text) TO jenfu_grease_trap_runtime;
DO $grease_fence$
DECLARE body text:=pg_get_functiondef('orgmaster_core.refresh_grease_trap_fences_v1()'::regprocedure);
 needle text:='SELECT principal_id FROM orgmaster_core.grease_trap_qualifications_v1 UNION SELECT principal_id FROM orgmaster_core.grease_trap_effective_fences_v1';
 snapshot text:='''identities'',grant_row.identities)';
BEGIN
 IF strpos(body,needle)=0 OR strpos(body,snapshot)=0 THEN RAISE EXCEPTION 'GREASE_ADMIN_FENCE_PREDECESSOR_DRIFT'; END IF;
 body:=replace(body,needle,needle||' UNION SELECT principal_id FROM orgmaster_contract.v_application_administrator_effective_grants_v2 WHERE application_id=''grease-trap''');
 body:=replace(body,snapshot,'''identities'',grant_row.identities,''administrator'',EXISTS(SELECT 1 FROM orgmaster_core.v_grease_trap_effective_roles_v2 role WHERE role.principal_id=target.principal_id AND role.assignment_role=''administrator''))');
 EXECUTE body;
END $grease_fence$;
-- The existing deferred per-principal transaction fence now includes administrator removal even if user access remains.
SELECT orgmaster_core.refresh_grease_trap_fences_v1();

CREATE OR REPLACE FUNCTION orgmaster_contract.read_fms_handoff_binding_v1(p_principal text,p_assignment_version bigint)
RETURNS TABLE(contract_version text,principal_id text,employee_id text,assignment_version_number bigint,
 assignment_policy_id text,governance_revision text,principal_binding_version text,native_contract_version text,native_manifest_hash text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $fn$
 WITH publication AS (
  SELECT orgmaster_core.read_administration_publication_v1() value
 ), identity AS (
  SELECT principal_id,min(employee_id) employee_id,min(mapping_version)::text mapping_version
  FROM orgmaster_contract.v_active_principal_accounts_v1
  WHERE principal_id=p_principal AND employee_status='active' AND account_type IN('human_personal','human_privileged')
  GROUP BY principal_id HAVING count(DISTINCT employee_id)=1 AND count(DISTINCT account_type)=1
 )
 SELECT 'orgmaster.fms-handoff-binding.v1'::text,identity.principal_id,identity.employee_id,
  (publication.value->>'versionNumber')::bigint,publication.value->>'id',trim(artifact.canonical_sha256),
  identity.mapping_version,'jenfu.orgmaster.fms-authority.v5'::text,
  '807d64262521ae2275008f39940c8d12e4e48d798fd68041bddedca6add34aca'::text
 FROM publication CROSS JOIN identity
 JOIN orgmaster_core.persistence_authority authority ON authority.singleton
 JOIN orgmaster_core.persistence_artifacts artifact ON artifact.batch_id=authority.active_batch_id AND artifact.artifact_key='orgmaster-governance.v3.json'
 WHERE publication.value->>'id'=artifact.payload->>'activePolicyVersionId'
  AND (publication.value->>'versionNumber')::bigint=p_assignment_version;
$fn$;

REVOKE ALL ON FUNCTION orgmaster_contract.read_fms_handoff_binding_v1(text,bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION orgmaster_contract.read_fms_handoff_binding_v1(text,bigint) TO jenfu_platform_runtime,jenfu_orgmaster_runtime;
DO $fms_acl$
BEGIN
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='fms_runtime') THEN
  GRANT EXECUTE ON FUNCTION orgmaster_contract.read_fms_handoff_binding_v1(text,bigint) TO fms_runtime;
 END IF;
END $fms_acl$;

DO $writer$
DECLARE
 definition text:=pg_get_functiondef('orgmaster_core.write_active_persistence_artifacts_with_administration_fence_v1(jsonb,text,text,text,text,jsonb)'::regprocedure);
 needle text:='PERFORM orgmaster_core.assert_administration_continuity_v1();';
 replacement text:=$scope$
 IF before_facts IS DISTINCT FROM after_facts
 OR before_employees IS DISTINCT FROM (
   SELECT COALESCE(jsonb_object_agg(employee_id,employee_status),'{}'::jsonb)
   FROM orgmaster_core.v_current_workspace_employees_v1)
 OR EXISTS(SELECT 1 FROM jsonb_array_elements(p_changes) change
   WHERE change->>'artifactKey'='orgmaster-governance.v3.json')
 THEN
   PERFORM orgmaster_core.assert_administration_continuity_v1();
 END IF;
 $scope$;
BEGIN
 IF strpos(definition,'IF before_facts IS DISTINCT FROM after_facts')>0 THEN RETURN; END IF;
 IF (length(definition)-length(replace(definition,needle,'')))/length(needle)<>1
 OR position('before_facts:=orgmaster_core.read_principal_lifecycle_facts_v2();' IN definition)=0
 OR position('after_facts:=orgmaster_core.read_principal_lifecycle_facts_v2();' IN definition)=0
 THEN RAISE EXCEPTION 'WORKSPACE_CONTINUITY_PREDECESSOR_DRIFT'; END IF;
 EXECUTE replace(definition,needle,replacement);
END $writer$;

DO $transition$
DECLARE transition orgmaster_core.application_admin_definition_transitions_v1%ROWTYPE; ids jsonb;
BEGIN
 FOR transition IN SELECT * FROM orgmaster_core.application_admin_definition_transitions_v1 LOOP
  SELECT jsonb_agg(grant_row->'id') INTO ids FROM jsonb_array_elements(transition.source_grants) grant_row;
  PERFORM orgmaster_core.enqueue_administration_invalidation_v1(transition.event_id,
   transition.transition_id,transition.source_revision,'orgmaster-definition-migration-082','workload',
   transition.source_grants,ids,transition.intrinsic_facts);
 END LOOP;
END $transition$;

COMMIT;
