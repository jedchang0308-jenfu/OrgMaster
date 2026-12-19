BEGIN;
SET LOCAL ROLE jenfu_orgmaster_migrator;
CREATE TABLE orgmaster_core.managed_daily_identities(employee_id text, principal_id text, auth_issuer text, auth_subject text, link_state text,last_verified_primary_email text);
INSERT INTO orgmaster_core.managed_daily_identities VALUES
 ('e','p','i','s','active','primary.invalid'),('e2','p2','i','s2','active','backup.invalid');
INSERT INTO orgmaster_contract.v_active_principal_accounts_v1 VALUES
 ('p2','e2','i','s2','active','human_privileged','{ERP_ADMINISTRATOR}',45,null);
UPDATE orgmaster_contract.v_application_administrator_effective_grants_v2 SET role_definition_hash='8c64585572da7c57a55d52afd94714a1a43f2549a5c8bf18fa35f6128e64c723';
INSERT INTO orgmaster_contract.v_application_administrator_effective_grants_v2
 SELECT gen_random_uuid(),role_definition_hash,application_id,'p2','p2','e2',role_code,subject_kind,basis,scope_kind,scope_key,status,stable_role_id,catalog_version,valid_from,valid_until
 FROM orgmaster_contract.v_application_administrator_effective_grants_v2 WHERE principal_id='p';
PREPARE current_pair(text[]) AS
-- OWNER_QUERY
;
CREATE TEMP TABLE selected AS EXECUTE current_pair(ARRAY[encode(sha256('primary.invalid'),'hex'),encode(sha256('backup.invalid'),'hex')]);
DO $$
DECLARE row record; n int:=0; d uuid; h text:='f9b12716df4c54c15fc11d1807d596e7dd4196a247701f79218d65bdf594b082';
BEGIN
 ASSERT (SELECT count(DISTINCT employee_id)=2 AND count(DISTINCT binding)=2 FROM selected);
 FOR row IN SELECT * FROM selected LOOP
  n:=n+1;
  d:=gen_random_uuid();
  ASSERT row.exact_proof::jsonb=row.proof;
  ASSERT orgmaster_core.apply_erp_admin_decision_v1(d,row.principal_id,row.employee_id,row.assignment_version,h,row.exact_proof::jsonb,false)='NOT_FOUND';
  ASSERT orgmaster_core.apply_erp_admin_decision_v1(d,row.principal_id,row.employee_id,row.assignment_version,h,row.exact_proof::jsonb,true)='APPLIED';
  ASSERT orgmaster_core.apply_erp_admin_decision_v1(d,row.principal_id,row.employee_id,row.assignment_version,h,row.exact_proof::jsonb,false)='RECORDED';
  ASSERT EXISTS(SELECT FROM orgmaster_contract.read_erp_session_authority_v2(row.principal_id,row.employee_id,row.principal_issuer,row.principal_subject) WHERE erp_admin_grant->>'sha256'=h);
 END LOOP;
 ASSERT n=2;
END $$;
DEALLOCATE current_pair;
ROLLBACK;
