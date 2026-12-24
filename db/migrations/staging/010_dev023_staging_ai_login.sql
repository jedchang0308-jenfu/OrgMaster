-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core, orgmaster_contract
-- contract-impact: staging-only login qualification and native AI sessions
-- compatibility: backward-compatible
-- governance-review: OrgMaster DEV-057 / Platform DEV-023
SET LOCAL ROLE jenfu_orgmaster_migrator;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';
DO $target$
BEGIN
  IF current_database() <> 'jenfu_stg'
    OR SESSION_USER::text <> 'dev010-stg-orgmaster-migrator@jenfu-platform-nonprod.iam'
    OR current_setting('server_version_num')::integer <> 170012
    OR shobj_description((SELECT oid FROM pg_database WHERE datname=current_database()), 'pg_database')
      IS DISTINCT FROM 'JENFU_ENVIRONMENT=staging;DEV=DEV-010;SLICE=N1C'
    OR NOT pg_has_role(SESSION_USER, 'jenfu_orgmaster_migrator', 'MEMBER')
    OR pg_has_role(SESSION_USER, 'jenfu_orgmaster_runtime', 'MEMBER')
  THEN RAISE EXCEPTION 'STAGING_AI_LOGIN_TARGET_INVALID'; END IF;
END;
$target$;

-- Ledger extension
ALTER TABLE orgmaster_core.staging_schema_migrations DROP CONSTRAINT staging_migration_name_pair_v9;
ALTER TABLE orgmaster_core.staging_schema_migrations ADD CONSTRAINT staging_migration_name_pair_v10 CHECK (
 (version='dev024-staging-orgmaster-001' AND name='001_dev024_first_admin_employee.sql') OR
 (version='dev024-staging-erp-admin-002' AND name='002_dev024_erp_administration_catalog.sql') OR
 (version='dev024-staging-lifecycle-003' AND name='003_dev024_staging_lifecycle_workloads.sql') OR
 (version='dev024-staging-relationship-fence-004' AND name='004_dev024_projed_relationship_statement_fence.sql') OR
 (version='dev024-staging-managed-readiness-005' AND name='005_dev024_staging_managed_readiness.sql') OR
 (version='dev024-staging-mainline-006' AND name='006_dev024_mainline_20261210.sql') OR
 (version='dev024-staging-catalog-007' AND name='007_dev024_legacy_system_catalog_repair.sql') OR
 (version='dev024-staging-erp-visibility-008' AND name='008_dev024_erp_portal_visibility.sql') OR
 (version='dev023-staging-app-readers-009' AND name='009_dev023_staging_app_readers.sql') OR
 (version='dev023-staging-ai-login-010' AND name='010_dev023_staging_ai_login.sql'));

-- 092_dev057_projet_scoped_principal_admission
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

GRANT EXECUTE ON FUNCTION orgmaster_contract.has_projed_active_employee_mapping_v1(text,text,text,text) TO jenfu_platform_runtime;

-- 119_dev057_identity_scoped_mappings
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
    -- STG keeps the active artifact, without the 115 materialized cache.
    -- Resolve precisely the same selected versions and competing identity links.
    SELECT l.link->>'principalId'
    FROM orgmaster_core.persistence_authority a
    JOIN orgmaster_core.persistence_batches batch ON a.active_batch_id=batch.id AND batch.status='active'
    JOIN orgmaster_core.persistence_artifacts art ON art.batch_id=batch.id
      AND art.artifact_key='orgmaster-governance.v3.json' AND art.artifact_kind='governance'
    CROSS JOIN LATERAL orgmaster_core.governance_versions_for_id_v1(
      art.payload->'publishedVersions',art.payload->>'activePolicyVersionId') v(value)
    CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(v.value#>'{policy,identityLinks}')='array'
      THEN v.value#>'{policy,identityLinks}' ELSE '[]'::jsonb END) l(link)
    WHERE a.singleton AND v.value->>'kind'='assignment-governance-v3'
      AND l.link->>'issuer'=p_issuer AND l.link->>'subject'=p_subject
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

-- 122_dev074_ai_native_sessions
CREATE TABLE orgmaster_core.ai_connection_barriers_v1 (
 connection_id uuid NOT NULL, generation bigint NOT NULL CHECK(generation>=0),
 revoked_at timestamptz NOT NULL DEFAULT clock_timestamp(), receipt_id uuid NOT NULL,
 PRIMARY KEY(connection_id,generation)
);
CREATE TABLE orgmaster_core.ai_app_sessions_v1 (
 token_hash text PRIMARY KEY CHECK(length(token_hash)=64),
 native_session_id uuid NOT NULL REFERENCES orgmaster_core.app_sessions(id),
 connection_id uuid NOT NULL, generation bigint NOT NULL CHECK(generation>=0),
 environment text NOT NULL, authorization_version text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX ai_app_sessions_connection_v1 ON orgmaster_core.ai_app_sessions_v1(connection_id,generation);
CREATE TABLE orgmaster_core.ai_operation_results_v1 (
 principal_id text NOT NULL, operation_id uuid NOT NULL,
 operation text NOT NULL, intent_hash text NOT NULL CHECK(length(intent_hash)=64),
 result jsonb NOT NULL, committed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(principal_id,operation_id)
);
REVOKE ALL ON orgmaster_core.ai_connection_barriers_v1,orgmaster_core.ai_app_sessions_v1,orgmaster_core.ai_operation_results_v1 FROM PUBLIC;
GRANT SELECT,INSERT ON orgmaster_core.ai_connection_barriers_v1,orgmaster_core.ai_app_sessions_v1,orgmaster_core.ai_operation_results_v1 TO jenfu_orgmaster_runtime;
-- A backend's pg_locks row alone cannot distinguish a retained session lock
-- from an xact lock. Only the lock-acquiring guard may stamp the current xid.
ALTER TABLE orgmaster_core.ai_app_sessions_v1 ADD COLUMN guard_transaction_id xid8;
REVOKE INSERT ON orgmaster_core.ai_app_sessions_v1 FROM jenfu_orgmaster_runtime;
GRANT INSERT(token_hash,native_session_id,connection_id,generation,environment,authorization_version,created_at)
 ON orgmaster_core.ai_app_sessions_v1 TO jenfu_orgmaster_runtime;
CREATE FUNCTION orgmaster_core.begin_ai_connection_guard_v1(p_token_hash text,p_connection uuid,p_generation bigint,p_environment text) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $guard$
BEGIN
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('orgmaster-ai-connection'),pg_catalog.hashtext(p_connection::text||':'||p_generation::text));
 IF EXISTS(SELECT 1 FROM orgmaster_core.ai_connection_barriers_v1 WHERE connection_id=p_connection AND generation=p_generation)
 THEN RAISE EXCEPTION 'AI_CONNECTION_REVOKED'; END IF;
 UPDATE orgmaster_core.ai_app_sessions_v1 ai SET guard_transaction_id=pg_catalog.pg_current_xact_id()
 FROM orgmaster_core.app_sessions native
 WHERE ai.token_hash=p_token_hash AND ai.connection_id=p_connection AND ai.generation=p_generation AND ai.environment=p_environment
 AND native.id=ai.native_session_id AND native.session_id_hash=ai.token_hash AND native.app_id='orgmaster';
 IF NOT FOUND THEN RAISE EXCEPTION 'IDENTITY_CONTEXT_REQUIRED'; END IF;
END; $guard$;
REVOKE ALL ON FUNCTION orgmaster_core.begin_ai_connection_guard_v1(text,uuid,bigint,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION orgmaster_core.begin_ai_connection_guard_v1(text,uuid,bigint,text) TO jenfu_orgmaster_runtime;

CREATE OR REPLACE FUNCTION orgmaster_core.assert_administration_session_v1(p_actor jsonb,p_principal text,p_recent boolean) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE session_row orgmaster_core.app_sessions%ROWTYPE; epoch record; ai_session orgmaster_core.ai_app_sessions_v1%ROWTYPE;
BEGIN
 IF p_actor->>'kind'<>'principal' THEN RAISE EXCEPTION 'IDENTITY_CONTEXT_REQUIRED'; END IF;
 SELECT * INTO STRICT session_row FROM orgmaster_core.app_sessions WHERE id=(p_actor->>'sessionId')::uuid AND app_id='orgmaster' FOR SHARE;
 IF session_row.revoked_at IS NOT NULL OR session_row.expires_at<=clock_timestamp() OR session_row.principal_id IS DISTINCT FROM p_principal
 OR session_row.session_schema_version<>2 OR session_row.epoch_kind<>'principal'
 OR session_row.principal_auth_epoch IS DISTINCT FROM (p_actor->>'principalAuthEpoch')::bigint
 OR session_row.authenticated_at IS DISTINCT FROM (p_actor->>'authenticatedAt')::timestamptz
 OR session_row.assurance_level IS DISTINCT FROM p_actor->>'assuranceLevel'
 OR NOT EXISTS(SELECT 1 FROM orgmaster_contract.v_active_principal_accounts_v1 account WHERE account.principal_id=session_row.principal_id AND account.employee_id=session_row.employee_id AND account.principal_issuer=session_row.identity_issuer AND account.principal_subject=session_row.identity_subject)
 THEN RAISE EXCEPTION 'IDENTITY_CONTEXT_REQUIRED'; END IF;

 SELECT * INTO ai_session FROM orgmaster_core.ai_app_sessions_v1 WHERE native_session_id=session_row.id;
 IF FOUND THEN
  -- Durable binding, never an issuer, actor label or caller-controlled setting.
  IF ai_session.token_hash IS DISTINCT FROM session_row.session_id_hash
    OR ai_session.guard_transaction_id IS DISTINCT FROM pg_catalog.pg_current_xact_id()
    OR (SELECT count(*) FROM orgmaster_core.ai_app_sessions_v1 WHERE native_session_id=session_row.id)<>1
  THEN RAISE EXCEPTION 'IDENTITY_CONTEXT_REQUIRED'; END IF;
  -- store.guard takes this two-key transaction lock BEFORE native authority and
  -- session locks. Here we only prove ownership; taking a lock here inverts that
  -- order. objsubid=2 distinguishes the two-int advisory-lock namespace.
  IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_locks held
    WHERE held.locktype='advisory' AND held.pid=pg_catalog.pg_backend_pid()
    AND held.database=(SELECT oid FROM pg_catalog.pg_database WHERE datname=pg_catalog.current_database())
    AND held.classid::bigint=(pg_catalog.hashtext('orgmaster-ai-connection')::bigint & 4294967295::bigint)
    AND held.objid::bigint=(pg_catalog.hashtext(ai_session.connection_id::text||':'||ai_session.generation::text)::bigint & 4294967295::bigint)
    AND held.objsubid=2 AND held.mode='ExclusiveLock' AND held.granted
    AND held.virtualtransaction=(SELECT own.virtualtransaction FROM pg_catalog.pg_locks own
      WHERE own.locktype='virtualxid' AND own.pid=pg_catalog.pg_backend_pid() AND own.mode='ExclusiveLock' AND own.granted LIMIT 1))
   OR EXISTS(SELECT 1 FROM orgmaster_core.ai_connection_barriers_v1 barrier
      WHERE barrier.connection_id=ai_session.connection_id AND barrier.generation=ai_session.generation)
  THEN RAISE EXCEPTION 'IDENTITY_CONTEXT_REQUIRED'; END IF;
 ELSE
  SELECT * INTO STRICT epoch FROM platform_contract.read_principal_auth_state_v3(p_principal);
  IF epoch.principal_id IS DISTINCT FROM p_principal OR epoch.auth_epoch IS DISTINCT FROM session_row.principal_auth_epoch OR(epoch.revoked_before IS NOT NULL AND session_row.authenticated_at<=epoch.revoked_before) THEN RAISE EXCEPTION 'IDENTITY_CONTEXT_REQUIRED'; END IF;
 END IF;
 IF p_recent AND session_row.assurance_level NOT IN('aal1','aal2') THEN RAISE EXCEPTION 'IDENTITY_CONTEXT_REQUIRED'; END IF;
END; $fn$;



-- 143_dev057_principal_login_eligibility
CREATE FUNCTION orgmaster_contract.read_principal_login_eligibility_v1(p_issuer text,p_subject text)
RETURNS TABLE(contract_version text,principal_issuer text,principal_subject text,
  principal_id text,principal_kind text,employee_id text,mapping_version bigint,
  employee_valid_until timestamptz,projed_revision bigint,observed_at timestamptz)
LANGUAGE plpgsql STABLE STRICT SECURITY DEFINER SET search_path=pg_catalog AS $reader$
DECLARE
  caller name:=COALESCE(NULLIF(current_setting('role'),'none'),session_user);
  candidate text;
BEGIN
  IF length(p_issuer) NOT BETWEEN 1 AND 255 OR length(p_subject) NOT BETWEEN 1 AND 255
    OR p_issuer<>btrim(p_issuer) OR p_subject<>btrim(p_subject)
    OR p_issuer~'[[:cntrl:]]' OR p_subject~'[[:cntrl:]]' THEN RETURN; END IF;
  IF NOT has_function_privilege(caller,'orgmaster_contract.read_active_principal_mappings_for_identity_v1(text,text)','EXECUTE')
    OR NOT has_table_privilege(caller,'orgmaster_contract.v_projed_principal_admissions_v1','SELECT')
    OR NOT has_function_privilege(caller,'orgmaster_contract.has_projed_active_employee_mapping_v1(text,text,text,text)','EXECUTE') THEN
    RAISE EXCEPTION 'LOGIN_SOURCE_ACCESS_REQUIRED' USING ERRCODE='42501';
  END IF;

  -- A provider collision cannot be resolved by preferring one source, even if
  -- one of the candidate owners currently has no employee qualification.
  SELECT min(c.principal_id) INTO candidate
    FROM orgmaster_core.mapping_principals_for_identity_v1(p_issuer,p_subject) c
    HAVING count(c.principal_id)=1;
  IF candidate IS NULL OR EXISTS (
    SELECT FROM orgmaster_core.principal_subjects_v2 pair
    WHERE pair.principal_issuer=p_issuer AND pair.principal_subject=p_subject
      AND pair.principal_id IS DISTINCT FROM candidate
  ) THEN RETURN; END IF;

  RETURN QUERY
  WITH mappings AS MATERIALIZED (
    SELECT m.* FROM orgmaster_contract.read_active_principal_mappings_for_identity_v1(p_issuer,p_subject) m
  ), admissions AS MATERIALIZED (
    SELECT a.* FROM orgmaster_contract.v_projed_principal_admissions_v1 a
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
          AND orgmaster_core.lifecycle_blocks_application_v1(d.event_id,t.principal_id,'projed'))
  )
  SELECT 'orgmaster.principal-login-eligibility.v1'::text,p_issuer,p_subject,candidate,
    COALESCE(o.principal_kind,'employee'),m.employee_id,m.mapping_version,
    CASE WHEN m.employee_id IS NOT NULL THEN r.valid_until END,a.mapping_revision,transaction_timestamp()
  FROM orgmaster_contract.read_principal_employee_relationship_v1(candidate) r
  LEFT JOIN orgmaster_core.principal_owners_v2 o ON o.principal_id=candidate
  LEFT JOIN mappings m ON true
  LEFT JOIN admissions a ON true
  WHERE r.contract_version='orgmaster.principal-employee-relationship.v1'
    AND r.principal_id=candidate AND r.status IN ('ACTIVE','NONE')
    AND (SELECT count(*) FROM mappings)<=1 AND (SELECT count(*) FROM admissions)<=1
    AND (m.principal_id IS NOT NULL OR a.principal_id IS NOT NULL)
    -- Employee-only legacy identities predate typed owners. Confirmed links
    -- never change the permanent kind or extend to an unverified alias.
    AND (m.principal_id IS NULL OR (
      m.contract_version='organization.active-principal.v1'
      AND m.principal_id=candidate AND m.employee_status='active' AND m.mapping_version>0
      AND r.status='ACTIVE' AND r.employee_id=m.employee_id
      AND (r.valid_until IS NULL OR r.valid_until>transaction_timestamp())
      AND (o.principal_kind IS DISTINCT FROM 'employee' OR o.employee_id=m.employee_id)));
END;
$reader$;
REVOKE ALL ON FUNCTION orgmaster_contract.read_principal_login_eligibility_v1(text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION orgmaster_contract.read_principal_login_eligibility_v1(text,text) TO jenfu_platform_runtime;
