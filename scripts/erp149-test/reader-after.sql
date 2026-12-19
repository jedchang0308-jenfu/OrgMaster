SET ROLE jenfu_erp_authority_reader;
DO $$
BEGIN
 PERFORM * FROM orgmaster_contract.read_erp_session_authority_v2('p','e','i','s');
 PERFORM * FROM orgmaster_contract.read_erp_claim_supervisor_v3('e');
 ASSERT NOT has_schema_privilege(current_user,'orgmaster_core','USAGE');
END $$;
RESET ROLE;
DO $$ BEGIN
 ASSERT NOT has_function_privilege('jenfu_erp_authority_reader','orgmaster_core.apply_erp_admin_decision_v1(uuid,text,text,bigint,text,jsonb,boolean)'::regprocedure,'EXECUTE');
END $$;
