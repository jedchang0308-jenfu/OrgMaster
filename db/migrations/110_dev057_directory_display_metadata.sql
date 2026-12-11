-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core, orgmaster_contract
-- contract-impact: preserve shared directory display metadata on selected App pages
-- compatibility: backward-compatible
-- governance-review: DEV-057
BEGIN;
SET LOCAL ROLE jenfu_orgmaster_migrator;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';

-- Only raw, versioned ProJED profile metadata crosses this boundary. Admission
-- rows identify the same Principal as the legacy complete directory, including
-- inactive and account-less admissions. Neither publication, external status,
-- login eligibility nor employee-link qualification is evaluated here.
CREATE FUNCTION orgmaster_core.read_user_directory_metadata_batch_v1(p_principals text[])
RETURNS TABLE(principal_id text,display_name text,email text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $metadata$
BEGIN
  IF COALESCE(cardinality(p_principals),0)=0 THEN RETURN; END IF;
  -- Do not even plan the optional partner query when none of the requested
  -- Principals has an admission that could contribute display metadata.
  IF NOT EXISTS(SELECT FROM orgmaster_core.projed_principal_admissions admission
    WHERE admission.principal_id=ANY(p_principals)) THEN RETURN; END IF;
  RETURN QUERY
  WITH admissions AS MATERIALIZED (
    SELECT admission.principal_id,admission.google_subject
    FROM orgmaster_core.projed_principal_admissions admission
    WHERE admission.principal_id=ANY(p_principals)
  ), accounts AS MATERIALIZED (
    SELECT * FROM projed_contract.read_user_directory_v1()
  )
  SELECT DISTINCT ON (admission.principal_id)
    admission.principal_id,account.display_name,account.email
  FROM admissions admission LEFT JOIN accounts account USING(google_subject)
  -- Same first account as the complete directory's ordered JSON aggregation.
  ORDER BY admission.principal_id,lower(COALESCE(account.email,admission.google_subject));
EXCEPTION WHEN undefined_table OR undefined_function OR invalid_schema_name OR insufficient_privilege THEN
  -- A missing optional profile source retains the selected directory's existing
  -- nullable metadata. It cannot remove users or assert an App qualification.
  RETURN;
END;
$metadata$;
REVOKE ALL ON FUNCTION orgmaster_core.read_user_directory_metadata_batch_v1(text[]) FROM PUBLIC;

DO $directory$
DECLARE body text:=replace(pg_get_functiondef(
  'orgmaster_core.read_user_directory_v2(jsonb,text)'::regprocedure),E'\r\n',E'\n');
  prior_cte constant text:=E'), employees AS MATERIALIZED (\n      SELECT * FROM orgmaster_core.v_current_workspace_employees_v1';
  next_cte constant text:=E'), metadata AS MATERIALIZED (\n      SELECT * FROM orgmaster_core.read_user_directory_metadata_batch_v1(\n        ARRAY(SELECT principal_id FROM owners WHERE p_application IS NOT NULL))\n    ), employees AS MATERIALIZED (\n      SELECT * FROM orgmaster_core.v_current_workspace_employees_v1';
  prior_fields constant text:='''displayName'',display.employee_name,''email'',NULL,';
  next_fields constant text:='''displayName'',COALESCE(display.employee_name,metadata.display_name),''email'',metadata.email,';
  prior_join constant text:='FROM owners owner LEFT JOIN profiles display USING(principal_id);';
  next_join constant text:='FROM owners owner LEFT JOIN profiles display USING(principal_id)
      LEFT JOIN metadata USING(principal_id);';
BEGIN
  IF cardinality(string_to_array(body,prior_cte))<>2
    OR cardinality(string_to_array(body,prior_fields))<>2
    OR cardinality(string_to_array(body,prior_join))<>2 THEN
    RAISE EXCEPTION 'DEV057_DIRECTORY_METADATA_PREDECESSOR_DRIFT';
  END IF;
  EXECUTE replace(replace(replace(body,prior_cte,next_cte),prior_fields,next_fields),prior_join,next_join);
END;
$directory$;
COMMIT;
