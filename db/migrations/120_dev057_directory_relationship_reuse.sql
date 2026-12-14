-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core, orgmaster_contract
-- contract-impact: current employee lookups and statement-local reuse in the private user directory
-- compatibility: backward-compatible
-- governance-review: DEV-057
BEGIN;
SET LOCAL ROLE jenfu_orgmaster_migrator;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';

-- Exact anti-join on unresolved reservations in the existing account reader.
CREATE INDEX principal_identity_unresolved_employee_v1
  ON orgmaster_core.principal_identity_reservations(employee_id) WHERE principal_id IS NULL;

-- The 115 table has precisely these two columns from the live view, including
-- duplicates, and is rebuilt in the writer transaction. Preserve all original
-- grant, account, scope, catalog, time and lifecycle predicates. Do not apply
-- this substitution to readers using workspace revision, names or other fields.
DO $employee$
DECLARE
  reader regprocedure;
  body text;
  needle constant text:='orgmaster_core.v_current_workspace_employees_v1 employee';
BEGIN
  FOREACH reader IN ARRAY ARRAY[
    'orgmaster_core.current_session_admin_v1(text)'::regprocedure,
    'orgmaster_core.read_employee_mapping_candidates_v1(text,timestamptz,boolean)'::regprocedure,
    'orgmaster_core.read_employee_mapping_candidates_batch_v1(text[],timestamptz,boolean)'::regprocedure
  ] LOOP
    body:=pg_get_functiondef(reader);
    IF cardinality(string_to_array(body,needle))<>2 OR strpos(body,'employee.employee_status')=0 THEN
      RAISE EXCEPTION 'DIRECTORY_EMPLOYEE_SOURCE_DRIFT';
    END IF;
    body:=replace(body,needle,'orgmaster_core.current_employee_status_v1 employee');
    EXECUTE body;
  END LOOP;
END;
$employee$;

-- The batch plan joined the same authority, batch and publication to each
-- link. Compute the single active batch once using the predicate from 115's
-- v_current_identity_links_v1. Retain the indexed Principal filter and every
-- time/observation/lifecycle predicate in the native reader.
DO $batch$
DECLARE
  reader regprocedure:='orgmaster_core.read_native_employee_mappings_batch_v1(timestamptz,boolean,text[])'::regprocedure;
  body text:=pg_get_functiondef(reader);
  links constant text:='FROM orgmaster_core.v_current_identity_links_v1 l';
  scope constant text:='WHERE (p_principals IS NULL OR l.principal_id=ANY(p_principals))';
BEGIN
  IF cardinality(string_to_array(body,links))<>2 OR cardinality(string_to_array(body,scope))<>2 THEN
    RAISE EXCEPTION 'DIRECTORY_LINK_SOURCE_DRIFT';
  END IF;
  body:=replace(body,links,'FROM orgmaster_core.current_identity_links_v1 l');
  EXECUTE replace(body,scope,scope||$active$
    AND l.batch_id=(
      SELECT a.active_batch_id FROM orgmaster_core.persistence_authority a
      JOIN orgmaster_core.persistence_batches b ON b.id=a.active_batch_id AND b.status='active'
      JOIN orgmaster_core.current_governance_input_v1 g ON g.batch_id=b.id AND g.artifact_kind='governance'
      WHERE a.singleton)$active$);
END;
$batch$;

CREATE OR REPLACE VIEW orgmaster_core.v_effective_administrative_grants_v1 WITH (security_barrier=true) AS
WITH publication AS MATERIALIZED (
         SELECT orgmaster_core.read_administration_publication_v1() AS payload
        ), grants AS (
         SELECT grant_row.value AS grant_payload
           FROM publication
             CROSS JOIN LATERAL jsonb_array_elements(COALESCE(publication.payload #> '{policy,administration,grants}'::text[], '[]'::jsonb)) grant_row(value)
        ), login_keys AS MATERIALIZED (
         SELECT DISTINCT grants_1.grant_payload ->> 'principalId'::text AS principal_id
           FROM grants grants_1
        ), login_native AS MATERIALIZED (
         SELECT verified.principal_id,
            verified.employee_id
           FROM login_keys k
             CROSS JOIN LATERAL ( SELECT account.principal_id,
                    min(account.employee_id) AS employee_id
                   FROM orgmaster_core.read_ai_pdm_principal_accounts_v1(k.principal_id, NULL::text, NULL::text, false) account
                  WHERE account.employee_status = 'active'::text AND (account.account_type = ANY (ARRAY['human_personal'::text, 'human_privileged'::text]))
                  GROUP BY account.principal_id
                 HAVING count(DISTINCT account.employee_id) = 1 AND count(DISTINCT account.account_type) = 1) verified
          WHERE verified.principal_id = k.principal_id
        )
 SELECT (SELECT payload FROM publication) AS publication,
    grants.grant_payload
   FROM grants
     JOIN login_native native ON native.principal_id = (grants.grant_payload ->> 'principalId'::text) AND native.employee_id = (grants.grant_payload ->> 'employeeId'::text)
     JOIN orgmaster_core.current_employee_status_v1 employee ON employee.employee_id = native.employee_id AND employee.employee_status = 'active'::text
  WHERE (grants.grant_payload ->> 'status'::text) = 'active'::text AND (grants.grant_payload ->> 'subjectKind'::text) = 'principal'::text AND (grants.grant_payload ->> 'basis'::text) = 'manual'::text AND ((grants.grant_payload ->> 'validFrom'::text)::timestamp with time zone) <= CURRENT_TIMESTAMP AND ((grants.grant_payload ->> 'validTo'::text) IS NULL OR ((grants.grant_payload ->> 'validTo'::text)::timestamp with time zone) > CURRENT_TIMESTAMP) AND ((grants.grant_payload ->> 'roleCode'::text) = 'platform_super_admin'::text AND (grants.grant_payload ->> 'applicationId'::text) IS NULL AND (grants.grant_payload #>> '{scope,kind}'::text[]) = 'platform'::text AND (grants.grant_payload ->> 'validTo'::text) IS NULL AND (grants.grant_payload ->> 'catalogBinding'::text) IS NULL OR (grants.grant_payload ->> 'roleCode'::text) = 'application_system_admin'::text AND (grants.grant_payload #>> '{scope,kind}'::text[]) = 'global'::text AND ((grants.grant_payload ->> 'applicationId'::text) = ANY (ARRAY['orgmaster'::text, 'ai-pdm'::text, 'financial-management-system'::text, 'projed'::text, 'grease-trap'::text])) AND
        CASE
            WHEN (grants.grant_payload ->> 'applicationId'::text) = ANY (ARRAY['orgmaster'::text, 'financial-management-system'::text, 'projed'::text, 'grease-trap'::text]) THEN orgmaster_core.administrative_catalog_current_v1(grants.grant_payload ->> 'applicationId'::text, grants.grant_payload -> 'catalogBinding'::text)
            ELSE orgmaster_core.full_access_definition_v1('ai-pdm'::text, grants.grant_payload -> 'catalogBinding'::text) OR orgmaster_core.administrative_catalog_current_legacy_v1(grants.grant_payload ->> 'applicationId'::text, grants.grant_payload -> 'catalogBinding'::text)
        END) AND NOT (EXISTS ( SELECT
           FROM orgmaster_contract.v_principal_lifecycle_targets_v2 target
             JOIN orgmaster_core.principal_lifecycle_delivery_v2 delivery ON delivery.event_id = target.event_id::uuid
          WHERE target.principal_id = (grants.grant_payload ->> 'principalId'::text) AND delivery.status <> 'completed'::text AND orgmaster_core.lifecycle_blocks_application_v1(delivery.event_id, target.principal_id, grants.grant_payload ->> 'applicationId'::text)));


-- Original 118 name lookup and canonical mapping conflict rule. Both native
-- and confirmed sources require an active employee before yielding a row.
CREATE FUNCTION orgmaster_core.directory_active_profiles_v1() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $profiles$
  SELECT COALESCE(jsonb_object_agg(principal_id,employee_id),'{}'::jsonb)
  FROM (
    SELECT principal_id,min(employee_id) AS employee_id
      FROM orgmaster_core.read_employee_mapping_candidates_batch_v1(NULL,CURRENT_TIMESTAMP,false)
     WHERE employee_status='active' AND principal_id IS NOT NULL
     GROUP BY principal_id HAVING count(DISTINCT employee_id)=1
  ) active;
$profiles$;
REVOKE ALL ON FUNCTION orgmaster_core.directory_active_profiles_v1() FROM PUBLIC;

CREATE FUNCTION orgmaster_core.directory_pdm_eligibility_v1(p_profiles jsonb)
 RETURNS text[]
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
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
    -- The directory has already resolved every relevant Principal, including
    -- confirmed personal links and conflicts. This only selects candidates.
    SELECT m.key AS principal_id,m.value AS employee_id
    FROM jsonb_each_text(p_profiles) m JOIN recipients r ON r.employee_id=m.value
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
$function$;
REVOKE ALL ON FUNCTION orgmaster_core.directory_pdm_eligibility_v1(jsonb) FROM PUBLIC;

CREATE OR REPLACE FUNCTION orgmaster_core.read_directory_pdm_principals_v1() RETURNS text[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $pdm$
  SELECT orgmaster_core.directory_pdm_eligibility_v1(orgmaster_core.directory_active_profiles_v1());
$pdm$;

CREATE OR REPLACE FUNCTION orgmaster_core.read_user_directory_v2(p_actor jsonb, p_application text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE actor_id text:=p_actor->>'principalId'; projed jsonb:='[]';
  systems jsonb:='[]'; entries jsonb:='[]'; app text; qualified text[];
  org_people text[]; pdm_people text[]; fms_people text[];
  profiles jsonb; relationships jsonb;
  caller name:=COALESCE(NULLIF(current_setting('role'),'none'),session_user);
BEGIN
  PERFORM 1 FROM orgmaster_core.persistence_authority WHERE singleton FOR SHARE;
  IF actor_id IS NULL OR actor_id='' THEN RAISE EXCEPTION 'IDENTITY_CONTEXT_REQUIRED'; END IF;
  BEGIN
    PERFORM orgmaster_core.assert_administration_session_v1(p_actor,actor_id,false);
  EXCEPTION WHEN NO_DATA_FOUND THEN RAISE EXCEPTION 'IDENTITY_CONTEXT_REQUIRED'; END;
  PERFORM 1 FROM orgmaster_contract.v_application_administrator_grants_v1 LIMIT 0;
  -- The payload-only reader from 115 uses the same native account, validity,
  -- grant, catalog and lifecycle checks. This avoids spooling a complete
  -- publication for each grant just to test three fields. Root alone is not
  -- a directory grant. Keep the original dependencies and direct App check.
  PERFORM 1 FROM orgmaster_core.read_administration_publication_v1() LIMIT 0;
  PERFORM 1 FROM orgmaster_core.read_portal_application_admin_for_principal_v1(actor_id) LIMIT 0;
  PERFORM 1 FROM orgmaster_core.read_portal_effective_admin_for_principal_v1(actor_id) LIMIT 0;
  IF NOT EXISTS(SELECT FROM orgmaster_core.current_session_admin_v1(actor_id) grant_row
    WHERE grant_row.grant_payload->>'principalId'=actor_id
      AND grant_row.grant_payload->>'roleCode'='application_system_admin'
      AND grant_row.grant_payload->>'applicationId'='orgmaster') THEN
    RAISE EXCEPTION 'USER_DIRECTORY_ADMIN_REQUIRED';
  END IF;
  IF p_application IS NOT NULL AND p_application NOT IN('orgmaster','ai-pdm','financial-management-system','projed') THEN
    RAISE EXCEPTION 'USER_DIRECTORY_REQUEST_INVALID';
  END IF;

  IF p_application IS DISTINCT FROM 'projed' THEN
    -- Only the authenticated server asks for the private companion rows. The
    -- hint does not supply targets or affect eligibility. Never expose rows if
    -- the original caller cannot invoke the existing relationship contract.
    -- An absent optional relationship source still permits directory reads.
    IF p_actor->'includeEmployeeRelationships'='true'::jsonb THEN
      BEGIN
        IF has_function_privilege(caller,
          'orgmaster_contract.read_principal_employee_relationships_v1(text[])','EXECUTE') THEN
          SELECT COALESCE(jsonb_object_agg(r.principal_id,r.employee_id)
              FILTER (WHERE r.status='ACTIVE'),'{}'::jsonb),
            COALESCE(jsonb_agg(jsonb_build_object('contract_version',r.contract_version,
              'principal_id',r.principal_id,'employee_id',r.employee_id,'status',r.status,
              'relationship_source',r.relationship_source,'observed_at',r.observed_at)),'[]'::jsonb)
          INTO profiles,relationships
          FROM orgmaster_contract.read_principal_employee_relationships_v1(
            ARRAY(SELECT principal_id FROM orgmaster_core.principal_owners_v2 WHERE account_type<>'service')) r;
        END IF;
      EXCEPTION WHEN undefined_table OR undefined_function OR insufficient_privilege OR invalid_datetime_format OR datetime_field_overflow THEN
        profiles:=NULL; relationships:=NULL;
      END;
    END IF;
    IF profiles IS NULL THEN
      profiles:=orgmaster_core.directory_active_profiles_v1();
    END IF;
    -- Evaluate exactly the requested applications. A NULL array is an
    -- unavailable/unrequested application, not a successful empty grant set.
    FOREACH app IN ARRAY CASE WHEN p_application IS NULL THEN ARRAY['orgmaster','ai-pdm','financial-management-system']
      ELSE ARRAY[p_application] END LOOP
      BEGIN
        IF app='orgmaster' THEN
          -- Same existential predicates as read_user_directory_orgmaster_principals_v1.
          -- One active employee per unambiguous Principal is sufficient here:
          -- the result is a set of eligible IDs, never a set of provider aliases.
          PERFORM 1 FROM orgmaster_core.read_user_directory_orgmaster_principals_v1() LIMIT 0;
          PERFORM 1 FROM orgmaster_contract.v_orgmaster_session_principals_v2 LIMIT 0;
          PERFORM 1 FROM orgmaster_contract.v_active_principal_mappings_v1 LIMIT 0;
          PERFORM 1 FROM orgmaster_contract.v_platform_administrator_grants_v1 LIMIT 0;
          WITH admin AS MATERIALIZED (
            SELECT grant_payload AS g FROM orgmaster_core.v_effective_administrative_grants_v1
          )
          SELECT array_agg(m.key) INTO qualified FROM jsonb_each_text(profiles) m
          WHERE m.value IN (SELECT e.employee_id FROM orgmaster_core.current_session_employees_v1(NULL) e)
             OR EXISTS (SELECT FROM admin WHERE g->>'principalId'=m.key AND g->>'employeeId'=m.value
               AND (g->>'roleCode'='platform_super_admin' OR (g->>'roleCode'='application_system_admin'
                 AND g->>'applicationId' IN ('orgmaster','ai-pdm'))));
        ELSIF app='ai-pdm' THEN
          PERFORM 1 FROM orgmaster_core.read_directory_pdm_principals_v1() LIMIT 0;
          SELECT orgmaster_core.directory_pdm_eligibility_v1(profiles) INTO qualified;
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
    ), lookup AS MATERIALIZED (
      SELECT jsonb_object_agg(employee_id,employee_name) AS names FROM names WHERE employee_id IS NOT NULL
    ), metadata AS MATERIALIZED (
      SELECT * FROM orgmaster_core.read_user_directory_metadata_batch_v1(
        ARRAY(SELECT principal_id FROM owners WHERE p_application IS NOT NULL))
    ), employees AS MATERIALIZED (
      SELECT DISTINCT employee_id FROM orgmaster_core.current_employee_status_v1 WHERE employee_status='active'
    )
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'id','principal:'||owner.principal_id,'principalId',owner.principal_id,
      'displayName',COALESCE((SELECT names FROM lookup)->>(profiles->>owner.principal_id),metadata.display_name),'email',metadata.email,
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
  RETURN jsonb_build_object('contractVersion','orgmaster.users.v1','systems',systems,'users',entries)
    || CASE WHEN relationships IS NULL THEN '{}'::jsonb
         ELSE jsonb_build_object('_employeeRelationships',relationships) END;
END;
$function$;
COMMIT;
