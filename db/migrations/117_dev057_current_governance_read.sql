-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core, orgmaster_contract
-- contract-impact: private current governance read and full user directory access path
-- compatibility: backward-compatible
-- governance-review: DEV-057
BEGIN;
SET LOCAL ROLE jenfu_orgmaster_migrator;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';
LOCK TABLE orgmaster_core.persistence_authority IN SHARE ROW EXCLUSIVE MODE;
LOCK TABLE orgmaster_core.persistence_artifacts IN SHARE ROW EXCLUSIVE MODE;

-- 115 replaces this row in the same transaction as the artifact and batch
-- pointer. Derive the read document on insert, never cache an authorization
-- decision or write the derived document back to the authoritative store.
ALTER TABLE orgmaster_core.current_governance_input_v1 ADD COLUMN read_document jsonb;
CREATE FUNCTION orgmaster_core.project_current_governance_read_v1() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $project$
DECLARE source jsonb; selected jsonb; prior jsonb; active_row bigint;
BEGIN
  SELECT a.payload INTO STRICT source FROM orgmaster_core.persistence_artifacts a
    WHERE a.batch_id=NEW.batch_id AND a.artifact_key=NEW.artifact_key;
  IF jsonb_typeof(source->'publishedVersions') IS DISTINCT FROM 'array' THEN RETURN NEW; END IF;
  selected:=NEW.payload->'publishedVersions';
  -- An ambiguous publication must be handled by the complete original reader.
  IF jsonb_array_length(selected)<>1 THEN RETURN NEW; END IF;
  -- A grant-only administration publication can inherit a catalog from an
  -- earlier audited publication. Keep one potential witness in original
  -- order. The application still recomputes the snapshot and audit hashes.
  -- If proof fails it re-reads the full history before any decision.
  IF selected#>'{0,policy,administration}' IS NOT NULL
     AND jsonb_typeof(source->'auditEvents')='array' THEN
    SELECT ordinality INTO active_row FROM jsonb_array_elements(source->'publishedVersions') WITH ORDINALITY
      WHERE value->>'id'=source->>'activePolicyVersionId';
    SELECT v.value INTO prior
    FROM jsonb_array_elements(source->'publishedVersions') WITH ORDINALITY v(value,n)
    WHERE v.n<active_row AND v.value->>'kind'='assignment-governance-v3'
      AND v.value->'externalRoleCatalogs'=selected#>'{0,externalRoleCatalogs}'
      AND EXISTS (SELECT FROM jsonb_array_elements(source->'auditEvents') audit
        WHERE audit->>'entityId'=v.value->>'id' AND audit->>'afterHash'=v.value->>'snapshotHash')
      AND NOT EXISTS (SELECT FROM jsonb_array_elements(source->'publishedVersions') WITH ORDINALITY earlier(value,n)
        WHERE earlier.n<v.n AND earlier.value->>'id'=v.value->>'id')
    ORDER BY v.n LIMIT 1;
    IF prior IS NOT NULL THEN selected:=jsonb_build_array(prior)||selected; END IF;
  END IF;
  NEW.read_document:=jsonb_set(source,'{publishedVersions}',selected);
  RETURN NEW;
END;
$project$;
REVOKE ALL ON FUNCTION orgmaster_core.project_current_governance_read_v1() FROM PUBLIC;
CREATE TRIGGER project_current_governance_read_v1 BEFORE INSERT ON orgmaster_core.current_governance_input_v1
  FOR EACH ROW EXECUTE FUNCTION orgmaster_core.project_current_governance_read_v1();
SELECT orgmaster_core.rebuild_current_governance_v1();

-- Match read_active_persistence_artifact_v1's active authority. Reject a
-- detached projection. NULL read_document signals an original full read.
CREATE FUNCTION orgmaster_core.read_current_governance_document_v1()
RETURNS TABLE(document jsonb,revision text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $current$
  SELECT i.read_document,i.canonical_sha256::text
  FROM orgmaster_core.persistence_authority p
  JOIN orgmaster_core.persistence_batches b ON b.id=p.active_batch_id AND b.status='active'
  JOIN orgmaster_core.current_governance_input_v1 i ON i.batch_id=b.id
    AND i.artifact_key='orgmaster-governance.v3.json' AND i.artifact_kind='governance'
  JOIN orgmaster_core.persistence_artifacts a ON a.batch_id=i.batch_id AND a.artifact_key=i.artifact_key
    AND a.artifact_kind=i.artifact_kind AND a.canonical_sha256=i.canonical_sha256
  WHERE p.singleton;
$current$;
REVOKE ALL ON FUNCTION orgmaster_core.read_current_governance_document_v1() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION orgmaster_core.read_current_governance_document_v1() TO jenfu_orgmaster_runtime;

-- Sparse PDM appointments: restrict only the input to the existing V6
-- evaluator. It remains authoritative for status, dates, delegation, local
-- login state, mapping ambiguity, scope, catalog and lifecycle checks.
-- Include every possible recipient, even expired or malformed appointments.
-- A Principal cannot contribute a grant without an unambiguous active map
-- (evaluate_pdm_accounts_v1 uses this same mapping function).
CREATE FUNCTION orgmaster_core.read_directory_pdm_principals_v1() RETURNS text[]
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $pdm$
DECLARE publication jsonb; people text[]; employees text[]; result text[];
BEGIN
  PERFORM 1 FROM orgmaster_contract.read_ai_pdm_principal_effective_grants_v6() LIMIT 0;
  publication:=orgmaster_core.read_administration_publication_v1();
  WITH recipients AS (
    SELECT value->>'employeeId' AS employee_id FROM jsonb_array_elements(
      CASE WHEN jsonb_typeof(publication#>'{policy,roleAssignments}')='array'
        THEN publication#>'{policy,roleAssignments}' ELSE '[]'::jsonb END)
      WHERE value->>'applicationId'='ai-pdm'
    UNION
    SELECT value->>'toEmployeeId' FROM jsonb_array_elements(
      CASE WHEN jsonb_typeof(publication#>'{policy,roleDelegations}')='array'
        THEN publication#>'{policy,roleDelegations}' ELSE '[]'::jsonb END)
    UNION
    SELECT value->>'employeeId' FROM jsonb_array_elements(COALESCE(publication#>'{policy,administration,grants}','[]'::jsonb))
      WHERE value->>'applicationId'='ai-pdm'
  ), candidates AS MATERIALIZED (
    SELECT DISTINCT m.principal_id,m.employee_id
    FROM orgmaster_core.read_employee_mappings_at_v1(NULL,CURRENT_TIMESTAMP,false) m
    JOIN recipients r ON r.employee_id=m.employee_id
  )
  SELECT array_agg(principal_id ORDER BY principal_id),array_agg(employee_id ORDER BY principal_id)
    INTO people,employees FROM candidates;
  -- This is an execution-plan choice, never a row cap. For larger sets the
  -- unrestricted reader shares its global validation and mapping work. Also
  -- use it for empty input to retain the canonical dependency errors.
  IF cardinality(people) BETWEEN 1 AND 4 THEN
    SELECT array_agg(DISTINCT grant_row.principal_id) INTO result
    FROM unnest(people,employees) person(principal_id,employee_id)
    CROSS JOIN LATERAL orgmaster_contract.read_ai_pdm_principal_effective_grants_v6(
      person.principal_id,person.employee_id) grant_row;
  ELSE
    SELECT array_agg(DISTINCT principal_id) INTO result FROM orgmaster_contract.read_ai_pdm_principal_effective_grants_v6();
  END IF;
  RETURN result;
END;
$pdm$;
REVOKE ALL ON FUNCTION orgmaster_core.read_directory_pdm_principals_v1() FROM PUBLIC;

CREATE OR REPLACE FUNCTION orgmaster_core.read_user_directory_v2(p_actor jsonb, p_application text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE actor_id text:=p_actor->>'principalId'; projed jsonb:='[]';
  systems jsonb:='[]'; entries jsonb:='[]'; app text; qualified text[];
BEGIN
  PERFORM 1 FROM orgmaster_core.persistence_authority WHERE singleton FOR SHARE;
  IF actor_id IS NULL OR actor_id='' THEN RAISE EXCEPTION 'IDENTITY_CONTEXT_REQUIRED'; END IF;
  BEGIN
    PERFORM orgmaster_core.assert_administration_session_v1(p_actor,actor_id,false);
  EXCEPTION WHEN NO_DATA_FOUND THEN RAISE EXCEPTION 'IDENTITY_CONTEXT_REQUIRED'; END;
  PERFORM 1 FROM orgmaster_contract.v_application_administrator_grants_v1 LIMIT 0;
  IF NOT EXISTS(SELECT FROM orgmaster_core.read_portal_application_admin_for_principal_v1(actor_id) grant_row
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
    ), names AS MATERIALIZED (
      -- Group the current workspace once. A duplicate ID or inactive employee
      -- cannot supply a display name. Match the original profile definition.
      SELECT employee->>'id' AS employee_id,min(NULLIF(btrim(employee->>'name'),'')) AS employee_name
      FROM orgmaster_core.persistence_authority authority
      JOIN orgmaster_core.persistence_batches batch ON batch.id=authority.active_batch_id AND batch.status='active'
      JOIN orgmaster_core.persistence_artifacts manifest ON manifest.batch_id=batch.id
        AND manifest.artifact_key='orgmaster-workspace.v1.json' AND manifest.artifact_kind='workspace-manifest'
      JOIN orgmaster_core.persistence_artifacts document ON document.batch_id=batch.id
        AND document.artifact_key='orgmaster-versions/'||(manifest.payload->>'currentVersionId')||'.json'
        AND document.artifact_kind='workspace-version' AND document.payload->>'kind'='document'
      CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(document.payload#>'{state,employees}')='array'
        THEN document.payload#>'{state,employees}' ELSE '[]'::jsonb END) employee
      WHERE authority.singleton
      GROUP BY employee->>'id'
      HAVING count(*)=1 AND bool_and(employee->>'status'='active')
    ), profiles AS MATERIALIZED (
      -- This request is always the full non-service directory. Avoid a
      -- Principal-array membership test for every mapping and a repeated
      -- scan of the employee aggregate. Ambiguity is still evaluated on
      -- all candidate mappings, including confirmed personal links.
      SELECT mapping.principal_id,min(mapping.employee_id) AS employee_id
      FROM orgmaster_core.read_employee_mapping_candidates_batch_v1(NULL,CURRENT_TIMESTAMP,false) mapping
      WHERE mapping.employee_status='active'
      GROUP BY mapping.principal_id HAVING count(DISTINCT mapping.employee_id)=1
    ), lookup AS MATERIALIZED (
      -- PostgreSQL estimates one row for the grouped JSON source and chose
      -- a nested loop with millions of rejected pairs. Construct each
      -- unique keyed lookup once. Missing names still fall back to metadata.
      SELECT (SELECT jsonb_object_agg(employee_id,employee_name) FROM names WHERE employee_id IS NOT NULL) AS names,
             (SELECT jsonb_object_agg(principal_id,employee_id) FROM profiles WHERE principal_id IS NOT NULL) AS profiles
    ), metadata AS MATERIALIZED (
      SELECT * FROM orgmaster_core.read_user_directory_metadata_batch_v1(
        ARRAY(SELECT principal_id FROM owners WHERE p_application IS NOT NULL))
    ), employees AS MATERIALIZED (
      SELECT DISTINCT employee_id FROM orgmaster_core.current_employee_status_v1 WHERE employee_status='active'
    )
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'id','principal:'||owner.principal_id,'principalId',owner.principal_id,
      'displayName',COALESCE((SELECT names FROM lookup)->>((SELECT profiles FROM lookup)->>owner.principal_id),metadata.display_name),'email',metadata.email,
      'kind',CASE WHEN owner.principal_kind='employee' AND owner.employee_id IN (SELECT employee_id FROM employees) THEN 'employee' ELSE 'nonemployee' END,'systems','[]'::jsonb
    ) ORDER BY owner.principal_id),'[]'::jsonb) INTO entries
    FROM owners owner
      LEFT JOIN metadata USING(principal_id);

    FOREACH app IN ARRAY CASE WHEN p_application IS NULL THEN ARRAY['orgmaster','ai-pdm','financial-management-system']
      ELSE ARRAY[p_application] END LOOP
      BEGIN
        IF app='orgmaster' THEN
          SELECT array_agg(DISTINCT principal_id) INTO qualified FROM orgmaster_core.read_user_directory_orgmaster_principals_v1();
        ELSIF app='ai-pdm' THEN
          SELECT orgmaster_core.read_directory_pdm_principals_v1() INTO qualified;
        ELSE
          PERFORM 1 FROM orgmaster_contract.v_fms_authority_v4 LIMIT 0;
          PERFORM 1 FROM orgmaster_contract.v_fms_principal_admissions_v2 LIMIT 0;
          -- Project the v2 admission predicate only for an authority holder.
          -- The original plan re-expanded workspace JSON per provider pair.
          SELECT array_agg(DISTINCT authority.principal_id) INTO qualified
          FROM orgmaster_core.current_directory_fms_v4() authority
          WHERE EXISTS (
            SELECT FROM orgmaster_core.read_ai_pdm_principal_accounts_v1(authority.principal_id,NULL,NULL,false) account
            JOIN orgmaster_core.current_employee_status_v1 employee
              ON employee.employee_id=account.employee_id AND employee.employee_status='active'
            WHERE account.principal_id=authority.principal_id AND account.employee_id=authority.employee_id
              AND account.employee_status='active' AND account.account_type IN ('human_personal','human_privileged')
              AND NULLIF(account.principal_issuer,'') IS NOT NULL AND NULLIF(account.principal_subject,'') IS NOT NULL
              AND NULLIF(account.principal_id,'') IS NOT NULL AND NULLIF(account.employee_id,'') IS NOT NULL
              AND account.mapping_version IS NOT NULL);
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
$function$;
COMMIT;
