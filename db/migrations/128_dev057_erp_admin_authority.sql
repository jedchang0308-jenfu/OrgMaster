-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core, orgmaster_contract
-- contract-impact: additive ERP R3 administrator proof for the ERP authority reader
-- compatibility: backward-compatible
-- governance-review: DEV-057 / DEV-015
BEGIN;
SET LOCAL ROLE jenfu_orgmaster_migrator;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';

-- A sealed ratification cannot create an administrator. No runtime writer,
-- no copying of old appointments and no automatic capability expansion.
CREATE TABLE orgmaster_core.erp_admin_ratification_v1 (
  principal_id text NOT NULL,
  employee_id text NOT NULL,
  assignment_version bigint NOT NULL CHECK (assignment_version>0),
  definition_sha256 text NOT NULL CHECK (definition_sha256='a6aad6f0973d16bade0b72333552097dc7a99e4355ca7e311d2a9a54d3d96112'),
  decision_id uuid UNIQUE NOT NULL,
  valid_from timestamptz NOT NULL,
  valid_until timestamptz CHECK(valid_until>valid_from),
  PRIMARY KEY(principal_id,employee_id,assignment_version)
);
REVOKE ALL ON orgmaster_core.erp_admin_ratification_v1 FROM PUBLIC, jenfu_orgmaster_runtime, jenfu_erp_authority_reader, jenfu_erp_runtime;

CREATE FUNCTION orgmaster_contract.read_erp_session_authority_v2(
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
 'source','application_system_admin','version','erp-hcm.admin.0.149.r3.1',
 'sha256',r.definition_sha256,'principalId',c.principal_id,'employeeId',c.employee_id,
 'employeeRoleCodes',s.ordinary) END
 FROM current_grant c CROSS JOIN summary s
 LEFT JOIN orgmaster_core.erp_admin_ratification_v1 r
 ON c.admin AND r.principal_id=c.principal_id AND r.employee_id=c.employee_id
 AND r.assignment_version=c.assignment_version AND r.valid_from<=CURRENT_TIMESTAMP
 AND (r.valid_until IS NULL OR r.valid_until>CURRENT_TIMESTAMP)
 WHERE NOT c.admin OR (r.decision_id IS NOT NULL AND EXISTS (
 SELECT FROM orgmaster_contract.v_application_administrator_effective_grants_v2 a
 WHERE a.application_id='erp-hcm' AND a.principal_id=c.principal_id
 AND a.target_principal_id=c.principal_id AND a.employee_id=c.employee_id
 AND a.role_code='application_system_admin' AND a.subject_kind='principal'
 AND a.basis='manual' AND a.scope_kind='global' AND a.scope_key IS NULL
 AND a.status='active' AND a.stable_role_id='role-erp-administrator'
 AND a.catalog_version='erp-hcm.expenses.v1' AND a.valid_from<=CURRENT_TIMESTAMP
 AND (a.valid_until IS NULL OR a.valid_until>CURRENT_TIMESTAMP)));
$reader$;
REVOKE ALL ON FUNCTION orgmaster_contract.read_erp_session_authority_v2(text,text,text,text) FROM PUBLIC,jenfu_erp_runtime,jenfu_erp_authority_reader;
-- R3 requires the one direct parent of the current primary post.
-- Do not use an administrative override or search a higher level.
CREATE FUNCTION orgmaster_contract.read_erp_claim_supervisor_v3(p_applicant text)
RETURNS TABLE(principal_id text,employee_id text,display_name text,role_codes text[],
 assignment_version bigint,next_boundary timestamptz,erp_admin_grant jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $supervisor$
WITH org AS MATERIALIZED (
 SELECT orgmaster_core.read_administration_organization_snapshot_v1() AS doc,
 (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date AS today
), active AS MATERIALIZED (
 SELECT a FROM org CROSS JOIN LATERAL jsonb_array_elements(doc->'assignments') a
 WHERE (a->>'validFrom')::date<=today
 AND (a->'validTo'='null'::jsonb OR (a->>'validTo')::date>today)
), parent AS (
 SELECT up->>'id' AS id FROM org
 CROSS JOIN LATERAL jsonb_array_elements(doc->'employees') e
 CROSS JOIN LATERAL jsonb_array_elements(doc->'positions') pos
 CROSS JOIN LATERAL jsonb_array_elements(doc->'positions') up
 CROSS JOIN active
 WHERE e->>'id'=p_applicant AND a->>'employeeId'=p_applicant
 AND a->>'id'=e->>'primaryAssignmentId' AND pos->>'id'=a->>'positionId'
 AND up->>'id'=pos->>'parentPositionId' AND up->>'id'<>pos->>'id'
 AND pos->>'status'='active' AND up->>'status'='active'
 AND EXISTS (SELECT FROM orgmaster_contract.v_active_principal_accounts_v1 u
  WHERE u.employee_id=p_applicant AND u.employee_status='active')
), supervisor AS (
 SELECT min(a->>'employeeId') AS employee FROM active
 WHERE a->>'positionId'=(SELECT min(id) FROM parent HAVING count(*)=1)
 HAVING count(DISTINCT a->>'employeeId')=1 AND count(a->>'employeeId')=count(*)
 AND min(a->>'employeeId')<>p_applicant
), eligible AS MATERIALIZED (
 SELECT x.* FROM supervisor s JOIN orgmaster_contract.v_active_principal_accounts_v1 u
 ON u.employee_id=s.employee AND u.employee_status='active'
 CROSS JOIN LATERAL orgmaster_contract.read_erp_session_authority_v2(
 u.principal_id,u.employee_id,u.principal_issuer,u.principal_subject) x
 WHERE 'ERP_REVIEWER'=ANY(x.role_codes)
)
SELECT x.principal_id,x.employee_id,x.display_name,x.role_codes,x.assignment_version,
 LEAST(x.next_boundary, (org.today+1)::timestamp AT TIME ZONE 'UTC'),x.erp_admin_grant
FROM eligible x CROSS JOIN org WHERE (SELECT count(*) FROM eligible)=1;
$supervisor$;
REVOKE ALL ON FUNCTION orgmaster_contract.read_erp_claim_supervisor_v3(text) FROM PUBLIC,jenfu_erp_runtime,jenfu_erp_authority_reader;
COMMIT;
