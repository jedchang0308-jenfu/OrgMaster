-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_contract
-- contract-impact: separate ERP business and authority readers before first admission
-- compatibility: backward-compatible
-- First admission only. No connected ERP consumer may run before 126.
-- governance-review: DEV-057 / DEV-015
BEGIN;
SET LOCAL ROLE jenfu_orgmaster_migrator;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';
DO $guard$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='jenfu_erp_authority_reader'
    AND NOT (rolcanlogin OR rolsuper OR rolcreaterole OR rolcreatedb OR rolbypassrls OR rolreplication))
    OR pg_has_role('jenfu_erp_authority_reader','jenfu_erp_runtime','MEMBER')
    OR pg_has_role('jenfu_erp_runtime','jenfu_erp_authority_reader','MEMBER')
  THEN RAISE EXCEPTION 'isolated ERP authority role required'; END IF;
END;
$guard$;
REVOKE EXECUTE ON FUNCTION orgmaster_contract.read_erp_session_authority_v1(text,text,text,text) FROM jenfu_erp_runtime;
REVOKE USAGE ON SCHEMA orgmaster_contract FROM jenfu_erp_runtime;
GRANT USAGE ON SCHEMA orgmaster_contract TO jenfu_erp_authority_reader;
GRANT EXECUTE ON FUNCTION orgmaster_contract.read_erp_session_authority_v1(text,text,text,text) TO jenfu_erp_authority_reader;
COMMIT;
