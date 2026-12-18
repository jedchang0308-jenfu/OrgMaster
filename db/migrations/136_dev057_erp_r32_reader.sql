-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_contract
-- contract-impact: separate ERP authority reader for session v2 and supervisor v3
-- compatibility: backward-compatible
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
GRANT EXECUTE ON FUNCTION orgmaster_contract.read_erp_session_authority_v2(text,text,text,text) TO jenfu_erp_authority_reader;
GRANT EXECUTE ON FUNCTION orgmaster_contract.read_erp_claim_supervisor_v3(text) TO jenfu_erp_authority_reader;
DO $acl$
DECLARE fn regprocedure;
BEGIN
  IF NOT has_schema_privilege('jenfu_erp_authority_reader','orgmaster_contract','USAGE') THEN
    RAISE EXCEPTION 'ERP reader schema privilege missing';
  END IF;
  FOREACH fn IN ARRAY ARRAY['orgmaster_contract.read_erp_session_authority_v2(text,text,text,text)'::regprocedure,
                            'orgmaster_contract.read_erp_claim_supervisor_v3(text)'::regprocedure] LOOP
    IF NOT has_function_privilege('jenfu_erp_authority_reader',fn,'EXECUTE')
       OR has_function_privilege('jenfu_erp_runtime',fn,'EXECUTE') THEN
      RAISE EXCEPTION 'ERP reader privilege boundary invalid';
    END IF;
  END LOOP;
END;
$acl$;
COMMIT;
