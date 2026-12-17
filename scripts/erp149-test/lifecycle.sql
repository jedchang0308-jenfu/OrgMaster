-- Exercise original 094 capture, queue and deferred fence against fake hooks.
SET ROLE jenfu_orgmaster_migrator;
CREATE TABLE orgmaster_core.erp_assignment_versions_v1(principal_id text PRIMARY KEY,revision bigint);
CREATE FUNCTION orgmaster_core.read_administration_publication_v1() RETURNS jsonb LANGUAGE sql AS
$$ SELECT '{"versionNumber":42}'::jsonb $$;
CREATE FUNCTION orgmaster_core.erp_visible_grants_v1() RETURNS TABLE(
 principal_id text, principal_issuer text, principal_subject text, employee_id text,
 assignment_version bigint, role_codes text[],next_boundary timestamptz)
LANGUAGE sql AS $$ SELECT principal_id,principal_issuer,principal_subject,employee_id,
 rev,role_codes,expiry FROM orgmaster_contract.v_active_principal_accounts_v1 WHERE employee_status='active' $$;
RESET ROLE;
CREATE SCHEMA erp_hcm_contract AUTHORIZATION jenfu_orgmaster_migrator;
SET ROLE jenfu_orgmaster_migrator;
CREATE TABLE orgmaster_core.events(who text,phase text);
CREATE FUNCTION erp_hcm_contract.erp_lifecycle_prepare_v1(text,text,text,bigint,bigint)
RETURNS TABLE(principal_id text,scope text,operation_id text,phase text,baseline bigint,target_version bigint)
LANGUAGE sql AS $$ INSERT INTO orgmaster_core.events VALUES($1,'prepare'); SELECT $1,$2,$3,'prepared'::text,$4,$5 $$;
CREATE FUNCTION erp_hcm_contract.erp_lifecycle_publish_v1(text,text,text,bigint,bigint)
RETURNS TABLE(principal_id text,scope text,operation_id text,phase text,baseline bigint,target_version bigint)
LANGUAGE sql AS $$ INSERT INTO orgmaster_core.events VALUES($1,'publish');
 SELECT $1,$2,$3,CASE WHEN current_setting('test.mismatch',true)='yes' THEN 'invalid' ELSE 'published' END,$4,$5 $$;
