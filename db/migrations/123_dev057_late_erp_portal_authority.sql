-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core, orgmaster_contract
-- contract-impact: activate the private ERP path of the existing Portal reader
-- compatibility: backward-compatible
-- governance-review: DEV-057 / JENFU DEV-015
BEGIN;
SET LOCAL ROLE jenfu_orgmaster_migrator;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';

-- 104 compiled the earlier allowed catalogs into the scoped reader.
-- Preserve 113/121 optimizations and the other apps' original functions.
DO $catalog$
DECLARE body text := pg_get_functiondef('orgmaster_core.read_portal_effective_admin_for_principal_v1(text)'::regprocedure);
 allowed_apps constant text:='ARRAY[''orgmaster''::text, ''ai-pdm''::text, ''financial-management-system''::text, ''projed''::text, ''grease-trap''::text]';
 expanded_allowed_apps constant text:='ARRAY[''orgmaster''::text, ''ai-pdm''::text, ''financial-management-system''::text, ''projed''::text, ''grease-trap''::text, ''erp-hcm''::text]';
 current_catalog_apps constant text:='ARRAY[''orgmaster''::text, ''financial-management-system''::text, ''projed''::text, ''grease-trap''::text]';
 expanded_current_catalog_apps constant text:='ARRAY[''orgmaster''::text, ''financial-management-system''::text, ''projed''::text, ''grease-trap''::text, ''erp-hcm''::text]';
BEGIN
 -- 082 extended both original arrays. Native PG17.10 readback confirms one
 -- complete allowed-app array and one complete current-catalog array.
 IF length(body)-length(replace(body,allowed_apps,''))<>length(allowed_apps)
  OR length(body)-length(replace(body,current_catalog_apps,''))<>length(current_catalog_apps)
  OR strpos(body,'''erp-hcm''')<>0 THEN RAISE EXCEPTION 'ERP_ADMIN_VIEW_PREDECESSOR_DRIFT'; END IF;
 body:=replace(body,allowed_apps,expanded_allowed_apps);
 -- ERP uses its current exact definition, never the AI-PDM compatibility branch.
 body:=replace(body,current_catalog_apps,expanded_current_catalog_apps);
 IF strpos(body,'CREATE OR REPLACE FUNCTION orgmaster_core.read_portal_effective_admin_for_principal_v1(')<>1 THEN
   RAISE EXCEPTION 'ERP_LATE_EFFECTIVE_DRIFT';
 END IF;
 EXECUTE replace(body,'CREATE OR REPLACE FUNCTION orgmaster_core.read_portal_effective_admin_for_principal_v1(',
   'CREATE FUNCTION orgmaster_core.read_erp_effective_admin_for_principal_v1(');
 REVOKE ALL ON FUNCTION orgmaster_core.read_erp_effective_admin_for_principal_v1(text) FROM PUBLIC;
 body:=pg_get_functiondef('orgmaster_core.read_portal_application_admin_for_principal_v1(text)'::regprocedure);
 IF strpos(body,'CREATE OR REPLACE FUNCTION orgmaster_core.read_portal_application_admin_for_principal_v1(')<>1
   OR strpos(body,'orgmaster_core.read_portal_effective_admin_for_principal_v1(p_principal)')=0 THEN
   RAISE EXCEPTION 'ERP_LATE_APPLICATION_DRIFT';
 END IF;
 body:=replace(body,'CREATE OR REPLACE FUNCTION orgmaster_core.read_portal_application_admin_for_principal_v1(',
   'CREATE FUNCTION orgmaster_core.read_erp_application_admin_for_principal_v1(');
 EXECUTE replace(body,'orgmaster_core.read_portal_effective_admin_for_principal_v1(p_principal)',
   'orgmaster_core.read_erp_effective_admin_for_principal_v1(p_principal)');
 REVOKE ALL ON FUNCTION orgmaster_core.read_erp_application_admin_for_principal_v1(text) FROM PUBLIC;
END;
$catalog$;

-- Apply the same scoped inputs as 104 after the immutable 094/095.
-- Derive from the installed native authority, never from an all-user list.
DO $erp$
DECLARE body text;
BEGIN
  IF to_regprocedure('orgmaster_contract.read_erp_session_authority_v1(text,text,text,text)') IS NULL
    OR to_regprocedure('orgmaster_core.read_portal_erp_authority_for_principal_v1(text,text,text,text)') IS NULL THEN
    RAISE EXCEPTION 'ERP_LATE_AUTHORITY_PREDECESSOR_DRIFT';
  END IF;
  body:=pg_get_viewdef('orgmaster_contract.v_application_administrator_effective_grants_v2'::regclass,true);
  IF strpos(body,'orgmaster_contract.v_application_administrator_grants_v1')=0 THEN RAISE EXCEPTION 'PORTAL_PRINCIPAL_ERP_ADMIN_PREDECESSOR_DRIFT'; END IF;
  body:=replace(body,'orgmaster_contract.v_application_administrator_grants_v1',
    'orgmaster_core.read_erp_application_admin_for_principal_v1(p_principal)');
  EXECUTE format('CREATE FUNCTION orgmaster_core.read_portal_erp_admin_for_principal_v1(p_principal text) RETURNS SETOF orgmaster_contract.v_application_administrator_effective_grants_v2 LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS %L',body);
  REVOKE ALL ON FUNCTION orgmaster_core.read_portal_erp_admin_for_principal_v1(text) FROM PUBLIC;
  body:=pg_get_functiondef('orgmaster_contract.read_erp_session_authority_v1(text,text,text,text)'::regprocedure);
  IF strpos(body,'CREATE OR REPLACE FUNCTION orgmaster_contract.read_erp_session_authority_v1(')<>1
    OR strpos(body,'orgmaster_contract.v_active_principal_accounts_v1')=0
    OR strpos(body,'orgmaster_contract.v_principal_display_profiles_v1')=0
    OR strpos(body,'orgmaster_contract.v_application_administrator_effective_grants_v2')=0 THEN RAISE EXCEPTION 'PORTAL_PRINCIPAL_ERP_PREDECESSOR_DRIFT'; END IF;
  body:=replace(body,'orgmaster_contract.read_erp_session_authority_v1(',
    'orgmaster_core.read_portal_erp_authority_for_principal_v1(');
  body:=replace(body,'orgmaster_contract.v_active_principal_accounts_v1',
    '(SELECT account.* FROM orgmaster_core.mapping_principals_for_identity_v1(p_issuer,p_subject) candidate
      CROSS JOIN LATERAL orgmaster_core.read_ai_pdm_principal_accounts_v1(candidate.principal_id,NULL,NULL,false) account
      WHERE candidate.principal_id IS NOT NULL)');
  body:=replace(body,'orgmaster_contract.v_principal_display_profiles_v1',
    'orgmaster_core.read_user_directory_profiles_batch_v1(ARRAY[p_principal])');
  body:=replace(body,'orgmaster_contract.v_application_administrator_effective_grants_v2',
    'orgmaster_core.read_portal_erp_admin_for_principal_v1(p_principal)');
  EXECUTE body;
  REVOKE ALL ON FUNCTION orgmaster_core.read_portal_erp_authority_for_principal_v1(text,text,text,text) FROM PUBLIC;
END;
$erp$;
COMMIT;
