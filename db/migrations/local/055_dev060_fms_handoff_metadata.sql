-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core, orgmaster_contract
-- contract-impact: FMS handoff metadata without effective authority evaluation
-- compatibility: backward-compatible same binding reader output
-- governance-review: ORGMASTER/DEV-060, JENFU/DEV-015
BEGIN;
DO $target$
BEGIN
 IF current_database() !~ '^jenfu_local_[a-z0-9_]+$' OR host(inet_server_addr()) IS DISTINCT FROM '127.0.0.1'
 OR NOT EXISTS(SELECT 1 FROM pg_database WHERE datname=current_database() AND shobj_description(oid,'pg_database') LIKE 'jenfu.local-principal-bootstrap.v1:%')
 THEN RAISE EXCEPTION 'LOCAL_SANDBOX_TARGET_REQUIRED'; END IF;
END $target$;
SET LOCAL ROLE jenfu_orgmaster_migrator;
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
COMMIT;
