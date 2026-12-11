-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core, orgmaster_contract
-- contract-impact: scoped administrator directory and batched employee metadata
-- compatibility: backward-compatible
-- Existing directory and scalar relationship readers retained.
-- governance-review: DEV-057
BEGIN;
SET LOCAL ROLE jenfu_orgmaster_migrator;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';

-- Preserve the canonical mapping predicates. Scope the same native and
-- confirmed-link sources to a set before their JSON/employee joins; never run
-- the scalar source once per directory row.
DO $batch$
DECLARE native text:=pg_get_functiondef('orgmaster_core.read_native_employee_mappings_at_v1(timestamptz,boolean,text)'::regprocedure);
  candidates text:=pg_get_functiondef('orgmaster_core.read_employee_mapping_candidates_v1(text,timestamptz,boolean)'::regprocedure);
  profiles text:=pg_get_functiondef('orgmaster_contract.read_principal_display_profiles_administration_v1()'::regprocedure);
  direct_source boolean:=strpos(candidates,'FROM orgmaster_core.projed_employee_links_v1 link')>0
    AND strpos(candidates,'link.principal_id=p_principal')>0;
  selected_source boolean:=strpos(candidates,'WITH selected_links AS MATERIALIZED (')>0
    AND strpos(candidates,'SELECT * FROM orgmaster_core.projed_employee_links_v1 l WHERE l.status=''active''')>0
    AND strpos(candidates,'l.principal_id=p_principal')>0 AND strpos(candidates,'FROM selected_links link')>0;
BEGIN
  IF strpos(native,'p_principal text)')=0
    OR strpos(native,'identity.value ->> ''principalId'' = p_principal')=0
    OR strpos(native,'identity.principal_id = p_principal')=0
    OR strpos(candidates,'p_principal text,')=0
    OR strpos(candidates,'native.principal_id=p_principal')=0
    OR direct_source=selected_source THEN
    RAISE EXCEPTION 'USER_DIRECTORY_BATCH_PREDECESSOR_DRIFT';
  END IF;
  native:=replace(native,'read_native_employee_mappings_at_v1(','read_native_employee_mappings_batch_v1(');
  native:=replace(native,'p_principal text)','p_principals text[])');
  native:=replace(native,'p_principal IS NULL','p_principals IS NULL');
  native:=replace(native,'identity.value ->> ''principalId'' = p_principal','identity.value ->> ''principalId'' = ANY(p_principals)');
  native:=replace(native,'identity.principal_id = p_principal','identity.principal_id = ANY(p_principals)');
  EXECUTE native;
  candidates:=replace(candidates,'read_employee_mapping_candidates_v1(','read_employee_mapping_candidates_batch_v1(');
  candidates:=replace(candidates,'p_principal text,','p_principals text[],');
  candidates:=replace(candidates,'read_native_employee_mappings_at_v1(p_at,p_publication,p_principal)',
    'read_native_employee_mappings_batch_v1(p_at,p_publication,p_principals)');
  candidates:=replace(candidates,'p_principal IS NULL','p_principals IS NULL');
  candidates:=replace(candidates,'native.principal_id=p_principal','native.principal_id=ANY(p_principals)');
  candidates:=replace(candidates,'link.principal_id=p_principal','link.principal_id=ANY(p_principals)');
  candidates:=replace(candidates,'l.principal_id=p_principal','l.principal_id=ANY(p_principals)');
  EXECUTE candidates;
  IF strpos(profiles,'FROM orgmaster_contract.v_active_principal_mappings_v1 mapping')=0 THEN
    RAISE EXCEPTION 'USER_DIRECTORY_PROFILE_PREDECESSOR_DRIFT';
  END IF;
  profiles:=replace(profiles,'orgmaster_contract.read_principal_display_profiles_administration_v1()',
    'orgmaster_core.read_user_directory_profiles_batch_v1(p_principals text[])');
  profiles:=replace(profiles,'FROM orgmaster_contract.v_active_principal_mappings_v1 mapping',
    'FROM orgmaster_core.read_employee_mapping_candidates_batch_v1(p_principals,CURRENT_TIMESTAMP,false) mapping');
  EXECUTE profiles;
END;
$batch$;
REVOKE ALL ON FUNCTION orgmaster_core.read_native_employee_mappings_batch_v1(timestamptz,boolean,text[]),
  orgmaster_core.read_employee_mapping_candidates_batch_v1(text[],timestamptz,boolean),
  orgmaster_core.read_user_directory_profiles_batch_v1(text[]) FROM PUBLIC;

CREATE FUNCTION orgmaster_contract.read_principal_employee_relationships_v1(p_principals text[])
RETURNS TABLE(contract_version text,principal_id text,employee_id text,status text,
  relationship_source text,revision bigint,valid_until timestamptz,observed_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $relationships$
  WITH targets AS MATERIALIZED (
    SELECT DISTINCT target FROM unnest(p_principals) target WHERE target IS NOT NULL AND target<>''
  ), candidates AS MATERIALIZED (
    SELECT * FROM orgmaster_core.read_employee_mapping_candidates_batch_v1(
      ARRAY(SELECT target FROM targets),CURRENT_TIMESTAMP,false)
  ), summary AS (
    SELECT target AS principal_id,count(DISTINCT candidate.employee_id) AS count,
      min(candidate.employee_id) AS employee_id,max(candidate.mapping_version) AS revision,
      CASE WHEN bool_or(candidate.relationship_source='CENTRAL') THEN 'CENTRAL' ELSE 'CONFIRMED_LINK' END AS source
    FROM targets LEFT JOIN candidates candidate ON candidate.principal_id=target GROUP BY target
  ), deadlines AS (
    SELECT link.value->>'principalId' AS principal_id,min(boundary.at) AS valid_until
    FROM orgmaster_core.persistence_authority authority
    JOIN orgmaster_core.persistence_artifacts artifact ON artifact.batch_id=authority.active_batch_id
      AND artifact.artifact_key='orgmaster-governance.v3.json'
    CROSS JOIN LATERAL orgmaster_core.governance_versions_for_id_v1(
      artifact.payload->'publishedVersions',artifact.payload->>'activePolicyVersionId') version(value)
    CROSS JOIN LATERAL jsonb_array_elements(version.value#>'{policy,identityLinks}') link(value)
    JOIN targets ON target=link.value->>'principalId'
    CROSS JOIN LATERAL (VALUES ((link.value->>'validFrom')::timestamptz),((link.value->>'validTo')::timestamptz)) boundary(at)
    WHERE authority.singleton AND link.value->>'status'='active' AND boundary.at>CURRENT_TIMESTAMP
    GROUP BY link.value->>'principalId'
  )
  SELECT 'orgmaster.principal-employee-relationship.v1',summary.principal_id,
    CASE WHEN summary.count=1 THEN summary.employee_id END,
    CASE WHEN summary.count=1 THEN 'ACTIVE' WHEN summary.count=0 THEN 'NONE' ELSE 'CONFLICT' END,
    CASE WHEN summary.count=1 THEN summary.source END,summary.revision,
    CASE WHEN summary.count=1 THEN deadlines.valid_until END,transaction_timestamp()
  FROM summary LEFT JOIN deadlines USING(principal_id);
$relationships$;
REVOKE ALL ON FUNCTION orgmaster_contract.read_principal_employee_relationships_v1(text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION orgmaster_contract.read_principal_employee_relationships_v1(text[]) TO jenfu_orgmaster_runtime;

CREATE FUNCTION orgmaster_core.read_user_directory_v2(p_actor jsonb,p_application text DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $directory$
DECLARE actor_id text:=p_actor->>'principalId'; projed jsonb:='[]';
  systems jsonb:='[]'; entries jsonb:='[]'; app text; qualified text[];
BEGIN
  PERFORM 1 FROM orgmaster_core.persistence_authority WHERE singleton FOR SHARE;
  IF actor_id IS NULL OR actor_id='' THEN RAISE EXCEPTION 'IDENTITY_CONTEXT_REQUIRED'; END IF;
  BEGIN
    PERFORM orgmaster_core.assert_administration_session_v1(p_actor,actor_id,false);
  EXCEPTION WHEN NO_DATA_FOUND THEN RAISE EXCEPTION 'IDENTITY_CONTEXT_REQUIRED'; END;
  IF NOT EXISTS(SELECT FROM orgmaster_contract.v_application_administrator_grants_v1 grant_row
    WHERE grant_row.principal_id=actor_id AND grant_row.application_id='orgmaster') THEN
    RAISE EXCEPTION 'USER_DIRECTORY_ADMIN_REQUIRED';
  END IF;
  IF p_application IS NOT NULL AND p_application NOT IN('orgmaster','ai-pdm','financial-management-system','projed') THEN
    RAISE EXCEPTION 'USER_DIRECTORY_REQUEST_INVALID';
  END IF;

  IF p_application IS DISTINCT FROM 'projed' THEN
    -- One mapping read for the unique directory targets, with the same display
    -- semantics as v_principal_display_profiles_v1 (unambiguous active employee).
    WITH owners AS MATERIALIZED (
      SELECT * FROM orgmaster_core.principal_owners_v2 WHERE account_type<>'service'
    ), profiles AS MATERIALIZED (
      SELECT * FROM orgmaster_core.read_user_directory_profiles_batch_v1(ARRAY(SELECT principal_id FROM owners))
    ), employees AS MATERIALIZED (
      SELECT * FROM orgmaster_core.v_current_workspace_employees_v1
    )
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'id','principal:'||owner.principal_id,'principalId',owner.principal_id,
      'displayName',display.employee_name,'email',NULL,
      'kind',CASE WHEN owner.principal_kind='employee' AND EXISTS(
        SELECT FROM employees employee WHERE employee.employee_id=owner.employee_id AND employee.employee_status='active'
      ) THEN 'employee' ELSE 'nonemployee' END,'systems','[]'::jsonb
    ) ORDER BY owner.principal_id),'[]'::jsonb) INTO entries
    FROM owners owner LEFT JOIN profiles display USING(principal_id);

    FOREACH app IN ARRAY CASE WHEN p_application IS NULL THEN ARRAY['orgmaster','ai-pdm','financial-management-system']
      ELSE ARRAY[p_application] END LOOP
      BEGIN
        IF app='orgmaster' THEN
          SELECT array_agg(DISTINCT principal_id) INTO qualified FROM orgmaster_contract.v_orgmaster_session_principals_v2;
        ELSIF app='ai-pdm' THEN
          SELECT array_agg(DISTINCT principal_id) INTO qualified FROM orgmaster_contract.read_ai_pdm_principal_effective_grants_v6();
        ELSE
          SELECT array_agg(DISTINCT admission.principal_id) INTO qualified
          FROM orgmaster_contract.v_fms_principal_admissions_v2 admission
          JOIN orgmaster_contract.v_fms_authority_v4 authority USING(principal_id,employee_id);
        END IF;
        SELECT COALESCE(jsonb_agg(value||jsonb_build_object('systems',value->'systems'||jsonb_build_array(jsonb_build_object(
          'applicationId',app,'status',CASE WHEN value->>'principalId'=ANY(COALESCE(qualified,ARRAY[]::text[]))
            THEN 'ELIGIBLE' ELSE 'INELIGIBLE' END)))),'[]'::jsonb) INTO entries FROM jsonb_array_elements(entries);
        systems:=systems||jsonb_build_array(jsonb_build_object('applicationId',app,'state','READY'));
      EXCEPTION WHEN undefined_table OR undefined_function OR insufficient_privilege THEN
        systems:=systems||jsonb_build_array(jsonb_build_object('applicationId',app,'state','UNAVAILABLE'));
      END;
    END LOOP;
  END IF;
  IF p_application IS NULL OR p_application='projed' THEN
    BEGIN
      projed:=orgmaster_core.projed_user_directory_v1()->'users';
      WITH accounts AS (
        SELECT value,ordinality FROM jsonb_array_elements(projed) WITH ORDINALITY
      ), grouped AS (
        SELECT COALESCE('principal:'||(value->>'principalId'),'projed:'||(value->>'googleSubject')) AS id,
          (array_agg(value ORDER BY ordinality))[1] AS first_account,
          jsonb_agg(jsonb_build_object('applicationId','projed','status',CASE WHEN NOT (value->>'enabled')::boolean
            THEN 'DISABLED' WHEN (value->>'loginEligible')::boolean THEN 'ELIGIBLE' ELSE 'INELIGIBLE' END,'projed',value)
            ORDER BY ordinality) AS systems
        FROM accounts GROUP BY 1
      ), central AS (SELECT value FROM jsonb_array_elements(entries))
      SELECT COALESCE(jsonb_agg(COALESCE(central.value,jsonb_build_object('id',grouped.id,
        'principalId',grouped.first_account->>'principalId','kind','nonemployee','systems','[]'::jsonb))
        ||jsonb_build_object('displayName',COALESCE(central.value->>'displayName',grouped.first_account->>'displayName'),
          'email',COALESCE(central.value->>'email',grouped.first_account->>'email'),
          'systems',COALESCE(central.value->'systems','[]'::jsonb)||COALESCE(grouped.systems,'[]'::jsonb))
        ORDER BY COALESCE(central.value->>'id',grouped.id)),'[]'::jsonb) INTO entries
      FROM central FULL JOIN grouped ON grouped.id=central.value->>'id';
      systems:=systems||jsonb_build_array(jsonb_build_object('applicationId','projed','state','READY'));
    EXCEPTION WHEN undefined_table OR undefined_function OR insufficient_privilege THEN
      systems:=systems||jsonb_build_array(jsonb_build_object('applicationId','projed','state','UNAVAILABLE'));
    END;
  END IF;
  RETURN jsonb_build_object('contractVersion','orgmaster.users.v1','systems',systems,'users',entries);
END;
$directory$;
REVOKE ALL ON FUNCTION orgmaster_core.read_user_directory_v2(jsonb,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION orgmaster_core.read_user_directory_v2(jsonb,text) TO jenfu_orgmaster_runtime;

-- Existing clients without a selected App retain the complete directory.
CREATE OR REPLACE FUNCTION orgmaster_core.read_user_directory_v1(p_actor jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $legacy$
  SELECT orgmaster_core.read_user_directory_v2(p_actor,NULL);
$legacy$;
COMMIT;
