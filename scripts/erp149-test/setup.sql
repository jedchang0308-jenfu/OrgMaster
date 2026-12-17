CREATE ROLE jenfu_orgmaster_migrator;
CREATE ROLE jenfu_orgmaster_runtime;
CREATE ROLE jenfu_erp_runtime;
CREATE ROLE jenfu_erp_authority_reader;
CREATE SCHEMA orgmaster_core AUTHORIZATION jenfu_orgmaster_migrator;
CREATE SCHEMA orgmaster_contract AUTHORIZATION jenfu_orgmaster_migrator;
SET ROLE jenfu_orgmaster_migrator;
CREATE TABLE orgmaster_contract.v_active_principal_accounts_v1(
 principal_id text,employee_id text,principal_issuer text,principal_subject text,
 employee_status text,account_type text,role_codes text[],rev bigint,expiry timestamptz);
INSERT INTO orgmaster_contract.v_active_principal_accounts_v1 VALUES
 ('p','e','i','s','active','human_privileged','{ERP_ADMINISTRATOR,ERP_APPLICANT}',42,null),
 ('alias','e','i','a','active','human_personal','{ERP_FINANCE}',41,now()+interval '10 minutes'),
 ('other','z','i','z','active','human_personal','{ERP_REVIEWER}',1,null);
CREATE FUNCTION orgmaster_contract.read_erp_session_authority_v1(text,text,text,text)
 RETURNS TABLE(contract_version text,application_id text,principal_id text,employee_id text,
 principal_issuer text,principal_subject text,assignment_version bigint,display_name text,role_codes text[],next_boundary timestamptz)
 LANGUAGE sql AS $$SELECT 'orgmaster.erp-session-authority.v1','erp-hcm',a.principal_id,a.employee_id,
 a.principal_issuer,a.principal_subject,a.rev,'synthetic',a.role_codes,a.expiry
 FROM orgmaster_contract.v_active_principal_accounts_v1 a WHERE a.principal_id=$1 AND a.employee_id=$2 AND a.principal_issuer=$3 AND a.principal_subject=$4 AND a.employee_status='active'$$;
CREATE TABLE orgmaster_contract.v_application_administrator_effective_grants_v2 AS SELECT
 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'::uuid grant_id, repeat('a',64) role_definition_hash, 'erp-hcm'::text application_id,'p'::text principal_id,'p'::text target_principal_id,'e'::text employee_id,
 'application_system_admin'::text role_code,'principal'::text subject_kind,'manual'::text basis,'global'::text scope_kind,null::text scope_key,
 'active'::text status,'role-erp-administrator'::text stable_role_id,'erp-hcm.expenses.v1'::text catalog_version,now() valid_from,null::timestamptz valid_until;
CREATE TABLE orgmaster_core.test_current AS SELECT
'{"employees":[{"id":"e","primaryAssignmentId":"a"}],"positions":[{"id":"p","status":"active","parentPositionId":"m"},{"id":"m","status":"active"}],"assignments":[{"id":"a","employeeId":"e","positionId":"p","validFrom":"2020-01-01","validTo":null},{"id":"b","employeeId":"z","positionId":"m","validFrom":"2020-01-01","validTo":null}]}'::jsonb AS doc;
CREATE FUNCTION orgmaster_core.read_administration_organization_snapshot_v1() RETURNS jsonb
LANGUAGE sql AS $$SELECT doc FROM orgmaster_core.test_current$$;
RESET ROLE;
