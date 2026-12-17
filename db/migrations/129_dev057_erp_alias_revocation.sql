-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core
-- contract-impact: ERP v2 cross-account revocation within the OrgMaster publication fence
-- compatibility: backward-compatible
-- governance-review: DEV-057 / DEV-015
BEGIN;
SET LOCAL ROLE jenfu_orgmaster_migrator;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';
-- The v2 proof includes the employee's other accounts. Extend the existing
-- deferred 094 comparison for administrators only. Never include the revision
-- itself in the comparison, since the fence advances it.
CREATE OR REPLACE FUNCTION orgmaster_core.erp_grant_snapshot_v1() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $snapshot$
 WITH visible AS MATERIALIZED (
   SELECT * FROM orgmaster_core.erp_visible_grants_v1()
 ), family AS (
   SELECT employee_id,jsonb_agg(jsonb_build_array(principal_id,principal_issuer,
     principal_subject,role_codes,next_boundary)
     ORDER BY principal_id COLLATE "C",principal_issuer COLLATE "C",principal_subject COLLATE "C") AS facts
   FROM visible GROUP BY employee_id
 ), people AS (
   SELECT v.principal_id,jsonb_agg(jsonb_build_array(v.principal_issuer,v.principal_subject,
     v.employee_id,v.role_codes,v.next_boundary) ||
     CASE WHEN 'ERP_ADMINISTRATOR'=ANY(v.role_codes) THEN jsonb_build_array(f.facts)
          ELSE '[]'::jsonb END
     ORDER BY v.principal_issuer COLLATE "C",v.principal_subject COLLATE "C") AS rights
   FROM visible v JOIN family f ON f.employee_id=v.employee_id GROUP BY v.principal_id
 )
 SELECT coalesce(jsonb_object_agg(principal_id,rights),'{}'::jsonb) FROM people;
$snapshot$;
REVOKE ALL ON FUNCTION orgmaster_core.erp_grant_snapshot_v1() FROM PUBLIC;
COMMIT;