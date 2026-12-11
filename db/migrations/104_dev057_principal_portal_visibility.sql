-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core, orgmaster_contract
-- contract-impact: additive Principal and exact-provider Portal list reader
-- compatibility: backward-compatible
-- governance-review: DEV-057 / JENFU DEV-015
BEGIN;
SET LOCAL ROLE jenfu_orgmaster_migrator;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';

-- The historical Portal list uses PDM V4 and FMS V2, not the launch readers'
-- PDM V6/FMS V5. Clone those exact evaluators with only their typed identity
-- inputs scoped to one Principal; retain all aliases and ambiguity checks.
DO $ordinary$
DECLARE source_view text; reader text; body text;
BEGIN
  FOR source_view,reader IN SELECT * FROM (VALUES
    ('orgmaster_contract.v_ai_pdm_principal_effective_grants_v4','read_portal_pdm_v4_for_principal_v1'),
    ('orgmaster_contract.v_fms_authority_v2','read_portal_fms_v2_for_principal_v1'),
    ('orgmaster_core.v_portal_visibility_before_administration_v1','read_portal_ordinary_for_principal_v1')
  ) sources(view_name,reader_name) LOOP
    body:=pg_get_viewdef(source_view::regclass,true);
    IF strpos(body,'orgmaster_contract.v_active_principal_accounts_v1')=0 THEN RAISE EXCEPTION 'PORTAL_PRINCIPAL_ORDINARY_PREDECESSOR_DRIFT'; END IF;
    body:=replace(body,'orgmaster_contract.v_active_principal_accounts_v1',
      'orgmaster_core.read_ai_pdm_principal_accounts_v1(p_principal,NULL,NULL,false)');
    body:=replace(body,'orgmaster_contract.v_active_principal_mappings_v1',
      'orgmaster_core.read_employee_mappings_at_v1(p_principal,CURRENT_TIMESTAMP,false)');
    IF source_view='orgmaster_core.v_portal_visibility_before_administration_v1' THEN
      IF strpos(body,'orgmaster_contract.v_ai_pdm_principal_effective_grants_v4')=0
        OR strpos(body,'orgmaster_contract.v_fms_authority_v2')=0 THEN RAISE EXCEPTION 'PORTAL_PRINCIPAL_LEGACY_VERSION_DRIFT'; END IF;
      body:=replace(body,'orgmaster_contract.v_ai_pdm_principal_effective_grants_v4','orgmaster_core.read_portal_pdm_v4_for_principal_v1(p_principal)');
      body:=replace(body,'orgmaster_contract.v_fms_authority_v2','orgmaster_core.read_portal_fms_v2_for_principal_v1(p_principal)');
    END IF;
    EXECUTE format('CREATE FUNCTION orgmaster_core.%I(p_principal text) RETURNS SETOF %s LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS %L',reader,source_view,body);
    EXECUTE format('REVOKE ALL ON FUNCTION orgmaster_core.%I(text) FROM PUBLIC',reader);
  END LOOP;
END;
$ordinary$;

DO $administration$
DECLARE body text:=pg_get_viewdef('orgmaster_core.v_effective_administrative_grants_v1'::regclass,true);
  source text:=$source$jsonb_array_elements(COALESCE(publication.payload #> '{policy,administration,grants}'::text[], '[]'::jsonb))$source$;
  original_name text; reader text;
BEGIN
  IF strpos(body,source)=0 THEN RAISE EXCEPTION 'PORTAL_PRINCIPAL_ADMIN_PREDECESSOR_DRIFT'; END IF;
  body:=replace(body,source,$scoped$jsonb_path_query(COALESCE(publication.payload #> '{policy,administration,grants}'::text[], '[]'::jsonb),
    '$[*] ? (@.principalId == $principal)',jsonb_build_object('principal',p_principal))$scoped$);
  body:=replace(body,'orgmaster_contract.v_active_principal_accounts_v1',
    'orgmaster_core.read_ai_pdm_principal_accounts_v1(p_principal,NULL,NULL,false)');
  EXECUTE format('CREATE FUNCTION orgmaster_core.read_portal_effective_admin_for_principal_v1(p_principal text) RETURNS SETOF orgmaster_core.v_effective_administrative_grants_v1 LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS %L',body);
  REVOKE ALL ON FUNCTION orgmaster_core.read_portal_effective_admin_for_principal_v1(text) FROM PUBLIC;
  FOR original_name,reader IN SELECT * FROM (VALUES
    ('orgmaster_contract.read_application_administrator_grants_v1','read_portal_application_admin_for_principal_v1'),
    ('orgmaster_contract.read_platform_administrator_grants_v1','read_portal_root_for_principal_v1')
  ) sources(original_name,reader_name) LOOP
    body:=pg_get_functiondef((original_name||'()')::regprocedure);
    IF strpos(body,'orgmaster_core.v_effective_administrative_grants_v1')=0 THEN RAISE EXCEPTION 'PORTAL_PRINCIPAL_ADMIN_READER_DRIFT'; END IF;
    body:=replace(body,original_name||'()','orgmaster_core.'||reader||'(p_principal text)');
    body:=replace(body,'orgmaster_core.v_effective_administrative_grants_v1','orgmaster_core.read_portal_effective_admin_for_principal_v1(p_principal)');
    EXECUTE body;
    EXECUTE format('REVOKE ALL ON FUNCTION orgmaster_core.%I(text) FROM PUBLIC',reader);
  END LOOP;
END;
$administration$;

-- Keep the original grouping/UNION and numeric versions. ERP's existing
-- environment-specific branch is composed separately below, just as 093 does.
DO $list$
DECLARE body text; outer_reader regprocedure:=COALESCE(
    to_regprocedure('orgmaster_contract.read_portal_app_visibility_before_erp_v1()'),
    'orgmaster_contract.read_portal_app_visibility_administration_v1()'::regprocedure);
BEGIN
  body:=pg_get_functiondef('orgmaster_contract.read_portal_app_visibility_before_grease_trap_v1()'::regprocedure);
  IF strpos(body,'orgmaster_core.v_portal_visibility_before_administration_v1')=0
    OR strpos(body,'orgmaster_contract.v_application_administrator_grants_v1')=0 THEN RAISE EXCEPTION 'PORTAL_PRINCIPAL_LIST_PREDECESSOR_DRIFT'; END IF;
  body:=replace(body,'orgmaster_contract.read_portal_app_visibility_before_grease_trap_v1()',
    'orgmaster_core.read_portal_before_grease_for_principal_v1(p_principal text)');
  -- Preserve the view's generated correlation alias in the SELECT list.
  body:=replace(body,'FROM orgmaster_core.v_portal_visibility_before_administration_v1',
    'FROM orgmaster_core.read_portal_ordinary_for_principal_v1(p_principal) v_portal_visibility_before_administration_v1');
  body:=replace(body,'orgmaster_contract.v_application_administrator_grants_v1',
    'orgmaster_core.read_portal_application_admin_for_principal_v1(p_principal)');
  body:=replace(body,'orgmaster_contract.v_active_principal_accounts_v1',
    'orgmaster_core.read_ai_pdm_principal_accounts_v1(p_principal,NULL,NULL,false)');
  EXECUTE body;
  REVOKE ALL ON FUNCTION orgmaster_core.read_portal_before_grease_for_principal_v1(text) FROM PUBLIC;

  body:=pg_get_functiondef(outer_reader);
  IF strpos(body,'orgmaster_contract.read_portal_app_visibility_before_grease_trap_v1()')=0
    OR strpos(body,'orgmaster_core.v_grease_trap_effective_grants_v1')=0
    OR strpos(body,'orgmaster_contract.v_platform_administrator_grants_v1')=0 THEN RAISE EXCEPTION 'PORTAL_PRINCIPAL_FINAL_PREDECESSOR_DRIFT'; END IF;
  body:=replace(body,split_part(outer_reader::text,'(',1)||'()',
    'orgmaster_core.read_portal_list_for_principal_v1(p_principal text)');
  body:=replace(body,'orgmaster_contract.read_portal_app_visibility_before_grease_trap_v1()',
    'orgmaster_core.read_portal_before_grease_for_principal_v1(p_principal)');
  body:=replace(body,'orgmaster_core.v_grease_trap_effective_grants_v1',
    '(SELECT grant_row.* FROM (SELECT DISTINCT employee_id FROM orgmaster_core.read_ai_pdm_principal_accounts_v1(p_principal,NULL,NULL,false)) employee CROSS JOIN LATERAL orgmaster_contract.read_grease_trap_grant_v1(p_principal,employee.employee_id) grant_row)');
  body:=replace(body,'orgmaster_contract.v_active_principal_accounts_v1',
    'orgmaster_core.read_ai_pdm_principal_accounts_v1(p_principal,NULL,NULL,false)');
  body:=replace(body,'orgmaster_contract.v_platform_administrator_grants_v1',
    'orgmaster_core.read_portal_root_for_principal_v1(p_principal)');
  body:=replace(body,'orgmaster_contract.v_active_principal_mappings_v1',
    'orgmaster_core.read_employee_mappings_at_v1(p_principal,CURRENT_TIMESTAMP,false)');
  EXECUTE body;
  REVOKE ALL ON FUNCTION orgmaster_core.read_portal_list_for_principal_v1(text) FROM PUBLIC;
END;
$list$;

-- Existing ERP installations retain their own authority rules and version pin.
-- No ERP schema, role, lifecycle hook, publication or service is installed here.
-- Scope the already-installed point reader's inputs without substituting a new
-- authority algorithm or calling its all-user visibility enumerator.
DO $erp$
DECLARE body text;
BEGIN
  IF to_regprocedure('orgmaster_contract.read_erp_session_authority_v1(text,text,text,text)') IS NOT NULL THEN
    body:=pg_get_viewdef('orgmaster_contract.v_application_administrator_effective_grants_v2'::regclass,true);
    IF strpos(body,'orgmaster_contract.v_application_administrator_grants_v1')=0 THEN RAISE EXCEPTION 'PORTAL_PRINCIPAL_ERP_ADMIN_PREDECESSOR_DRIFT'; END IF;
    body:=replace(body,'orgmaster_contract.v_application_administrator_grants_v1',
      'orgmaster_core.read_portal_application_admin_for_principal_v1(p_principal)');
    EXECUTE format('CREATE FUNCTION orgmaster_core.read_portal_erp_admin_for_principal_v1(p_principal text) RETURNS SETOF orgmaster_contract.v_application_administrator_effective_grants_v2 LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS %L',body);
    REVOKE ALL ON FUNCTION orgmaster_core.read_portal_erp_admin_for_principal_v1(text) FROM PUBLIC;
    body:=pg_get_functiondef('orgmaster_contract.read_erp_session_authority_v1(text,text,text,text)'::regprocedure);
    IF strpos(body,'orgmaster_contract.v_active_principal_accounts_v1')=0
      OR strpos(body,'orgmaster_contract.v_principal_display_profiles_v1')=0
      OR strpos(body,'orgmaster_contract.v_application_administrator_effective_grants_v2')=0 THEN RAISE EXCEPTION 'PORTAL_PRINCIPAL_ERP_PREDECESSOR_DRIFT'; END IF;
    body:=replace(body,'orgmaster_contract.read_erp_session_authority_v1(',
      'orgmaster_core.read_portal_erp_authority_for_principal_v1(');
    body:=replace(body,'orgmaster_contract.v_active_principal_accounts_v1',
      'orgmaster_core.read_ai_pdm_principal_accounts_v1(p_principal,NULL,NULL,false)');
    body:=replace(body,'orgmaster_contract.v_principal_display_profiles_v1',
      'orgmaster_core.read_user_directory_profiles_batch_v1(ARRAY[p_principal])');
    body:=replace(body,'orgmaster_contract.v_application_administrator_effective_grants_v2',
      'orgmaster_core.read_portal_erp_admin_for_principal_v1(p_principal)');
    EXECUTE body;
    REVOKE ALL ON FUNCTION orgmaster_core.read_portal_erp_authority_for_principal_v1(text,text,text,text) FROM PUBLIC;
  END IF;
END;
$erp$;

CREATE FUNCTION orgmaster_contract.read_portal_principal_visibility_v1(p_principal text,p_issuer text,p_subject text)
RETURNS TABLE(application_id text,principal_issuer text,principal_subject text,assignment_version bigint,visibility_state text)
LANGUAGE plpgsql STABLE STRICT SECURITY DEFINER SET search_path=pg_catalog AS $reader$
DECLARE erp_visible boolean;
BEGIN
  IF btrim(p_principal)='' OR btrim(p_issuer)='' OR btrim(p_subject)='' THEN RETURN; END IF;
  SELECT strpos(prosrc,'erp_visible_grants_v1')>0 INTO STRICT erp_visible FROM pg_proc
    WHERE oid='orgmaster_contract.read_portal_app_visibility_administration_v1()'::regprocedure;
  RETURN QUERY SELECT visible.application_id,visible.principal_issuer,visible.principal_subject,
      visible.assignment_version,visible.visibility_state
    FROM orgmaster_core.read_portal_list_for_principal_v1(p_principal) visible
    WHERE visible.principal_issuer=p_issuer AND visible.principal_subject=p_subject
      AND (NOT erp_visible OR visible.application_id<>'erp-hcm');
  IF erp_visible THEN
    IF to_regprocedure('orgmaster_core.read_portal_erp_authority_for_principal_v1(text,text,text,text)') IS NULL THEN
      RAISE EXCEPTION 'PORTAL_ERP_SCOPED_AUTHORITY_UNAVAILABLE';
    END IF;
    RETURN QUERY EXECUTE $erp_query$
      SELECT 'erp-hcm'::text,g.principal_issuer,g.principal_subject,g.assignment_version,'visible'::text
      FROM (SELECT DISTINCT account.employee_id FROM orgmaster_core.read_ai_pdm_principal_accounts_v1($1,NULL,NULL,false) account
        WHERE account.principal_id=$1 AND account.principal_issuer=$2 AND account.principal_subject=$3
          AND account.employee_status='active' AND account.account_type IN('human_personal','human_privileged')) account
      CROSS JOIN LATERAL orgmaster_core.read_portal_erp_authority_for_principal_v1($1,account.employee_id,$2,$3) g
    $erp_query$ USING p_principal,p_issuer,p_subject;
  END IF;
END;
$reader$;
REVOKE ALL ON FUNCTION orgmaster_contract.read_portal_principal_visibility_v1(text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION orgmaster_contract.read_portal_principal_visibility_v1(text,text,text) TO jenfu_platform_runtime;
COMMIT;
