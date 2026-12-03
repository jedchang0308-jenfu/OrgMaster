-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core, orgmaster_contract
-- contract-impact: local FMS v5 handoff publication binding v1
-- compatibility: additive local-only
-- governance-review: ORGMASTER/DEV-060, JENFU/DEV-021
BEGIN;
DO $target$
BEGIN
 IF current_database() !~ '^jenfu_local_[a-z0-9_]+$' OR host(inet_server_addr()) IS DISTINCT FROM '127.0.0.1'
 OR NOT EXISTS(SELECT 1 FROM pg_database WHERE datname=current_database() AND shobj_description(oid,'pg_database') LIKE 'jenfu.local-principal-bootstrap.v1:%')
 THEN RAISE EXCEPTION 'LOCAL_SANDBOX_TARGET_REQUIRED'; END IF;
END $target$;
SET LOCAL ROLE jenfu_orgmaster_migrator;
CREATE FUNCTION orgmaster_contract.read_fms_handoff_binding_v1(p_principal text,p_assignment_version bigint)
RETURNS TABLE(contract_version text,principal_id text,employee_id text,assignment_version_number bigint,
 assignment_policy_id text,governance_revision text,principal_binding_version text,native_contract_version text,native_manifest_hash text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $fn$
 SELECT 'orgmaster.fms-handoff-binding.v1'::text,authority.principal_id,authority.employee_id,
  (publication.value->>'versionNumber')::bigint,authority.assignment_version,authority.governance_revision,
  authority.principal_binding_version,authority.contract_version,authority.manifest_hash
 FROM orgmaster_contract.read_fms_authority_for_principal_v5(p_principal,'financial-management-system') authority
 CROSS JOIN LATERAL(SELECT orgmaster_core.read_administration_publication_v1() value) publication
 WHERE authority.principal_id=p_principal AND authority.assignment_version=publication.value->>'id'
   AND (publication.value->>'versionNumber')::bigint=p_assignment_version;
$fn$;
REVOKE ALL ON FUNCTION orgmaster_contract.read_fms_handoff_binding_v1(text,bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION orgmaster_contract.read_fms_handoff_binding_v1(text,bigint) TO jenfu_platform_runtime,jenfu_orgmaster_runtime;
DO $acl$
BEGIN
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='fms_runtime') THEN
  GRANT EXECUTE ON FUNCTION orgmaster_contract.read_fms_handoff_binding_v1(text,bigint) TO fms_runtime;
 END IF;
END $acl$;
COMMIT;
