-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core, orgmaster_contract
-- contract-impact: scope existing ProJet principal admission to its exact identity
-- compatibility: backward-compatible
-- governance-review: DEV-057
BEGIN;
SET LOCAL ROLE jenfu_orgmaster_migrator;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

CREATE FUNCTION orgmaster_core.governance_versions_for_id_v1(p_versions jsonb,p_policy_id text)
RETURNS SETOF jsonb
LANGUAGE sql IMMUTABLE STRICT SET search_path=pg_catalog AS $versions$
  SELECT value FROM jsonb_path_query(
    CASE WHEN jsonb_typeof(p_versions)='array' THEN p_versions ELSE '[]'::jsonb END,
    '$[*] ? (@.id.type() != "string" || @.id == $policy_id)'::jsonpath,
    jsonb_build_object('policy_id',p_policy_id)
  ) version(value)
  WHERE value->>'id'=p_policy_id;
$versions$;
REVOKE ALL ON FUNCTION orgmaster_core.governance_versions_for_id_v1(jsonb,text) FROM PUBLIC;

-- Reuse the same native source and filters at either scope. The published
-- policy history can be much larger than the active policy: return only
-- potential matches from JSON navigation before expanding identity links.
DO $scope$
DECLARE
  original text := replace(pg_get_functiondef(
    'orgmaster_core.read_native_employee_mappings_at_v1(timestamptz,boolean)'::regprocedure), E'\r\n', E'\n');
  scoped text;
  signature text := 'read_native_employee_mappings_at_v1(p_at timestamp with time zone, p_publication boolean)';
  legacy_filter text := '(identity.value ->> ''status''::text) = ''active''::text';
  managed_filter text := 'identity.link_state = ''active''::text';
  candidate_reader text;
  candidate_source text := 'orgmaster_core.read_native_employee_mappings_at_v1(p_at,p_publication) native';
BEGIN
  scoped := replace(original, signature,
    'read_native_employee_mappings_at_v1(p_at timestamp with time zone, p_publication boolean, p_principal text)');
  scoped := replace(scoped, legacy_filter,
    legacy_filter || ' AND (p_principal IS NULL OR identity.value ->> ''principalId'' = p_principal)');
  scoped := replace(scoped, managed_filter,
    managed_filter || ' AND (p_principal IS NULL OR identity.principal_id = p_principal)');
  IF strpos(original, signature) = 0 OR strpos(original, legacy_filter) = 0
    OR strpos(original, managed_filter) = 0 THEN
    RAISE EXCEPTION 'PROJET_SCOPED_MAPPING_PREDECESSOR_DRIFT';
  END IF;
  -- Keep the original id and kind comparisons as the final filter.
  scoped := regexp_replace(scoped,
    'jsonb_array_elements\((\s*CASE\s+WHEN jsonb_typeof\(governance\.published_versions\).*?END)\s*\) version\(value\)',
    'orgmaster_core.governance_versions_for_id_v1(governance.published_versions,governance.active_policy_id) version(value)', 's');
  IF strpos(scoped, 'governance_versions_for_id_v1') = 0 THEN
    RAISE EXCEPTION 'PROJET_SCOPED_PUBLICATION_PREDECESSOR_DRIFT';
  END IF;
  scoped := replace(scoped,'active_governance AS MATERIALIZED','active_governance AS NOT MATERIALIZED');
  EXECUTE scoped;
  candidate_reader := pg_get_functiondef(
    'orgmaster_core.read_employee_mapping_candidates_v1(text,timestamptz,boolean)'::regprocedure);
  IF strpos(candidate_reader, candidate_source) = 0 THEN
    RAISE EXCEPTION 'PROJET_SCOPED_CANDIDATE_PREDECESSOR_DRIFT';
  END IF;
  EXECUTE replace(candidate_reader, candidate_source,
    'orgmaster_core.read_native_employee_mappings_at_v1(p_at,p_publication,p_principal) native');
END;
$scope$;

REVOKE ALL ON FUNCTION orgmaster_core.read_native_employee_mappings_at_v1(timestamptz,boolean,text) FROM PUBLIC;

CREATE OR REPLACE FUNCTION orgmaster_core.read_native_employee_mappings_at_v1(p_at timestamptz,p_publication boolean)
RETURNS SETOF orgmaster_contract.v_active_principal_mappings_v1
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $mapping$
  SELECT * FROM orgmaster_core.read_native_employee_mappings_at_v1(p_at,p_publication,NULL);
$mapping$;

-- This predicate uses the existing canonical evaluator, including ambiguity,
-- publication and lifecycle checks. The exact employee and provider pair are
-- required just as in the existing ProJet admission view.
CREATE FUNCTION orgmaster_contract.has_projed_active_employee_mapping_v1(
  p_principal text,p_employee text,p_issuer text,p_subject text
) RETURNS boolean
LANGUAGE sql STABLE STRICT SECURITY DEFINER SET search_path=pg_catalog AS $mapping$
  SELECT EXISTS (
    SELECT FROM orgmaster_core.read_employee_mappings_at_v1(p_principal,CURRENT_TIMESTAMP,false) active
    WHERE active.employee_id=p_employee AND active.principal_issuer=p_issuer
      AND active.principal_subject=p_subject AND active.employee_status='active'
  );
$mapping$;

REVOKE ALL ON FUNCTION orgmaster_contract.has_projed_active_employee_mapping_v1(text,text,text,text) FROM PUBLIC;

-- The view calls the predicate as its effective caller. Reuse only its
-- existing SELECT grantees and keep the parameterized core reader private.
DO $access$
DECLARE grantee name;
BEGIN
  FOR grantee IN
    SELECT DISTINCT role.rolname FROM pg_class relation
    CROSS JOIN LATERAL aclexplode(relation.relacl) privilege
    JOIN pg_roles role ON role.oid=privilege.grantee
    WHERE relation.oid='orgmaster_contract.v_projed_principal_admissions_v1'::regclass
      AND privilege.privilege_type='SELECT'
  LOOP
    EXECUTE format('GRANT EXECUTE ON FUNCTION orgmaster_contract.has_projed_active_employee_mapping_v1(text,text,text,text) TO %I',grantee);
  END LOOP;
END;
$access$;

CREATE OR REPLACE VIEW orgmaster_contract.v_projed_principal_admissions_v1 WITH(security_barrier=true) AS
SELECT 'orgmaster.projed-principal.v1'::text AS contract_version,
  pair.principal_issuer,pair.principal_subject,owner.principal_id,owner.principal_kind,
  owner.employee_id,admission.google_subject,admission.mapping_revision,admission.published_at
FROM orgmaster_core.projed_principal_admissions admission
JOIN orgmaster_core.principal_owners_v2 owner ON owner.principal_id=admission.principal_id
JOIN orgmaster_core.principal_subjects_v2 pair ON pair.principal_id=owner.principal_id
WHERE admission.status='active' AND CASE
  WHEN owner.principal_kind='personal' THEN true
  ELSE orgmaster_contract.has_projed_active_employee_mapping_v1(
    owner.principal_id,owner.employee_id,pair.principal_issuer,pair.principal_subject
  ) OR (
    owner.principal_kind='employee'
    AND pair.principal_issuer<>'https://accounts.google.com'
    AND EXISTS(
      SELECT 1 FROM orgmaster_core.principal_subjects_v2 google_pair
      WHERE google_pair.principal_issuer='https://accounts.google.com'
        AND google_pair.principal_subject=admission.google_subject
        AND google_pair.principal_id=owner.principal_id
        AND google_pair.principal_kind='employee'
        AND google_pair.employee_id=owner.employee_id
    )
    AND EXISTS(
      SELECT 1 FROM orgmaster_core.projed_principal_publication_receipts receipt
      WHERE receipt.principal_id=owner.principal_id
        AND receipt.request_fingerprint->>'issuer'=pair.principal_issuer
        AND receipt.request_fingerprint->>'subject'=pair.principal_subject
        AND receipt.request_fingerprint->>'googleSubject'=admission.google_subject
    )
  )
END;

-- Session creation also reads ProJet application administration. Avoid
-- expanding every historical policy or every typed account for each lookup.
-- Keep the existing administration-policy validation, lifetime, and scope.
DO $administration$
DECLARE
  publication text := pg_get_functiondef('orgmaster_core.read_administration_publication_v1()'::regprocedure);
  accounts text := pg_get_functiondef('orgmaster_core.evaluate_pdm_accounts_v1(text,text,text,boolean,timestamptz,boolean)'::regprocedure);
  grants text := pg_get_viewdef('orgmaster_core.v_effective_administrative_grants_v1'::regclass,true);
  prior text;
  publication_source text := $source$jsonb_array_elements(document->'publishedVersions')$source$;
  account_source text := 'jsonb_array_elements\((\s*CASE\s+WHEN jsonb_typeof\(governance\.published_versions\).*?END)\s*\) version\(value\)';
  scoped_native text := $native$JOIN LATERAL (
      SELECT account.principal_id,min(account.employee_id) AS employee_id
      FROM orgmaster_core.read_ai_pdm_principal_accounts_v1(grants.grant_payload->>'principalId',NULL,NULL,false) account
      WHERE account.employee_status='active' AND account.account_type IN ('human_personal','human_privileged')
      GROUP BY account.principal_id
      HAVING count(DISTINCT account.employee_id)=1 AND count(DISTINCT account.account_type)=1
    ) native ON$native$;
BEGIN
  IF strpos(publication,publication_source)=0 THEN
    RAISE EXCEPTION 'PROJET_ADMIN_PUBLICATION_PREDECESSOR_DRIFT';
  END IF;
  EXECUTE replace(publication,publication_source,
    'orgmaster_core.governance_versions_for_id_v1(document->''publishedVersions'',active_policy_id) version(value)');
  prior := accounts;
  accounts := regexp_replace(accounts,account_source,
    'orgmaster_core.governance_versions_for_id_v1(governance.published_versions,governance.active_policy_id) version(value)', 's');
  IF accounts=prior THEN RAISE EXCEPTION 'PROJET_ADMIN_TYPED_ACCOUNTS_PREDECESSOR_DRIFT'; END IF;
  accounts := replace(accounts,'active_governance AS MATERIALIZED','active_governance AS NOT MATERIALIZED');
  EXECUTE accounts;
  prior := grants;
  grants := regexp_replace(grants,'native AS \(.*?\), grants AS \(','grants AS (','s');
  IF grants=prior OR strpos(grants,'JOIN native ON')=0 THEN
    RAISE EXCEPTION 'PROJET_ADMIN_GRANTS_PREDECESSOR_DRIFT';
  END IF;
  EXECUTE 'CREATE OR REPLACE VIEW orgmaster_core.v_effective_administrative_grants_v1 WITH(security_barrier=true) AS '
    || replace(grants,'JOIN native ON',scoped_native);
END;
$administration$;

COMMIT;
