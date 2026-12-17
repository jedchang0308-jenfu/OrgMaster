SET ROLE jenfu_orgmaster_migrator;
DO $$
DECLARE r record;
BEGIN
 ASSERT NOT has_function_privilege('jenfu_erp_runtime','orgmaster_contract.read_erp_session_authority_v2(text,text,text,text)','EXECUTE');
 ASSERT NOT EXISTS(SELECT FROM orgmaster_contract.read_erp_session_authority_v2('p','e','i','s'));
 ASSERT EXISTS(SELECT FROM orgmaster_contract.read_erp_session_authority_v2('alias','e','i','a') WHERE erp_admin_grant IS NULL);
 INSERT INTO orgmaster_core.erp_admin_ratification_v1 VALUES('p','e',42,'a6aad6f0973d16bade0b72333552097dc7a99e4355ca7e311d2a9a54d3d96112',gen_random_uuid(),now(),null);
 ASSERT NOT EXISTS(SELECT FROM orgmaster_contract.read_erp_session_authority_v2('p','e','i','s'));
 UPDATE orgmaster_contract.v_active_principal_accounts_v1 SET rev=43 WHERE principal_id='p';
 INSERT INTO orgmaster_core.erp_admin_ratification_v1 VALUES('p','e',43,'f9b12716df4c54c15fc11d1807d596e7dd4196a247701f79218d65bdf594b082',gen_random_uuid(),now(),null);
 SELECT * INTO STRICT r FROM orgmaster_contract.read_erp_session_authority_v2('p','e','i','s');
 ASSERT r.erp_admin_grant->>'version'='erp-hcm.admin.0.149.r3.2';
 ASSERT r.erp_admin_grant->'employeeRoleCodes'='["ERP_APPLICANT","ERP_FINANCE"]'::jsonb;
 ASSERT NOT 'ERP_FINANCE'=ANY(r.role_codes);
 ASSERT r.next_boundary IS NOT NULL;
 ASSERT NOT EXISTS(SELECT FROM orgmaster_contract.read_erp_session_authority_v2('p','e','i','a'));
 UPDATE orgmaster_contract.v_application_administrator_effective_grants_v2 SET status='inactive';
 ASSERT NOT EXISTS(SELECT FROM orgmaster_contract.read_erp_session_authority_v2('p','e','i','s'));
 UPDATE orgmaster_contract.v_application_administrator_effective_grants_v2 SET status='active';
 UPDATE orgmaster_contract.v_active_principal_accounts_v1 SET rev=44;
 ASSERT NOT EXISTS(SELECT FROM orgmaster_contract.read_erp_session_authority_v2('p','e','i','s'));
 ASSERT EXISTS(SELECT FROM orgmaster_contract.read_erp_claim_supervisor_v3('e') WHERE employee_id='z' AND next_boundary>now());
-- UTC day boundary must not change with the caller's timezone.
 PERFORM set_config('TimeZone','Asia/Taipei',true);
 ASSERT EXISTS(SELECT FROM orgmaster_contract.read_erp_claim_supervisor_v3('e')
   WHERE next_boundary=((now() AT TIME ZONE 'UTC')::date+1)::timestamp AT TIME ZONE 'UTC');
 UPDATE orgmaster_core.test_current SET doc=jsonb_set(doc,'{assignments,1,validTo}',to_jsonb((now() AT TIME ZONE 'UTC')::date));
 ASSERT NOT EXISTS(SELECT FROM orgmaster_contract.read_erp_claim_supervisor_v3('e'));
 UPDATE orgmaster_core.test_current SET doc=jsonb_set(doc,'{assignments,1,validTo}','null');

 UPDATE orgmaster_contract.v_active_principal_accounts_v1 SET role_codes='{ERP_APPLICANT}' WHERE employee_id='z';
 ASSERT NOT EXISTS(SELECT FROM orgmaster_contract.read_erp_claim_supervisor_v3('e'));
 UPDATE orgmaster_contract.v_active_principal_accounts_v1 SET role_codes='{ERP_REVIEWER}' WHERE employee_id='z';
 UPDATE orgmaster_core.test_current SET doc=jsonb_set(doc,'{assignments,1,employeeId}','"e"');
 ASSERT NOT EXISTS(SELECT FROM orgmaster_contract.read_erp_claim_supervisor_v3('e'));
 UPDATE orgmaster_core.test_current SET doc=jsonb_set(doc,'{assignments}',(doc->'assignments')||((doc#>'{assignments,1}')||'{"employeeId":"z"}'::jsonb));
 ASSERT NOT EXISTS(SELECT FROM orgmaster_contract.read_erp_claim_supervisor_v3('e'));
END $$;