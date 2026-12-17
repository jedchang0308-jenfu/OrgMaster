SET ROLE jenfu_orgmaster_migrator;
DO $test$
DECLARE decision text:='f9b12716df4c54c15fc11d1807d596e7dd4196a247701f79218d65bdf594b082';
        proof jsonb:=orgmaster_core.erp_admin_appointment_v1('p','e');
BEGIN
 ASSERT proof IS NOT NULL;
 -- A historical decision with no grant binding cannot be promoted.
 UPDATE orgmaster_contract.v_active_principal_accounts_v1 SET rev=43 WHERE principal_id='p';
 ASSERT NOT EXISTS(SELECT FROM orgmaster_contract.read_erp_session_authority_v2('p','e','i','s'));
 UPDATE orgmaster_contract.v_active_principal_accounts_v1 SET rev=44 WHERE principal_id='p';
 BEGIN
  INSERT INTO orgmaster_core.erp_admin_ratification_v1 VALUES('p','e',45,decision,gen_random_uuid(),now(),null,proof);
  RAISE EXCEPTION 'future version accepted';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'ERP_APPROVAL_STALE' THEN RAISE; END IF; END;
 INSERT INTO orgmaster_core.erp_admin_ratification_v1 VALUES('p','e',44,decision,gen_random_uuid(),now(),null,proof);
 UPDATE orgmaster_contract.v_active_principal_accounts_v1 SET rev=45 WHERE principal_id='p';
 UPDATE orgmaster_contract.v_active_principal_accounts_v1 SET role_codes='{ERP_REVIEWER}' WHERE principal_id='alias';
 ASSERT EXISTS(SELECT FROM orgmaster_contract.read_erp_session_authority_v2('p','e','i','s')
   WHERE assignment_version=45 AND erp_admin_grant->'employeeRoleCodes'='["ERP_APPLICANT","ERP_REVIEWER"]'::jsonb
    AND NOT 'ERP_REVIEWER'=ANY(role_codes));
 UPDATE orgmaster_contract.v_application_administrator_effective_grants_v2 SET role_definition_hash=repeat('b',64);
 ASSERT NOT EXISTS(SELECT FROM orgmaster_contract.read_erp_session_authority_v2('p','e','i','s'));
 UPDATE orgmaster_contract.v_application_administrator_effective_grants_v2 SET role_definition_hash=repeat('a',64),valid_until=now()+interval '1 day';
 ASSERT NOT EXISTS(SELECT FROM orgmaster_contract.read_erp_session_authority_v2('p','e','i','s'));
 UPDATE orgmaster_contract.v_application_administrator_effective_grants_v2 SET valid_until=null,grant_id=gen_random_uuid();
 ASSERT NOT EXISTS(SELECT FROM orgmaster_contract.read_erp_session_authority_v2('p','e','i','s'));
 UPDATE orgmaster_contract.v_active_principal_accounts_v1 SET role_codes='{ERP_FINANCE}' WHERE principal_id='alias';
END $test$;
RESET ROLE;
