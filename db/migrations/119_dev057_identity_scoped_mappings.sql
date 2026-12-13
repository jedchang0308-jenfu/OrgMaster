-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core, orgmaster_contract
-- contract-impact: additive Platform exact identity lookup, unchanged OrgMaster visibility
-- compatibility: backward-compatible
-- governance-review: DEV-057
BEGIN;
SET LOCAL ROLE jenfu_orgmaster_migrator;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';

-- An indexable superset, never a grant. Personal confirmed links can use any
-- personal provider alias. Governance-only and managed pairs need no typed
-- Principal subject. Include every match so neither a duplicate provider nor
-- a conflicting employee on a DIFFERENT alias can be hidden. A single NULL
-- on a miss runs the original reader, preserving dependency failure semantics.
CREATE FUNCTION orgmaster_core.mapping_principals_for_identity_v1(p_issuer text,p_subject text)
RETURNS TABLE(principal_id text) LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=pg_catalog AS $candidates$
  WITH candidates AS MATERIALIZED (
    SELECT pair.principal_id FROM orgmaster_core.principal_subjects_v2 pair
      WHERE pair.principal_issuer=p_issuer AND pair.principal_subject=p_subject
    UNION
    SELECT identity.principal_id FROM orgmaster_core.managed_daily_identities identity
      WHERE identity.auth_issuer=p_issuer AND identity.auth_subject=p_subject
    UNION
    SELECT l.principal_id FROM orgmaster_core.v_current_identity_links_v1 l
      WHERE l.link->>'issuer'=p_issuer AND l.link->>'subject'=p_subject
  )
  SELECT c.principal_id FROM (VALUES (1)) AS seed(n)
  LEFT JOIN candidates c ON c.principal_id IS NOT NULL;
$candidates$;
REVOKE ALL ON FUNCTION orgmaster_core.mapping_principals_for_identity_v1(text,text) FROM PUBLIC;

-- Do not widen the source view ACL or bypass a later revocation. The caller
-- retains its existing sort, FETCH FIRST 2 and ambiguity handling. This
-- interface does not accept a caller-selected Principal or discard any row.
CREATE FUNCTION orgmaster_contract.read_active_principal_mappings_for_identity_v1(p_issuer text,p_subject text)
RETURNS SETOF orgmaster_contract.v_active_principal_mappings_v1
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $identity$
DECLARE caller name:=COALESCE(NULLIF(current_setting('role'),'none'),session_user);
BEGIN
  IF NOT has_table_privilege(caller,'orgmaster_contract.v_active_principal_mappings_v1','SELECT')
    OR NOT has_function_privilege(caller,'orgmaster_contract.read_active_principal_mappings_v2()','EXECUTE') THEN
    RAISE EXCEPTION 'MAPPING_SOURCE_ACCESS_REQUIRED' USING ERRCODE='42501';
  END IF;
  RETURN QUERY
    SELECT m.* FROM orgmaster_core.mapping_principals_for_identity_v1(p_issuer,p_subject) candidate
    CROSS JOIN LATERAL orgmaster_core.read_employee_mappings_at_v1(candidate.principal_id,CURRENT_TIMESTAMP,false) m
    WHERE m.principal_issuer=p_issuer AND m.principal_subject=p_subject;
END;
$identity$;
REVOKE ALL ON FUNCTION orgmaster_contract.read_active_principal_mappings_for_identity_v1(text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION orgmaster_contract.read_active_principal_mappings_for_identity_v1(text,text) TO jenfu_platform_runtime;

-- Keep all time, lifecycle, catalog, exact assignment and root predicates.
-- The employee projection is updated synchronously by 115 on the workspace
-- manifest, document, active batch and authority writes. It retains duplicates.
CREATE OR REPLACE FUNCTION orgmaster_contract.read_portal_orgmaster_visibility_v1(p_issuer text, p_subject text)
 RETURNS TABLE(application_id text, assignment_version bigint, visibility_state text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE
  publication jsonb;
BEGIN
  IF NULLIF(p_issuer, '') IS NULL OR NULLIF(p_subject, '') IS NULL THEN
    RETURN;
  END IF;

  publication := orgmaster_core.read_administration_publication_v1();
  IF publication IS NULL THEN
    RETURN;
  END IF;

  RETURN QUERY
  WITH accounts AS MATERIALIZED (
    -- A non-null Principal selects ALL its provider accounts. The original
    -- pair filter applies only to exact_accounts, not to administrator checks.
    SELECT a.* FROM orgmaster_core.mapping_principals_for_identity_v1(p_issuer,p_subject) candidate
    CROSS JOIN LATERAL orgmaster_core.read_ai_pdm_principal_accounts_v1(
      candidate.principal_id,p_issuer,p_subject,false) a
  ), exact_accounts AS MATERIALIZED (
    SELECT account.principal_id, account.employee_id, count(*) OVER () AS pair_row_count
      FROM accounts account
     WHERE account.principal_issuer=p_issuer AND account.principal_subject=p_subject
       AND NOT EXISTS(SELECT FROM orgmaster_contract.v_principal_lifecycle_targets_v2 target JOIN orgmaster_core.principal_lifecycle_delivery_v2 delivery ON delivery.event_id=target.event_id::uuid WHERE target.principal_id=account.principal_id AND delivery.status<>'completed' AND orgmaster_core.lifecycle_blocks_application_v1(delivery.event_id,target.principal_id,'orgmaster'))
  ), ordinary_visibility AS (
    SELECT 1
      FROM exact_accounts account
      JOIN LATERAL jsonb_array_elements(
        CASE WHEN jsonb_typeof(publication#>'{policy,roleAssignments}') = 'array'
          THEN publication#>'{policy,roleAssignments}' ELSE '[]'::jsonb END
      ) assignment(value) ON assignment.value->>'employeeId' = account.employee_id
     WHERE account.pair_row_count = 1
       AND assignment.value->>'applicationId' = 'orgmaster'
       AND assignment.value->>'status' = 'active'
       AND NULLIF(assignment.value->>'employeeId', '') IS NOT NULL
       AND NULLIF(assignment.value->>'roleId', '') IS NOT NULL
       AND NULLIF(assignment.value->>'validFrom', '') IS NOT NULL
       AND (assignment.value->>'validFrom')::timestamptz <= CURRENT_TIMESTAMP
       AND (assignment.value->>'validTo' IS NULL OR (assignment.value->>'validTo')::timestamptz > CURRENT_TIMESTAMP)
       AND (
         (assignment.value->>'subjectKind' = 'employee' AND assignment.value->'targetPrincipalId' = 'null'::jsonb)
         OR (assignment.value->>'subjectKind' = 'principal' AND assignment.value->>'targetPrincipalId' = account.principal_id)
       )
       AND EXISTS (
         SELECT 1 FROM jsonb_array_elements(
           CASE WHEN jsonb_typeof(publication#>'{policy,applicationRoles}') = 'array'
             THEN publication#>'{policy,applicationRoles}' ELSE '[]'::jsonb END
         ) role(value)
          WHERE role.value->>'id' = assignment.value->>'roleId'
            AND role.value->>'applicationId' = 'orgmaster'
            AND role.value->>'status' = 'active'
       )
  ), native_administrators AS (
    -- The administrative projection checks every account of the selected
    -- Principal for ambiguity, even if only one issuer/subject was supplied.
    SELECT account.principal_id, min(account.employee_id) AS employee_id
      FROM (SELECT DISTINCT principal_id FROM exact_accounts) target
      JOIN accounts account ON account.principal_id=target.principal_id
     WHERE account.employee_status = 'active' AND account.account_type IN ('human_personal', 'human_privileged')
     GROUP BY account.principal_id
    HAVING count(DISTINCT account.employee_id) = 1 AND count(DISTINCT account.account_type) = 1
  ), administrative_visibility AS (
    SELECT 1
      FROM exact_accounts account
      JOIN native_administrators native USING (principal_id, employee_id)
      JOIN orgmaster_core.current_employee_status_v1 employee
        ON employee.employee_id = native.employee_id AND employee.employee_status = 'active'
      JOIN LATERAL jsonb_array_elements(COALESCE(publication#>'{policy,administration,grants}', '[]'::jsonb)) grant_row(value)
        ON grant_row.value->>'principalId' = native.principal_id AND grant_row.value->>'employeeId' = native.employee_id
     WHERE (grant_row.value->>'applicationId' = 'orgmaster'
       AND grant_row.value->>'status' = 'active'
       AND grant_row.value->>'subjectKind' = 'principal'
       AND grant_row.value->>'basis' = 'manual'
       AND grant_row.value->>'roleCode' = 'application_system_admin'
       AND grant_row.value#>>'{scope,kind}' = 'global'
       AND (grant_row.value->>'validFrom')::timestamptz <= CURRENT_TIMESTAMP
       AND (grant_row.value->>'validTo' IS NULL OR (grant_row.value->>'validTo')::timestamptz > CURRENT_TIMESTAMP)
       -- Migration 050 renamed this function. The legacy administration view
       -- remains bound to that same function OID, so keep its catalog rule.
       AND orgmaster_core.administrative_catalog_current_v1('orgmaster', grant_row.value->'catalogBinding')
      OR (grant_row.value->>'roleCode'='platform_super_admin' AND grant_row.value->>'applicationId' IS NULL
        AND grant_row.value->>'status'='active' AND grant_row.value->>'subjectKind'='principal'
        AND grant_row.value->>'basis'='manual' AND grant_row.value#>>'{scope,kind}'='platform'
        AND grant_row.value->>'catalogBinding' IS NULL AND grant_row.value->>'validTo' IS NULL
        AND (grant_row.value->>'validFrom')::timestamptz<=CURRENT_TIMESTAMP))
  )
  SELECT 'orgmaster'::text, (publication->>'versionNumber')::bigint, 'visible'::text
   WHERE EXISTS (SELECT 1 FROM ordinary_visibility) OR EXISTS (SELECT 1 FROM administrative_visibility);
END;
$function$;
COMMIT;
