-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core, orgmaster_contract
-- contract-impact: additive PDM inherited session proof and restricted ERP handoff candidates
-- compatibility: backward-compatible
-- governance-review: ORGMASTER/DEV-070, JENFU/DEV-022, 2026-12-21
BEGIN;
SET LOCAL ROLE jenfu_orgmaster_migrator;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
SELECT pg_advisory_xact_lock(hashtext('dev070-administration'),hashtext(current_database()));

-- PDM reads one MVCC snapshot. Mark only the effective global administrator
-- whose grant id matches the exact platform appointment in this publication.
-- The owner writer already advances persistence_authority.authority_version
-- for grants and revocations. Scheduled changes use the same session boundary.
DO $pdm$
DECLARE
 body text:=pg_get_functiondef('orgmaster_contract.read_ai_pdm_session_authority_v1(text,text)'::regprocedure);
 boundary text:=pg_get_functiondef('orgmaster_core.read_ai_pdm_next_session_boundary_v1(text,text,jsonb,jsonb)'::regprocedure);
 grant_json constant text:='to_jsonb(grant_row)';
 app_filter constant text:='WHERE admin.value->>''applicationId'' = ''ai-pdm''';
BEGIN
 IF strpos(body,grant_json)=0 OR strpos(body,'authority.authority_version::text')=0
    OR strpos(boundary,app_filter)=0 THEN RAISE EXCEPTION 'ADMIN_PDM_SESSION_READER_DRIFT'; END IF;
 EXECUTE replace(boundary,app_filter,$filter$
   WHERE (admin.value->>'applicationId' = 'ai-pdm' OR
     (admin.value->>'roleCode'='platform_super_admin' AND admin.value->>'applicationId' IS NULL))
 $filter$);
 EXECUTE replace(body,grant_json,$flag$
   to_jsonb(grant_row) || CASE WHEN grant_row.stable_role_id='role-application-system-admin'
     AND grant_row.role_code='application_system_admin'
     AND grant_row.application_id='ai-pdm' AND grant_row.scope_kind='global'
     AND grant_row.principal_id=p_principal_id AND grant_row.employee_id=p_employee_id
     AND grant_row.assignment_id=grant_row.source_grant_id
     AND EXISTS (
       SELECT FROM publication
       CROSS JOIN LATERAL jsonb_array_elements(publication.payload#>'{policy,administration,grants}') g
       WHERE g->>'roleCode'='platform_super_admin' AND g->>'applicationId' IS NULL
         AND g->>'id'=grant_row.source_grant_id AND g->>'status'='active'
         AND g->>'principalId'=p_principal_id AND g->>'employeeId'=p_employee_id
         AND (g->>'validFrom')::timestamptz<=CURRENT_TIMESTAMP
         AND (g->>'validTo' IS NULL OR (g->>'validTo')::timestamptz>CURRENT_TIMESTAMP))
     THEN jsonb_build_object('platform_super_admin',true) ELSE '{}'::jsonb END
 $flag$);
END $pdm$;

-- ERP handoff candidates only. Do not grant staff-directory access to the
-- ordinary application runtime or use this list as a login or action proof.
CREATE FUNCTION orgmaster_contract.read_erp_handoff_staff_v1()
RETURNS TABLE(principal_id text,employee_id text,display_name text,role_codes text[])
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $staff$
 WITH accounts AS MATERIALIZED (
   SELECT DISTINCT a.principal_id,a.employee_id,a.principal_issuer,a.principal_subject,a.account_type
   FROM orgmaster_contract.v_active_principal_accounts_v1 a
   WHERE a.employee_status='active' AND a.account_type IN ('human_personal','human_privileged')
 ), eligible AS MATERIALIZED (
   SELECT DISTINCT x.principal_id,x.employee_id,x.display_name,x.role_codes,a.account_type
   FROM accounts a CROSS JOIN LATERAL orgmaster_contract.read_erp_session_authority_v2(
     a.principal_id,a.employee_id,a.principal_issuer,a.principal_subject) x
   WHERE x.contract_version='orgmaster.erp-session-authority.v2' AND x.application_id='erp-hcm'
     AND x.principal_id=a.principal_id AND x.employee_id=a.employee_id
     AND x.principal_issuer=a.principal_issuer AND x.principal_subject=a.principal_subject
     AND cardinality(x.role_codes)>0 AND nullif(btrim(x.display_name),'') IS NOT NULL
     AND (x.next_boundary IS NULL OR x.next_boundary>CURRENT_TIMESTAMP)
     AND NOT EXISTS (
       SELECT FROM orgmaster_contract.v_principal_lifecycle_targets_v2 t
       JOIN orgmaster_core.principal_lifecycle_delivery_v2 d ON d.event_id=t.event_id::uuid
       WHERE t.principal_id=a.principal_id AND d.status<>'completed'
       AND orgmaster_core.lifecycle_blocks_application_v1(d.event_id,t.principal_id,'erp-hcm'))
 ), preferred AS (
   SELECT e.*,count(*) OVER (PARTITION BY e.principal_id) AS principals,
     rank() OVER (PARTITION BY e.employee_id ORDER BY (e.account_type='human_personal') DESC) AS priority
   FROM eligible e
 ), unique_staff AS (
   SELECT p.*,count(*) OVER (PARTITION BY p.employee_id) AS employees
   FROM preferred p WHERE p.priority=1
 )
 SELECT u.principal_id,u.employee_id,u.display_name,u.role_codes FROM unique_staff u
 WHERE u.employees=1 AND u.principals=1 ORDER BY u.employee_id;
$staff$;
REVOKE ALL ON FUNCTION orgmaster_contract.read_erp_handoff_staff_v1() FROM PUBLIC,jenfu_erp_runtime;
GRANT EXECUTE ON FUNCTION orgmaster_contract.read_erp_handoff_staff_v1() TO jenfu_erp_authority_reader;
DO $staff_acl$
BEGIN
 IF has_function_privilege('jenfu_erp_runtime','orgmaster_contract.read_erp_handoff_staff_v1()','EXECUTE')
 OR NOT has_function_privilege('jenfu_erp_authority_reader','orgmaster_contract.read_erp_handoff_staff_v1()','EXECUTE')
 THEN RAISE EXCEPTION 'ERP_HANDOFF_READER_ACL_INVALID'; END IF;
END $staff_acl$;
COMMIT;
