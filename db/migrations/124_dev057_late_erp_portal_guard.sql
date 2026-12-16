-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core, orgmaster_contract
-- contract-impact: late ERP install guard for the existing Portal reader
-- compatibility: backward-compatible
-- governance-review: DEV-057 / JENFU DEV-015
BEGIN;
SET LOCAL ROLE jenfu_orgmaster_migrator;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';

-- 104 ran without ERP. Each ledger entry commits separately. Install a
-- private, deny-only result before 094 switches the existing Portal reader.
-- All other applications must remain visible even if installation stops.
DO $prerequisite$
BEGIN
  IF to_regprocedure('orgmaster_contract.read_portal_principal_visibility_v1(text,text,text)') IS NULL
    OR to_regprocedure('orgmaster_contract.read_erp_session_authority_v1(text,text,text,text)') IS NOT NULL
    OR to_regprocedure('orgmaster_core.read_portal_erp_admin_for_principal_v1(text)') IS NOT NULL THEN
    RAISE EXCEPTION 'ERP_LATE_PORTAL_PREDECESSOR_DRIFT';
  END IF;
END;
$prerequisite$;

CREATE FUNCTION orgmaster_core.read_portal_erp_authority_for_principal_v1(
  p_principal text, p_employee text, p_issuer text, p_subject text
) RETURNS TABLE (
  contract_version text, application_id text, principal_id text, employee_id text,
  principal_issuer text, principal_subject text, assignment_version bigint,
  display_name text, role_codes text[], next_boundary timestamptz
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $reader$
  SELECT NULL::text,NULL::text,NULL::text,NULL::text,NULL::text,NULL::text,
         NULL::bigint,NULL::text,NULL::text[],NULL::timestamptz WHERE false;
$reader$;
REVOKE ALL ON FUNCTION orgmaster_core.read_portal_erp_authority_for_principal_v1(text,text,text,text) FROM PUBLIC;
COMMIT;
