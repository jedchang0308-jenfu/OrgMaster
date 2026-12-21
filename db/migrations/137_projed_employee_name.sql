-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_contract
-- contract-impact: orgmaster.projed-employee-name.v1
-- compatibility: additive
BEGIN;
SET LOCAL ROLE jenfu_orgmaster_migrator;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';
-- Only the verified active ProJet relationship may supply a display name.
CREATE FUNCTION orgmaster_contract.read_projed_employee_name_v1(p_principal text,p_google_subject text)
RETURNS TABLE(employee_id text,employee_name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $body$
 SELECT r.employee_id, p.employee_name
 FROM orgmaster_contract.read_projed_employee_relationship_v1(p_principal,p_google_subject) r
 JOIN orgmaster_contract.v_principal_display_profiles_v1 p
   ON p.principal_id=r.principal_id AND p.employee_id=r.employee_id
 WHERE r.status='ACTIVE' AND (r.valid_until IS NULL OR r.valid_until>now())
$body$;
REVOKE ALL ON FUNCTION orgmaster_contract.read_projed_employee_name_v1(text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION orgmaster_contract.read_projed_employee_name_v1(text,text) TO jenfu_orgmaster_runtime;
DO $acl$
DECLARE grantee name;
BEGIN
 FOR grantee IN SELECT rolname FROM pg_roles
 WHERE rolname IN ('projed_runtime','jenfu_projed_runtime','projed_runtime_disposable')
 AND has_function_privilege(oid,'orgmaster_contract.read_projed_employee_relationship_v1(text,text)','EXECUTE')
 LOOP
  EXECUTE format('GRANT EXECUTE ON FUNCTION orgmaster_contract.read_projed_employee_name_v1(text,text) TO %I',grantee);
 END LOOP;
END $acl$;

COMMIT;
