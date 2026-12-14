-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core, orgmaster_contract
-- contract-impact: same private directory rows and batch mapping contract, single assembly
-- compatibility: backward-compatible
-- governance-review: DEV-057
BEGIN;
SET LOCAL ROLE jenfu_orgmaster_migrator;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';

-- Retain both the native scope and the outer scope check. The outer SQL
-- function uses a generic plan. A subquery permits one hashed set of targets
-- instead of a linear array search for each native provider pair. NULL means
-- all as before, while empty or null-only arrays match no Principal.
CREATE OR REPLACE FUNCTION orgmaster_core.read_employee_mapping_candidates_batch_v1(p_principals text[], p_at timestamp with time zone, p_publication boolean DEFAULT false)
 RETURNS TABLE(contract_version text, principal_issuer text, principal_subject text, principal_id text, employee_id text, employee_status text, mapping_version bigint, published_at timestamp with time zone, relationship_source text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
  WITH selected_links AS MATERIALIZED (
    SELECT * FROM orgmaster_core.projed_employee_links_v1 l WHERE l.status='active'
      AND (p_principals IS NULL OR l.principal_id IN (SELECT unnest(p_principals)))
  )
  SELECT native.*, 'CENTRAL'::text
  FROM orgmaster_core.read_native_employee_mappings_batch_v1(p_at,p_publication,p_principals) native
  WHERE p_principals IS NULL OR native.principal_id IN (SELECT unnest(p_principals))
  UNION ALL
  SELECT 'organization.active-principal.v1'::text,pair.principal_issuer,pair.principal_subject,
    link.principal_id,link.employee_id,employee.employee_status,link.revision,
    link.updated_at,'CONFIRMED_LINK'::text
  FROM selected_links link
  JOIN orgmaster_core.principal_owners_v2 owner ON owner.principal_id=link.principal_id
    AND owner.principal_kind='personal' AND owner.account_type='human_personal'
  JOIN orgmaster_core.principal_subjects_v2 pair ON pair.principal_id=owner.principal_id
    AND pair.principal_kind='personal'
  JOIN orgmaster_core.v_current_workspace_employees_v1 employee
    ON employee.employee_id=link.employee_id AND employee.employee_status='active'
  JOIN orgmaster_core.managed_daily_identities identity
    ON identity.identity_record_id=link.identity_record_id AND identity.employee_id=link.employee_id
    AND identity.directory_user_id=link.google_subject
    AND identity.link_state IN ('directory_linked_pending_auth','active')
  JOIN orgmaster_core.managed_identity_observations observation
    ON observation.identity_record_id=identity.identity_record_id AND observation.directory_state='present'
  -- The one-time guard makes the joins below unnecessary for an unlinked Principal.
  WHERE EXISTS (SELECT FROM selected_links)
    AND EXISTS(SELECT FROM orgmaster_core.principal_subjects_v2 google
      WHERE google.principal_id=link.principal_id AND google.principal_issuer='https://accounts.google.com'
        AND google.principal_subject=link.google_subject)
    AND NOT EXISTS(SELECT FROM orgmaster_core.managed_identity_lifecycle_outbox pending
      WHERE pending.employee_id=link.employee_id AND pending.status<>'completed')
    AND (p_publication OR NOT EXISTS(
      SELECT FROM orgmaster_contract.v_principal_lifecycle_targets_v2 target
      JOIN orgmaster_core.principal_lifecycle_delivery_v2 delivery ON delivery.event_id=target.event_id::uuid
      WHERE target.principal_id=link.principal_id AND delivery.status<>'completed'
        AND orgmaster_core.lifecycle_blocks_application_v1(delivery.event_id,target.principal_id,NULL)));
$function$;

CREATE OR REPLACE FUNCTION orgmaster_core.read_user_directory_v2(p_actor jsonb, p_application text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE actor_id text:=p_actor->>'principalId'; projed jsonb:='[]';
  systems jsonb:='[]'; entries jsonb:='[]'; app text; qualified text[];
  org_people text[]; pdm_people text[]; fms_people text[];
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
    -- Evaluate exactly the requested applications. A NULL array is an
    -- unavailable/unrequested application, not a successful empty grant set.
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
        CASE app
          WHEN 'orgmaster' THEN org_people:=COALESCE(qualified,'{}'::text[]);
          WHEN 'ai-pdm' THEN pdm_people:=COALESCE(qualified,'{}'::text[]);
          WHEN 'financial-management-system' THEN fms_people:=COALESCE(qualified,'{}'::text[]);
        END CASE;
        systems:=systems||jsonb_build_array(jsonb_build_object('applicationId',app,'state','READY'));
      EXCEPTION WHEN undefined_table OR undefined_function OR insufficient_privilege THEN
        systems:=systems||jsonb_build_array(jsonb_build_object('applicationId',app,'state','UNAVAILABLE'));
      END;
    END LOOP;

    -- Assemble every row once in its original system order. Do not expand
    -- the complete JSON array once for each application.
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
      'kind',CASE WHEN owner.principal_kind='employee' AND owner.employee_id IN (SELECT employee_id FROM employees) THEN 'employee' ELSE 'nonemployee' END,
      'systems',
      CASE WHEN org_people IS NULL THEN '[]'::jsonb
        WHEN owner.principal_id IN (SELECT unnest(org_people)) THEN '[{"applicationId":"orgmaster","status":"ELIGIBLE"}]'::jsonb
        ELSE '[{"applicationId":"orgmaster","status":"INELIGIBLE"}]'::jsonb END
      || CASE WHEN pdm_people IS NULL THEN '[]'::jsonb
        WHEN owner.principal_id IN (SELECT unnest(pdm_people)) THEN '[{"applicationId":"ai-pdm","status":"ELIGIBLE"}]'::jsonb
        ELSE '[{"applicationId":"ai-pdm","status":"INELIGIBLE"}]'::jsonb END
      || CASE WHEN fms_people IS NULL THEN '[]'::jsonb
        WHEN owner.principal_id IN (SELECT unnest(fms_people)) THEN '[{"applicationId":"financial-management-system","status":"ELIGIBLE"}]'::jsonb
        ELSE '[{"applicationId":"financial-management-system","status":"INELIGIBLE"}]'::jsonb END
    ) ORDER BY owner.principal_id),'[]'::jsonb) INTO entries
    FROM owners owner
      LEFT JOIN metadata USING(principal_id);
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
      SELECT COALESCE(jsonb_agg(CASE WHEN grouped.id IS NULL THEN central.value
        ELSE COALESCE(central.value,jsonb_build_object('id',grouped.id,
        'principalId',grouped.first_account->>'principalId','kind','nonemployee','systems','[]'::jsonb))
        ||jsonb_build_object('displayName',COALESCE(central.value->>'displayName',grouped.first_account->>'displayName'),
          'email',COALESCE(central.value->>'email',grouped.first_account->>'email'),
          'systems',COALESCE(central.value->'systems','[]'::jsonb)||COALESCE(grouped.systems,'[]'::jsonb)) END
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
