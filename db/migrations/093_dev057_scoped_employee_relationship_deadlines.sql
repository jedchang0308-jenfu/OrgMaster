-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core, orgmaster_contract
-- contract-impact: scope employee relationship deadlines to the current publication and Principal
-- compatibility: backward-compatible
-- governance-review: DEV-057
BEGIN;
SET LOCAL ROLE jenfu_orgmaster_migrator;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

CREATE OR REPLACE FUNCTION orgmaster_contract.read_principal_employee_relationship_v1(p_principal text)
RETURNS TABLE(contract_version text,principal_id text,employee_id text,status text,
  relationship_source text,revision bigint,valid_until timestamptz,observed_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $relationship$
  WITH candidates AS MATERIALIZED (
    SELECT * FROM orgmaster_core.read_employee_mapping_candidates_v1(p_principal,CURRENT_TIMESTAMP,false)
  ), summary AS (
    SELECT count(DISTINCT employee_id) AS count,min(employee_id) AS employee_id,
      max(mapping_version) AS revision,
      CASE WHEN bool_or(relationship_source='CENTRAL') THEN 'CENTRAL' ELSE 'CONFIRMED_LINK' END AS source
    FROM candidates
  ), deadlines AS (
    SELECT min(boundary.at) AS valid_until
    FROM orgmaster_core.persistence_authority authority
    JOIN orgmaster_core.persistence_artifacts artifact ON artifact.batch_id=authority.active_batch_id
      AND artifact.artifact_key='orgmaster-governance.v3.json'
    CROSS JOIN LATERAL orgmaster_core.governance_versions_for_id_v1(
      artifact.payload->'publishedVersions', artifact.payload->>'activePolicyVersionId'
    ) version(value)
    CROSS JOIN LATERAL jsonb_path_query(
      version.value#>'{policy,identityLinks}',
      '$[*] ? (@.principalId == $principal && @.status == "active")'::jsonpath,
      jsonb_build_object('principal',p_principal)
    ) link(value)
    CROSS JOIN LATERAL (VALUES ((link.value->>'validFrom')::timestamptz),
      ((link.value->>'validTo')::timestamptz)) boundary(at)
    WHERE authority.singleton AND link.value->>'principalId'=p_principal AND link.value->>'status'='active'
      AND boundary.at>CURRENT_TIMESTAMP
  )
  SELECT 'orgmaster.principal-employee-relationship.v1',p_principal,
    CASE WHEN summary.count=1 THEN summary.employee_id END,
    CASE WHEN summary.count=1 THEN 'ACTIVE' WHEN summary.count=0 THEN 'NONE' ELSE 'CONFLICT' END,
    CASE WHEN summary.count=1 THEN summary.source END,summary.revision,
    CASE WHEN summary.count=1 THEN deadlines.valid_until END,transaction_timestamp()
  FROM summary CROSS JOIN deadlines;
$relationship$;

COMMIT;
