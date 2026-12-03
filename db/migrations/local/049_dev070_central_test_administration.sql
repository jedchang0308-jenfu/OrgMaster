-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core, orgmaster_contract
-- contract-impact: local-only central-test administration bootstrap adapter
-- compatibility: additive
-- governance-review: ORGMASTER/DEV-060, ORGMASTER/DEV-070, JENFU/DEV-021
BEGIN;
SET LOCAL lock_timeout='5s';
DO $target$
BEGIN
 IF current_database() !~ '^jenfu_local_[a-z0-9_]+$' OR host(inet_server_addr()) IS DISTINCT FROM '127.0.0.1'
 OR NOT EXISTS(SELECT 1 FROM pg_database WHERE datname=current_database()
   AND shobj_description(oid,'pg_database') LIKE 'jenfu.local-principal-bootstrap.v1:%')
 THEN RAISE EXCEPTION 'LOCAL_SANDBOX_TARGET_REQUIRED'; END IF;
END $target$;
SET LOCAL ROLE jenfu_orgmaster_migrator;

-- Local owner admission calls the native command transaction.
-- Native validation, CAS, publication, audit, receipts and lifecycle outbox remain authoritative.
CREATE FUNCTION orgmaster_core.initialize_local_test_administration_v1(p_command jsonb) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE facts jsonb; actor text:='owner-workload:orgmaster-local-test-initialize';
 command jsonb; request_hash text; preview_hash text;
BEGIN
 IF current_database() !~ '^jenfu_local_[a-z0-9_]+$' OR host(inet_server_addr()) IS DISTINCT FROM '127.0.0.1'
 OR NOT EXISTS(SELECT 1 FROM pg_database WHERE datname=current_database()
   AND shobj_description(oid,'pg_database') LIKE 'jenfu.local-principal-bootstrap.v1:%')
 OR NOT pg_has_role(SESSION_USER,'jenfu_orgmaster_migrator','MEMBER')
 OR pg_has_role(SESSION_USER,'jenfu_orgmaster_runtime','MEMBER')
 OR p_command->>'operation' IS DISTINCT FROM 'initialize_platform_administrator'
 OR p_command->>'environmentKey' IS DISTINCT FROM current_database()
 OR p_command#>'{target,directoryKey}' IS DISTINCT FROM '{"source":"central-test","issuer":"urn:jenfu:local-principal-sandbox"}'::jsonb
 THEN RAISE EXCEPTION 'LOCAL_TEST_INITIALIZATION_FORBIDDEN'; END IF;
 PERFORM 1 FROM orgmaster_core.managed_identity_admission_authority WHERE singleton FOR UPDATE;
 PERFORM 1 FROM orgmaster_core.persistence_authority WHERE singleton FOR UPDATE;
 SELECT jsonb_build_object('principalId',principal_id,'employeeId',min(employee_id),'accountType',min(account_type),'mappingVersion',min(mapping_version)::text)
 INTO facts FROM orgmaster_contract.v_active_principal_accounts_v1
 WHERE principal_id=p_command#>>'{target,principalId}' AND employee_id=p_command#>>'{target,employeeId}'
   AND principal_issuer='urn:jenfu:local-principal-sandbox' AND employee_status='active'
   AND account_type IN('human_personal','human_privileged')
 GROUP BY principal_id HAVING count(DISTINCT employee_id)=1 AND count(DISTINCT account_type)=1;
 IF facts IS NULL OR EXISTS(SELECT 1 FROM orgmaster_contract.v_active_principal_accounts_v1
   WHERE principal_id=p_command#>>'{target,principalId}' AND principal_issuer<>'urn:jenfu:local-principal-sandbox')
 THEN RAISE EXCEPTION 'LOCAL_TEST_INITIALIZATION_FORBIDDEN'; END IF;
 command:=jsonb_set(p_command,'{target,identityFactsHash}',to_jsonb(orgmaster_core.administration_sha256_v1(facts||'{"source":"central-test"}'::jsonb)));
 request_hash:=orgmaster_core.administration_sha256_v1(jsonb_build_object('actorId',actor,'environmentKey',current_database(),'payload',command-'previewHash'));
 preview_hash:=orgmaster_core.administration_sha256_v1(jsonb_build_object('requestHash',request_hash,'expected',command->'expected','catalogBindings',command->'catalogBindings','targetFacts',facts,'authentication',NULL));
 command:=jsonb_set(command,'{previewHash}',to_jsonb(preview_hash));
 RETURN orgmaster_core.submit_administration_command_private_v1(command,'owner_workload',actor);
END $fn$;
REVOKE ALL ON FUNCTION orgmaster_core.initialize_local_test_administration_v1(jsonb) FROM PUBLIC,jenfu_orgmaster_runtime,jenfu_platform_runtime,jenfu_ai_pdm_runtime;
COMMIT;
