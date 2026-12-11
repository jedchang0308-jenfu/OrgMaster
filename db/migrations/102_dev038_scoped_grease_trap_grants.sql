-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core, orgmaster_contract
-- contract-impact: existing grease grant v1/v2 point readers keep their tuples and ACL
-- compatibility: backward-compatible
-- governance-review: DEV-038 / DEV-057
BEGIN;
SET LOCAL ROLE jenfu_orgmaster_migrator;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';

CREATE FUNCTION orgmaster_core.read_grease_trap_roles_for_principal_v1(p_principal text,p_employee text)
RETURNS TABLE(assignment_role text,principal_id text,employee_id text,assignment_version bigint,
  valid_until timestamptz,identities jsonb)
LANGUAGE sql STABLE STRICT SECURITY DEFINER SET search_path=pg_catalog AS $roles$
 WITH accounts AS MATERIALIZED (
   SELECT a.* FROM orgmaster_core.read_ai_pdm_principal_accounts_v1(p_principal,NULL,NULL,false) a
   WHERE a.principal_id=p_principal
 ), publication AS MATERIALIZED (
   SELECT orgmaster_core.read_administration_publication_v1() AS payload
 ), limits AS (
   SELECT min((link->>'validTo')::timestamptz) AS valid_until
   FROM publication CROSS JOIN LATERAL jsonb_path_query(
     COALESCE(payload#>'{policy,identityLinks}','[]'::jsonb),
     '$[*] ? (@.principalId == $principal && @.status == "active")',
     jsonb_build_object('principal',p_principal)) link
   WHERE (link->>'validFrom')::timestamptz<=CURRENT_TIMESTAMP
     AND (link->>'validTo' IS NULL OR (link->>'validTo')::timestamptz>CURRENT_TIMESTAMP)
 ), human AS (
   SELECT min(a.employee_id) AS employee_id,
     jsonb_agg(jsonb_build_array(a.principal_issuer,a.principal_subject,a.account_type)
       ORDER BY a.principal_issuer,a.principal_subject) AS identities
   FROM accounts a WHERE a.account_type IN ('human_personal','human_privileged') AND a.employee_status='active'
   HAVING count(DISTINCT a.employee_id)=1 AND min(a.employee_id)=p_employee
 )
 SELECT q.assignment_role,q.principal_id,q.employee_id,q.assignment_version,
   LEAST(q.valid_until,limits.valid_until),human.identities
 FROM orgmaster_core.grease_trap_qualifications_v1 q
 JOIN human ON human.employee_id=q.employee_id CROSS JOIN limits
 WHERE q.principal_id=p_principal AND q.employee_id=p_employee AND q.status='active'
   AND q.valid_from<=CURRENT_TIMESTAMP AND (q.valid_until IS NULL OR q.valid_until>CURRENT_TIMESTAMP)
 UNION ALL
 SELECT 'administrator'::text,p_principal,p_employee,(publication.payload->>'versionNumber')::bigint,
   LEAST((admin.grant_payload->>'validTo')::timestamptz,limits.valid_until),
   (SELECT jsonb_agg(jsonb_build_array(a.principal_issuer,a.principal_subject,a.account_type)
     ORDER BY a.principal_issuer,a.principal_subject) FROM accounts a WHERE a.employee_id=p_employee)
 FROM orgmaster_core.read_target_app_administration_v1(p_principal,p_employee,'grease-trap') admin
 CROSS JOIN publication CROSS JOIN limits;
$roles$;
REVOKE ALL ON FUNCTION orgmaster_core.read_grease_trap_roles_for_principal_v1(text,text) FROM PUBLIC;

CREATE OR REPLACE FUNCTION orgmaster_contract.read_grease_trap_grant_v1(p_principal_id text,p_employee_id text)
RETURNS TABLE(principal_id text,employee_id text,assignment_version bigint,valid_until timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $reader$
 SELECT role.principal_id,role.employee_id,max(role.assignment_version),
   CASE WHEN count(role.valid_until)=count(*) THEN max(role.valid_until) END
 FROM orgmaster_core.read_grease_trap_roles_for_principal_v1(p_principal_id,p_employee_id) role
 GROUP BY role.principal_id,role.employee_id,role.identities;
$reader$;

CREATE OR REPLACE FUNCTION orgmaster_contract.read_grease_trap_grant_v2(p_principal text,p_employee text)
RETURNS TABLE(principal_id text,employee_id text,assignment_version bigint,valid_until timestamptz,
 application_admin boolean,definition_version text,definition_sha256 text,profile_id text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $reader$
 WITH roles AS MATERIALIZED (
   SELECT * FROM orgmaster_core.read_grease_trap_roles_for_principal_v1(p_principal,p_employee)
 ), access AS (
   SELECT r.principal_id,r.employee_id,max(r.assignment_version) AS assignment_version,
     CASE WHEN count(r.valid_until)=count(*) THEN max(r.valid_until) END AS valid_until
   FROM roles r GROUP BY r.principal_id,r.employee_id,r.identities
 ), admin AS (
   SELECT count(*)>0 AS allowed,CASE WHEN count(r.valid_until)=count(*) THEN max(r.valid_until) END AS valid_until
   FROM roles r WHERE r.assignment_role='administrator'
 )
 SELECT access.principal_id,access.employee_id,access.assignment_version,
   CASE WHEN admin.allowed THEN LEAST(access.valid_until,admin.valid_until) ELSE access.valid_until END,admin.allowed,
   CASE WHEN admin.allowed THEN 'grease-trap.administration.2026-12-03.v1' END,
   CASE WHEN admin.allowed THEN 'e3794ad997e3aef8497f9ae77c3f1d48d389dc4bd25ec54e8f054e44b736d785' END,
   CASE WHEN admin.allowed THEN 'grease-trap-full-application-administration' END
 FROM access CROSS JOIN admin;
$reader$;
COMMIT;
