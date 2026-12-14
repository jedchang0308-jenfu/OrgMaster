-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core, orgmaster_contract
-- contract-impact: same effective accounts, grants and visibility using current login inputs
-- compatibility: backward-compatible
-- governance-review: DEV-057
BEGIN;
SET LOCAL ROLE jenfu_orgmaster_migrator;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';
LOCK TABLE orgmaster_core.persistence_authority IN SHARE ROW EXCLUSIVE MODE;
LOCK TABLE orgmaster_core.persistence_artifacts IN SHARE ROW EXCLUSIVE MODE;

-- Keep the original 115 trigger, active-version selection, duplicate rows and
-- validation. Only two scalar fields are missing for the native grant readers.
DO $metadata$
DECLARE
  body text:=pg_get_functiondef('orgmaster_core.rebuild_current_governance_v1()'::regprocedure);
  anchor constant text:=$key$'kind',v.value->'kind',$key$;
BEGIN
  IF cardinality(string_to_array(body,anchor))<>2 OR strpos(body,$key$-'identityLinks'-'principalAdmissions'$key$)=0 THEN
    RAISE EXCEPTION 'LOGIN_PUBLICATION_PROJECTION_DRIFT';
  END IF;
  EXECUTE replace(body,anchor,anchor||$fields$
            'versionNumber',v.value->'versionNumber','publishedAt',v.value->'publishedAt',$fields$);
  PERFORM orgmaster_core.rebuild_current_governance_v1();
END;
$metadata$;

-- Preserve lookup and EXECUTE checks on the original dependency. Both sizes
-- pass through the same strict selector and full administration validator.
CREATE FUNCTION orgmaster_core.login_publication_v1() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $login$
BEGIN
  PERFORM 1 FROM orgmaster_core.read_administration_publication_v1() LIMIT 0;
  RETURN orgmaster_core.current_publication_v1(true);
END;
$login$;
REVOKE ALL ON FUNCTION orgmaster_core.login_publication_v1() FROM PUBLIC;

-- evaluate_pdm_accounts_v1 needs custom plans for the indexed provider
-- predicates. Bound the search over the optional confirmed-link joins only
-- inside the candidate reader. Do not change the cluster or connection.
ALTER FUNCTION orgmaster_core.read_employee_mapping_candidates_v1(text,timestamptz,boolean)
  SET join_collapse_limit=4;

-- No copied policy predicates. Preserve CTEs, native account checks, catalog
-- assertions, time windows, publication mode, lifecycle fences and result ABI.
DO $readers$
DECLARE
  reader regprocedure;
  body text;
  full_call constant text:='orgmaster_core.read_administration_publication_v1()';
  login_call constant text:='orgmaster_core.login_publication_v1()';
  catalog_branch constant text:=$branch$ELSIF p_application='orgmaster' THEN
 publication:=$branch$;
BEGIN
  FOREACH reader IN ARRAY ARRAY[
    'orgmaster_contract.read_portal_orgmaster_visibility_v1(text,text)'::regprocedure,
    'orgmaster_core.directory_pdm_eligibility_v1(jsonb)'::regprocedure,
    'orgmaster_core.evaluate_pdm_grants_v1(text,text,boolean,timestamptz,boolean)'::regprocedure
  ] LOOP
    body:=pg_get_functiondef(reader);
    IF cardinality(string_to_array(body,full_call))<>2 OR body ~ 'identityLinks|principalAdmissions|organizationSnapshot|externalRoleCatalogs'
       OR strpos(body,'roleAssignments')=0 OR strpos(body,'administration,grants')=0 THEN
      RAISE EXCEPTION 'LOGIN_PUBLICATION_READER_DRIFT: %',reader;
    END IF;
    EXECUTE replace(body,full_call,login_call);
  END LOOP;

  -- These two list readers already select the active version themselves.
  -- Keep their original zero/multiple/version-type behavior (no strict call).
  body:=pg_get_functiondef('orgmaster_core.read_portal_ordinary_for_principal_v1(text)'::regprocedure);
  IF cardinality(string_to_array(body,'SELECT artifact.payload'))<>2
     OR strpos(body,'orgmaster_core.current_governance_input_v1 artifact')=0
     OR body ~ 'identityLinks|principalAdmissions|organizationSnapshot|externalRoleCatalogs' THEN
    RAISE EXCEPTION 'LOGIN_ORDINARY_SOURCE_DRIFT';
  END IF;
  EXECUTE replace(body,'SELECT artifact.payload','SELECT artifact.login_payload AS payload');
  body:=pg_get_functiondef('orgmaster_core.read_portal_pdm_v4_for_principal_v1(text)'::regprocedure);
  IF cardinality(string_to_array(body,'governance.payload'))<>4
     OR strpos(body,'orgmaster_core.current_governance_input_v1 governance')=0
     OR body ~ 'identityLinks|principalAdmissions|organizationSnapshot|externalRoleCatalogs' THEN
    RAISE EXCEPTION 'LOGIN_PDM_SOURCE_DRIFT';
  END IF;
  EXECUTE replace(body,'governance.payload','governance.login_payload');

  -- The OrgMaster catalog uses only permissions and rolePermissionGrants.
  -- Leave FMS provenance, external catalogs and the bootstrap fallback intact.
  body:=replace(pg_get_functiondef('orgmaster_core.administrative_catalog_current_legacy_v1(text,jsonb)'::regprocedure),E'\r\n',E'\n');
  IF cardinality(string_to_array(body,catalog_branch||full_call))<>2 OR strpos(body,'rolePermissionGrants')=0 THEN
    RAISE EXCEPTION 'LOGIN_CATALOG_SOURCE_DRIFT';
  END IF;
  EXECUTE replace(body,catalog_branch||full_call,catalog_branch||login_call);
END;
$readers$;

-- Preserve the existing portal list's exact App, root and ordinary projections.
-- One metadata row per statement. Reuse the 115/120 Principal grant reader
-- instead of spooling a full publication per grant. Keep the full producer
-- for other callers and check original dependencies even on empty results.
DO $portal$
DECLARE
  body text:=pg_get_functiondef('orgmaster_core.read_portal_list_for_principal_v1(text)'::regprocedure);
  original constant text:='WITH login_effective AS MATERIALIZED (SELECT * FROM orgmaster_core.read_portal_effective_admin_for_principal_v1(p_principal))';
  full_call constant text:='orgmaster_core.read_administration_publication_v1()';
BEGIN
  IF cardinality(string_to_array(body,original))<>2 OR cardinality(string_to_array(body,full_call))<>3
     OR strpos(body,'login_roots')=0 OR strpos(body,'login_apps')=0 THEN
    RAISE EXCEPTION 'LOGIN_PORTAL_LIST_DRIFT';
  END IF;
  body:=replace(body,full_call,'(SELECT payload FROM login_version)');
  EXECUTE replace(body,original,$shared$WITH login_version AS MATERIALIZED (
      SELECT orgmaster_core.login_publication_v1() AS payload
      WHERE NOT EXISTS (SELECT FROM orgmaster_core.read_portal_effective_admin_for_principal_v1(p_principal) LIMIT 0)
        AND NOT EXISTS (SELECT FROM orgmaster_core.v_current_workspace_employees_v1 LIMIT 0)
    ), login_effective AS MATERIALIZED (
      SELECT v.payload AS publication, g.grant_payload
      FROM login_version v CROSS JOIN orgmaster_core.current_session_admin_v1(p_principal) g
    )$shared$);
END;
$portal$;
COMMIT;
