-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core, orgmaster_contract
-- contract-impact: align staging with reviewed 2026-12-10 mainline
-- compatibility: additive
-- Previously applied ERP history is preserved.
-- governance-review: DEV-024 latest-mainline integration
SET LOCAL ROLE jenfu_orgmaster_migrator;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';
DO $target$
BEGIN
 IF current_database()<>'jenfu_stg'
  OR current_setting('server_version_num')::integer<>170010
  OR SESSION_USER::text<>'dev010-stg-orgmaster-migrator@jenfu-platform-nonprod.iam'
  OR shobj_description((SELECT oid FROM pg_database WHERE datname=current_database()),'pg_database')
     IS DISTINCT FROM 'JENFU_ENVIRONMENT=staging;DEV=DEV-010;SLICE=N1C'
 THEN RAISE EXCEPTION 'STAGING_MAINLINE_TARGET_INVALID'; END IF;
END $target$;
ALTER TABLE orgmaster_core.staging_schema_migrations DROP CONSTRAINT staging_migration_name_pair_v5;
ALTER TABLE orgmaster_core.staging_schema_migrations ADD CONSTRAINT staging_migration_name_pair_v6 CHECK (

 (version='dev024-staging-orgmaster-001' AND name='001_dev024_first_admin_employee.sql') OR
 (version='dev024-staging-erp-admin-002' AND name='002_dev024_erp_administration_catalog.sql') OR
 (version='dev024-staging-lifecycle-003' AND name='003_dev024_staging_lifecycle_workloads.sql') OR
 (version='dev024-staging-relationship-fence-004' AND name='004_dev024_projed_relationship_statement_fence.sql') OR
 (version='dev024-staging-managed-readiness-005' AND name='005_dev024_staging_managed_readiness.sql') OR
 (version='dev024-staging-mainline-006' AND name='006_dev024_mainline_20261210.sql'));

-- Exact reviewed owner body from 090_dev057_unified_pdm_qualification.sql
-- source-sha256 9e53da24dbfa193b8c4fbc20a24573b96115c6da157fbf3dc74e358be4f4cb93
SET LOCAL ROLE jenfu_orgmaster_migrator;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

-- Freeze the native source adapter, not another editable identity registry.
-- Live and temporal callers below use one evaluator with an explicit time.
DO $native$
DECLARE body text := pg_get_viewdef('orgmaster_contract.v_active_principal_mappings_v1'::regclass,true);
BEGIN
  IF strpos(body,'managed_daily_identities')=0 OR strpos(body,'CURRENT_TIMESTAMP')=0 THEN
    RAISE EXCEPTION 'UNIFIED_PDM_MAPPING_PREDECESSOR_DRIFT';
  END IF;
  body := replace(body,'CURRENT_TIMESTAMP','p_at');
  body := regexp_replace(body,'delivery.status\s*<>\s*''completed''(::text)?',
    'NOT p_publication AND delivery.status <> ''completed''','g');
  EXECUTE 'CREATE FUNCTION orgmaster_core.read_native_employee_mappings_at_v1(p_at timestamptz,p_publication boolean)
    RETURNS SETOF orgmaster_contract.v_active_principal_mappings_v1
    LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS ' || quote_literal(body);
END;
$native$;

CREATE FUNCTION orgmaster_core.read_employee_mapping_candidates_v1(
  p_principal text,p_at timestamptz,p_publication boolean DEFAULT false
) RETURNS TABLE(contract_version text,principal_issuer text,principal_subject text,
  principal_id text,employee_id text,employee_status text,mapping_version bigint,
  published_at timestamptz,relationship_source text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $candidates$
  SELECT native.*, 'CENTRAL'::text
  FROM orgmaster_core.read_native_employee_mappings_at_v1(p_at,p_publication) native
  WHERE p_principal IS NULL OR native.principal_id=p_principal
  UNION ALL
  SELECT 'organization.active-principal.v1',pair.principal_issuer,pair.principal_subject,
    link.principal_id,link.employee_id,employee.employee_status,link.revision,
    link.updated_at,'CONFIRMED_LINK'
  FROM orgmaster_core.projed_employee_links_v1 link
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
  WHERE link.status='active' AND (p_principal IS NULL OR link.principal_id=p_principal)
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
$candidates$;

CREATE FUNCTION orgmaster_core.read_employee_mappings_at_v1(
  p_principal text,p_at timestamptz,p_publication boolean DEFAULT false
) RETURNS SETOF orgmaster_contract.v_active_principal_mappings_v1
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $mappings$
  WITH candidates AS MATERIALIZED (
    SELECT * FROM orgmaster_core.read_employee_mapping_candidates_v1(p_principal,p_at,p_publication)
  ), unambiguous AS (
    SELECT principal_id FROM candidates GROUP BY principal_id HAVING count(DISTINCT employee_id)=1
  )
  SELECT DISTINCT ON (candidate.principal_id,candidate.principal_issuer,candidate.principal_subject)
    candidate.contract_version,candidate.principal_issuer,candidate.principal_subject,
    candidate.principal_id,candidate.employee_id,candidate.employee_status,
    candidate.mapping_version,candidate.published_at
  FROM candidates candidate JOIN unambiguous USING(principal_id)
  ORDER BY candidate.principal_id,candidate.principal_issuer,candidate.principal_subject,
    (candidate.relationship_source='CENTRAL') DESC,candidate.mapping_version DESC,candidate.published_at DESC;
$mappings$;

-- The original Principal and provider pairs remain immutable. A verified
-- employment relationship supplies Employee, without transferring ownership.
CREATE FUNCTION orgmaster_contract.read_active_principal_mappings_v2()
RETURNS SETOF orgmaster_contract.v_active_principal_mappings_v1
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $current$
  SELECT * FROM orgmaster_core.read_employee_mappings_at_v1(NULL,CURRENT_TIMESTAMP,false);
$current$;
CREATE OR REPLACE VIEW orgmaster_contract.v_active_principal_mappings_v1
WITH(security_barrier=true) AS
SELECT * FROM orgmaster_contract.read_active_principal_mappings_v2();

CREATE OR REPLACE FUNCTION orgmaster_contract.read_principal_employee_relationship_v1(p_principal text)
RETURNS TABLE(contract_version text,principal_id text,employee_id text,status text,
  relationship_source text,revision bigint,valid_until timestamptz,observed_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $relationship$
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
    JOIN orgmaster_core.persistence_artifacts artifact ON artifact.batch_id=authority.active_batch_id
      AND artifact.artifact_key='orgmaster-governance.v3.json'
    CROSS JOIN LATERAL jsonb_array_elements(artifact.payload->'publishedVersions') version(value)
    CROSS JOIN LATERAL jsonb_array_elements(version.value#>'{policy,identityLinks}') link(value)
    CROSS JOIN LATERAL (VALUES ((link.value->>'validFrom')::timestamptz),
      ((link.value->>'validTo')::timestamptz)) boundary(at)
    WHERE authority.singleton AND version.value->>'id'=artifact.payload->>'activePolicyVersionId'
      AND link.value->>'principalId'=p_principal AND link.value->>'status'='active'
      AND boundary.at>CURRENT_TIMESTAMP
  )
  SELECT 'orgmaster.principal-employee-relationship.v1',p_principal,
    CASE WHEN summary.count=1 THEN summary.employee_id END,
    CASE WHEN summary.count=1 THEN 'ACTIVE' WHEN summary.count=0 THEN 'NONE' ELSE 'CONFLICT' END,
    CASE WHEN summary.count=1 THEN summary.source END,summary.revision,
    CASE WHEN summary.count=1 THEN deadlines.valid_until END,transaction_timestamp()
  FROM summary CROSS JOIN deadlines;
$relationship$;

-- A subsystem switch cannot terminate central employment. Retain the existing
-- one-way withdrawal on actual Directory/employee loss, using central facts.
DROP TRIGGER projed_employee_admission_loss_v1 ON orgmaster_core.projed_principal_admissions;
CREATE OR REPLACE FUNCTION orgmaster_core.invalidate_ineligible_projed_employee_links_v1() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $withdraw$
BEGIN
  UPDATE orgmaster_core.projed_employee_links_v1 link
    SET status='inactive',revision=link.revision+1,updated_at=clock_timestamp()
  WHERE link.status='active' AND NOT EXISTS(
    SELECT FROM orgmaster_core.read_employee_mapping_candidates_v1(link.principal_id,CURRENT_TIMESTAMP,false) candidate
    WHERE candidate.relationship_source='CONFIRMED_LINK' AND candidate.employee_id=link.employee_id);
  RETURN NULL;
END;
$withdraw$;

-- Replace the duplicate native mapping CTE inside the typed-account reader.
-- Its existing explicit account-admission rules remain; confirmed personal
-- owners use their immutable human_personal type and the same canonical map.
DO $accounts$
DECLARE body text:=pg_get_functiondef('orgmaster_core.read_ai_pdm_principal_accounts_v1(text,text,text,boolean)'::regprocedure);
  prefix text; suffix text;
BEGIN
  body:=replace(body,E'\r\n',E'\n');
  prefix:=split_part(body,'), workspace_employees AS MATERIALIZED (',1);
  suffix:=split_part(body,'), governance_account_types AS (',2);
  IF prefix=body OR suffix='' THEN RAISE EXCEPTION 'UNIFIED_PDM_ACCOUNTS_PREDECESSOR_DRIFT'; END IF;
  body:=prefix||'), mappings AS MATERIALIZED (
    SELECT * FROM orgmaster_core.read_employee_mappings_at_v1(p_principal_id,p_at,p_publication)
    WHERE p_all OR (p_principal_id IS NOT NULL AND principal_id=p_principal_id)
      OR (p_principal_id IS NULL AND principal_issuer=p_issuer AND principal_subject=p_subject)
  ), governance_account_types AS ('||suffix;
  body:=replace(body,'read_ai_pdm_principal_accounts_v1(p_principal_id text, p_issuer text, p_subject text, p_all boolean DEFAULT false)',
    'evaluate_pdm_accounts_v1(p_principal_id text,p_issuer text,p_subject text,p_all boolean,p_at timestamptz,p_publication boolean)');
  body:=replace(body,'CURRENT_TIMESTAMP','p_at');
  body:=replace(body,'governed.account_type) AS account_type',
    'governed.account_type,CASE WHEN owner.principal_kind=''personal'' THEN owner.account_type END) AS account_type');
  body:=replace(body,'FROM mappings mapping','FROM mappings mapping
    JOIN orgmaster_core.principal_owners_v2 owner ON owner.principal_id=mapping.principal_id
      AND (owner.principal_kind=''personal'' OR owner.employee_id=mapping.employee_id)');
  body:=replace(body,'WHERE managed.identity_record_id IS NOT NULL
   OR governed.account_type IS NOT NULL;',
    'WHERE (managed.identity_record_id IS NOT NULL OR governed.account_type IS NOT NULL OR owner.principal_kind=''personal'')
      AND (owner.principal_kind=''personal'' OR EXISTS (
        SELECT FROM orgmaster_core.principal_ownership_reservations reservation
        WHERE reservation.principal_id=mapping.principal_id AND reservation.employee_id=mapping.employee_id
          AND reservation.account_type=COALESCE(CASE WHEN managed.identity_record_id IS NOT NULL THEN ''human_personal'' END,governed.account_type)))
      AND NOT EXISTS(SELECT FROM orgmaster_core.principal_identity_reservations unresolved
        WHERE unresolved.employee_id=mapping.employee_id AND unresolved.principal_id IS NULL);');
  IF strpos(body,'evaluate_pdm_accounts_v1')=0 OR strpos(body,'OR owner.principal_kind')=0 THEN
    RAISE EXCEPTION 'UNIFIED_PDM_ACCOUNTS_REWRITE_INVALID';
  END IF;
  EXECUTE body;
END;
$accounts$;

CREATE OR REPLACE FUNCTION orgmaster_core.read_ai_pdm_principal_accounts_v1(
  p_principal_id text,p_issuer text,p_subject text,p_all boolean DEFAULT false
) RETURNS SETOF orgmaster_contract.v_active_principal_accounts_v1
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $accounts$
  SELECT * FROM orgmaster_core.evaluate_pdm_accounts_v1(p_principal_id,p_issuer,p_subject,p_all,CURRENT_TIMESTAMP,false);
$accounts$;
CREATE OR REPLACE FUNCTION orgmaster_core.read_ai_pdm_principal_accounts_at_v1(
  p_principal_id text,p_issuer text,p_subject text,p_all boolean,p_at timestamptz
) RETURNS SETOF orgmaster_contract.v_active_principal_accounts_v1
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $accounts$
  SELECT * FROM orgmaster_core.evaluate_pdm_accounts_v1(p_principal_id,p_issuer,p_subject,p_all,p_at,true);
$accounts$;
CREATE FUNCTION orgmaster_contract.read_active_principal_accounts_v2()
RETURNS SETOF orgmaster_contract.v_active_principal_accounts_v1
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $current$
  SELECT * FROM orgmaster_core.read_ai_pdm_principal_accounts_v1(NULL,NULL,NULL,true);
$current$;
CREATE OR REPLACE VIEW orgmaster_contract.v_active_principal_accounts_v1 WITH(security_barrier=true) AS
SELECT * FROM orgmaster_contract.read_active_principal_accounts_v2();

-- Functions referenced by a view still check caller EXECUTE privileges. Copy
-- only each existing view's SELECT grantees to its fixed-current-time reader;
-- private parameterized/time-travel evaluators remain inaccessible.
REVOKE ALL ON FUNCTION orgmaster_contract.read_active_principal_mappings_v2(),
  orgmaster_contract.read_active_principal_accounts_v2() FROM PUBLIC;
DO $view_acl$
DECLARE entry record; source_view text; reader text;
BEGIN
  FOREACH source_view IN ARRAY ARRAY['v_active_principal_mappings_v1','v_active_principal_accounts_v1'] LOOP
    reader:=CASE WHEN source_view='v_active_principal_mappings_v1' THEN 'read_active_principal_mappings_v2'
      ELSE 'read_active_principal_accounts_v2' END;
    FOR entry IN SELECT DISTINCT role.rolname FROM pg_class relation
      CROSS JOIN LATERAL aclexplode(relation.relacl) privilege
      JOIN pg_roles role ON role.oid=privilege.grantee
      WHERE relation.oid=('orgmaster_contract.'||source_view)::regclass AND privilege.privilege_type='SELECT'
    LOOP
      EXECUTE format('GRANT EXECUTE ON FUNCTION orgmaster_contract.%I() TO %I',reader,entry.rolname);
    END LOOP;
  END LOOP;
END;
$view_acl$;

-- One grant evaluator for live login, directory and publication timelines.
-- Public V5/V6 signatures stay adapters, with no independent eligibility path.
DO $grants$
DECLARE body text:=pg_get_functiondef('orgmaster_core.read_ai_pdm_principal_grants_v5(text,text,boolean)'::regprocedure);
  start_at integer; end_at integer;
BEGIN
  body:=replace(body,E'\r\n',E'\n');
  start_at:=strpos(body,'), mapping_counts AS MATERIALIZED (');
  end_at:=strpos(body,'), direct_grants AS (');
  IF start_at=0 OR end_at<=start_at THEN RAISE EXCEPTION 'UNIFIED_PDM_GRANTS_PREDECESSOR_DRIFT'; END IF;
  body:=substr(body,1,start_at-1)||'), active_principals AS (
    SELECT typed.principal_id,min(typed.employee_id) AS employee_id,min(typed.account_type) AS account_type
    FROM typed_accounts typed
    GROUP BY typed.principal_id
    HAVING count(*) BETWEEN 1 AND 2
      AND count(*)=count(DISTINCT (typed.principal_issuer,typed.principal_subject))
      AND count(DISTINCT typed.employee_id)=1 AND count(DISTINCT typed.account_type)=1
      AND count(*)=(SELECT count(*) FROM orgmaster_core.read_employee_mappings_at_v1(typed.principal_id,p_at,p_publication))
  '||substr(body,end_at);
  body:=replace(body,'read_ai_pdm_principal_grants_v5(p_principal_id text, p_employee_id text, p_all boolean)',
    'evaluate_pdm_grants_v1(p_principal_id text,p_employee_id text,p_all boolean,p_at timestamptz,p_publication boolean)');
  body:=replace(body,'read_ai_pdm_principal_accounts_v1(candidate_grant->>''principalId'',NULL,NULL)',
    'evaluate_pdm_accounts_v1(candidate_grant->>''principalId'',NULL,NULL,false,p_at,p_publication)');
  body:=replace(body,'read_ai_pdm_principal_accounts_v1(p_principal_id,NULL,NULL,p_all)',
    'evaluate_pdm_accounts_v1(p_principal_id,NULL,NULL,p_all,p_at,p_publication)');
  body:=replace(body,'SELECT * FROM orgmaster_core.evaluate_pdm_accounts_v1(p_principal_id,NULL,NULL,p_all,p_at,p_publication)',
    'SELECT account.* FROM orgmaster_core.evaluate_pdm_accounts_v1(p_principal_id,NULL,NULL,p_all,p_at,p_publication) account
      CROSS JOIN LATERAL ai_pdm_contract.read_principal_login_state_v1(account.principal_id) local_state
      WHERE local_state.login_state IN (''ABSENT'',''ACTIVE'')
        AND (local_state.login_state=''ABSENT'' OR (local_state.employee_id=account.employee_id AND local_state.account_type=account.account_type))');
  IF strpos(body,'read_ai_pdm_principal_accounts_v1')<>0 THEN RAISE EXCEPTION 'UNIFIED_PDM_GRANT_ACCOUNT_DRIFT'; END IF;
  -- Preserve the existing PDM wire's account/grant cardinality and uniqueness
  -- requirements in the shared source, so metadata cannot advertise a result
  -- that its login consumer must reject. These are existing V1/V6 limits.
  IF strpos(body,E'RETURN QUERY\nWITH')=0 OR strpos(body,E'FROM administrative_grants\n;\nEND;')=0 THEN
    RAISE EXCEPTION 'UNIFIED_PDM_GRANT_RESULT_DRIFT';
  END IF;
  body:=replace(body,E'RETURN QUERY\nWITH',E'RETURN QUERY\nWITH evaluated_grants AS MATERIALIZED (\nWITH');
  body:=replace(body,E'FROM administrative_grants\n;\nEND;',
    'FROM administrative_grants
    ), qualified AS (
      SELECT principal_id FROM evaluated_grants GROUP BY principal_id
      HAVING count(*) BETWEEN 1 AND 32
        AND count(*)=count(DISTINCT (stable_role_id,role_code,scope_kind,scope_key))
    ) SELECT evaluated_grants.* FROM evaluated_grants JOIN qualified USING(principal_id);
    END;');
  EXECUTE replace(body,'CURRENT_TIMESTAMP','p_at');
END;
$grants$;
CREATE OR REPLACE FUNCTION orgmaster_core.read_ai_pdm_principal_grants_v5(p_principal_id text,p_employee_id text,p_all boolean)
RETURNS SETOF orgmaster_contract.v_ai_pdm_principal_effective_grants_v5
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $grants$
  SELECT * FROM orgmaster_core.evaluate_pdm_grants_v1(p_principal_id,p_employee_id,p_all,CURRENT_TIMESTAMP,false);
$grants$;
CREATE OR REPLACE FUNCTION orgmaster_core.read_ai_pdm_principal_grants_at_v1(
  p_principal_id text,p_employee_id text,p_all boolean,p_at timestamptz
) RETURNS SETOF orgmaster_contract.v_ai_pdm_principal_effective_grants_v5
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $grants$
  SELECT * FROM orgmaster_core.evaluate_pdm_grants_v1(p_principal_id,p_employee_id,p_all,p_at,true);
$grants$;
CREATE OR REPLACE VIEW orgmaster_contract.v_ai_pdm_principal_effective_grants_v5 WITH(security_barrier=true) AS
SELECT * FROM orgmaster_contract.read_ai_pdm_principal_effective_grants_v5();
-- Its only callers were the temporal readers above; they now use the common
-- evaluator. No dormant independent temporal identity algorithm remains.
DROP FUNCTION orgmaster_core.read_ai_pdm_mappings_at_v1(timestamptz);

-- Metadata and login consume V6, including its catalog and lifecycle fences.
DO $directory$
DECLARE body text:=pg_get_functiondef('orgmaster_core.read_user_directory_v1(jsonb)'::regprocedure);
BEGIN
  IF strpos(body,'read_ai_pdm_principal_effective_grants_v5()')=0 THEN RAISE EXCEPTION 'UNIFIED_PDM_DIRECTORY_PREDECESSOR_DRIFT'; END IF;
  EXECUTE replace(body,'read_ai_pdm_principal_effective_grants_v5()','read_ai_pdm_principal_effective_grants_v6()');
END;
$directory$;

-- Include preserved personal Principals in publication/reviewer invalidation,
-- even after their relationship is disabled. Never derive targets by email.
CREATE VIEW orgmaster_core.v_pdm_principal_targets_v1 AS
SELECT principal_id,employee_id FROM orgmaster_core.principal_ownership_reservations
UNION
SELECT owner.principal_id,link.employee_id FROM orgmaster_core.principal_owners_v2 owner
JOIN orgmaster_core.projed_employee_links_v1 link USING(principal_id) WHERE owner.principal_kind='personal';
DO $impact$
DECLARE signature regprocedure; body text;
BEGIN
  FOREACH signature IN ARRAY ARRAY[
    'orgmaster_core.read_pdm_session_impact_v1(timestamptz,text[])'::regprocedure,
    'orgmaster_contract.read_ai_pdm_reviewer_snapshot_v1(text,timestamptz,text,integer)'::regprocedure]
  LOOP
    body:=pg_get_functiondef(signature);
    IF strpos(body,'orgmaster_core.principal_ownership_reservations owner')=0 THEN RAISE EXCEPTION 'UNIFIED_PDM_IMPACT_PREDECESSOR_DRIFT'; END IF;
    EXECUTE replace(body,'orgmaster_core.principal_ownership_reservations owner','orgmaster_core.v_pdm_principal_targets_v1 owner');
  END LOOP;
END;
$impact$;

REVOKE ALL ON FUNCTION orgmaster_core.read_native_employee_mappings_at_v1(timestamptz,boolean),
  orgmaster_core.read_employee_mapping_candidates_v1(text,timestamptz,boolean),
  orgmaster_core.read_employee_mappings_at_v1(text,timestamptz,boolean),
  orgmaster_core.evaluate_pdm_accounts_v1(text,text,text,boolean,timestamptz,boolean),
  orgmaster_core.evaluate_pdm_grants_v1(text,text,boolean,timestamptz,boolean) FROM PUBLIC;
REVOKE ALL ON orgmaster_core.v_pdm_principal_targets_v1 FROM PUBLIC;

-- Relationship changes now affect PDM as well. Runtime commands must use the
-- existing revoke-before-publish writer; a missing receipt cannot be bypassed
-- by calling the lower-level SQL command directly.
CREATE FUNCTION orgmaster_core.require_employee_relationship_publication_v1() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $coordination$
BEGIN
  IF orgmaster_core.pdm_session_publication_enabled_v1()
    AND current_setting('orgmaster.pdm_publication_writer',true) IS DISTINCT FROM 'coordinated' THEN
    RAISE EXCEPTION 'PDM_PUBLICATION_COORDINATION_REQUIRED';
  END IF;
  RETURN NEW;
END;
$coordination$;
REVOKE ALL ON FUNCTION orgmaster_core.require_employee_relationship_publication_v1() FROM PUBLIC;
CREATE TRIGGER employee_relationship_publication_v1 BEFORE INSERT OR UPDATE
ON orgmaster_core.projed_employee_links_v1 FOR EACH ROW
EXECUTE FUNCTION orgmaster_core.require_employee_relationship_publication_v1();

-- Exact reviewed owner body from 091_dev060_local_persistent_session_policy.sql
-- source-sha256 a500dd64ae290758e287f9a7f6408fe2a16a20146792ece91bcf0a541ce61878
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';
SET LOCAL ROLE jenfu_orgmaster_migrator;

ALTER TABLE orgmaster_core.app_sessions
 ADD COLUMN local_persistent boolean NOT NULL DEFAULT false,
 ADD COLUMN local_policy_version text;
ALTER TABLE orgmaster_core.app_sessions
 ADD CONSTRAINT app_sessions_local_persistence_policy_v1 CHECK (
   (NOT local_persistent AND local_policy_version IS NULL)
   OR (local_persistent AND local_policy_version='jenfu.local-session-policy.v1'
     AND identity_issuer IN ('urn:orgmaster:standalone','urn:jenfu:local-principal-sandbox'))
 );

DO $fence$
DECLARE original text := pg_get_functiondef('orgmaster_core.assert_administration_session_v1(jsonb,text,boolean)'::regprocedure);
        patch text;
BEGIN
 patch := replace(original, 'OR session_row.expires_at<=clock_timestamp()',
   'OR (session_row.expires_at<=clock_timestamp() AND NOT (session_row.local_persistent AND session_row.local_policy_version=''jenfu.local-session-policy.v1''))');
 IF patch=original THEN RAISE EXCEPTION 'LOCAL_PERSISTENCE_WRITER_SOURCE_MISMATCH'; END IF;
 EXECUTE patch;
END $fence$;
