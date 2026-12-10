-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_contract
-- contract-impact: local late-created ProJED consumers receive already-declared versioned readers
-- compatibility: additive local-only
-- governance-review: ORGMASTER/DEV-060, JENFU/DEV-021
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';
DO $target$
BEGIN
 IF current_database() !~ '^jenfu_local_[a-z0-9_]+$' OR host(inet_server_addr()) IS DISTINCT FROM '127.0.0.1'
 OR NOT EXISTS(SELECT FROM pg_database WHERE datname=current_database()
   AND shobj_description(oid,'pg_database') LIKE 'jenfu.local-principal-bootstrap.v1:%')
 OR NOT pg_has_role(SESSION_USER,'jenfu_orgmaster_migrator','MEMBER')
 OR pg_has_role(SESSION_USER,'jenfu_orgmaster_runtime','MEMBER')
 THEN RAISE EXCEPTION 'LOCAL_PROJED_CONSUMER_TARGET_REQUIRED'; END IF;
 IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='projed_runtime_disposable')
 OR NOT EXISTS(SELECT FROM pg_roles WHERE rolname='projed_migrator_disposable')
 THEN RAISE EXCEPTION 'LOCAL_PROJED_CONSUMERS_REQUIRED'; END IF;
END $target$;
SET LOCAL ROLE jenfu_orgmaster_migrator;
-- Exact readers declared by 069, 082, 087 and 088; no core or wildcard ACL.
GRANT USAGE ON SCHEMA orgmaster_contract TO projed_runtime_disposable,projed_migrator_disposable;
GRANT SELECT ON orgmaster_contract.v_projed_application_administrators_v1 TO projed_runtime_disposable;
GRANT EXECUTE ON FUNCTION orgmaster_contract.read_projed_application_administrators_v1(),
 orgmaster_contract.read_projed_external_qualification_v1(text,text),
 orgmaster_contract.read_projed_calendar_principal_v1(text),
 orgmaster_contract.read_projed_employee_link_v1(text,text),
 orgmaster_contract.read_projed_employee_relationship_v1(text,text) TO projed_runtime_disposable;
GRANT EXECUTE ON FUNCTION orgmaster_contract.read_projed_authority_admission_v1(text) TO projed_migrator_disposable;
COMMIT;
