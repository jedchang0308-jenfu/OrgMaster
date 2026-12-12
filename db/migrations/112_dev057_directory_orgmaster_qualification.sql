-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core, orgmaster_contract
-- contract-impact: equivalent request-local OrgMaster directory qualification
-- compatibility: backward-compatible
-- governance-review: DEV-057
BEGIN;
SET LOCAL ROLE jenfu_orgmaster_migrator;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';

-- The complete directory needs the same ordinary/App-admin/platform-root
-- UNION as the session contract, but not three independent mapping reads and
-- two independent evaluations of the same effective administration source.
-- Copy the existing SQL projections verbatim; only common inputs are shared
-- for this one statement. Public readers, session policy and gates stay intact.
DO $qualification$
DECLARE session_sql text; app_sql text; root_sql text; body text;
  relation_name constant text:='orgmaster_core.v_effective_administrative_grants_v1';
  mapping_name constant text:='orgmaster_contract.v_active_principal_mappings_v1';
BEGIN
  SELECT prosrc INTO STRICT session_sql FROM pg_proc WHERE oid=
    'orgmaster_contract.read_orgmaster_session_principals_administration_v1()'::regprocedure
    AND prolang=(SELECT oid FROM pg_language WHERE lanname='sql') AND provolatile='s' AND prosecdef;
  SELECT prosrc INTO STRICT app_sql FROM pg_proc WHERE oid=
    'orgmaster_contract.read_application_administrator_grants_v1()'::regprocedure
    AND prolang=(SELECT oid FROM pg_language WHERE lanname='sql') AND provolatile='s' AND prosecdef;
  SELECT prosrc INTO STRICT root_sql FROM pg_proc WHERE oid=
    'orgmaster_contract.read_platform_administrator_grants_v1()'::regprocedure
    AND prolang=(SELECT oid FROM pg_language WHERE lanname='sql') AND provolatile='s' AND prosecdef;
  IF cardinality(string_to_array(session_sql,mapping_name))<>4
    OR cardinality(string_to_array(session_sql,'orgmaster_contract.v_application_administrator_grants_v1'))<>2
    OR cardinality(string_to_array(session_sql,'orgmaster_contract.v_platform_administrator_grants_v1'))<>2
    OR cardinality(string_to_array(app_sql,relation_name))<>2
    OR cardinality(string_to_array(root_sql,relation_name))<>2
    OR strpos(session_sql,'directory_shared_')>0 OR strpos(app_sql,'directory_shared_')>0
    OR strpos(root_sql,'directory_shared_')>0 THEN
    RAISE EXCEPTION 'DEV057_DIRECTORY_ORGMASTER_QUALIFICATION_PREDECESSOR_DRIFT';
  END IF;
  session_sql:=regexp_replace(session_sql,';[[:space:]]*$','');
  app_sql:=regexp_replace(app_sql,';[[:space:]]*$','');
  root_sql:=regexp_replace(root_sql,';[[:space:]]*$','');
  session_sql:=replace(replace(replace(session_sql,mapping_name,'directory_shared_mappings'),
    'orgmaster_contract.v_application_administrator_grants_v1','directory_shared_app_administrators'),
    'orgmaster_contract.v_platform_administrator_grants_v1','directory_shared_platform_administrators');
  body:='BEGIN
    -- Preserve the original optional-contract dependency failures without
    -- executing their qualification functions a second time.
    PERFORM 1 FROM orgmaster_contract.v_orgmaster_session_principals_v2 LIMIT 0;
    PERFORM 1 FROM orgmaster_contract.v_application_administrator_grants_v1 LIMIT 0;
    PERFORM 1 FROM orgmaster_contract.v_platform_administrator_grants_v1 LIMIT 0;
    RETURN QUERY WITH directory_shared_mappings AS MATERIALIZED (
      SELECT * FROM orgmaster_contract.v_active_principal_mappings_v1
    ), directory_shared_effective_administrators AS MATERIALIZED (
      SELECT * FROM orgmaster_core.v_effective_administrative_grants_v1
    ), directory_shared_app_administrators AS MATERIALIZED ('||
      replace(app_sql,relation_name,'directory_shared_effective_administrators')||
    '), directory_shared_platform_administrators AS MATERIALIZED ('||
      replace(root_sql,relation_name,'directory_shared_effective_administrators')||
    ') SELECT source.* FROM ('||session_sql||') source;
  END;';
  EXECUTE 'CREATE FUNCTION orgmaster_core.read_user_directory_orgmaster_principals_v1()
    RETURNS TABLE(contract_version text,principal_issuer text,principal_subject text,principal_id text,
      employee_id text,employee_status text,mapping_version bigint,published_at timestamptz)
    LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS '||quote_literal(body);
END;
$qualification$;
REVOKE ALL ON FUNCTION orgmaster_core.read_user_directory_orgmaster_principals_v1() FROM PUBLIC;

DO $directory$
DECLARE body text:=pg_get_functiondef('orgmaster_core.read_user_directory_v2(jsonb,text)'::regprocedure);
  prior constant text:='FROM orgmaster_contract.v_orgmaster_session_principals_v2;';
BEGIN
  IF cardinality(string_to_array(body,prior))<>2 THEN
    RAISE EXCEPTION 'DEV057_DIRECTORY_ORGMASTER_READER_PREDECESSOR_DRIFT';
  END IF;
  EXECUTE replace(body,prior,'FROM orgmaster_core.read_user_directory_orgmaster_principals_v1();');
END;
$directory$;
COMMIT;
