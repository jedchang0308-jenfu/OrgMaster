RESET ROLE;
-- Existing schema usage from 126, no new routine privileges before the append.
GRANT USAGE ON SCHEMA orgmaster_contract TO jenfu_erp_authority_reader;
DO $$
BEGIN
 ASSERT NOT has_function_privilege('jenfu_erp_authority_reader','orgmaster_contract.read_erp_session_authority_v2(text,text,text,text)','EXECUTE');
 ASSERT NOT has_function_privilege('jenfu_erp_authority_reader','orgmaster_contract.read_erp_claim_supervisor_v3(text)','EXECUTE');
 ASSERT (SELECT count(*)=14 FROM orgmaster_contract.v_erp_role_catalog_v1);
END $$;
