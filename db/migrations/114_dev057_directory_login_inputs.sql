-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core, orgmaster_contract
-- contract-impact: equivalent statement-local mapping and directory work
-- compatibility: backward-compatible
-- governance-review: DEV-057
BEGIN;
SET LOCAL ROLE jenfu_orgmaster_migrator;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';

-- Share only within a statement. Preserve every workspace row, including
-- duplicates, and keep lifecycle_blocks_application_v1 at the original site.
DO $mapping$
DECLARE
  reader regprocedure;
  old_sql text;
  new_sql text;
  employees constant text:='orgmaster_core.v_current_workspace_employees_v1 employee';
  targets constant text:='orgmaster_contract.v_principal_lifecycle_targets_v2 target';
BEGIN
  FOREACH reader IN ARRAY ARRAY[
    'orgmaster_core.read_native_employee_mappings_at_v1(timestamptz,boolean,text)'::regprocedure,
    'orgmaster_core.read_native_employee_mappings_batch_v1(timestamptz,boolean,text[])'::regprocedure
  ] LOOP
    SELECT prosrc INTO STRICT old_sql FROM pg_proc
      WHERE oid=reader AND provolatile='s' AND prosecdef AND prolang=(SELECT oid FROM pg_language WHERE lanname='sql');
    IF cardinality(string_to_array(old_sql,employees))<>3
      OR cardinality(string_to_array(old_sql,targets))<>3
      OR cardinality(string_to_array(old_sql,'WITH active_governance'))<>2 THEN
      RAISE EXCEPTION 'LOGIN_NATIVE_MAPPING_DRIFT';
    END IF;
    new_sql:=replace(replace(old_sql,employees,'login_employees employee'),targets,'login_targets target');
    new_sql:=replace(new_sql,'WITH active_governance','WITH login_employees AS MATERIALIZED (
      SELECT employee_id,employee_status FROM orgmaster_core.v_current_workspace_employees_v1
      WHERE employee_status=''active''
    ), login_targets AS MATERIALIZED (
      SELECT t.principal_id,t.event_id FROM orgmaster_contract.v_principal_lifecycle_targets_v2 t
      WHERE NOT p_publication AND EXISTS (
        SELECT FROM orgmaster_core.principal_lifecycle_delivery_v2 d
        WHERE d.event_id=t.event_id::uuid AND d.status<>''completed''
      )
    ), active_governance');
    EXECUTE replace(pg_get_functiondef(reader),old_sql,new_sql);
  END LOOP;
END;
$mapping$;

-- Expand principal admissions once per active version; the matching link,
-- account type, time and status predicates remain in the original query.
DO $accounts$
DECLARE
  reader regprocedure:='orgmaster_core.evaluate_pdm_accounts_v1(text,text,text,boolean,timestamptz,boolean)'::regprocedure;
  body text:=replace(pg_get_functiondef(reader),E'\r\n',E'\n');
  start_at constant text:='CROSS JOIN LATERAL jsonb_array_elements(
    CASE WHEN jsonb_typeof(version.payload#>''{policy,principalAdmissions}'')';
  end_at constant text:=') admission(value)';
  expansion text;
BEGIN
  IF cardinality(string_to_array(body,start_at))<>2 OR cardinality(string_to_array(body,end_at))<>2 THEN
    RAISE EXCEPTION 'LOGIN_ADMISSION_SOURCE_DRIFT';
  END IF;
  expansion:=start_at||split_part(split_part(body,start_at,2),end_at,1)||end_at;
  IF cardinality(string_to_array(body,'SELECT version.value AS payload'))<>2
    OR cardinality(string_to_array(body,'governance_account_types AS ('))<>2 THEN
    RAISE EXCEPTION 'LOGIN_ADMISSION_VERSION_DRIFT';
  END IF;
  -- A stable ordinal within the materialized CTE prevents matching links
  -- across versions even if the source contains duplicate version IDs.
  body:=replace(body,'SELECT version.value AS payload','SELECT row_number() OVER () AS version_row,version.value AS payload');
  body:=replace(body,expansion,'JOIN login_admissions admission ON admission.version_row=version.version_row');
  EXECUTE replace(body,'governance_account_types AS (',
    'login_admissions AS MATERIALIZED (
      SELECT version.version_row,admission.value FROM active_version version '||expansion||'
    ), governance_account_types AS (');
END;
$accounts$;

-- Retain all original grant predicates, joins and catalog checks. Only the
-- native account aggregate depends on Principal alone. Resolve it once per
-- distinct key, then join back to the original (possibly repeated) grants.
DO $grant_accounts$
DECLARE
  sql_text text:=pg_get_viewdef('orgmaster_core.v_effective_administrative_grants_v1'::regclass,true);
  marker constant text:='SELECT grants.payload AS publication,';
  split_at constant text:='JOIN LATERAL ( SELECT account.principal_id,';
  join_at constant text:=' native ON native.principal_id =';
  native_sql text;
BEGIN
  IF cardinality(string_to_array(sql_text,marker))<>2
     OR cardinality(string_to_array(sql_text,split_at))<>2
     OR cardinality(string_to_array(sql_text,join_at))<>2
     OR cardinality(string_to_array(sql_text,'WITH publication AS ('))<>2 OR strpos(sql_text,'grants AS (')=0
     OR NOT EXISTS(SELECT FROM pg_class WHERE oid='orgmaster_core.v_effective_administrative_grants_v1'::regclass
       AND 'security_barrier=true'=ANY(reloptions)) THEN
    RAISE EXCEPTION 'LOGIN_GRANT_SOURCE_DRIFT';
  END IF;
  native_sql:=split_part(split_part(sql_text,split_at,2),join_at,1);
  IF cardinality(string_to_array(native_sql,'grants.grant_payload'))<>2
    OR strpos(native_sql,'grants.grant_payload ->> ''principalId''::text')=0 THEN
    RAISE EXCEPTION 'LOGIN_GRANT_KEY_DRIFT';
  END IF;
  sql_text:=replace(sql_text,'WITH publication AS (','WITH publication AS MATERIALIZED (');
  sql_text:=split_part(sql_text,split_at,1)||'JOIN login_native'||join_at||split_part(sql_text,join_at,2);
  sql_text:=replace(sql_text,marker,', login_keys AS MATERIALIZED (
    SELECT DISTINCT grant_payload->>''principalId'' AS principal_id FROM grants
  ), login_native AS MATERIALIZED (
    SELECT verified.* FROM login_keys k CROSS JOIN LATERAL ( SELECT account.principal_id,'||
      replace(native_sql,'grants.grant_payload ->> ''principalId''::text','k.principal_id')||
    ' verified WHERE verified.principal_id=k.principal_id
  ) '||marker);
  EXECUTE 'CREATE OR REPLACE VIEW orgmaster_core.v_effective_administrative_grants_v1 WITH (security_barrier=true) AS '||sql_text;
END;
$grant_accounts$;

-- Keep duplicate matches and the original id/kind checks; avoid decoding
-- the whole historical version array into rows for these two login readers.
DO $selected_version$
DECLARE
  reader regprocedure;
  source_sql text;
  marker constant text:=$old$jsonb_array_elements(
                CASE
                    WHEN jsonb_typeof(governance.payload -> 'publishedVersions'::text) = 'array'::text THEN governance.payload -> 'publishedVersions'::text
                    ELSE '[]'::jsonb
                END) version(value)$old$;
BEGIN
  FOREACH reader IN ARRAY ARRAY[
    'orgmaster_core.read_session_principals_for_principal_v1(text)'::regprocedure,
    'orgmaster_core.read_user_directory_orgmaster_principals_v1()'::regprocedure
  ] LOOP
    source_sql:=replace(pg_get_functiondef(reader),E'\r\n',E'\n');
    IF cardinality(string_to_array(source_sql,marker))<>2
      OR strpos(source_sql,'(version.value ->> ''id''::text) = (governance.payload ->> ''activePolicyVersionId''::text)')=0 THEN
      RAISE EXCEPTION 'LOGIN_CURRENT_VERSION_DRIFT';
    END IF;
    EXECUTE replace(source_sql,marker,
      'orgmaster_core.governance_versions_for_id_v1(governance.payload->''publishedVersions'',
        governance.payload->>''activePolicyVersionId'') version(value)');
  END LOOP;
END;
$selected_version$;

COMMIT;
