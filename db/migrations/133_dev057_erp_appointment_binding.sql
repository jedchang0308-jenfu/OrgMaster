-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core, orgmaster_contract
-- contract-impact: ERP v2 bind fresh R3.2 decisions to the exact effective appointment
-- compatibility: backward-compatible
-- governance-review: DEV-057 / DEV-015
BEGIN;
SET LOCAL ROLE jenfu_orgmaster_migrator;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';
-- Ordinary assignment changes invalidate sessions, not an otherwise unchanged
-- administrative decision. Never infer a grant for a historical approval.
ALTER TABLE orgmaster_core.erp_admin_ratification_v1 ADD COLUMN appointment jsonb;
CREATE UNIQUE INDEX erp_one_decision_per_appointment_v1
 ON orgmaster_core.erp_admin_ratification_v1 ((appointment->>0)) WHERE appointment IS NOT NULL;

CREATE FUNCTION orgmaster_core.erp_admin_appointment_v1(p text, e text) RETURNS jsonb
LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $binding$
 SELECT CASE WHEN count(*)=1 THEN (jsonb_agg(jsonb_build_array(
   a.grant_id,a.role_definition_hash,extract(epoch FROM a.valid_from),extract(epoch FROM a.valid_until)))->0) END
 FROM orgmaster_contract.v_application_administrator_effective_grants_v2 a
 WHERE a.application_id='erp-hcm' AND a.principal_id=p AND a.employee_id=e
 AND a.target_principal_id=p AND a.role_code='application_system_admin'
 AND a.subject_kind='principal' AND a.basis='manual' AND a.scope_kind='global' AND a.scope_key IS NULL
 AND a.status='active' AND a.stable_role_id='role-erp-administrator'
 AND a.catalog_version='erp-hcm.expenses.v1' AND a.valid_from<=CURRENT_TIMESTAMP
 AND (a.valid_until IS NULL OR a.valid_until>CURRENT_TIMESTAMP)
 AND a.grant_id IS NOT NULL AND nullif(a.role_definition_hash,'') IS NOT NULL;
$binding$;
REVOKE ALL ON FUNCTION orgmaster_core.erp_admin_appointment_v1(text,text) FROM PUBLIC;

CREATE FUNCTION orgmaster_core.check_erp_appointment_v1() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $guard$
BEGIN
 IF NEW.appointment IS NULL OR NEW.appointment IS DISTINCT FROM
    orgmaster_core.erp_admin_appointment_v1(NEW.principal_id,NEW.employee_id)
    OR NEW.definition_sha256<>'f9b12716df4c54c15fc11d1807d596e7dd4196a247701f79218d65bdf594b082'
    OR NOT EXISTS (SELECT FROM orgmaster_core.erp_visible_grants_v1() v
      WHERE v.principal_id=NEW.principal_id AND v.employee_id=NEW.employee_id
      AND v.assignment_version=NEW.assignment_version AND 'ERP_ADMINISTRATOR'=ANY(v.role_codes))
 THEN RAISE EXCEPTION 'ERP_APPROVAL_STALE'; END IF;
 RETURN NEW;
END $guard$;
REVOKE ALL ON FUNCTION orgmaster_core.check_erp_appointment_v1() FROM PUBLIC;
CREATE TRIGGER check_erp_appointment BEFORE INSERT ON orgmaster_core.erp_admin_ratification_v1
 FOR EACH ROW EXECUTE FUNCTION orgmaster_core.check_erp_appointment_v1();

CREATE OR REPLACE FUNCTION orgmaster_contract.read_erp_session_authority_v2(
 p_principal text, p_employee text, p_issuer text, p_subject text
) RETURNS TABLE (
 contract_version text, application_id text, principal_id text, employee_id text,
 principal_issuer text, principal_subject text, assignment_version bigint,
 display_name text, role_codes text[], next_boundary timestamptz, erp_admin_grant jsonb
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $reader$
WITH current_grant AS MATERIALIZED (
 SELECT v.*, 'ERP_ADMINISTRATOR'=ANY(v.role_codes) AS admin
 FROM orgmaster_contract.read_erp_session_authority_v1(p_principal,p_employee,p_issuer,p_subject) v
 WHERE v.application_id='erp-hcm' AND v.contract_version='orgmaster.erp-session-authority.v1'
 AND v.principal_id=p_principal AND v.employee_id=p_employee
 AND (v.next_boundary IS NULL OR v.next_boundary>CURRENT_TIMESTAMP)
), family AS MATERIALIZED (
 SELECT x.role_codes,x.next_boundary
 FROM current_grant c
 JOIN orgmaster_contract.v_active_principal_accounts_v1 a ON a.employee_id=c.employee_id
 CROSS JOIN LATERAL orgmaster_contract.read_erp_session_authority_v1(
  a.principal_id,a.employee_id,a.principal_issuer,a.principal_subject) x
 WHERE c.admin AND a.employee_status='active'
 AND a.account_type IN ('human_personal','human_privileged')
), summary AS (
 SELECT min(f.next_boundary) AS expiry,
 ARRAY(SELECT DISTINCT code FROM family x CROSS JOIN LATERAL unnest(x.role_codes) code
       WHERE code<>'ERP_ADMINISTRATOR' ORDER BY code) AS ordinary
 FROM family f
)
SELECT 'orgmaster.erp-session-authority.v2',c.application_id,c.principal_id,c.employee_id,
 c.principal_issuer,c.principal_subject,c.assignment_version,c.display_name,c.role_codes,
 LEAST(c.next_boundary,s.expiry,r.valid_until),
 CASE WHEN c.admin THEN jsonb_build_object(
 'applicationId','erp-hcm','role','ERP_ADMINISTRATOR','stableRoleId','role-erp-administrator',
 'source','application_system_admin','version','erp-hcm.admin.0.149.r3.2',
 'sha256',r.definition_sha256,'principalId',c.principal_id,'employeeId',c.employee_id,
 'employeeRoleCodes',s.ordinary) END
 FROM current_grant c CROSS JOIN summary s
 LEFT JOIN orgmaster_core.erp_admin_ratification_v1 r
 ON c.admin AND r.definition_sha256='f9b12716df4c54c15fc11d1807d596e7dd4196a247701f79218d65bdf594b082' AND r.principal_id=c.principal_id AND r.employee_id=c.employee_id
 AND r.assignment_version<=c.assignment_version
 AND r.appointment=orgmaster_core.erp_admin_appointment_v1(c.principal_id,c.employee_id) AND r.valid_from<=CURRENT_TIMESTAMP
 AND (r.valid_until IS NULL OR r.valid_until>CURRENT_TIMESTAMP)
 WHERE NOT c.admin OR r.decision_id IS NOT NULL;
$reader$;
CREATE OR REPLACE FUNCTION orgmaster_core.erp_grant_snapshot_v1() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $snapshot$
 WITH visible AS MATERIALIZED (
   SELECT * FROM orgmaster_core.erp_visible_grants_v1()
 ), family AS (
   SELECT employee_id,jsonb_agg(jsonb_build_array(principal_id,principal_issuer,
     principal_subject,role_codes,next_boundary,
     CASE WHEN 'ERP_ADMINISTRATOR'=ANY(role_codes) THEN
       orgmaster_core.erp_admin_appointment_v1(principal_id,employee_id) END)
     ORDER BY principal_id COLLATE "C",principal_issuer COLLATE "C",principal_subject COLLATE "C") AS facts
   FROM visible GROUP BY employee_id
 ), people AS (
   SELECT v.principal_id,jsonb_agg(jsonb_build_array(v.principal_issuer,v.principal_subject,
     v.employee_id,v.role_codes,v.next_boundary) ||
     jsonb_build_array(f.facts)
     ORDER BY v.principal_issuer COLLATE "C",v.principal_subject COLLATE "C") AS rights
   FROM visible v JOIN family f ON f.employee_id=v.employee_id GROUP BY v.principal_id
 )
 SELECT coalesce(jsonb_object_agg(principal_id,rights),'{}'::jsonb) FROM people;
$snapshot$;
REVOKE ALL ON FUNCTION orgmaster_core.erp_grant_snapshot_v1() FROM PUBLIC;
COMMIT;
