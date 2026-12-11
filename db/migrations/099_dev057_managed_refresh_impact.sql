-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core, orgmaster_contract
-- contract-impact: scoped workload-only managed refresh impact reader
-- compatibility: backward-compatible
-- governance-review: DEV-057
BEGIN;
SET LOCAL ROLE jenfu_orgmaster_migrator;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';

CREATE FUNCTION orgmaster_core.read_managed_refresh_impact_v1(p_customer text,p_directory_user text)
RETURNS text[] LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $reader$
DECLARE identity_row record; targets text[];
BEGIN
  PERFORM orgmaster_core.assert_lifecycle_executor_v2(NULL);
  BEGIN
    SELECT employee_id,principal_id INTO STRICT identity_row
      FROM orgmaster_core.read_managed_login_identity_v1(p_customer,p_directory_user);
  EXCEPTION WHEN no_data_found THEN RETURN NULL;
  END;
  IF identity_row.employee_id IS NULL OR identity_row.employee_id !~ '^\S(.{0,253}\S)?$'
    OR identity_row.principal_id IS NOT NULL AND identity_row.principal_id !~ '^\S(.{0,253}\S)?$' THEN
    RAISE EXCEPTION 'MANAGED_LIFECYCLE_DATABASE_CONTRACT_INVALID';
  END IF;
  WITH RECURSIVE document AS MATERIALIZED (
      SELECT payload->>'activePolicyVersionId' AS active_id, payload->'publishedVersions' AS versions
      FROM orgmaster_core.read_active_persistence_artifact_v1('orgmaster-governance.v3.json')
    ), publication AS MATERIALIZED (
      SELECT version.value AS payload FROM document
      CROSS JOIN LATERAL orgmaster_core.governance_versions_for_id_v1(document.versions,document.active_id) version(value)
      WHERE version.value->>'id'=document.active_id AND version.value->>'kind'='assignment-governance-v3'
    ), affected(employee_id) AS (
      SELECT identity_row.employee_id
      UNION
      SELECT delegation.value->>'toEmployeeId' FROM affected source
      CROSS JOIN publication
      CROSS JOIN LATERAL jsonb_array_elements(COALESCE(publication.payload#>'{policy,roleDelegations}','[]')) delegation(value)
      WHERE delegation.value->>'fromEmployeeId'=source.employee_id AND delegation.value->>'status'='active'
        AND nullif(delegation.value->>'toEmployeeId','') IS NOT NULL
    )
    SELECT COALESCE(array_agg(DISTINCT candidate.principal_id COLLATE "C" ORDER BY candidate.principal_id COLLATE "C"),'{}'::text[]) INTO targets FROM (
      SELECT alias.principal_id FROM orgmaster_contract.v_principal_alias_history_v1 alias JOIN affected USING(employee_id)
      UNION ALL
      SELECT mapping.principal_id FROM orgmaster_contract.v_active_principal_mappings_v1 mapping JOIN affected USING(employee_id)
      UNION ALL
      SELECT link.principal_id FROM orgmaster_core.projed_employee_links_v1 link JOIN affected USING(employee_id)
      UNION ALL SELECT identity_row.principal_id
    ) candidate WHERE candidate.principal_id IS NOT NULL;
  RETURN targets;
END;
$reader$;
REVOKE ALL ON FUNCTION orgmaster_core.read_managed_refresh_impact_v1(text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION orgmaster_core.read_managed_refresh_impact_v1(text,text) TO jenfu_orgmaster_runtime;
COMMIT;
