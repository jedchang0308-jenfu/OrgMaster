-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core, orgmaster_contract
-- contract-impact: scoped login qualification for Platform, no application business grants
-- compatibility: backward-compatible
-- governance-review: OrgMaster DEV-075 / Platform DEV-023
BEGIN;
SET LOCAL ROLE jenfu_orgmaster_migrator;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';

CREATE FUNCTION orgmaster_contract.read_principal_login_eligibility_v2(
  p_issuer text,p_subject text,p_include_projed boolean)
RETURNS TABLE(contract_version text,principal_issuer text,principal_subject text,
  principal_id text,principal_kind text,employee_id text,mapping_version bigint,
  employee_valid_until timestamptz,projed_revision bigint,observed_at timestamptz)
LANGUAGE plpgsql STABLE STRICT SECURITY DEFINER SET search_path=pg_catalog AS $reader$
DECLARE
  caller name:=COALESCE(NULLIF(current_setting('role'),'none'),session_user);
  candidate text;
  admission_count bigint;
  admission_revision_value bigint;
BEGIN
  IF length(p_issuer) NOT BETWEEN 1 AND 255 OR length(p_subject) NOT BETWEEN 1 AND 255
    OR p_issuer<>btrim(p_issuer) OR p_subject<>btrim(p_subject)
    OR p_issuer~'[[:cntrl:]]' OR p_subject~'[[:cntrl:]]' THEN RETURN; END IF;
  IF NOT has_function_privilege(caller,'orgmaster_contract.read_active_principal_mappings_for_identity_v1(text,text)','EXECUTE') THEN
    RAISE EXCEPTION 'LOGIN_SOURCE_ACCESS_REQUIRED' USING ERRCODE='42501';
  END IF;
  -- Keep the ProJet statements out of the employee-only query plan entirely.
  IF p_include_projed THEN
    IF NOT has_table_privilege(caller,'orgmaster_contract.v_projed_principal_admissions_v1','SELECT')
      OR NOT has_function_privilege(caller,'orgmaster_contract.has_projed_active_employee_mapping_v1(text,text,text,text)','EXECUTE') THEN
      RAISE EXCEPTION 'LOGIN_SOURCE_ACCESS_REQUIRED' USING ERRCODE='42501';
    END IF;
  END IF;

  SELECT min(c.principal_id) INTO candidate
    FROM orgmaster_core.mapping_principals_for_identity_v1(p_issuer,p_subject) c
    HAVING count(c.principal_id)=1;
  IF candidate IS NULL OR EXISTS (
    SELECT FROM orgmaster_core.principal_subjects_v2 pair
    WHERE pair.principal_issuer=p_issuer AND pair.principal_subject=p_subject
      AND pair.principal_id IS DISTINCT FROM candidate
  ) THEN RETURN; END IF;

  IF p_include_projed THEN
    SELECT count(*),min(a.mapping_revision) INTO admission_count,admission_revision_value
    FROM orgmaster_contract.v_projed_principal_admissions_v1 a
    WHERE a.principal_id=candidate AND a.principal_issuer=p_issuer AND a.principal_subject=p_subject
      AND a.contract_version='orgmaster.projed-principal.v1' AND a.mapping_revision>0
      AND EXISTS (
        SELECT FROM orgmaster_core.principal_subjects_v2 google
        WHERE google.principal_issuer='https://accounts.google.com'
          AND google.principal_subject=a.google_subject AND google.principal_id=candidate)
      AND (p_issuer<>'https://accounts.google.com' OR a.google_subject=p_subject)
      AND NOT EXISTS (
        SELECT FROM orgmaster_contract.v_principal_lifecycle_targets_v2 t
        JOIN orgmaster_core.principal_lifecycle_delivery_v2 d ON d.event_id=t.event_id::uuid
        WHERE t.principal_id=candidate AND d.status<>'completed'
          AND orgmaster_core.lifecycle_blocks_application_v1(d.event_id,t.principal_id,'projed'));
    IF admission_count>1 THEN RETURN; END IF;
  END IF;

  RETURN QUERY
  WITH mappings AS MATERIALIZED (
    SELECT m.* FROM orgmaster_contract.read_active_principal_mappings_for_identity_v1(p_issuer,p_subject) m
  )
  SELECT 'orgmaster.principal-login-eligibility.v2'::text,p_issuer,p_subject,candidate,
    COALESCE(o.principal_kind,'employee'),m.employee_id,m.mapping_version,
    CASE WHEN m.employee_id IS NOT NULL THEN r.valid_until END,admission_revision_value,transaction_timestamp()
  FROM orgmaster_contract.read_principal_employee_relationship_v1(candidate) r
  LEFT JOIN orgmaster_core.principal_owners_v2 o ON o.principal_id=candidate
  LEFT JOIN mappings m ON true
  WHERE r.contract_version='orgmaster.principal-employee-relationship.v1'
    AND r.principal_id=candidate AND r.status IN ('ACTIVE','NONE')
    AND (SELECT count(*) FROM mappings)<=1
    AND (m.principal_id IS NOT NULL OR admission_revision_value IS NOT NULL)
    AND (m.principal_id IS NULL OR (
      m.contract_version='organization.active-principal.v1'
      AND m.principal_id=candidate AND m.employee_status='active' AND m.mapping_version>0
      AND r.status='ACTIVE' AND r.employee_id=m.employee_id
      AND (r.valid_until IS NULL OR r.valid_until>transaction_timestamp())
      AND (o.principal_kind IS DISTINCT FROM 'employee' OR o.employee_id=m.employee_id)));
END;
$reader$;
REVOKE ALL ON FUNCTION orgmaster_contract.read_principal_login_eligibility_v2(text,text,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION orgmaster_contract.read_principal_login_eligibility_v2(text,text,boolean) TO jenfu_platform_runtime;

-- Existing callers always require the original combined lookup. CREATE OR
-- REPLACE keeps its ACL, including any revocation, and its result signature.
CREATE OR REPLACE FUNCTION orgmaster_contract.read_principal_login_eligibility_v1(p_issuer text,p_subject text)
RETURNS TABLE(contract_version text,principal_issuer text,principal_subject text,
  principal_id text,principal_kind text,employee_id text,mapping_version bigint,
  employee_valid_until timestamptz,projed_revision bigint,observed_at timestamptz)
LANGUAGE sql STABLE STRICT SECURITY DEFINER SET search_path=pg_catalog AS $legacy$
  SELECT 'orgmaster.principal-login-eligibility.v1'::text,r.principal_issuer,r.principal_subject,
    r.principal_id,r.principal_kind,r.employee_id,r.mapping_version,r.employee_valid_until,r.projed_revision,r.observed_at
  FROM orgmaster_contract.read_principal_login_eligibility_v2(p_issuer,p_subject,true) r;
$legacy$;
COMMIT;
