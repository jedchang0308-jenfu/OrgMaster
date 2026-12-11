-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core, orgmaster_contract
-- contract-impact: one ERP Portal visibility row per qualified identity
-- compatibility: backward-compatible
-- governance-review: OrgMaster DEV-057 / Platform DEV-024
BEGIN;

-- 090's predecessor already exposes application administrators. ERP's owner
-- projection also includes them, so retaining both branches duplicates a login.
-- Keep every other application's predecessor result and let the complete ERP
-- authority projection own the ERP branch for administrators and business roles.
CREATE OR REPLACE FUNCTION orgmaster_contract.read_portal_app_visibility_administration_v1()
RETURNS TABLE(application_id text, principal_issuer text, principal_subject text, assignment_version bigint, visibility_state text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $visibility$
  SELECT * FROM orgmaster_contract.read_portal_app_visibility_before_erp_v1()
    WHERE application_id <> 'erp-hcm'
  UNION ALL
  SELECT 'erp-hcm', g.principal_issuer, g.principal_subject, g.assignment_version, 'visible'
    FROM orgmaster_core.erp_visible_grants_v1() g;
$visibility$;

REVOKE ALL ON FUNCTION orgmaster_contract.read_portal_app_visibility_administration_v1() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION orgmaster_contract.read_portal_app_visibility_administration_v1() TO jenfu_platform_runtime;

COMMIT;
