-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core, orgmaster_contract
-- contract-impact: indexed active governance inputs for session, directory and portal readers
-- compatibility: backward-compatible
-- governance-review: DEV-057
BEGIN;
SET LOCAL ROLE jenfu_orgmaster_migrator;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';
LOCK TABLE orgmaster_core.persistence_authority IN SHARE ROW EXCLUSIVE MODE;
LOCK TABLE orgmaster_core.persistence_artifacts IN SHARE ROW EXCLUSIVE MODE;

-- One projection, owned by the same transaction as the artifact and pointer.
-- Store input facts, never effective grants. Keep duplicate versions and links
-- distinct, including rows whose effective interval has not started yet.
CREATE TABLE orgmaster_core.current_governance_input_v1 (
  batch_id uuid PRIMARY KEY, artifact_key text NOT NULL, artifact_kind text NOT NULL,
  canonical_sha256 character(64), payload jsonb NOT NULL, login_payload jsonb NOT NULL, boundaries jsonb
);
CREATE TABLE orgmaster_core.current_identity_links_v1 (
  batch_id uuid NOT NULL, version_row bigint NOT NULL, version_number text,
  published_at text, principal_id text, employee_id text, link jsonb NOT NULL
);
CREATE INDEX current_links_principal_v1 ON orgmaster_core.current_identity_links_v1(principal_id);
CREATE INDEX current_links_pair_v1 ON orgmaster_core.current_identity_links_v1((link->>'issuer'),(link->>'subject'));
CREATE TABLE orgmaster_core.current_admissions_v1 (
  batch_id uuid NOT NULL, version_row bigint NOT NULL, link_id text, account_type text
);
CREATE INDEX current_admissions_link_v1 ON orgmaster_core.current_admissions_v1(link_id,version_row);
REVOKE ALL ON orgmaster_core.current_governance_input_v1,orgmaster_core.current_identity_links_v1,
  orgmaster_core.current_admissions_v1 FROM PUBLIC,jenfu_orgmaster_runtime;

CREATE FUNCTION orgmaster_core.rebuild_current_governance_v1() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $rebuild$
DECLARE source_row record; selected jsonb;
BEGIN
  SELECT a.batch_id,a.artifact_key,a.artifact_kind,a.canonical_sha256,a.payload INTO source_row
  FROM orgmaster_core.persistence_authority p JOIN orgmaster_core.persistence_artifacts a
    ON p.active_batch_id=a.batch_id AND a.artifact_key='orgmaster-governance.v3.json'
  WHERE p.singleton;
  DELETE FROM orgmaster_core.current_admissions_v1;
  DELETE FROM orgmaster_core.current_identity_links_v1;
  DELETE FROM orgmaster_core.current_governance_input_v1;
  IF source_row.batch_id IS NULL THEN RETURN; END IF;

  SELECT COALESCE(jsonb_agg(v.value ORDER BY v.ordinality),'[]'::jsonb) INTO selected
  FROM orgmaster_core.governance_versions_for_id_v1(source_row.payload->'publishedVersions',
    source_row.payload->>'activePolicyVersionId') WITH ORDINALITY v(value,ordinality);
  -- Preserve malformed input type so the original dependency check still fails.
  INSERT INTO orgmaster_core.current_governance_input_v1
    VALUES(source_row.batch_id,source_row.artifact_key,source_row.artifact_kind,source_row.canonical_sha256,
      jsonb_build_object('schemaVersion',source_row.payload->'schemaVersion',
        'activePolicyVersionId',source_row.payload->'activePolicyVersionId',
        -- Historical authoring evidence is a set of (catalog version,
        -- digest) pairs. Keep competing hashes, discard repeated history.
        'catalogHistory',(SELECT jsonb_agg(DISTINCT jsonb_build_object(
          'catalogVersion',catalog.value->>'catalogVersion','contentSha256',catalog.value->>'contentSha256'))
          FROM jsonb_array_elements(CASE WHEN jsonb_typeof(source_row.payload->'publishedVersions')='array'
            THEN source_row.payload->'publishedVersions' ELSE '[]'::jsonb END) h(value)
          CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(h.value->'externalRoleCatalogs')='array'
            THEN h.value->'externalRoleCatalogs' ELSE '[]'::jsonb END) catalog(value)
          WHERE catalog.value->>'applicationId'='financial-management-system'
            AND catalog.value->>'sourceKind'='application-contract' AND catalog.value->>'validationState'='valid'
            AND catalog.value->>'effectState'='not-synchronized' AND catalog.value->>'contentSha256'~'^[a-f0-9]{64}$'
            AND catalog.value->>'artifactSha256'~'^[a-f0-9]{64}$'
            AND NULLIF(catalog.value->>'publishedByPrincipalId','') IS NOT NULL
            AND NULLIF(catalog.value->>'publishedByEmployeeId','') IS NOT NULL),
        'publishedVersions',CASE WHEN jsonb_typeof(source_row.payload->'publishedVersions')='array'
          THEN selected ELSE source_row.payload->'publishedVersions' END),
      -- Point eligibility never needs other Principals' provider bindings
      -- or the organization snapshot. Validate the same selected versions.
      jsonb_build_object('schemaVersion',source_row.payload->'schemaVersion',
        'activePolicyVersionId',source_row.payload->'activePolicyVersionId',
        'publishedVersions',CASE WHEN jsonb_typeof(source_row.payload->'publishedVersions')='array'
          THEN COALESCE((SELECT jsonb_agg(jsonb_build_object('id',v.value->'id','kind',v.value->'kind',
            'policy',CASE WHEN jsonb_typeof(v.value->'policy')='object' THEN
              (v.value->'policy')-'identityLinks'-'principalAdmissions' ELSE v.value->'policy' END) ORDER BY v.ordinality)
            FROM jsonb_array_elements(selected) WITH ORDINALITY v(value,ordinality)),'[]'::jsonb)
          ELSE source_row.payload->'publishedVersions' END),
      (SELECT jsonb_agg(DISTINCT boundary.value) FROM jsonb_array_elements(selected) version(value)
        CROSS JOIN LATERAL (SELECT value FROM jsonb_path_query(version.value,'$.policy.**.validFrom')
         UNION ALL SELECT value FROM jsonb_path_query(version.value,'$.policy.**.validTo')) boundary(value)
        WHERE jsonb_typeof(boundary.value)='string'));

  INSERT INTO orgmaster_core.current_identity_links_v1
  SELECT source_row.batch_id,v.ordinality,v.value->>'versionNumber',v.value->>'publishedAt',
    l.value->>'principalId',l.value->>'employeeId',l.value
  FROM jsonb_array_elements(selected) WITH ORDINALITY v(value,ordinality)
  CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(v.value#>'{policy,identityLinks}')='array'
    THEN v.value#>'{policy,identityLinks}' ELSE '[]'::jsonb END) l(value)
  WHERE v.value->>'kind'='assignment-governance-v3';

  INSERT INTO orgmaster_core.current_admissions_v1
  SELECT source_row.batch_id,v.ordinality,a.value->>'identityLinkId',a.value->>'accountType'
  FROM jsonb_array_elements(selected) WITH ORDINALITY v(value,ordinality)
  CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(v.value#>'{policy,principalAdmissions}')='array'
    THEN v.value#>'{policy,principalAdmissions}' ELSE '[]'::jsonb END) a(value)
  WHERE v.value->>'kind'='assignment-governance-v3' AND a.value->>'status'='active'
    AND a.value->>'accountType' IN ('human_personal','human_privileged');
END;
$rebuild$;
REVOKE ALL ON FUNCTION orgmaster_core.rebuild_current_governance_v1() FROM PUBLIC;

CREATE FUNCTION orgmaster_core.sync_current_governance_v1() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $sync$
DECLARE active_batch uuid;
BEGIN
  IF TG_TABLE_NAME='persistence_artifacts' AND TG_OP<>'TRUNCATE' THEN
    IF NOT ((TG_OP<>'INSERT' AND OLD.artifact_key='orgmaster-governance.v3.json')
         OR (TG_OP<>'DELETE' AND NEW.artifact_key='orgmaster-governance.v3.json')) THEN RETURN NULL; END IF;
    SELECT active_batch_id INTO active_batch FROM orgmaster_core.persistence_authority WHERE singleton FOR UPDATE;
    IF NOT ((TG_OP<>'INSERT' AND OLD.batch_id=active_batch)
         OR (TG_OP<>'DELETE' AND NEW.batch_id=active_batch)) THEN RETURN NULL; END IF;
  END IF;
  PERFORM orgmaster_core.rebuild_current_governance_v1();
  RETURN NULL;
END;
$sync$;
REVOKE ALL ON FUNCTION orgmaster_core.sync_current_governance_v1() FROM PUBLIC;
CREATE TRIGGER sync_current_governance_v1 AFTER INSERT OR UPDATE OF active_batch_id,singleton OR DELETE ON orgmaster_core.persistence_authority
  FOR EACH ROW EXECUTE FUNCTION orgmaster_core.sync_current_governance_v1();
CREATE TRIGGER sync_current_governance_v1 AFTER INSERT OR UPDATE OR DELETE ON orgmaster_core.persistence_artifacts
  FOR EACH ROW EXECUTE FUNCTION orgmaster_core.sync_current_governance_v1();
CREATE TRIGGER clear_current_governance_v1 AFTER TRUNCATE ON orgmaster_core.persistence_authority
  FOR EACH STATEMENT EXECUTE FUNCTION orgmaster_core.sync_current_governance_v1();
CREATE TRIGGER clear_current_governance_v1 AFTER TRUNCATE ON orgmaster_core.persistence_artifacts
  FOR EACH STATEMENT EXECUTE FUNCTION orgmaster_core.sync_current_governance_v1();
SELECT orgmaster_core.rebuild_current_governance_v1();

CREATE VIEW orgmaster_core.v_current_identity_links_v1 AS
  SELECT l.* FROM orgmaster_core.current_identity_links_v1 l
  JOIN orgmaster_core.persistence_authority a ON a.singleton AND a.active_batch_id=l.batch_id
  JOIN orgmaster_core.persistence_batches b ON b.id=l.batch_id AND b.status='active'
  JOIN orgmaster_core.current_governance_input_v1 g ON g.batch_id=l.batch_id AND g.artifact_kind='governance';
REVOKE ALL ON orgmaster_core.v_current_identity_links_v1 FROM PUBLIC,jenfu_orgmaster_runtime;


CREATE FUNCTION orgmaster_core.current_publication_v1(compact boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE document jsonb; publication jsonb; active_policy_id text;
BEGIN
  SELECT CASE WHEN compact THEN artifact.login_payload ELSE artifact.payload END INTO STRICT document
    FROM orgmaster_core.persistence_authority authority
    JOIN orgmaster_core.persistence_batches batch ON batch.id=authority.active_batch_id AND batch.status='active'
    JOIN orgmaster_core.current_governance_input_v1 artifact ON artifact.batch_id=batch.id AND artifact.artifact_key='orgmaster-governance.v3.json' AND artifact.artifact_kind='governance'
   WHERE authority.singleton;
  IF document->>'schemaVersion'<>'3' OR jsonb_typeof(document->'publishedVersions')<>'array' THEN RAISE EXCEPTION 'ADMINISTRATION_DEPENDENCY_UNAVAILABLE'; END IF;
  active_policy_id := document->>'activePolicyVersionId';
  IF active_policy_id IS NULL THEN RETURN NULL; END IF;
  SELECT value INTO STRICT publication FROM orgmaster_core.governance_versions_for_id_v1(document->'publishedVersions',active_policy_id) version(value)
   WHERE value->>'id'=active_policy_id AND value->>'kind'='assignment-governance-v3';
  IF publication#>'{policy,administration}' IS NOT NULL AND (
    publication#>>'{policy,administration,contractVersion}'<>'orgmaster.administration-policy.v1'
    OR jsonb_typeof(publication#>'{policy,administration,grants}')<>'array'
    OR (publication#>>'{policy,administration,version}')::numeric NOT BETWEEN 1 AND 9007199254740991
  ) THEN RAISE EXCEPTION 'ADMINISTRATION_DEPENDENCY_UNAVAILABLE'; END IF;
  IF to_regprocedure('orgmaster_core.assert_administration_policy_v1(jsonb)') IS NOT NULL THEN
   BEGIN EXECUTE 'SELECT orgmaster_core.assert_administration_policy_v1($1)' USING publication#>'{policy,administration}';
   EXCEPTION WHEN OTHERS THEN RAISE EXCEPTION 'ADMINISTRATION_DEPENDENCY_UNAVAILABLE'; END;
  END IF;
  RETURN publication;
EXCEPTION WHEN no_data_found OR too_many_rows OR invalid_text_representation THEN
  RAISE EXCEPTION 'ADMINISTRATION_DEPENDENCY_UNAVAILABLE';
END;
$function$;

REVOKE ALL ON FUNCTION orgmaster_core.current_publication_v1(boolean) FROM PUBLIC;
CREATE OR REPLACE FUNCTION orgmaster_core.read_administration_publication_v1()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $full$
  SELECT orgmaster_core.current_publication_v1(false);
$full$;

CREATE FUNCTION orgmaster_core.current_session_admin_v1(p_principal text)
 RETURNS TABLE(grant_payload jsonb)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$ WITH publication AS (
         SELECT orgmaster_core.current_publication_v1(true) AS payload
        ), grants AS (
         SELECT grant_row.value AS grant_payload
           FROM publication
             CROSS JOIN LATERAL jsonb_path_query(COALESCE(publication.payload #> '{policy,administration,grants}'::text[], '[]'::jsonb),
    '$[*] ? (@.principalId == $principal)',jsonb_build_object('principal',p_principal)) grant_row(value)
        )
 SELECT grants.grant_payload
   FROM grants
     JOIN LATERAL ( SELECT account.principal_id,
            min(account.employee_id) AS employee_id
           FROM orgmaster_core.read_ai_pdm_principal_accounts_v1(p_principal,NULL,NULL,false) account
          WHERE account.employee_status = 'active'::text AND (account.account_type = ANY (ARRAY['human_personal'::text, 'human_privileged'::text]))
          GROUP BY account.principal_id
         HAVING count(DISTINCT account.employee_id) = 1 AND count(DISTINCT account.account_type) = 1) native ON native.principal_id = (grants.grant_payload ->> 'principalId'::text) AND native.employee_id = (grants.grant_payload ->> 'employeeId'::text)
     JOIN orgmaster_core.v_current_workspace_employees_v1 employee ON employee.employee_id = native.employee_id AND employee.employee_status = 'active'::text
  WHERE (grants.grant_payload ->> 'status'::text) = 'active'::text AND (grants.grant_payload ->> 'subjectKind'::text) = 'principal'::text AND (grants.grant_payload ->> 'basis'::text) = 'manual'::text AND ((grants.grant_payload ->> 'validFrom'::text)::timestamp with time zone) <= CURRENT_TIMESTAMP AND ((grants.grant_payload ->> 'validTo'::text) IS NULL OR ((grants.grant_payload ->> 'validTo'::text)::timestamp with time zone) > CURRENT_TIMESTAMP) AND ((grants.grant_payload ->> 'roleCode'::text) = 'platform_super_admin'::text AND (grants.grant_payload ->> 'applicationId'::text) IS NULL AND (grants.grant_payload #>> '{scope,kind}'::text[]) = 'platform'::text AND (grants.grant_payload ->> 'validTo'::text) IS NULL AND (grants.grant_payload ->> 'catalogBinding'::text) IS NULL OR (grants.grant_payload ->> 'roleCode'::text) = 'application_system_admin'::text AND (grants.grant_payload #>> '{scope,kind}'::text[]) = 'global'::text AND ((grants.grant_payload ->> 'applicationId'::text) = ANY (ARRAY['orgmaster'::text, 'ai-pdm'::text, 'financial-management-system'::text, 'projed'::text, 'grease-trap'::text])) AND
        CASE
            WHEN (grants.grant_payload ->> 'applicationId'::text) = ANY (ARRAY['orgmaster'::text, 'financial-management-system'::text, 'projed'::text, 'grease-trap'::text]) THEN orgmaster_core.administrative_catalog_current_v1(grants.grant_payload ->> 'applicationId'::text, grants.grant_payload -> 'catalogBinding'::text)
            ELSE orgmaster_core.full_access_definition_v1('ai-pdm'::text, grants.grant_payload -> 'catalogBinding'::text) OR orgmaster_core.administrative_catalog_current_legacy_v1(grants.grant_payload ->> 'applicationId'::text, grants.grant_payload -> 'catalogBinding'::text)
        END) AND NOT (EXISTS ( SELECT
           FROM orgmaster_contract.v_principal_lifecycle_targets_v2 target
             JOIN orgmaster_core.principal_lifecycle_delivery_v2 delivery ON delivery.event_id = target.event_id::uuid
          WHERE target.principal_id = (grants.grant_payload ->> 'principalId'::text) AND delivery.status <> 'completed'::text AND orgmaster_core.lifecycle_blocks_application_v1(delivery.event_id, target.principal_id, grants.grant_payload ->> 'applicationId'::text)));$function$;
REVOKE ALL ON FUNCTION orgmaster_core.current_session_admin_v1(text) FROM PUBLIC;

CREATE OR REPLACE FUNCTION orgmaster_contract.read_orgmaster_session_principals_for_identity_v1(p_issuer text, p_subject text)
 RETURNS SETOF orgmaster_contract.v_orgmaster_session_principals_v2
 LANGUAGE plpgsql
 STABLE STRICT SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE candidate_principals text[];
BEGIN
 -- Keep the original public dependency boundary even though the expensive
 -- eligibility evaluation below uses private point sources. LIMIT 0 checks
 -- relation existence and SELECT privilege without evaluating all Principals.
 PERFORM 1 FROM orgmaster_contract.v_orgmaster_session_principals_v2 LIMIT 0;
 PERFORM 1 FROM orgmaster_contract.v_active_principal_mappings_v1 LIMIT 0;
 PERFORM 1 FROM orgmaster_contract.v_application_administrator_grants_v1 LIMIT 0;
 PERFORM 1 FROM orgmaster_contract.v_platform_administrator_grants_v1 LIMIT 0;
 PERFORM orgmaster_core.current_publication_v1(true);
 -- This is a candidate SUPERSET, never an admission decision. In particular,
 -- preserve legacy policy-only identities without requiring a typed owner.
 -- Do not prefilter by the broker's claimed Principal: all Principals sharing
 -- this exact provider pair must remain visible to the caller's ambiguity test.
 WITH candidates AS MATERIALIZED (
  SELECT pair.principal_id FROM orgmaster_core.principal_subjects_v2 pair
   WHERE pair.principal_issuer=p_issuer AND pair.principal_subject=p_subject
  UNION
  SELECT identity.principal_id FROM orgmaster_core.managed_daily_identities identity
   WHERE identity.auth_issuer=p_issuer AND identity.auth_subject=p_subject
  UNION
  SELECT l.principal_id FROM orgmaster_core.v_current_identity_links_v1 l
   WHERE l.link->>'issuer'=p_issuer AND l.link->>'subject'=p_subject
 ), valid_candidates AS (
  SELECT principal_id FROM candidates WHERE principal_id IS NOT NULL AND principal_id<>''
 )
 SELECT array_agg(principal_id) INTO candidate_principals FROM valid_candidates;
 IF COALESCE(cardinality(candidate_principals),0)=0 THEN
  -- Preserve canonical dependency-error precedence for unknown/empty pairs.
  -- A candidate miss is not proof that every required source is available.
  -- Known identities stay on the scoped path below.
  RETURN QUERY SELECT account.* FROM orgmaster_contract.v_orgmaster_session_principals_v2 account
   WHERE account.principal_issuer=p_issuer AND account.principal_subject=p_subject;
  RETURN;
 END IF;
 RETURN QUERY SELECT admitted.* FROM unnest(candidate_principals) target(principal_id)
 CROSS JOIN LATERAL orgmaster_core.read_session_principals_for_principal_v1(target.principal_id) admitted
 WHERE admitted.principal_issuer=p_issuer AND admitted.principal_subject=p_subject;
END;
$function$;


-- An Employee's ordinary eligibility is independent of the two direct
-- administrator paths. Share the time and active role/application checks
-- between single-principal admission and the complete directory.
CREATE FUNCTION orgmaster_core.current_session_employees_v1(p_employees text[])
RETURNS TABLE(employee_id text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $employees$
  WITH versions AS MATERIALIZED (
    SELECT v.value->'policy' AS policy
    FROM orgmaster_core.current_governance_input_v1 g
    JOIN orgmaster_core.persistence_authority a ON a.singleton AND a.active_batch_id=g.batch_id
    JOIN orgmaster_core.persistence_batches b ON b.id=g.batch_id AND b.status='active'
    CROSS JOIN LATERAL orgmaster_core.governance_versions_for_id_v1(
      g.login_payload->'publishedVersions',g.login_payload->>'activePolicyVersionId') v(value)
    WHERE g.artifact_kind='governance' AND v.value->>'kind'='assignment-governance-v3'
  )
  SELECT DISTINCT assignment.value->>'employeeId'
  FROM versions v CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(v.policy->'roleAssignments')='array'
    THEN v.policy->'roleAssignments' ELSE '[]'::jsonb END) assignment(value)
  WHERE (p_employees IS NULL OR assignment.value->>'employeeId'=ANY(p_employees))
    AND assignment.value->>'applicationId' IN ('orgmaster','ai-pdm') AND assignment.value->>'status'='active'
    AND (assignment.value->>'validFrom' IS NULL OR (assignment.value->>'validFrom')::timestamptz<=CURRENT_TIMESTAMP)
    AND (assignment.value->>'validTo' IS NULL OR (assignment.value->>'validTo')::timestamptz>CURRENT_TIMESTAMP)
    AND EXISTS(SELECT FROM jsonb_array_elements(CASE WHEN jsonb_typeof(v.policy->'applicationRoles')='array'
      THEN v.policy->'applicationRoles' ELSE '[]'::jsonb END) role(value)
      WHERE role.value->>'id'=assignment.value->>'roleId' AND role.value->>'applicationId'=assignment.value->>'applicationId'
        AND role.value->>'status'='active')
    AND EXISTS(SELECT FROM jsonb_array_elements(CASE WHEN jsonb_typeof(v.policy->'applications')='array'
      THEN v.policy->'applications' ELSE '[]'::jsonb END) app(value)
      WHERE app.value->>'id'=assignment.value->>'applicationId' AND app.value->>'status'='active');
$employees$;
REVOKE ALL ON FUNCTION orgmaster_core.current_session_employees_v1(text[]) FROM PUBLIC;

CREATE OR REPLACE FUNCTION orgmaster_core.read_session_principals_for_principal_v1(p_principal text)
RETURNS SETOF orgmaster_contract.v_orgmaster_session_principals_v2
LANGUAGE sql STABLE STRICT SECURITY DEFINER SET search_path=pg_catalog AS $point$
  WITH mappings AS MATERIALIZED (
    SELECT * FROM orgmaster_core.read_employee_mappings_at_v1(p_principal,CURRENT_TIMESTAMP,false)
    WHERE employee_status='active'
  ), admin AS MATERIALIZED (
    SELECT grant_payload AS g FROM orgmaster_core.current_session_admin_v1(p_principal)
  )
  SELECT DISTINCT 'orgmaster.session-principal.v2'::text,m.principal_issuer,m.principal_subject,
    m.principal_id,m.employee_id,m.employee_status,m.mapping_version,m.published_at
  FROM mappings m
  WHERE m.employee_id IN (SELECT employee_id FROM orgmaster_core.current_session_employees_v1(
      ARRAY(SELECT employee_id FROM mappings)))
    OR EXISTS(SELECT FROM admin WHERE g->>'principalId'=m.principal_id AND g->>'employeeId'=m.employee_id
      AND (g->>'roleCode'='platform_super_admin' OR (g->>'roleCode'='application_system_admin'
        AND g->>'applicationId' IN ('orgmaster','ai-pdm'))));
$point$;

CREATE OR REPLACE FUNCTION orgmaster_core.read_user_directory_orgmaster_principals_v1()
RETURNS TABLE(contract_version text,principal_issuer text,principal_subject text,principal_id text,
  employee_id text,employee_status text,mapping_version bigint,published_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $all$
BEGIN
  PERFORM 1 FROM orgmaster_contract.v_orgmaster_session_principals_v2 LIMIT 0;
  PERFORM 1 FROM orgmaster_contract.v_application_administrator_grants_v1 LIMIT 0;
  PERFORM 1 FROM orgmaster_contract.v_platform_administrator_grants_v1 LIMIT 0;
  RETURN QUERY WITH admin AS MATERIALIZED (
    SELECT grant_payload AS g FROM orgmaster_core.v_effective_administrative_grants_v1
  )
  SELECT DISTINCT 'orgmaster.session-principal.v2'::text,m.principal_issuer,m.principal_subject,
    m.principal_id,m.employee_id,m.employee_status,m.mapping_version,m.published_at
  FROM orgmaster_contract.v_active_principal_mappings_v1 m
  WHERE m.employee_status='active' AND
    (m.employee_id IN (SELECT e.employee_id FROM orgmaster_core.current_session_employees_v1(NULL) e)
     OR EXISTS(SELECT FROM admin WHERE g->>'principalId'=m.principal_id AND g->>'employeeId'=m.employee_id
       AND (g->>'roleCode'='platform_super_admin' OR (g->>'roleCode'='application_system_admin'
         AND g->>'applicationId' IN ('orgmaster','ai-pdm')))));
END;
$all$;

CREATE OR REPLACE FUNCTION orgmaster_core.session_admission_has_local_proof_v1(p_principal text,p_employee text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $proof$
  SELECT EXISTS(SELECT FROM orgmaster_core.current_session_employees_v1(ARRAY[p_employee]))
    OR EXISTS(SELECT FROM orgmaster_core.current_session_admin_v1(p_principal)
      WHERE grant_payload->>'principalId'=p_principal AND grant_payload->>'employeeId'=p_employee
        AND (grant_payload->>'roleCode'='platform_super_admin'
          OR (grant_payload->>'roleCode'='application_system_admin' AND grant_payload->>'applicationId'='orgmaster')));
$proof$;

CREATE OR REPLACE FUNCTION orgmaster_core.read_session_admission_snapshot_v1(p_session uuid)
 RETURNS TABLE(admission_valid boolean, principal_id text, auth_epoch bigint, revoked_before timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE session_row orgmaster_core.app_sessions%ROWTYPE; current_generation bigint;
  valid boolean:=false; cache_until timestamptz; candidates bigint; matching bigint;
BEGIN
  SELECT * INTO session_row FROM orgmaster_core.app_sessions WHERE id=p_session AND app_id='orgmaster';
  IF NOT FOUND THEN RETURN QUERY SELECT false,NULL::text,NULL::bigint,NULL::timestamptz; RETURN; END IF;
  IF session_row.revoked_at IS NOT NULL OR session_row.expires_at<=clock_timestamp()
    OR session_row.session_schema_version<>2 OR session_row.epoch_kind<>'principal' THEN
    RETURN QUERY SELECT false,state.principal_id,state.auth_epoch,state.revoked_before
      FROM platform_contract.read_principal_auth_state_v3(session_row.principal_id) state; RETURN;
  END IF;
  SELECT generation INTO STRICT current_generation FROM orgmaster_core.session_admission_generation_v1 WHERE singleton;
  SELECT EXISTS(SELECT FROM orgmaster_core.session_admission_snapshots_v1 snapshot
    WHERE snapshot.session_id=p_session AND snapshot.generation=current_generation AND snapshot.valid_until>clock_timestamp()) INTO valid;
  IF NOT valid THEN
    -- Canonical ambiguity is checked for the provider pair, not merely EXISTS
    -- for a previously selected Principal/Employee. A new conflicting alias
    -- must fail just as resolveActivePrincipal does.
    SELECT count(*),count(*) FILTER(WHERE account.principal_id=session_row.principal_id
      AND account.employee_id=session_row.employee_id AND account.employee_status='active'
      AND account.contract_version='orgmaster.session-principal.v2'
      AND account.mapping_version BETWEEN 1 AND 9007199254740991 AND account.published_at IS NOT NULL)
      INTO candidates,matching FROM orgmaster_contract.read_orgmaster_session_principals_for_identity_v1(session_row.identity_issuer,session_row.identity_subject) account
      WHERE account.principal_issuer=session_row.identity_issuer AND account.principal_subject=session_row.identity_subject;
    valid:=candidates=1 AND matching=1;
    IF valid AND orgmaster_core.session_admission_has_local_proof_v1(session_row.principal_id,session_row.employee_id) THEN
      -- Include all future starts and ends of the active local policy. An
      -- unrelated earlier boundary may cause one conservative revalidation;
      -- no expired relationship/role/admin grant can remain admitted.
      SELECT LEAST(session_row.expires_at,min((boundary.value#>>'{}')::timestamptz)) INTO cache_until
      FROM orgmaster_core.persistence_authority authority
      JOIN orgmaster_core.current_governance_input_v1 artifact ON artifact.batch_id=authority.active_batch_id
        AND artifact.artifact_key='orgmaster-governance.v3.json'
      CROSS JOIN LATERAL jsonb_array_elements(artifact.boundaries) boundary(value)
      WHERE authority.singleton AND jsonb_typeof(boundary.value)='string'
        AND (boundary.value#>>'{}')::timestamptz>CURRENT_TIMESTAMP;
      -- A transaction that crossed a validity boundary must not issue a proof.
      IF cache_until<=clock_timestamp() THEN
        RAISE EXCEPTION 'ADMISSION_BOUNDARY_CHANGED' USING ERRCODE='40001';
      END IF;
      INSERT INTO orgmaster_core.session_admission_snapshots_v1(session_id,generation,valid_until)
      VALUES(p_session,current_generation,COALESCE(cache_until,session_row.expires_at))
      ON CONFLICT(session_id) DO UPDATE SET generation=EXCLUDED.generation,valid_until=EXCLUDED.valid_until;
    END IF;
  END IF;
  -- This point reader remains LIVE even when the local admission is cached.
  -- Global logout/identity revocation does not rely on a local source trigger.
  RETURN QUERY SELECT valid,state.principal_id,state.auth_epoch,state.revoked_before
    FROM platform_contract.read_principal_auth_state_v3(session_row.principal_id) state;
END;
$function$;

-- Materialize only grant rows. Carrying the whole publication once per
-- grant spilled to disk in BOTH the root count and the actor projection.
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
     JOIN orgmaster_core.v_current_workspace_employees_v1 employee ON employee.employee_id = native.employee_id AND employee.employee_status = 'active'::text
  WHERE (grants.grant_payload ->> 'status'::text) = 'active'::text AND (grants.grant_payload ->> 'subjectKind'::text) = 'principal'::text AND (grants.grant_payload ->> 'basis'::text) = 'manual'::text AND ((grants.grant_payload ->> 'validFrom'::text)::timestamp with time zone) <= CURRENT_TIMESTAMP AND ((grants.grant_payload ->> 'validTo'::text) IS NULL OR ((grants.grant_payload ->> 'validTo'::text)::timestamp with time zone) > CURRENT_TIMESTAMP) AND ((grants.grant_payload ->> 'roleCode'::text) = 'platform_super_admin'::text AND (grants.grant_payload ->> 'applicationId'::text) IS NULL AND (grants.grant_payload #>> '{scope,kind}'::text[]) = 'platform'::text AND (grants.grant_payload ->> 'validTo'::text) IS NULL AND (grants.grant_payload ->> 'catalogBinding'::text) IS NULL OR (grants.grant_payload ->> 'roleCode'::text) = 'application_system_admin'::text AND (grants.grant_payload #>> '{scope,kind}'::text[]) = 'global'::text AND ((grants.grant_payload ->> 'applicationId'::text) = ANY (ARRAY['orgmaster'::text, 'ai-pdm'::text, 'financial-management-system'::text, 'projed'::text, 'grease-trap'::text])) AND
        CASE
            WHEN (grants.grant_payload ->> 'applicationId'::text) = ANY (ARRAY['orgmaster'::text, 'financial-management-system'::text, 'projed'::text, 'grease-trap'::text]) THEN orgmaster_core.administrative_catalog_current_v1(grants.grant_payload ->> 'applicationId'::text, grants.grant_payload -> 'catalogBinding'::text)
            ELSE orgmaster_core.full_access_definition_v1('ai-pdm'::text, grants.grant_payload -> 'catalogBinding'::text) OR orgmaster_core.administrative_catalog_current_legacy_v1(grants.grant_payload ->> 'applicationId'::text, grants.grant_payload -> 'catalogBinding'::text)
        END) AND NOT (EXISTS ( SELECT
           FROM orgmaster_contract.v_principal_lifecycle_targets_v2 target
             JOIN orgmaster_core.principal_lifecycle_delivery_v2 delivery ON delivery.event_id = target.event_id::uuid
          WHERE target.principal_id = (grants.grant_payload ->> 'principalId'::text) AND delivery.status <> 'completed'::text AND orgmaster_core.lifecycle_blocks_application_v1(delivery.event_id, target.principal_id, grants.grant_payload ->> 'applicationId'::text)));

-- Native account and mapping inputs. Lifecycle, Directory observations,
-- employee status and pair ambiguity stay live in all scopes.
-- Index only the current document's employee status, including duplicates.
-- Keep the original view authoritative for document kind, hash and status.
CREATE TABLE orgmaster_core.current_employee_status_v1(employee_id text, employee_status text);
CREATE INDEX current_employee_status_id_v1 ON orgmaster_core.current_employee_status_v1(employee_id);
REVOKE ALL ON orgmaster_core.current_employee_status_v1 FROM PUBLIC,jenfu_orgmaster_runtime;
CREATE FUNCTION orgmaster_core.sync_current_employee_status_v1() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $sync$
DECLARE active_batch uuid;
BEGIN
  IF TG_TABLE_NAME='persistence_artifacts' AND TG_OP<>'TRUNCATE' THEN
    IF NOT ((TG_OP<>'INSERT' AND OLD.artifact_kind IN ('workspace-manifest','workspace-version'))
         OR (TG_OP<>'DELETE' AND NEW.artifact_kind IN ('workspace-manifest','workspace-version'))) THEN RETURN NULL; END IF;
    SELECT active_batch_id INTO active_batch FROM orgmaster_core.persistence_authority WHERE singleton FOR UPDATE;
    IF NOT ((TG_OP<>'INSERT' AND OLD.batch_id=active_batch)
         OR (TG_OP<>'DELETE' AND NEW.batch_id=active_batch)) THEN RETURN NULL; END IF;
  ELSE
    PERFORM 1 FROM orgmaster_core.persistence_authority WHERE singleton FOR UPDATE;
  END IF;
  DELETE FROM orgmaster_core.current_employee_status_v1;
  INSERT INTO orgmaster_core.current_employee_status_v1
    SELECT employee_id,employee_status FROM orgmaster_core.v_current_workspace_employees_v1;
  RETURN NULL;
END;
$sync$;
REVOKE ALL ON FUNCTION orgmaster_core.sync_current_employee_status_v1() FROM PUBLIC;
CREATE TRIGGER sync_current_employee_status_v1 AFTER INSERT OR UPDATE OF active_batch_id,singleton OR DELETE OR TRUNCATE
  ON orgmaster_core.persistence_authority FOR EACH STATEMENT EXECUTE FUNCTION orgmaster_core.sync_current_employee_status_v1();
CREATE TRIGGER sync_current_employee_status_v1 AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE
  ON orgmaster_core.persistence_batches FOR EACH STATEMENT EXECUTE FUNCTION orgmaster_core.sync_current_employee_status_v1();
CREATE TRIGGER sync_current_employee_status_v1 AFTER INSERT OR UPDATE OR DELETE
  ON orgmaster_core.persistence_artifacts FOR EACH ROW EXECUTE FUNCTION orgmaster_core.sync_current_employee_status_v1();
CREATE TRIGGER clear_current_employee_status_v1 AFTER TRUNCATE
  ON orgmaster_core.persistence_artifacts FOR EACH STATEMENT EXECUTE FUNCTION orgmaster_core.sync_current_employee_status_v1();
INSERT INTO orgmaster_core.current_employee_status_v1
  SELECT employee_id,employee_status FROM orgmaster_core.v_current_workspace_employees_v1;

CREATE OR REPLACE FUNCTION orgmaster_core.read_native_employee_mappings_batch_v1(p_at timestamp with time zone, p_publication boolean, p_principals text[])
 RETURNS SETOF orgmaster_contract.v_active_principal_mappings_v1
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog'
SET plan_cache_mode TO 'force_custom_plan'
AS $function$
  WITH login_employees AS NOT MATERIALIZED (
    SELECT employee_id,employee_status FROM orgmaster_core.current_employee_status_v1
    WHERE employee_status='active'
  ), login_targets AS MATERIALIZED (
    SELECT t.principal_id,t.event_id FROM orgmaster_contract.v_principal_lifecycle_targets_v2 t
    WHERE NOT p_publication AND EXISTS (
      SELECT FROM orgmaster_core.principal_lifecycle_delivery_v2 d
      WHERE d.event_id=t.event_id::uuid AND d.status<>'completed')
  )
  SELECT 'organization.active-principal.v1'::text,l.link->>'issuer',l.link->>'subject',
    l.principal_id,l.employee_id,employee.employee_status,l.version_number::bigint,l.published_at::timestamptz
  FROM orgmaster_core.v_current_identity_links_v1 l
  JOIN login_employees employee ON employee.employee_id=l.employee_id
  WHERE (p_principals IS NULL OR l.principal_id=ANY(p_principals))
    AND l.link->>'status'='active' AND NULLIF(l.link->>'issuer','') IS NOT NULL
    AND NULLIF(l.link->>'subject','') IS NOT NULL AND NULLIF(l.principal_id,'') IS NOT NULL
    AND (l.link->>'validFrom')::timestamptz<=p_at
    AND (l.link->>'validTo' IS NULL OR (l.link->>'validTo')::timestamptz>p_at)
    AND NOT EXISTS(SELECT FROM orgmaster_core.managed_identity_lifecycle_outbox lifecycle
      WHERE lifecycle.employee_id=l.employee_id AND lifecycle.status<>'completed')
    AND NOT EXISTS(SELECT FROM login_targets target WHERE target.principal_id=l.principal_id
      AND orgmaster_core.lifecycle_blocks_application_v1(target.event_id::uuid,target.principal_id,NULL))
UNION ALL
 SELECT 'organization.active-principal.v1'::text AS contract_version,
    identity.auth_issuer AS principal_issuer,
    identity.auth_subject AS principal_subject,
    identity.principal_id,
    identity.employee_id,
    employee.employee_status,
    identity.admission_revision AS mapping_version,
    identity.admission_changed_at AS published_at
   FROM orgmaster_core.managed_daily_identities identity
     JOIN login_employees employee ON employee.employee_id = identity.employee_id AND employee.employee_status = 'active'::text
  WHERE identity.link_state = 'active'::text AND (p_principals IS NULL OR identity.principal_id = ANY(p_principals)) AND identity.auth_issuer IS NOT NULL AND identity.auth_subject IS NOT NULL AND identity.admission_revision IS NOT NULL AND identity.admission_changed_at IS NOT NULL AND (EXISTS ( SELECT 1
           FROM orgmaster_core.managed_identity_admission_authority authority
          WHERE authority.singleton = true AND authority.admission_enabled)) AND (EXISTS ( SELECT 1
           FROM orgmaster_core.managed_identity_observations observation
          WHERE observation.identity_record_id = identity.identity_record_id AND observation.directory_state = 'present'::text)) AND NOT (EXISTS ( SELECT 1
           FROM orgmaster_core.managed_identity_lifecycle_outbox lifecycle
          WHERE lifecycle.employee_id = identity.employee_id AND lifecycle.status <> 'completed'::text)) AND NOT (EXISTS ( SELECT 1
           FROM login_targets target
             JOIN orgmaster_core.principal_lifecycle_delivery_v2 delivery ON delivery.event_id = target.event_id::uuid
          WHERE target.principal_id = identity.principal_id AND NOT p_publication AND delivery.status <> 'completed' AND orgmaster_core.lifecycle_blocks_application_v1(delivery.event_id, target.principal_id, NULL::text)));$function$;

CREATE OR REPLACE FUNCTION orgmaster_core.read_native_employee_mappings_at_v1(p_at timestamp with time zone, p_publication boolean, p_principal text)
 RETURNS SETOF orgmaster_contract.v_active_principal_mappings_v1
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $point$
  SELECT * FROM orgmaster_core.read_native_employee_mappings_batch_v1(p_at,p_publication,
    CASE WHEN p_principal IS NOT NULL THEN ARRAY[p_principal] END);
$point$;

CREATE OR REPLACE FUNCTION orgmaster_core.evaluate_pdm_accounts_v1(p_principal_id text, p_issuer text, p_subject text, p_all boolean, p_at timestamp with time zone, p_publication boolean)
 RETURNS SETOF orgmaster_contract.v_active_principal_accounts_v1
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog'
 SET plan_cache_mode TO 'force_custom_plan'
AS $function$
WITH mappings AS MATERIALIZED (
    SELECT * FROM orgmaster_core.read_employee_mappings_at_v1(p_principal_id,p_at,p_publication)
    WHERE p_all OR (p_principal_id IS NOT NULL AND principal_id=p_principal_id)
      OR (p_principal_id IS NULL AND principal_issuer=p_issuer AND principal_subject=p_subject)
  ), governance_account_types AS (
    SELECT l.link->>'issuer' AS principal_issuer,l.link->>'subject' AS principal_subject,
      l.principal_id,l.employee_id,a.account_type
    FROM orgmaster_core.v_current_identity_links_v1 l
    JOIN orgmaster_core.current_admissions_v1 a ON a.batch_id=l.batch_id AND a.version_row=l.version_row
      AND a.link_id=l.link->>'id'
    WHERE l.link->>'status'='active' AND (p_all OR l.principal_id=p_principal_id
      OR (p_principal_id IS NULL AND l.link->>'issuer'=p_issuer AND l.link->>'subject'=p_subject))
  )
SELECT
  mapping.contract_version,
  mapping.principal_issuer,
  mapping.principal_subject,
  mapping.principal_id,
  mapping.employee_id,
  COALESCE(CASE WHEN managed.identity_record_id IS NOT NULL THEN 'human_personal'::text END,
           governed.account_type,CASE WHEN owner.principal_kind='personal' THEN owner.account_type END) AS account_type,
  mapping.employee_status,
  mapping.mapping_version,
  mapping.published_at
FROM mappings mapping
    JOIN orgmaster_core.principal_owners_v2 owner ON owner.principal_id=mapping.principal_id
      AND (owner.principal_kind='personal' OR owner.employee_id=mapping.employee_id)
LEFT JOIN orgmaster_core.managed_daily_identities managed
  ON managed.employee_id = mapping.employee_id
 AND managed.principal_id = mapping.principal_id
 AND managed.auth_issuer = mapping.principal_issuer
 AND managed.auth_subject = mapping.principal_subject
 AND managed.link_state = 'active'
 AND managed.admission_revision = mapping.mapping_version
 AND managed.admission_changed_at = mapping.published_at
 AND EXISTS (
   SELECT 1 FROM orgmaster_core.managed_identity_admission_authority authority
    WHERE authority.singleton = true AND authority.admission_enabled
 )
 AND EXISTS (
   SELECT 1 FROM orgmaster_core.managed_identity_observations observation
    WHERE observation.identity_record_id = managed.identity_record_id
      AND observation.directory_state = 'present'
 )
 AND NOT EXISTS (
   SELECT 1 FROM orgmaster_core.managed_identity_lifecycle_outbox lifecycle
    WHERE lifecycle.employee_id = managed.employee_id
      AND lifecycle.status <> 'completed'
 )
LEFT JOIN governance_account_types governed
  ON governed.employee_id = mapping.employee_id
 AND governed.principal_id = mapping.principal_id
 AND governed.principal_issuer = mapping.principal_issuer
 AND governed.principal_subject = mapping.principal_subject
WHERE (managed.identity_record_id IS NOT NULL OR governed.account_type IS NOT NULL OR owner.principal_kind='personal')
      AND (owner.principal_kind='personal' OR EXISTS (
        SELECT FROM orgmaster_core.principal_ownership_reservations reservation
        WHERE reservation.principal_id=mapping.principal_id AND reservation.employee_id=mapping.employee_id
          AND reservation.account_type=COALESCE(CASE WHEN managed.identity_record_id IS NOT NULL THEN 'human_personal' END,governed.account_type)))
      AND NOT EXISTS(SELECT FROM orgmaster_core.principal_identity_reservations unresolved
        WHERE unresolved.employee_id=mapping.employee_id AND unresolved.principal_id IS NULL);
$function$;

CREATE OR REPLACE FUNCTION orgmaster_contract.read_principal_employee_relationship_v1(p_principal text)
 RETURNS TABLE(contract_version text, principal_id text, employee_id text, status text, relationship_source text, revision bigint, valid_until timestamp with time zone, observed_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
  WITH candidates AS MATERIALIZED (
    SELECT * FROM orgmaster_core.read_employee_mapping_candidates_v1(p_principal,CURRENT_TIMESTAMP,false)
  ), summary AS (
    SELECT count(DISTINCT employee_id) AS count,min(employee_id) AS employee_id,
      max(mapping_version) AS revision,
      CASE WHEN bool_or(relationship_source='CENTRAL') THEN 'CENTRAL' ELSE 'CONFIRMED_LINK' END AS source
    FROM candidates
  ), deadlines AS (
    SELECT min(boundary.at) AS valid_until
    FROM orgmaster_core.persistence_authority authority
    JOIN orgmaster_core.current_governance_input_v1 artifact ON artifact.batch_id=authority.active_batch_id
      AND artifact.artifact_key='orgmaster-governance.v3.json'
    CROSS JOIN LATERAL orgmaster_core.governance_versions_for_id_v1(
      artifact.payload->'publishedVersions', artifact.payload->>'activePolicyVersionId'
    ) version(value)
    CROSS JOIN LATERAL jsonb_path_query(
      version.value#>'{policy,identityLinks}',
      '$[*] ? (@.principalId == $principal && @.status == "active")'::jsonpath,
      jsonb_build_object('principal',p_principal)
    ) link(value)
    CROSS JOIN LATERAL (VALUES ((link.value->>'validFrom')::timestamptz),
      ((link.value->>'validTo')::timestamptz)) boundary(at)
    WHERE authority.singleton AND link.value->>'principalId'=p_principal AND link.value->>'status'='active'
      AND boundary.at>CURRENT_TIMESTAMP
  )
  SELECT 'orgmaster.principal-employee-relationship.v1',p_principal,
    CASE WHEN summary.count=1 THEN summary.employee_id END,
    CASE WHEN summary.count=1 THEN 'ACTIVE' WHEN summary.count=0 THEN 'NONE' ELSE 'CONFLICT' END,
    CASE WHEN summary.count=1 THEN summary.source END,summary.revision,
    CASE WHEN summary.count=1 THEN deadlines.valid_until END,transaction_timestamp()
  FROM summary CROSS JOIN deadlines;
$function$;

CREATE OR REPLACE FUNCTION orgmaster_contract.read_principal_employee_relationships_v1(p_principals text[])
 RETURNS TABLE(contract_version text, principal_id text, employee_id text, status text, relationship_source text, revision bigint, valid_until timestamp with time zone, observed_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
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
    JOIN orgmaster_core.current_governance_input_v1 artifact ON artifact.batch_id=authority.active_batch_id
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
$function$;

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
    ), profiles AS MATERIALIZED (
      SELECT * FROM orgmaster_core.read_user_directory_profiles_batch_v1(ARRAY(SELECT principal_id FROM owners))
    ), metadata AS MATERIALIZED (
      SELECT * FROM orgmaster_core.read_user_directory_metadata_batch_v1(
        ARRAY(SELECT principal_id FROM owners WHERE p_application IS NOT NULL))
    ), employees AS MATERIALIZED (
      SELECT DISTINCT employee_id FROM orgmaster_core.current_employee_status_v1 WHERE employee_status='active'
    )
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'id','principal:'||owner.principal_id,'principalId',owner.principal_id,
      'displayName',COALESCE(display.employee_name,metadata.display_name),'email',metadata.email,
      'kind',CASE WHEN owner.principal_kind='employee' AND owner.employee_id IN (SELECT employee_id FROM employees) THEN 'employee' ELSE 'nonemployee' END,'systems','[]'::jsonb
    ) ORDER BY owner.principal_id),'[]'::jsonb) INTO entries
    FROM owners owner LEFT JOIN profiles display USING(principal_id)
      LEFT JOIN metadata USING(principal_id);

    FOREACH app IN ARRAY CASE WHEN p_application IS NULL THEN ARRAY['orgmaster','ai-pdm','financial-management-system']
      ELSE ARRAY[p_application] END LOOP
      BEGIN
        IF app='orgmaster' THEN
          SELECT array_agg(DISTINCT principal_id) INTO qualified FROM orgmaster_core.read_user_directory_orgmaster_principals_v1();
        ELSIF app='ai-pdm' THEN
          SELECT array_agg(DISTINCT principal_id) INTO qualified FROM orgmaster_contract.read_ai_pdm_principal_effective_grants_v6();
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

CREATE OR REPLACE FUNCTION orgmaster_core.read_portal_ordinary_for_principal_v1(p_principal text)
 RETURNS SETOF orgmaster_core.v_portal_visibility_before_administration_v1
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$ WITH active_governance AS (
         SELECT artifact.payload
           FROM orgmaster_core.persistence_authority authority
             JOIN orgmaster_core.persistence_batches batch ON batch.id = authority.active_batch_id AND batch.status = 'active'::text
             JOIN orgmaster_core.current_governance_input_v1 artifact ON artifact.batch_id = batch.id AND artifact.artifact_kind = 'governance'::text AND artifact.artifact_key = 'orgmaster-governance.v3.json'::text
          WHERE authority.singleton = true
        ), active_version AS (
         SELECT version.value AS version_payload
           FROM active_governance governance
             CROSS JOIN LATERAL jsonb_array_elements(
                CASE
                    WHEN jsonb_typeof(governance.payload -> 'publishedVersions'::text) = 'array'::text THEN governance.payload -> 'publishedVersions'::text
                    ELSE '[]'::jsonb
                END) version(value)
          WHERE (version.value ->> 'id'::text) = (governance.payload ->> 'activePolicyVersionId'::text) AND (version.value ->> 'kind'::text) = 'assignment-governance-v3'::text
        ), active_accounts AS (
         SELECT account.principal_issuer,
            account.principal_subject,
            account.principal_id,
            account.employee_id
           FROM ( SELECT typed.contract_version,
                    typed.principal_issuer,
                    typed.principal_subject,
                    typed.principal_id,
                    typed.employee_id,
                    typed.account_type,
                    typed.employee_status,
                    typed.mapping_version,
                    typed.published_at,
                    count(*) OVER (PARTITION BY typed.principal_issuer, typed.principal_subject) AS pair_row_count
                   FROM orgmaster_core.read_ai_pdm_principal_accounts_v1(p_principal,NULL,NULL,false) typed) account
          WHERE account.pair_row_count = 1
        ), orgmaster_visible AS (
         SELECT 'orgmaster'::text AS application_id,
            principal.principal_issuer,
            principal.principal_subject,
            (version.version_payload ->> 'versionNumber'::text)::bigint AS assignment_version
           FROM active_version version
             CROSS JOIN LATERAL jsonb_array_elements(
                CASE
                    WHEN jsonb_typeof(version.version_payload #> '{policy,roleAssignments}'::text[]) = 'array'::text THEN version.version_payload #> '{policy,roleAssignments}'::text[]
                    ELSE '[]'::jsonb
                END) assignment(value)
             JOIN active_accounts principal ON principal.employee_id = (assignment.value ->> 'employeeId'::text) AND ((assignment.value ->> 'subjectKind'::text) = 'employee'::text AND (assignment.value -> 'targetPrincipalId'::text) = 'null'::jsonb OR (assignment.value ->> 'subjectKind'::text) = 'principal'::text AND (assignment.value ->> 'targetPrincipalId'::text) = principal.principal_id)
          WHERE (assignment.value ->> 'applicationId'::text) = 'orgmaster'::text AND (assignment.value ->> 'status'::text) = 'active'::text AND NULLIF(assignment.value ->> 'employeeId'::text, ''::text) IS NOT NULL AND NULLIF(assignment.value ->> 'roleId'::text, ''::text) IS NOT NULL AND NULLIF(assignment.value ->> 'validFrom'::text, ''::text) IS NOT NULL AND ((assignment.value ->> 'validFrom'::text)::timestamp with time zone) <= CURRENT_TIMESTAMP AND ((assignment.value ->> 'validTo'::text) IS NULL OR ((assignment.value ->> 'validTo'::text)::timestamp with time zone) > CURRENT_TIMESTAMP) AND (EXISTS ( SELECT 1
                   FROM jsonb_array_elements(
                        CASE
                            WHEN jsonb_typeof(version.version_payload #> '{policy,applicationRoles}'::text[]) = 'array'::text THEN version.version_payload #> '{policy,applicationRoles}'::text[]
                            ELSE '[]'::jsonb
                        END) role(value)
                  WHERE (role.value ->> 'id'::text) = (assignment.value ->> 'roleId'::text) AND (role.value ->> 'applicationId'::text) = 'orgmaster'::text AND (role.value ->> 'status'::text) = 'active'::text))
        ), ai_pdm_visible AS (
         SELECT 'ai-pdm'::text AS application_id,
            principal.principal_issuer,
            principal.principal_subject,
            pdm_grant.assignment_version
           FROM orgmaster_core.read_portal_pdm_v4_for_principal_v1(p_principal) pdm_grant
             JOIN active_accounts principal ON principal.principal_id = pdm_grant.principal_id AND principal.employee_id = pdm_grant.employee_id
        ), fms_visible AS (
         SELECT 'financial-management-system'::text AS application_id,
            principal.principal_issuer,
            principal.principal_subject,
            (version.version_payload ->> 'versionNumber'::text)::bigint AS assignment_version
           FROM active_version version
             JOIN orgmaster_core.read_portal_fms_v2_for_principal_v1(p_principal) authority ON authority.assignment_version = (version.version_payload ->> 'id'::text)
             JOIN active_accounts principal ON principal.principal_id = authority.principal_id AND principal.employee_id = authority.employee_id
          WHERE jsonb_array_length(authority.assignments) > 0
        )
 SELECT application_id,
    principal_issuer,
    principal_subject,
    max(assignment_version) AS assignment_version,
    'visible'::text AS visibility_state
   FROM ( SELECT orgmaster_visible.application_id,
            orgmaster_visible.principal_issuer,
            orgmaster_visible.principal_subject,
            orgmaster_visible.assignment_version
           FROM orgmaster_visible
        UNION ALL
         SELECT ai_pdm_visible.application_id,
            ai_pdm_visible.principal_issuer,
            ai_pdm_visible.principal_subject,
            ai_pdm_visible.assignment_version
           FROM ai_pdm_visible
        UNION ALL
         SELECT fms_visible.application_id,
            fms_visible.principal_issuer,
            fms_visible.principal_subject,
            fms_visible.assignment_version
           FROM fms_visible) visible
  WHERE NULLIF(principal_issuer, ''::text) IS NOT NULL AND NULLIF(principal_subject, ''::text) IS NOT NULL
  GROUP BY application_id, principal_issuer, principal_subject;$function$;

CREATE OR REPLACE FUNCTION orgmaster_core.read_portal_pdm_v4_for_principal_v1(p_principal text)
 RETURNS SETOF orgmaster_contract.v_ai_pdm_principal_effective_grants_v4
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$ WITH active_batch AS (
         SELECT batch.id
           FROM orgmaster_core.persistence_authority authority
             JOIN orgmaster_core.persistence_batches batch ON batch.id = authority.active_batch_id AND batch.status = 'active'::text
          WHERE authority.singleton = true
        ), active_version AS (
         SELECT version.value AS version_payload
           FROM active_batch
             JOIN orgmaster_core.current_governance_input_v1 governance ON governance.batch_id = active_batch.id AND governance.artifact_kind = 'governance'::text AND governance.artifact_key = 'orgmaster-governance.v3.json'::text
             CROSS JOIN LATERAL jsonb_array_elements(
                CASE
                    WHEN jsonb_typeof(governance.payload -> 'publishedVersions'::text) = 'array'::text THEN governance.payload -> 'publishedVersions'::text
                    ELSE '[]'::jsonb
                END) version(value)
          WHERE (version.value ->> 'id'::text) = (governance.payload ->> 'activePolicyVersionId'::text) AND (version.value ->> 'kind'::text) = 'assignment-governance-v3'::text
        ), current_workspace AS (
         SELECT workspace.payload AS workspace_payload
           FROM active_batch
             JOIN orgmaster_core.persistence_artifacts manifest ON manifest.batch_id = active_batch.id AND manifest.artifact_kind = 'workspace-manifest'::text AND manifest.artifact_key = 'orgmaster-workspace.v1.json'::text
             JOIN orgmaster_core.persistence_artifacts workspace ON workspace.batch_id = active_batch.id AND workspace.artifact_kind = 'workspace-version'::text AND workspace.artifact_key = (('orgmaster-versions/'::text || (manifest.payload ->> 'currentVersionId'::text)) || '.json'::text)
          WHERE (workspace.payload ->> 'kind'::text) = 'document'::text AND TRIM(BOTH FROM workspace.canonical_sha256) ~ '^[a-f0-9]{64}$'::text
        ), version_workspace AS (
         SELECT active_version.version_payload,
            current_workspace.workspace_payload
           FROM active_version
             CROSS JOIN current_workspace
        ), active_principals AS (
         SELECT typed.principal_id,
            min(typed.employee_id) AS employee_id,
            min(typed.account_type) AS account_type
           FROM orgmaster_core.read_ai_pdm_principal_accounts_v1(p_principal,NULL,NULL,false) typed
             JOIN orgmaster_core.principal_ownership_reservations owner ON owner.principal_id = typed.principal_id AND owner.employee_id = typed.employee_id AND owner.account_type = typed.account_type
          WHERE typed.principal_id IS NOT NULL AND typed.employee_id IS NOT NULL AND typed.account_type IS NOT NULL AND NOT (EXISTS ( SELECT 1
                   FROM orgmaster_core.principal_identity_reservations unresolved
                  WHERE unresolved.employee_id = typed.employee_id AND unresolved.principal_id IS NULL))
          GROUP BY typed.principal_id
         HAVING count(*) = count(DISTINCT ROW(typed.principal_issuer, typed.principal_subject)) AND count(DISTINCT typed.employee_id) = 1 AND count(DISTINCT typed.account_type) = 1 AND count(*) = (( SELECT count(*) AS count
                   FROM orgmaster_core.read_employee_mappings_at_v1(p_principal,CURRENT_TIMESTAMP,false) mapping
                  WHERE mapping.principal_id = typed.principal_id))
        ), direct_grants AS (
         SELECT version_workspace.version_payload,
            version_workspace.workspace_payload,
            assignment.value AS assignment_payload,
            assignment.value ->> 'employeeId'::text AS source_employee_id,
            assignment.value ->> 'employeeId'::text AS recipient_employee_id,
            'direct'::text AS grant_kind,
            NULL::text AS delegation_id,
            assignment.value ->> 'id'::text AS projected_assignment_id,
            assignment.value ->> 'validFrom'::text AS projected_valid_from,
            assignment.value ->> 'validTo'::text AS projected_valid_until
           FROM version_workspace
             CROSS JOIN LATERAL jsonb_array_elements(
                CASE
                    WHEN jsonb_typeof(version_workspace.version_payload #> '{policy,roleAssignments}'::text[]) = 'array'::text THEN version_workspace.version_payload #> '{policy,roleAssignments}'::text[]
                    ELSE '[]'::jsonb
                END) assignment(value)
        ), delegated_grants AS (
         SELECT version_workspace.version_payload,
            version_workspace.workspace_payload,
            source.value AS assignment_payload,
            source.value ->> 'employeeId'::text AS source_employee_id,
            delegation.value ->> 'toEmployeeId'::text AS recipient_employee_id,
            'delegated'::text AS grant_kind,
            delegation.value ->> 'id'::text AS delegation_id,
            delegation.value ->> 'id'::text AS projected_assignment_id,
            delegation.value ->> 'validFrom'::text AS projected_valid_from,
            delegation.value ->> 'validTo'::text AS projected_valid_until
           FROM version_workspace
             CROSS JOIN LATERAL jsonb_array_elements(
                CASE
                    WHEN jsonb_typeof(version_workspace.version_payload #> '{policy,roleDelegations}'::text[]) = 'array'::text THEN version_workspace.version_payload #> '{policy,roleDelegations}'::text[]
                    ELSE '[]'::jsonb
                END) delegation(value)
             JOIN LATERAL jsonb_array_elements(
                CASE
                    WHEN jsonb_typeof(version_workspace.version_payload #> '{policy,roleAssignments}'::text[]) = 'array'::text THEN version_workspace.version_payload #> '{policy,roleAssignments}'::text[]
                    ELSE '[]'::jsonb
                END) source(value) ON (source.value ->> 'id'::text) = (delegation.value ->> 'sourceAssignmentId'::text) AND (source.value ->> 'employeeId'::text) = (delegation.value ->> 'fromEmployeeId'::text) AND (source.value ->> 'roleId'::text) = (delegation.value ->> 'roleId'::text) AND (source.value ->> 'catalogVersion'::text) = (delegation.value ->> 'catalogVersion'::text) AND (source.value -> 'scope'::text) = (delegation.value -> 'scope'::text)
          WHERE (delegation.value ->> 'status'::text) = 'active'::text AND NULLIF(delegation.value ->> 'validFrom'::text, ''::text) IS NOT NULL AND NULLIF(delegation.value ->> 'validTo'::text, ''::text) IS NOT NULL AND ((delegation.value ->> 'validFrom'::text)::timestamp with time zone) <= CURRENT_TIMESTAMP AND ((delegation.value ->> 'validTo'::text)::timestamp with time zone) > CURRENT_TIMESTAMP
        ), grants AS (
         SELECT direct_grants.version_payload,
            direct_grants.workspace_payload,
            direct_grants.assignment_payload,
            direct_grants.source_employee_id,
            direct_grants.recipient_employee_id,
            direct_grants.grant_kind,
            direct_grants.delegation_id,
            direct_grants.projected_assignment_id,
            direct_grants.projected_valid_from,
            direct_grants.projected_valid_until
           FROM direct_grants
        UNION ALL
         SELECT delegated_grants.version_payload,
            delegated_grants.workspace_payload,
            delegated_grants.assignment_payload,
            delegated_grants.source_employee_id,
            delegated_grants.recipient_employee_id,
            delegated_grants.grant_kind,
            delegated_grants.delegation_id,
            delegated_grants.projected_assignment_id,
            delegated_grants.projected_valid_from,
            delegated_grants.projected_valid_until
           FROM delegated_grants
        ), valid_grants AS (
         SELECT grants.version_payload,
            grants.workspace_payload,
            grants.assignment_payload,
            grants.source_employee_id,
            grants.recipient_employee_id,
            grants.grant_kind,
            grants.delegation_id,
            grants.projected_assignment_id,
            grants.projected_valid_from,
            grants.projected_valid_until
           FROM grants
          WHERE (grants.assignment_payload ->> 'applicationId'::text) = 'ai-pdm'::text AND (grants.assignment_payload ->> 'status'::text) = 'active'::text AND NULLIF(grants.assignment_payload ->> 'id'::text, ''::text) IS NOT NULL AND NULLIF(grants.assignment_payload ->> 'employeeId'::text, ''::text) IS NOT NULL AND NULLIF(grants.assignment_payload ->> 'roleId'::text, ''::text) IS NOT NULL AND NULLIF(grants.assignment_payload ->> 'roleCodeSnapshot'::text, ''::text) IS NOT NULL AND NULLIF(grants.assignment_payload ->> 'catalogVersion'::text, ''::text) IS NOT NULL AND NULLIF(grants.assignment_payload ->> 'validFrom'::text, ''::text) IS NOT NULL AND ((grants.assignment_payload ->> 'validFrom'::text)::timestamp with time zone) <= CURRENT_TIMESTAMP AND ((grants.assignment_payload ->> 'validTo'::text) IS NULL OR ((grants.assignment_payload ->> 'validTo'::text)::timestamp with time zone) > CURRENT_TIMESTAMP) AND NULLIF(grants.projected_assignment_id, ''::text) IS NOT NULL AND NULLIF(grants.projected_valid_from, ''::text) IS NOT NULL AND grants.projected_valid_from::timestamp with time zone <= CURRENT_TIMESTAMP AND (grants.projected_valid_until IS NULL OR grants.projected_valid_until::timestamp with time zone > CURRENT_TIMESTAMP) AND ((grants.assignment_payload ->> 'basis'::text) = 'manual'::text AND jsonb_array_length(
                CASE
                    WHEN jsonb_typeof(grants.assignment_payload -> 'sources'::text) = 'array'::text THEN grants.assignment_payload -> 'sources'::text
                    ELSE '[]'::jsonb
                END) = 0 OR (grants.assignment_payload ->> 'basis'::text) = 'position_adoption'::text AND (EXISTS ( SELECT 1
                   FROM jsonb_array_elements(
                        CASE
                            WHEN jsonb_typeof(grants.assignment_payload -> 'sources'::text) = 'array'::text THEN grants.assignment_payload -> 'sources'::text
                            ELSE '[]'::jsonb
                        END) source(value)
                     JOIN LATERAL jsonb_array_elements(
                        CASE
                            WHEN jsonb_typeof(grants.workspace_payload #> '{state,positions}'::text[]) = 'array'::text THEN grants.workspace_payload #> '{state,positions}'::text[]
                            ELSE '[]'::jsonb
                        END) "position"(value) ON ("position".value ->> 'id'::text) = (source.value ->> 'positionId'::text) AND ("position".value ->> 'status'::text) = 'active'::text
                     JOIN LATERAL jsonb_array_elements(
                        CASE
                            WHEN jsonb_typeof(grants.workspace_payload #> '{state,assignments}'::text[]) = 'array'::text THEN grants.workspace_payload #> '{state,assignments}'::text[]
                            ELSE '[]'::jsonb
                        END) position_assignment(value) ON (position_assignment.value ->> 'id'::text) = (source.value ->> 'positionAssignmentId'::text) AND (position_assignment.value ->> 'positionId'::text) = (source.value ->> 'positionId'::text) AND (position_assignment.value ->> 'employeeId'::text) = grants.source_employee_id
                  WHERE NULLIF(position_assignment.value ->> 'validFrom'::text, ''::text) IS NOT NULL AND ((position_assignment.value ->> 'validFrom'::text)::timestamp with time zone) <= CURRENT_TIMESTAMP AND ((position_assignment.value ->> 'validTo'::text) IS NULL OR ((position_assignment.value ->> 'validTo'::text)::timestamp with time zone) > CURRENT_TIMESTAMP) AND (source.value ->> 'scopeKeySnapshot'::text) = (grants.assignment_payload #>> '{scope,value}'::text[]) AND ((source.value ->> 'scopeSource'::text) = 'jenfu_workspace'::text AND (grants.assignment_payload #>> '{scope,kind}'::text[]) = 'workspace'::text AND (grants.assignment_payload #>> '{scope,value}'::text[]) = 'company-jenfu'::text OR (source.value ->> 'scopeSource'::text) = 'fixed_project'::text AND (grants.assignment_payload #>> '{scope,kind}'::text[]) = 'project'::text AND NULLIF(grants.assignment_payload #>> '{scope,value}'::text[], ''::text) IS NOT NULL))))
        ), catalog_valid AS (
         SELECT valid_grants.version_payload,
            valid_grants.workspace_payload,
            valid_grants.assignment_payload,
            valid_grants.source_employee_id,
            valid_grants.recipient_employee_id,
            valid_grants.grant_kind,
            valid_grants.delegation_id,
            valid_grants.projected_assignment_id,
            valid_grants.projected_valid_from,
            valid_grants.projected_valid_until,
            catalog.stable_role_id,
            catalog.role_code,
            catalog.subject_kind AS catalog_subject_kind
           FROM valid_grants
             JOIN ai_pdm_contract.v_application_role_catalog_v1 catalog ON catalog.application_id = 'ai-pdm'::text AND catalog.stable_role_id = (valid_grants.assignment_payload ->> 'roleId'::text) AND catalog.role_code = (valid_grants.assignment_payload ->> 'roleCodeSnapshot'::text) AND catalog.assignable = true AND catalog.allowed_scope_kinds ? (valid_grants.assignment_payload #>> '{scope,kind}'::text[]) AND (valid_grants.grant_kind = 'direct'::text OR catalog.delegation_allowed = true)
          WHERE ((valid_grants.assignment_payload #>> '{scope,kind}'::text[]) = ANY (ARRAY['workspace'::text, 'project'::text, 'global'::text])) AND ((valid_grants.assignment_payload #>> '{scope,kind}'::text[]) = 'global'::text AND (valid_grants.assignment_payload #> '{scope,value}'::text[]) IS NULL OR (valid_grants.assignment_payload #>> '{scope,kind}'::text[]) <> 'global'::text AND NULLIF(valid_grants.assignment_payload #>> '{scope,value}'::text[], ''::text) IS NOT NULL) AND ((valid_grants.assignment_payload ->> 'roleId'::text) <> 'role-external-specialist'::text OR (valid_grants.assignment_payload #>> '{scope,kind}'::text[]) = 'project'::text AND (valid_grants.assignment_payload ->> 'validTo'::text) IS NOT NULL AND NULLIF(valid_grants.assignment_payload #>> '{metadata,sponsorEmployeeId}'::text[], ''::text) IS NOT NULL AND NULLIF(valid_grants.assignment_payload #>> '{metadata,reviewDueAt}'::text[], ''::text) IS NOT NULL)
        ), resolved AS (
         SELECT catalog_valid.version_payload,
            catalog_valid.workspace_payload,
            catalog_valid.assignment_payload,
            catalog_valid.source_employee_id,
            catalog_valid.recipient_employee_id,
            catalog_valid.grant_kind,
            catalog_valid.delegation_id,
            catalog_valid.projected_assignment_id,
            catalog_valid.projected_valid_from,
            catalog_valid.projected_valid_until,
            catalog_valid.stable_role_id,
            catalog_valid.role_code,
            catalog_valid.catalog_subject_kind,
            principal.principal_id,
            principal.employee_id
           FROM catalog_valid
             JOIN active_principals principal ON principal.employee_id = catalog_valid.recipient_employee_id AND (catalog_valid.grant_kind = 'delegated'::text AND catalog_valid.catalog_subject_kind = 'employee'::text AND (principal.account_type = ANY (ARRAY['human_personal'::text, 'human_privileged'::text])) OR catalog_valid.grant_kind = 'direct'::text AND (catalog_valid.assignment_payload ->> 'subjectKind'::text) = 'employee'::text AND (catalog_valid.assignment_payload -> 'targetPrincipalId'::text) = 'null'::jsonb AND catalog_valid.catalog_subject_kind = 'employee'::text AND (principal.account_type = ANY (ARRAY['human_personal'::text, 'human_privileged'::text])) OR catalog_valid.grant_kind = 'direct'::text AND (catalog_valid.assignment_payload ->> 'subjectKind'::text) = 'principal'::text AND (catalog_valid.assignment_payload ->> 'targetPrincipalId'::text) = principal.principal_id AND catalog_valid.catalog_subject_kind = 'principal'::text AND principal.account_type = 'human_privileged'::text)
        )
 SELECT 'jenfu.orgmaster.ai-pdm-principal-grants.v4'::text AS contract_version,
    version_payload ->> 'id'::text AS assignment_version_id,
    (version_payload ->> 'versionNumber'::text)::bigint AS assignment_version,
    projected_assignment_id AS assignment_id,
    grant_kind,
    delegation_id,
    'ai-pdm'::text AS application_id,
    principal_id,
    employee_id,
        CASE
            WHEN grant_kind = 'delegated'::text THEN 'employee'::text
            ELSE assignment_payload ->> 'subjectKind'::text
        END AS subject_kind,
        CASE
            WHEN grant_kind = 'delegated'::text THEN NULL::text
            ELSE assignment_payload ->> 'targetPrincipalId'::text
        END AS target_principal_id,
    stable_role_id,
    role_code,
    assignment_payload ->> 'catalogVersion'::text AS catalog_version,
    assignment_payload #>> '{scope,kind}'::text[] AS scope_kind,
    assignment_payload #>> '{scope,value}'::text[] AS scope_key,
    projected_valid_from::timestamp with time zone AS valid_from,
    projected_valid_until::timestamp with time zone AS valid_until,
    (version_payload ->> 'publishedAt'::text)::timestamp with time zone AS published_at
   FROM resolved;$function$;

CREATE OR REPLACE FUNCTION orgmaster_core.current_fms_authority_v2(p_principal text,p_all boolean)
 RETURNS SETOF orgmaster_contract.v_fms_authority_v2
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$ WITH active_batch AS (
         SELECT batch.id
           FROM orgmaster_core.persistence_authority authority
             JOIN orgmaster_core.persistence_batches batch ON batch.id = authority.active_batch_id AND batch.status = 'active'::text
          WHERE authority.singleton = true
        ), governance AS (
         SELECT artifact.payload,
            TRIM(BOTH FROM artifact.canonical_sha256) AS governance_revision
           FROM active_batch
             JOIN orgmaster_core.current_governance_input_v1 artifact ON artifact.batch_id = active_batch.id AND artifact.artifact_kind = 'governance'::text AND artifact.artifact_key = 'orgmaster-governance.v3.json'::text
        ), active_version AS (
         SELECT version.value AS payload,
            governance.governance_revision
           FROM governance
             CROSS JOIN LATERAL jsonb_array_elements(
                CASE
                    WHEN jsonb_typeof(governance.payload -> 'publishedVersions'::text) = 'array'::text THEN governance.payload -> 'publishedVersions'::text
                    ELSE '[]'::jsonb
                END) version(value)
          WHERE (version.value ->> 'id'::text) = (governance.payload ->> 'activePolicyVersionId'::text) AND (version.value ->> 'kind'::text) = 'assignment-governance-v3'::text
        ), current_workspace AS (
         SELECT manifest.payload ->> 'currentVersionId'::text AS workspace_version_id,
            workspace.payload,
            TRIM(BOTH FROM workspace.canonical_sha256) AS workspace_revision
           FROM active_batch
             JOIN orgmaster_core.persistence_artifacts manifest ON manifest.batch_id = active_batch.id AND manifest.artifact_kind = 'workspace-manifest'::text AND manifest.artifact_key = 'orgmaster-workspace.v1.json'::text
             JOIN orgmaster_core.persistence_artifacts workspace ON workspace.batch_id = active_batch.id AND workspace.artifact_kind = 'workspace-version'::text AND workspace.artifact_key = (('orgmaster-versions/'::text || (manifest.payload ->> 'currentVersionId'::text)) || '.json'::text)
          WHERE (workspace.payload ->> 'kind'::text) = 'document'::text AND TRIM(BOTH FROM workspace.canonical_sha256) ~ '^[a-f0-9]{64}$'::text
        ), current_workspace_employees AS (
         SELECT employee.value ->> 'id'::text AS employee_id
           FROM current_workspace workspace
             CROSS JOIN LATERAL jsonb_array_elements(
                CASE
                    WHEN jsonb_typeof(workspace.payload #> '{state,employees}'::text[]) = 'array'::text THEN workspace.payload #> '{state,employees}'::text[]
                    ELSE '[]'::jsonb
                END) employee(value)
          WHERE (employee.value ->> 'status'::text) = 'active'::text
        ), fms_catalog AS (
         SELECT catalog.value AS payload,
            active_version.payload AS version_payload,
            active_version.governance_revision
           FROM active_version
             CROSS JOIN LATERAL jsonb_array_elements(
                CASE
                    WHEN jsonb_typeof(active_version.payload -> 'externalRoleCatalogs'::text) = 'array'::text THEN active_version.payload -> 'externalRoleCatalogs'::text
                    ELSE '[]'::jsonb
                END) catalog(value)
          WHERE (catalog.value ->> 'applicationId'::text) = 'financial-management-system'::text AND (catalog.value ->> 'sourceKind'::text) = 'application-contract'::text AND (catalog.value ->> 'validationState'::text) = 'valid'::text AND (catalog.value ->> 'effectState'::text) = 'not-synchronized'::text AND (catalog.value ->> 'contentSha256'::text) ~ '^[a-f0-9]{64}$'::text AND (catalog.value ->> 'artifactSha256'::text) ~ '^[a-f0-9]{64}$'::text AND NULLIF(catalog.value ->> 'publishedByPrincipalId'::text, ''::text) IS NOT NULL AND NULLIF(catalog.value ->> 'publishedByEmployeeId'::text, ''::text) IS NOT NULL
        ), published_fms_catalogs AS (
         SELECT c.value AS payload FROM governance g
         CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(g.payload->'catalogHistory')='array'
           THEN g.payload->'catalogHistory' ELSE '[]'::jsonb END) c(value)
        ), typed_principals AS (
         SELECT account.principal_id,
            max(account.employee_id) AS employee_id,
            max(account.account_type) AS account_type,
            max(account.mapping_version)::text AS principal_binding_version
           FROM (
             SELECT * FROM orgmaster_core.read_ai_pdm_principal_accounts_v1(p_principal,NULL,NULL,false) WHERE NOT p_all
             UNION ALL
             SELECT * FROM orgmaster_contract.v_active_principal_accounts_v1 WHERE p_all
           ) account
             JOIN current_workspace_employees employee ON employee.employee_id = account.employee_id
          WHERE account.employee_status = 'active'::text AND (account.account_type = ANY (ARRAY['human_personal'::text, 'human_privileged'::text])) AND account.principal_id IS NOT NULL AND account.employee_id IS NOT NULL
          GROUP BY account.principal_id
         HAVING count(*) = 1 AND count(DISTINCT account.employee_id) = 1 AND count(DISTINCT account.account_type) = 1 AND count(DISTINCT ROW(account.principal_issuer, account.principal_subject)) = 1 AND count(DISTINCT account.mapping_version) = 1
        ), valid_assignments AS (
         SELECT principal_1.principal_id,
            principal_1.employee_id,
            principal_1.principal_binding_version,
            version.payload AS version_payload,
            version.governance_revision,
            workspace.workspace_version_id,
            workspace.workspace_revision,
            catalog.payload AS catalog_payload,
            assignment.value AS assignment_payload,
            authoring.content_sha256 AS authoring_catalog_sha256
           FROM active_version version
             JOIN current_workspace workspace ON true
             JOIN fms_catalog catalog ON catalog.version_payload = version.payload
             CROSS JOIN LATERAL jsonb_array_elements(
                CASE
                    WHEN jsonb_typeof(version.payload #> '{policy,roleAssignments}'::text[]) = 'array'::text THEN version.payload #> '{policy,roleAssignments}'::text[]
                    ELSE '[]'::jsonb
                END) assignment(value)
             JOIN typed_principals principal_1 ON principal_1.employee_id = (assignment.value ->> 'employeeId'::text) AND (principal_1.account_type = ANY (ARRAY['human_personal'::text, 'human_privileged'::text]))
             LEFT JOIN LATERAL ( SELECT max(historical.payload ->> 'contentSha256'::text) AS content_sha256
                   FROM published_fms_catalogs historical
                  WHERE (historical.payload ->> 'catalogVersion'::text) = COALESCE(assignment.value ->> 'authoringCatalogVersion'::text, assignment.value ->> 'catalogVersion'::text)
                 HAVING count(DISTINCT historical.payload ->> 'contentSha256'::text) = 1) authoring ON true
          WHERE (assignment.value ->> 'applicationId'::text) = 'financial-management-system'::text AND (assignment.value ->> 'status'::text) = 'active'::text AND (assignment.value ->> 'subjectKind'::text) = 'employee'::text AND (assignment.value ->> 'targetPrincipalId'::text) IS NULL AND (assignment.value #>> '{scope,kind}'::text[]) = 'workspace'::text AND (assignment.value #>> '{scope,value}'::text[]) = 'company-jenfu'::text AND NULLIF(assignment.value ->> 'id'::text, ''::text) IS NOT NULL AND NULLIF(assignment.value ->> 'roleId'::text, ''::text) IS NOT NULL AND NULLIF(assignment.value ->> 'validFrom'::text, ''::text) IS NOT NULL AND ((assignment.value ->> 'validFrom'::text)::timestamp with time zone) <= CURRENT_TIMESTAMP AND ((assignment.value ->> 'validTo'::text) IS NULL OR ((assignment.value ->> 'validTo'::text)::timestamp with time zone) > CURRENT_TIMESTAMP) AND ((assignment.value ->> 'catalogVersion'::text) = (catalog.payload ->> 'catalogVersion'::text) OR (EXISTS ( SELECT 1
                   FROM jsonb_array_elements(
                        CASE
                            WHEN jsonb_typeof(catalog.payload -> 'roles'::text) = 'array'::text THEN catalog.payload -> 'roles'::text
                            ELSE '[]'::jsonb
                        END) role(value)
                  WHERE (role.value ->> 'stableRoleId'::text) = (assignment.value ->> 'roleId'::text) AND (role.value ->> 'assignmentPolicy'::text) = 'existing_only'::text)) AND authoring.content_sha256 IS NOT NULL) AND authoring.content_sha256 IS NOT NULL AND COALESCE(assignment.value ->> 'authoringCatalogSha256'::text, authoring.content_sha256) = authoring.content_sha256 AND authoring.content_sha256 ~ '^[a-f0-9]{64}$'::text AND (EXISTS ( SELECT 1
                   FROM jsonb_array_elements(
                        CASE
                            WHEN jsonb_typeof(catalog.payload -> 'roles'::text) = 'array'::text THEN catalog.payload -> 'roles'::text
                            ELSE '[]'::jsonb
                        END) role(value)
                  WHERE (role.value ->> 'stableRoleId'::text) = (assignment.value ->> 'roleId'::text) AND (role.value ->> 'status'::text) = 'active'::text AND (role.value ->> 'subjectKind'::text) = 'employee'::text AND (role.value ->> 'assignmentTier'::text) = 'app_admin'::text AND (role.value -> 'allowedScopeKinds'::text) ? 'workspace'::text))
        ), valid_grants AS (
         SELECT principal_1.principal_id,
            principal_1.employee_id,
            principal_1.principal_binding_version,
            version.payload AS version_payload,
            version.governance_revision,
            workspace.workspace_version_id,
            workspace.workspace_revision,
            catalog.payload AS catalog_payload,
            grant_row.value AS grant_payload
           FROM active_version version
             JOIN current_workspace workspace ON true
             JOIN fms_catalog catalog ON catalog.version_payload = version.payload
             CROSS JOIN LATERAL jsonb_array_elements(
                CASE
                    WHEN jsonb_typeof(version.payload #> '{policy,managementGrants}'::text[]) = 'array'::text THEN version.payload #> '{policy,managementGrants}'::text[]
                    ELSE '[]'::jsonb
                END) grant_row(value)
             JOIN typed_principals principal_1 ON principal_1.principal_id = (grant_row.value ->> 'principalId'::text) AND principal_1.employee_id = (grant_row.value ->> 'employeeId'::text)
          WHERE (grant_row.value ->> 'applicationId'::text) = 'financial-management-system'::text AND (grant_row.value ->> 'status'::text) = 'active'::text AND NULLIF(grant_row.value ->> 'id'::text, ''::text) IS NOT NULL AND ((grant_row.value ->> 'capability'::text) = ANY (ARRAY['financial-management-system.catalog.read'::text, 'financial-management-system.catalog.edit'::text, 'financial-management-system.catalog.publish'::text, 'financial-management-system.catalog.import'::text, 'financial-management-system.catalog.activate'::text, 'financial-management-system.workflow.read'::text, 'financial-management-system.workflow.edit'::text, 'financial-management-system.workflow.publish'::text, 'financial-management-system.workflow.activate'::text, 'financial-management-system.workflow.reassign'::text])) AND NULLIF(grant_row.value ->> 'validFrom'::text, ''::text) IS NOT NULL AND ((grant_row.value ->> 'validFrom'::text)::timestamp with time zone) <= CURRENT_TIMESTAMP AND ((grant_row.value ->> 'validTo'::text) IS NULL OR ((grant_row.value ->> 'validTo'::text)::timestamp with time zone) > CURRENT_TIMESTAMP)
        ), authority_principals AS (
         SELECT DISTINCT ON (source.principal_id, source.employee_id) source.principal_id,
            source.employee_id,
            source.principal_binding_version,
            source.version_payload,
            source.governance_revision,
            source.workspace_version_id,
            source.workspace_revision,
            source.catalog_payload
           FROM ( SELECT valid_assignments.principal_id,
                    valid_assignments.employee_id,
                    valid_assignments.principal_binding_version,
                    valid_assignments.version_payload,
                    valid_assignments.governance_revision,
                    valid_assignments.workspace_version_id,
                    valid_assignments.workspace_revision,
                    valid_assignments.catalog_payload
                   FROM valid_assignments
                UNION ALL
                 SELECT valid_grants.principal_id,
                    valid_grants.employee_id,
                    valid_grants.principal_binding_version,
                    valid_grants.version_payload,
                    valid_grants.governance_revision,
                    valid_grants.workspace_version_id,
                    valid_grants.workspace_revision,
                    valid_grants.catalog_payload
                   FROM valid_grants) source
          ORDER BY source.principal_id, source.employee_id
        )
 SELECT 'jenfu.orgmaster.fms-authority.v2'::text AS contract_version,
    'a7a12188c7b1bb1860f008edfca1abaced2fe3c4afa144c5457f1b5b83c571bb'::text AS manifest_hash,
    'financial-management-system'::text AS application_id,
    principal_id,
    employee_id,
    principal_binding_version,
    CURRENT_TIMESTAMP AS read_at,
    governance_revision,
    version_payload ->> 'id'::text AS assignment_version,
    workspace_version_id,
    workspace_revision,
    catalog_payload ->> 'catalogVersion'::text AS catalog_version,
    catalog_payload ->> 'contentSha256'::text AS catalog_content_sha256,
    catalog_payload ->> 'artifactSha256'::text AS catalog_artifact_sha256,
    COALESCE(( SELECT jsonb_agg(jsonb_build_object('principalId', assignment.principal_id, 'employeeId', assignment.employee_id, 'assignmentId', assignment.assignment_payload ->> 'id'::text, 'stableRoleId', assignment.assignment_payload ->> 'roleId'::text, 'scope', jsonb_build_object('kind', assignment.assignment_payload #>> '{scope,kind}'::text[], 'key', assignment.assignment_payload #>> '{scope,value}'::text[]), 'validFrom', assignment.assignment_payload ->> 'validFrom'::text, 'validUntil', assignment.assignment_payload ->> 'validTo'::text, 'revokedAt', NULL::unknown, 'catalogVersion', assignment.catalog_payload ->> 'catalogVersion'::text, 'catalogSha256', assignment.catalog_payload ->> 'contentSha256'::text, 'assignmentVersion', assignment.version_payload ->> 'id'::text, 'sourceAssignmentId', assignment.assignment_payload ->> 'id'::text, 'authoringCatalogVersion', COALESCE(assignment.assignment_payload ->> 'authoringCatalogVersion'::text, assignment.assignment_payload ->> 'catalogVersion'::text), 'authoringCatalogSha256', COALESCE(assignment.assignment_payload ->> 'authoringCatalogSha256'::text, assignment.authoring_catalog_sha256)) ORDER BY (assignment.assignment_payload ->> 'id'::text)) AS jsonb_agg
           FROM valid_assignments assignment
          WHERE assignment.principal_id = principal.principal_id AND assignment.employee_id = principal.employee_id), '[]'::jsonb) AS assignments,
    COALESCE(( SELECT jsonb_agg(jsonb_build_object('grantId', grant_row.grant_payload ->> 'id'::text, 'applicationId', grant_row.grant_payload ->> 'applicationId'::text, 'principalId', grant_row.grant_payload ->> 'principalId'::text, 'operation', replace(grant_row.grant_payload ->> 'capability'::text, 'financial-management-system.'::text, ''::text), 'revision', grant_row.governance_revision, 'validFrom', grant_row.grant_payload ->> 'validFrom'::text, 'validUntil', grant_row.grant_payload ->> 'validTo'::text) ORDER BY (grant_row.grant_payload ->> 'id'::text)) AS jsonb_agg
           FROM valid_grants grant_row
          WHERE grant_row.principal_id = principal.principal_id AND grant_row.employee_id = principal.employee_id), '[]'::jsonb) AS protected_grants
   FROM authority_principals principal;$function$;

REVOKE ALL ON FUNCTION orgmaster_core.current_fms_authority_v2(text,boolean) FROM PUBLIC;
CREATE OR REPLACE FUNCTION orgmaster_core.read_portal_fms_v2_for_principal_v1(p_principal text)
RETURNS SETOF orgmaster_contract.v_fms_authority_v2
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $fms$
  SELECT * FROM orgmaster_core.current_fms_authority_v2(p_principal,false);
$fms$;

-- Same v4 administration and protected-grant projection. Keep this internal
-- to the directory. Public FMS contracts retain their previous signatures.
CREATE FUNCTION orgmaster_core.current_directory_fms_v4()
RETURNS SETOF orgmaster_contract.v_fms_authority_v4
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $directory_fms$
 WITH governance AS (
         SELECT artifact.payload AS document,
            artifact.canonical_sha256 AS governance_revision
           FROM orgmaster_core.persistence_authority authority
             JOIN orgmaster_core.current_governance_input_v1 artifact ON artifact.batch_id = authority.active_batch_id AND artifact.artifact_key = 'orgmaster-governance.v3.json'::text
          WHERE authority.singleton
        ), publication AS (
         SELECT version.value,
            governance.governance_revision
           FROM governance
             CROSS JOIN LATERAL jsonb_array_elements(governance.document -> 'publishedVersions'::text) version(value)
          WHERE (version.value ->> 'id'::text) = (governance.document ->> 'activePolicyVersionId'::text)
        ), catalog AS (
         SELECT entry.value AS payload
           FROM publication
             CROSS JOIN LATERAL jsonb_array_elements(publication.value -> 'externalRoleCatalogs'::text) entry(value)
          WHERE (entry.value ->> 'applicationId'::text) = 'financial-management-system'::text AND (entry.value ->> 'validationState'::text) = 'valid'::text
        ), base AS (
         SELECT v_fms_authority_v2.contract_version,
            v_fms_authority_v2.manifest_hash,
            v_fms_authority_v2.application_id,
            v_fms_authority_v2.principal_id,
            v_fms_authority_v2.employee_id,
            v_fms_authority_v2.principal_binding_version,
            v_fms_authority_v2.read_at,
            v_fms_authority_v2.governance_revision,
            v_fms_authority_v2.assignment_version,
            v_fms_authority_v2.workspace_version_id,
            v_fms_authority_v2.workspace_revision,
            v_fms_authority_v2.catalog_version,
            v_fms_authority_v2.catalog_content_sha256,
            v_fms_authority_v2.catalog_artifact_sha256,
            v_fms_authority_v2.assignments,
            v_fms_authority_v2.protected_grants
           FROM orgmaster_core.current_fms_authority_v2(NULL,true) v_fms_authority_v2
        ), administrators AS (
         SELECT (grant_row.value ->> 'id'::text)::uuid AS grant_id,
            grant_row.value ->> 'principalId'::text AS principal_id,
            grant_row.value ->> 'employeeId'::text AS employee_id,
            (grant_row.value ->> 'validFrom'::text)::timestamp with time zone AS valid_from,
            NULLIF(grant_row.value ->> 'validTo'::text, ''::text)::timestamp with time zone AS valid_until,
            (publication.value #>> '{policy,administration,version}'::text[])::bigint AS administration_version,
            grant_row.value #>> '{catalogBinding,catalogVersion}'::text[] AS catalog_version,
            grant_row.value #>> '{catalogBinding,contentSha256}'::text[] AS catalog_content_sha256,
            grant_row.value #>> '{catalogBinding,stableRoleId}'::text[] AS stable_role_id,
            grant_row.value #>> '{catalogBinding,roleDefinitionHash}'::text[] AS role_definition_hash,
            typed.mapping_version::text AS principal_binding_version,
            publication.value AS publication,
            catalog.payload AS catalog,
            employee.workspace_revision,
            employee.workspace_version_id,
            publication.governance_revision
           FROM publication
             CROSS JOIN LATERAL jsonb_array_elements(publication.value #> '{policy,administration,grants}'::text[]) grant_row(value)
             JOIN LATERAL ( SELECT min(typed_1.mapping_version) AS mapping_version
                   FROM orgmaster_core.read_ai_pdm_principal_accounts_v1(grant_row.value->>'principalId',NULL,NULL,false) typed_1
                  WHERE typed_1.principal_id = (grant_row.value ->> 'principalId'::text) AND typed_1.employee_id = (grant_row.value ->> 'employeeId'::text)
                 HAVING count(DISTINCT typed_1.employee_id) = 1 AND count(DISTINCT typed_1.account_type) = 1) typed ON true
             JOIN orgmaster_core.v_current_workspace_employees_v1 employee ON employee.employee_id = (grant_row.value ->> 'employeeId'::text) AND employee.employee_status = 'active'::text
             CROSS JOIN catalog
          WHERE (grant_row.value ->> 'roleCode'::text) = 'application_system_admin'::text AND (grant_row.value ->> 'applicationId'::text) = 'financial-management-system'::text AND (grant_row.value ->> 'status'::text) = 'active'::text AND ((grant_row.value ->> 'validFrom'::text)::timestamp with time zone) <= CURRENT_TIMESTAMP AND ((grant_row.value ->> 'validTo'::text) IS NULL OR ((grant_row.value ->> 'validTo'::text)::timestamp with time zone) > CURRENT_TIMESTAMP) AND ((grant_row.value #>> '{catalogBinding,catalogVersion}'::text[]) = 'financial-management-system.administration.2026-11-08.v1'::text AND (grant_row.value #>> '{catalogBinding,contentSha256}'::text[]) = 'c7c3f66834213b986dd02b9eb6c785c1c4a9d27f7df1d41c8481bcfd116a392d'::text AND (grant_row.value #>> '{catalogBinding,stableRoleId}'::text[]) = 'fms-full-catalog-administration'::text AND (grant_row.value #>> '{catalogBinding,roleDefinitionHash}'::text[]) = 'c7c3f66834213b986dd02b9eb6c785c1c4a9d27f7df1d41c8481bcfd116a392d'::text OR (grant_row.value -> 'catalogBinding'::text) = '{"stableRoleId": "fms-full-catalog-administration", "contentSha256": "698500503ea4ae83c8e4faad3822af38335f926c1d1b24bf537d655e064dbb07", "catalogVersion": "financial-management-system.administration.2026-12-01.v2", "roleDefinitionHash": "698500503ea4ae83c8e4faad3822af38335f926c1d1b24bf537d655e064dbb07"}'::jsonb AND (grant_row.value ->> 'subjectKind'::text) = 'principal'::text AND (grant_row.value ->> 'basis'::text) = 'manual'::text AND (grant_row.value #>> '{scope,kind}'::text[]) = 'global'::text)
        ), principals AS (
         SELECT base_1.principal_id,
            base_1.employee_id
           FROM base base_1
        UNION
         SELECT administrators.principal_id,
            administrators.employee_id
           FROM administrators
        )
 SELECT 'jenfu.orgmaster.fms-authority.v4'::text AS contract_version,
    'c992970e8efab4b901d13a37bc151fe15adc198436087ab6bcde24acf649ee82'::text AS manifest_hash,
    'financial-management-system'::text AS application_id,
    principal.principal_id,
    principal.employee_id,
    COALESCE(base.principal_binding_version, admin.principal_binding_version) AS principal_binding_version,
    CURRENT_TIMESTAMP AS read_at,
    COALESCE(base.governance_revision, TRIM(BOTH FROM admin.governance_revision)) AS governance_revision,
    COALESCE(base.assignment_version, admin.publication ->> 'id'::text) AS assignment_version,
    COALESCE(base.workspace_version_id, admin.workspace_version_id) AS workspace_version_id,
    COALESCE(base.workspace_revision, admin.workspace_revision) AS workspace_revision,
    COALESCE(base.catalog_version, admin.catalog ->> 'catalogVersion'::text) AS catalog_version,
    COALESCE(base.catalog_content_sha256, admin.catalog ->> 'contentSha256'::text) AS catalog_content_sha256,
    COALESCE(base.catalog_artifact_sha256, admin.catalog ->> 'artifactSha256'::text) AS catalog_artifact_sha256,
    COALESCE(base.assignments, '[]'::jsonb) AS assignments,
    COALESCE(( SELECT jsonb_agg(grant_row.value) AS jsonb_agg
           FROM jsonb_array_elements(COALESCE(base.protected_grants, '[]'::jsonb)) grant_row(value)
          WHERE admin.grant_id IS NULL OR ((grant_row.value ->> 'operation'::text) <> ALL (ARRAY['catalog.read'::text, 'catalog.edit'::text, 'catalog.publish'::text, 'catalog.import'::text, 'catalog.activate'::text]))), '[]'::jsonb) ||
        CASE
            WHEN admin.grant_id IS NULL THEN '[]'::jsonb
            ELSE ( SELECT jsonb_agg(jsonb_build_object('grantId', (admin.grant_id::text || ':'::text) || operation.operation, 'applicationId', 'financial-management-system', 'principalId', admin.principal_id, 'operation', operation.operation, 'revision', admin.administration_version::text, 'validFrom', to_char((admin.valid_from AT TIME ZONE 'UTC'::text), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'::text), 'validUntil',
                    CASE
                        WHEN admin.valid_until IS NULL THEN NULL::text
                        ELSE to_char((admin.valid_until AT TIME ZONE 'UTC'::text), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'::text)
                    END)) AS jsonb_agg
               FROM unnest(ARRAY['catalog.read'::text, 'catalog.edit'::text, 'catalog.publish'::text, 'catalog.import'::text, 'catalog.activate'::text]) operation(operation))
        END AS protected_grants
   FROM principals principal
     LEFT JOIN base USING (principal_id, employee_id)
     LEFT JOIN administrators admin USING (principal_id, employee_id);
$directory_fms$;
REVOKE ALL ON FUNCTION orgmaster_core.current_directory_fms_v4() FROM PUBLIC;
COMMIT;
