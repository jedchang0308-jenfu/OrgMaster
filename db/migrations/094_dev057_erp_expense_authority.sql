-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core, orgmaster_contract
-- contract-impact: ERP/HCM employee role catalog, scoped point reader, Portal visibility and publication fence
-- compatibility: additive contracts, existing application visibility retained
-- governance-review: ORGMASTER/DEV-057, ERP/HCM expense assignments
BEGIN;
SET LOCAL ROLE jenfu_orgmaster_migrator;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

-- Resolve both cross-owner hooks at migration time. The shared database and ERP
-- grants must already be installed before the owner can publish this migration.
DO $check$
DECLARE target regprocedure; routine text;
BEGIN
  IF to_regrole('jenfu_erp_runtime') IS NULL THEN RAISE EXCEPTION 'ERP runtime database role is not provisioned'; END IF;
  IF NOT has_schema_privilege(current_user,'erp_hcm_contract','USAGE') THEN RAISE EXCEPTION 'ERP lifecycle schema is unavailable'; END IF;
  FOREACH routine IN ARRAY ARRAY['erp_hcm_contract.erp_lifecycle_prepare_v1(text,text,text,bigint,bigint)',
    'erp_hcm_contract.erp_lifecycle_publish_v1(text,text,text,bigint,bigint)'] LOOP
    target := to_regprocedure(routine);
    IF target IS NULL OR NOT has_function_privilege(current_user,target,'EXECUTE') THEN
      RAISE EXCEPTION 'ERP assignment lifecycle hook is unavailable: %', routine;
    END IF;
  END LOOP;
END;
$check$;

-- Identity and employment can change without a new top-level role policy. The
-- publishing hook advances this per-person pin whenever effective ERP rights change.
CREATE TABLE orgmaster_core.erp_assignment_versions_v1 (
  principal_id text PRIMARY KEY, revision bigint NOT NULL CHECK (revision BETWEEN 1 AND 9007199254740991)
);
REVOKE ALL ON orgmaster_core.erp_assignment_versions_v1 FROM PUBLIC;

CREATE VIEW orgmaster_contract.v_erp_role_catalog_v1 WITH (security_barrier = true) AS
SELECT 'erp-hcm'::text AS application_id, 'erp-hcm.expenses.v1'::text AS catalog_version,
       role.stable_role_id, role.role_code, role.display_name
FROM (VALUES
  ('role-erp-applicant', 'ERP_APPLICANT', '員工請款'),
  ('role-erp-reviewer', 'ERP_REVIEWER', '管理部審核'),
  ('role-erp-finance', 'ERP_FINANCE', '財務收件')
) AS role(stable_role_id, role_code, display_name);

CREATE FUNCTION orgmaster_contract.read_erp_session_authority_v1(
  p_principal text, p_employee text, p_issuer text, p_subject text
) RETURNS TABLE (
  contract_version text, application_id text, principal_id text, employee_id text,
  principal_issuer text, principal_subject text, assignment_version bigint,
  display_name text, role_codes text[], next_boundary timestamptz
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $reader$
WITH publication AS MATERIALIZED (
  SELECT orgmaster_core.read_administration_publication_v1() AS doc
), account AS MATERIALIZED (
  -- Resolve the external identity first. Conflicting or duplicate rows cannot be
  -- made unambiguous by supplying the expected Principal as another predicate.
  SELECT min(a.principal_id) AS principal_id, min(a.employee_id) AS employee_id,
         min(a.account_type) AS account_type
    FROM orgmaster_contract.v_active_principal_accounts_v1 a
   WHERE a.principal_issuer = p_issuer AND a.principal_subject = p_subject
   HAVING count(*) = 1 AND bool_and(a.employee_status = 'active')
      AND bool_and(a.account_type IN ('human_personal','human_privileged'))
      AND min(a.principal_id) = p_principal AND min(a.employee_id) = p_employee
), relationship AS MATERIALIZED (
  SELECT r.valid_until FROM orgmaster_contract.read_principal_employee_relationship_v1(p_principal) r
   WHERE r.contract_version = 'orgmaster.principal-employee-relationship.v1'
     AND r.status = 'ACTIVE' AND r.principal_id = p_principal AND r.employee_id = p_employee
     AND (r.valid_until IS NULL OR r.valid_until > CURRENT_TIMESTAMP)
), direct_grants AS MATERIALIZED (
  SELECT role.role_code, (a.row->>'validFrom')::timestamptz AS valid_from,
         (a.row->>'validTo')::timestamptz AS valid_until
    FROM publication CROSS JOIN account
   CROSS JOIN LATERAL jsonb_array_elements(publication.doc#>'{policy,roleAssignments}') a(row)
    JOIN orgmaster_contract.v_erp_role_catalog_v1 role
      ON role.application_id = a.row->>'applicationId'
     AND role.stable_role_id = a.row->>'roleId' AND role.role_code = a.row->>'roleCodeSnapshot'
     AND role.catalog_version = a.row->>'catalogVersion'
   WHERE a.row->>'employeeId' = account.employee_id AND a.row->>'status' = 'active'
     AND a.row->>'basis' = 'manual' AND a.row->'sources' = '[]'::jsonb
     AND a.row->'scope' = '{"kind":"global"}'::jsonb
     AND a.row->>'subjectKind' = 'employee' AND a.row->'targetPrincipalId' = 'null'::jsonb
     AND account.account_type = 'human_personal'
), administrator AS MATERIALIZED (
  -- Only accept the effective normalized grant from OrgMaster's dedicated
  -- application administration flow. A platform-wide admin is a separate grant.
  SELECT 'ERP_ADMINISTRATOR'::text AS role_code, a.valid_from, a.valid_until
    FROM orgmaster_contract.v_application_administrator_effective_grants_v2 a
   WHERE a.application_id = 'erp-hcm' AND a.principal_id = p_principal
     AND a.employee_id = p_employee AND a.target_principal_id = p_principal
     AND a.role_code = 'application_system_admin' AND a.subject_kind = 'principal'
     AND a.basis = 'manual' AND a.scope_kind = 'global' AND a.scope_key IS NULL
     AND a.status = 'active' AND a.catalog_version = 'erp-hcm.expenses.v1'
     AND a.stable_role_id = 'role-erp-administrator'
), grant_intervals AS MATERIALIZED (
  SELECT * FROM direct_grants UNION ALL SELECT * FROM administrator
), effective AS (
  SELECT array_agg(DISTINCT role_code ORDER BY role_code) AS role_codes
    FROM grant_intervals
   WHERE valid_from <= CURRENT_TIMESTAMP AND (valid_until IS NULL OR valid_until > CURRENT_TIMESTAMP)
), boundary AS (
  SELECT min(edge.at) AS next_at FROM grant_intervals
  CROSS JOIN LATERAL (VALUES (valid_from), (valid_until)) edge(at)
   WHERE edge.at > CURRENT_TIMESTAMP
)
SELECT 'orgmaster.erp-session-authority.v1', 'erp-hcm', account.principal_id, account.employee_id,
       p_issuer, p_subject, COALESCE((SELECT v.revision FROM orgmaster_core.erp_assignment_versions_v1 v
                                     WHERE v.principal_id = p_principal), (publication.doc->>'versionNumber')::bigint),
       profile.employee_name, effective.role_codes, LEAST(boundary.next_at, relationship.valid_until)
  FROM publication CROSS JOIN account CROSS JOIN relationship CROSS JOIN effective CROSS JOIN boundary
  JOIN orgmaster_contract.v_principal_display_profiles_v1 profile
    ON profile.principal_id = p_principal AND profile.employee_id = p_employee
 WHERE cardinality(effective.role_codes) > 0 AND NULLIF(btrim(profile.employee_name),'') IS NOT NULL
   AND (publication.doc->>'versionNumber')::bigint BETWEEN 1 AND 9007199254740991;
$reader$;

REVOKE ALL ON orgmaster_contract.v_erp_role_catalog_v1 FROM PUBLIC;
REVOKE ALL ON FUNCTION orgmaster_contract.read_erp_session_authority_v1(text,text,text,text) FROM PUBLIC;
GRANT SELECT ON orgmaster_contract.v_erp_role_catalog_v1 TO jenfu_orgmaster_runtime;
GRANT USAGE ON SCHEMA orgmaster_contract TO jenfu_erp_runtime;
GRANT EXECUTE ON FUNCTION orgmaster_contract.read_erp_session_authority_v1(text,text,text,text) TO jenfu_erp_runtime;

CREATE FUNCTION orgmaster_core.erp_visible_grants_v1()
RETURNS TABLE(principal_id text, principal_issuer text, principal_subject text,
              employee_id text, assignment_version bigint, role_codes text[], next_boundary timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $read$
  WITH candidates AS MATERIALIZED (
    SELECT row->>'employeeId' AS employee_id
      FROM jsonb_array_elements(orgmaster_core.read_administration_publication_v1()#>'{policy,roleAssignments}') a(row)
     WHERE row->>'applicationId' = 'erp-hcm' AND row->>'status' = 'active'
    UNION SELECT admin.employee_id FROM orgmaster_contract.v_application_administrator_effective_grants_v2 admin
     WHERE admin.application_id = 'erp-hcm'
  )
  SELECT g.principal_id, g.principal_issuer, g.principal_subject, g.employee_id,
         g.assignment_version, g.role_codes, g.next_boundary
    FROM candidates JOIN orgmaster_contract.v_active_principal_accounts_v1 a USING (employee_id)
   CROSS JOIN LATERAL orgmaster_contract.read_erp_session_authority_v1(
          a.principal_id, a.employee_id, a.principal_issuer, a.principal_subject) g
   WHERE a.employee_status = 'active' AND a.account_type IN ('human_personal','human_privileged');
$read$;

-- Preserve the existing visibility API and grants. The other applications stay
-- on their complete predecessor implementation, including any unrelated filters.
ALTER FUNCTION orgmaster_contract.read_portal_app_visibility_administration_v1()
  RENAME TO read_portal_app_visibility_before_erp_v1;
CREATE FUNCTION orgmaster_contract.read_portal_app_visibility_administration_v1()
RETURNS TABLE(application_id text, principal_issuer text, principal_subject text, assignment_version bigint, visibility_state text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $visibility$
  SELECT * FROM orgmaster_contract.read_portal_app_visibility_before_erp_v1()
   WHERE application_id <> 'erp-hcm'
  UNION ALL
  SELECT 'erp-hcm', g.principal_issuer, g.principal_subject, g.assignment_version, 'visible'
    FROM orgmaster_core.erp_visible_grants_v1() g;
$visibility$;
CREATE OR REPLACE VIEW orgmaster_contract.v_portal_app_visibility_v1 WITH (security_barrier = true) AS
  SELECT * FROM orgmaster_contract.read_portal_app_visibility_administration_v1();
REVOKE ALL ON FUNCTION orgmaster_core.erp_visible_grants_v1(),
  orgmaster_contract.read_portal_app_visibility_administration_v1() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION orgmaster_contract.read_portal_app_visibility_administration_v1() TO jenfu_platform_runtime;

-- Capture before the first mutation and compare against the final transaction
-- state. The active batch may be replaced in several statements. A comparison on
-- each intermediate artifact would revoke people because an import was half-done.
CREATE TABLE orgmaster_core.erp_publication_before_v1 (
  xid xid8 PRIMARY KEY, rights jsonb NOT NULL, baseline_policy bigint NOT NULL,
  open_statements integer NOT NULL DEFAULT 1 CHECK (open_statements >= 0)
);
CREATE TABLE orgmaster_core.erp_publication_queued_v1 (xid xid8 PRIMARY KEY);
CREATE TABLE orgmaster_core.erp_publication_lock_v1 (singleton boolean PRIMARY KEY CHECK (singleton));
INSERT INTO orgmaster_core.erp_publication_lock_v1 VALUES (true);
CREATE FUNCTION orgmaster_core.erp_grant_snapshot_v1() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $snapshot$
  SELECT COALESCE(jsonb_object_agg(principal_id, rights),'{}'::jsonb) FROM (
    SELECT principal_id, jsonb_agg(jsonb_build_array(principal_issuer, principal_subject, employee_id,
           role_codes, next_boundary) ORDER BY principal_issuer COLLATE "C", principal_subject COLLATE "C") AS rights
      FROM orgmaster_core.erp_visible_grants_v1() GROUP BY principal_id
  ) people;
$snapshot$;

CREATE FUNCTION orgmaster_core.capture_erp_publication_v1() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $capture$
BEGIN
  IF NOT EXISTS(SELECT FROM orgmaster_core.erp_publication_before_v1 WHERE xid = pg_current_xact_id()) THEN
    -- A row update serializes competing writers and rejects a stale REPEATABLE
    -- READ snapshot. The receipt source remains private to the publication owner.
    UPDATE orgmaster_core.erp_publication_lock_v1 SET singleton = true WHERE singleton;
    INSERT INTO orgmaster_core.erp_publication_before_v1 (xid,rights,baseline_policy) VALUES (pg_current_xact_id(), orgmaster_core.erp_grant_snapshot_v1(),
      COALESCE((orgmaster_core.read_administration_publication_v1()->>'versionNumber')::bigint, 0));
  ELSE
    UPDATE orgmaster_core.erp_publication_before_v1 SET open_statements = open_statements + 1 WHERE xid = pg_current_xact_id();
  END IF;
  RETURN NULL;
END;
$capture$;

-- Enqueue after the source statement so SET CONSTRAINTS ALL IMMEDIATE also sees
-- the applied change. A deferred trigger on the BEFORE snapshot would run too early.
CREATE FUNCTION orgmaster_core.queue_erp_publication_v1() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $queue$
DECLARE remaining integer;
BEGIN
  UPDATE orgmaster_core.erp_publication_before_v1 SET open_statements = open_statements - 1
    WHERE xid = pg_current_xact_id() RETURNING open_statements INTO STRICT remaining;
  IF remaining = 0 THEN
    INSERT INTO orgmaster_core.erp_publication_queued_v1 VALUES (pg_current_xact_id()) ON CONFLICT DO NOTHING;
  END IF;
  RETURN NULL;
END;
$queue$;

CREATE FUNCTION orgmaster_core.fence_erp_publication_v1() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fence$
DECLARE
  current_rights jsonb := orgmaster_core.erp_grant_snapshot_v1();
  publication_version bigint;
  old_pin bigint;
  new_pin bigint;
  who text;
  op text;
  receipt record;
  before_change orgmaster_core.erp_publication_before_v1%ROWTYPE;
BEGIN
  SELECT * INTO STRICT before_change FROM orgmaster_core.erp_publication_before_v1 WHERE xid = NEW.xid;
  IF before_change.open_statements <> 0 THEN RAISE EXCEPTION 'Cannot publish an unfinished OrgMaster mutation'; END IF;
  FOR who IN SELECT keys.principal FROM (
    SELECT jsonb_object_keys(before_change.rights) AS principal UNION SELECT jsonb_object_keys(current_rights)
  ) keys WHERE before_change.rights->keys.principal IS DISTINCT FROM current_rights->keys.principal
  ORDER BY keys.principal COLLATE "C" LOOP
    IF publication_version IS NULL THEN
      SELECT (orgmaster_core.read_administration_publication_v1()->>'versionNumber')::bigint INTO STRICT publication_version;
      IF publication_version IS NULL OR publication_version < 1 OR publication_version > 9007199254740991 THEN
        RAISE EXCEPTION 'New ERP assignment publication version is missing or invalid';
      END IF;
    END IF;
    SELECT COALESCE((SELECT revision FROM orgmaster_core.erp_assignment_versions_v1 WHERE principal_id = who),
                    before_change.baseline_policy) INTO old_pin;
    new_pin := GREATEST(publication_version, old_pin + 1);
    op := 'orgmaster:erp:' || NEW.xid::text || ':' || gen_random_uuid()::text;
    SELECT * INTO STRICT receipt FROM erp_hcm_contract.erp_lifecycle_prepare_v1(who,'assignment',op,old_pin,new_pin);
    IF (receipt.principal_id, receipt.scope, receipt.operation_id, receipt.phase, receipt.baseline, receipt.target_version)
       IS DISTINCT FROM (who,'assignment'::text,op,'prepared'::text,old_pin,new_pin) THEN
      RAISE EXCEPTION 'ERP assignment prepare receipt did not match';
    END IF;
    INSERT INTO orgmaster_core.erp_assignment_versions_v1 (principal_id, revision) VALUES (who, new_pin)
      ON CONFLICT (principal_id) DO UPDATE SET revision = EXCLUDED.revision;
    SELECT * INTO STRICT receipt FROM erp_hcm_contract.erp_lifecycle_publish_v1(who,'assignment',op,old_pin,new_pin);
    IF (receipt.principal_id, receipt.scope, receipt.operation_id, receipt.phase, receipt.baseline, receipt.target_version)
       IS DISTINCT FROM (who,'assignment'::text,op,'published'::text,old_pin,new_pin) THEN
      RAISE EXCEPTION 'ERP assignment publication receipt did not match';
    END IF;
  END LOOP;
  DELETE FROM orgmaster_core.erp_publication_before_v1 WHERE xid = NEW.xid;
  DELETE FROM orgmaster_core.erp_publication_queued_v1 WHERE xid = NEW.xid;
  RETURN NULL;
END;
$fence$;
CREATE CONSTRAINT TRIGGER reconcile_erp_publication_v1 AFTER INSERT ON orgmaster_core.erp_publication_queued_v1
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION orgmaster_core.fence_erp_publication_v1();

DO $triggers$
DECLARE relation text;
BEGIN
  -- These shared, managed sources mirror the live OrgMaster qualification fences.
  FOREACH relation IN ARRAY ARRAY['persistence_authority','persistence_batches','persistence_artifacts',
    'managed_daily_identities','managed_identity_observations','managed_identity_admission_authority',
    'managed_identity_lifecycle_outbox','principal_lifecycle_events_v2','principal_lifecycle_delivery_v2'] LOOP
    IF to_regclass('orgmaster_core.' || relation) IS NOT NULL THEN
      EXECUTE format('CREATE TRIGGER capture_erp_change_v1 BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON orgmaster_core.%I FOR EACH STATEMENT EXECUTE FUNCTION orgmaster_core.capture_erp_publication_v1()', relation);
      EXECUTE format('CREATE TRIGGER queue_erp_change_v1 AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON orgmaster_core.%I FOR EACH STATEMENT EXECUTE FUNCTION orgmaster_core.queue_erp_publication_v1()', relation);
    ELSIF relation IN ('persistence_authority','persistence_batches','persistence_artifacts') THEN
      RAISE EXCEPTION 'Required OrgMaster publication source missing: %', relation;
    END IF;
  END LOOP;
END;
$triggers$;
REVOKE ALL ON orgmaster_core.erp_publication_before_v1, orgmaster_core.erp_publication_queued_v1,
  orgmaster_core.erp_publication_lock_v1 FROM PUBLIC;
REVOKE ALL ON FUNCTION orgmaster_core.erp_grant_snapshot_v1(), orgmaster_core.capture_erp_publication_v1(),
  orgmaster_core.queue_erp_publication_v1(), orgmaster_core.fence_erp_publication_v1() FROM PUBLIC;

COMMIT;
