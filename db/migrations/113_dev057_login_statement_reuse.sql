-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core, orgmaster_contract
-- contract-impact: equivalent statement-local reuse in login readers
-- compatibility: backward-compatible
-- governance-review: DEV-057
BEGIN;
SET LOCAL ROLE jenfu_orgmaster_migrator;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';

-- 104 already selects only this Principal's grants. Decouple the account
-- aggregate from each individual grant. Keep the exact native tuple join.
DO $admin$
DECLARE
  f regprocedure:='orgmaster_core.read_portal_effective_admin_for_principal_v1(text)'::regprocedure;
  body text:=pg_get_functiondef(f);
  old_call constant text:=$call$orgmaster_core.read_ai_pdm_principal_accounts_v1(grants.grant_payload ->> 'principalId'::text, NULL::text, NULL::text, false)$call$;
BEGIN
  IF cardinality(string_to_array(body,old_call))<>2 OR
    strpos(body,'@.principalId == $principal')=0 OR strpos(body,'native.principal_id =')=0 THEN
    RAISE EXCEPTION 'LOGIN_ADMIN_INPUT_DRIFT';
  END IF;
  EXECUTE replace(body,old_call,'orgmaster_core.read_ai_pdm_principal_accounts_v1(p_principal,NULL,NULL,false)');
END;
$admin$;

-- Reuse the two existing projections over one effective set. The Portal
-- list and OrgMaster session still have different eligibility/UNION rules.
DO $shared$
DECLARE
  app_sql text; root_sql text; before_sql text; source_sql text; body text;
  reader regprocedure;
  effective constant text:='orgmaster_core.read_portal_effective_admin_for_principal_v1(p_principal)';
  app constant text:='orgmaster_core.read_portal_application_admin_for_principal_v1(p_principal)';
  root_reader constant text:='orgmaster_core.read_portal_root_for_principal_v1(p_principal)';
  mapping constant text:='orgmaster_core.read_employee_mappings_at_v1(p_principal,CURRENT_TIMESTAMP,false)';
  accounts constant text:='orgmaster_core.read_ai_pdm_principal_accounts_v1(p_principal,NULL,NULL,false)';
  before_reader constant text:='orgmaster_core.read_portal_before_grease_for_principal_v1(p_principal)';
  common text;
BEGIN
  SELECT rtrim(prosrc,E' \t\r\n;') INTO STRICT app_sql FROM pg_proc
    WHERE oid='orgmaster_core.read_portal_application_admin_for_principal_v1(text)'::regprocedure;
  SELECT rtrim(prosrc,E' \t\r\n;') INTO STRICT root_sql FROM pg_proc
    WHERE oid='orgmaster_core.read_portal_root_for_principal_v1(text)'::regprocedure;
  SELECT rtrim(prosrc,E' \t\r\n;') INTO STRICT before_sql FROM pg_proc
    WHERE oid='orgmaster_core.read_portal_before_grease_for_principal_v1(text)'::regprocedure;
  IF cardinality(string_to_array(app_sql,effective))<>2 OR cardinality(string_to_array(root_sql,effective))<>2 THEN
    RAISE EXCEPTION 'LOGIN_ADMIN_PROJECTION_DRIFT';
  END IF;
  common:='WITH login_effective AS MATERIALIZED (SELECT * FROM '||effective||'),
    login_apps AS ('||replace(app_sql,effective,'login_effective')||'),
    login_roots AS ('||replace(root_sql,effective,'login_effective')||')';
  FOREACH reader IN ARRAY ARRAY[
    'orgmaster_core.read_session_principals_for_principal_v1(text)'::regprocedure,
    'orgmaster_core.read_portal_list_for_principal_v1(text)'::regprocedure
  ] LOOP
    SELECT prosrc INTO STRICT source_sql FROM pg_proc WHERE oid=reader AND prosecdef AND provolatile='s';
    body:=source_sql;
    IF reader='orgmaster_core.read_portal_list_for_principal_v1(text)'::regprocedure THEN
      IF cardinality(string_to_array(body,before_reader))<>2 THEN RAISE EXCEPTION 'LOGIN_LIST_DRIFT'; END IF;
      body:=replace(body,before_reader,'('||before_sql||') AS login_before_grease');
      IF cardinality(string_to_array(body,accounts))<>4 THEN RAISE EXCEPTION 'LOGIN_LIST_ACCOUNTS_DRIFT'; END IF;
      body:=common||', login_accounts AS MATERIALIZED (SELECT * FROM '||accounts||') '||replace(body,accounts,'login_accounts');
    ELSE
      IF cardinality(string_to_array(body,mapping))<>4 THEN RAISE EXCEPTION 'LOGIN_MAPPING_DRIFT'; END IF;
      body:=common||', login_mapping AS MATERIALIZED (SELECT * FROM '||mapping||') '||replace(body,mapping,'login_mapping');
    END IF;
    IF cardinality(string_to_array(body,app))<>2 OR cardinality(string_to_array(body,root_reader))<>2 THEN
      RAISE EXCEPTION 'LOGIN_ADMIN_REFERENCES_DRIFT';
    END IF;
    body:=replace(replace(body,app,'login_apps'),root_reader,'login_roots');
    EXECUTE replace(pg_get_functiondef(reader),source_sql,body);
  END LOOP;
END;
$shared$;

-- PDM must still validate every candidate's catalog, including other Apps.
-- Only the native eligibility test is identical for repeated Principal +
-- Employee pairs at the same p_at and publication mode. Cache negatives too.
DO $pdm$
DECLARE
  body text:=pg_get_functiondef('orgmaster_core.evaluate_pdm_grants_v1(text,text,boolean,timestamptz,boolean)'::regprocedure);
  first_marker constant text:='LOOP
   SELECT EXISTS(SELECT 1 FROM (';
  last_marker constant text:='INTO native_eligible;';
BEGIN
  IF cardinality(string_to_array(body,first_marker))<>2 OR cardinality(string_to_array(body,last_marker))<>2
    OR cardinality(string_to_array(body,'native_eligible boolean;'))<>2 THEN RAISE EXCEPTION 'LOGIN_PDM_INPUT_DRIFT'; END IF;
  body:=replace(body,'native_eligible boolean;', 'native_eligible boolean; native_checks jsonb:=''{}''; pair_key text;');
  body:=replace(body,first_marker,$start$LOOP
   pair_key:=jsonb_build_array(candidate_grant->>'principalId',candidate_grant->>'employeeId')::text;
   IF native_checks ? pair_key THEN
     native_eligible:=(native_checks->>pair_key)::boolean;
   ELSE
   SELECT EXISTS(SELECT 1 FROM ($start$);
  EXECUTE replace(body,last_marker,$end$INTO native_eligible;
     native_checks:=native_checks||jsonb_build_object(pair_key,native_eligible);
   END IF;$end$);
END;
$pdm$;

-- Preserve the original private reader for other callers. This private
-- variant consumes the complete native rows already read by the SSO reader.
-- Never grant callers the ability to supply their own account evidence.
DO $target$
DECLARE
  helper text:=pg_get_functiondef('orgmaster_core.read_target_app_administration_v1(text,text,text)'::regprocedure);
  target text:=pg_get_functiondef('orgmaster_contract.read_portal_target_visibility_v1(text,text)'::regprocedure);
  signature constant text:='orgmaster_core.read_target_app_administration_v1(p_principal text, p_employee text, p_app text)';
  accounts constant text:='orgmaster_core.read_ai_pdm_principal_accounts_v1(p_principal,NULL,NULL,false)';
  admin_call constant text:='orgmaster_core.read_target_app_administration_v1(p_principal,employee,p_app)';
BEGIN
  IF cardinality(string_to_array(helper,signature))<>2 OR cardinality(string_to_array(helper,accounts))<>2
     OR cardinality(string_to_array(target,accounts))<>2 OR cardinality(string_to_array(target,admin_call))<>3
     OR cardinality(string_to_array(target,'DECLARE employee text;'))<>2
     OR cardinality(string_to_array(target,'SELECT min(a.employee_id)'))<>2 THEN
    RAISE EXCEPTION 'LOGIN_TARGET_INPUT_DRIFT';
  END IF;
  helper:=replace(helper,signature,'orgmaster_core.read_login_app_admin_v1(p_principal text, p_employee text, p_app text, p_rows orgmaster_contract.v_active_principal_accounts_v1[])');
  EXECUTE replace(helper,accounts,'unnest(p_rows)');
  REVOKE ALL ON FUNCTION orgmaster_core.read_login_app_admin_v1(text,text,text,orgmaster_contract.v_active_principal_accounts_v1[]) FROM PUBLIC;
  target:=replace(target,accounts,'unnest(login_rows)');
  target:=replace(target,'DECLARE employee text;','DECLARE employee text; login_rows orgmaster_contract.v_active_principal_accounts_v1[];');
  target:=replace(target,'SELECT min(a.employee_id)','SELECT array_agg(src) INTO login_rows FROM '||accounts||' src;
 SELECT min(a.employee_id)');
  EXECUTE replace(target,admin_call,'orgmaster_core.read_login_app_admin_v1(p_principal,employee,p_app,login_rows)');
END;
$target$;
COMMIT;
