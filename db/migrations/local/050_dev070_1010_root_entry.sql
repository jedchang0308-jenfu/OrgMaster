-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_contract
-- contract-impact: local 1010 exact Principal administration entry assertion
-- compatibility: additive
BEGIN;
SET LOCAL ROLE jenfu_orgmaster_migrator;
DO $guard$ BEGIN
 IF SESSION_USER<>'postgres' OR current_database()<>'jenfu_local_shared_daily' OR host(inet_server_addr()) IS DISTINCT FROM '127.0.0.1'
 OR inet_server_port() IS DISTINCT FROM 51870 THEN RAISE EXCEPTION 'LOCAL_1010_OWNER_TARGET_INVALID'; END IF;
END; $guard$;
CREATE FUNCTION orgmaster_contract.read_local_1010_root_entry_v1(i text,s text,p text,e text)
RETURNS TABLE(entry jsonb) LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $entry$
 SELECT jsonb_build_object('applicationId','orgmaster','companyId','company-jenfu','stableRoleId','platform-administration-entry',
   'catalogVersion','orgmaster.local-1010-root-entry.v1','catalogSha256',orgmaster_core.administration_sha256_v1(to_jsonb('orgmaster.local-1010-root-entry.v1'::text)),
   'roleDefinitionHash',orgmaster_core.administration_sha256_v1(to_jsonb('orgmaster.platform-appointment-entry'::text)),
   'scopeKind','application','scopeRef','orgmaster','grantVersion',1,'status','active','validFrom',r.valid_from,'validUntil',r.valid_until)
 FROM orgmaster_contract.v_platform_administrator_grants_v1 r WHERE r.principal_id=p AND r.employee_id=e
 AND i='urn:jenfu:local-principal-sandbox' AND s=p AND p='local-active' AND e='employee-local-active'
 AND EXISTS (SELECT FROM orgmaster_contract.v_active_principal_accounts_v1 a WHERE a.principal_issuer=i AND a.principal_subject=s
   AND a.principal_id=p AND a.employee_id=e AND a.account_type='human_personal' AND a.employee_status='active')
 AND SESSION_USER IN ('local_platform_runtime_d021_20261029','local_orgmaster_runtime_d060_20261029');
$entry$;
REVOKE ALL ON FUNCTION orgmaster_contract.read_local_1010_root_entry_v1(text,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION orgmaster_contract.read_local_1010_root_entry_v1(text,text,text,text) TO jenfu_orgmaster_runtime,jenfu_platform_runtime;
COMMIT;
