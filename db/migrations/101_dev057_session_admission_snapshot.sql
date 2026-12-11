-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core, orgmaster_contract
-- contract-impact: local session admission snapshot with live Principal epoch
-- compatibility: backward-compatible
-- governance-review: DEV-057
BEGIN;
SET LOCAL ROLE jenfu_orgmaster_migrator;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';

CREATE TABLE orgmaster_core.session_admission_generation_v1 (
  singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),generation bigint NOT NULL DEFAULT 1
);
INSERT INTO orgmaster_core.session_admission_generation_v1 DEFAULT VALUES;
CREATE TABLE orgmaster_core.session_admission_snapshots_v1 (
  session_id uuid PRIMARY KEY REFERENCES orgmaster_core.app_sessions(id) ON DELETE CASCADE,
  generation bigint NOT NULL,valid_until timestamptz NOT NULL
);
REVOKE ALL ON orgmaster_core.session_admission_generation_v1,orgmaster_core.session_admission_snapshots_v1 FROM PUBLIC,jenfu_orgmaster_runtime;

-- Every local canonical source mutation invalidates proofs in its transaction.
-- Never touch the session heartbeat; reads do not invalidate one another.
CREATE FUNCTION orgmaster_core.advance_session_admission_generation_v1() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $generation$
BEGIN
  IF TG_OP='UPDATE' AND NEW IS NOT DISTINCT FROM OLD THEN RETURN NULL; END IF;
  UPDATE orgmaster_core.session_admission_generation_v1 SET generation=generation+1 WHERE singleton;
  RETURN NULL;
END;
$generation$;
REVOKE ALL ON FUNCTION orgmaster_core.advance_session_admission_generation_v1() FROM PUBLIC;
DO $sources$
DECLARE relation text;
BEGIN
  FOREACH relation IN ARRAY ARRAY[
    'principal_owners_v2','principal_subjects_v2','principal_ownership_reservations','principal_identity_reservations',
    'managed_daily_identities','managed_identity_observations','managed_identity_admission_authority',
    'managed_identity_lifecycle_outbox','principal_lifecycle_events_v2','principal_lifecycle_delivery_v2',
    'projed_employee_links_v1','projed_principal_admissions','application_admin_definition_transitions_v1',
    'administrative_command_receipts_v1'
  ] LOOP
    EXECUTE format('CREATE TRIGGER invalidate_session_admission_snapshot_v1 AFTER INSERT OR UPDATE OR DELETE ON orgmaster_core.%I FOR EACH ROW EXECUTE FUNCTION orgmaster_core.advance_session_admission_generation_v1()',relation);
    EXECUTE format('CREATE TRIGGER invalidate_session_admission_snapshot_truncate_v1 BEFORE TRUNCATE ON orgmaster_core.%I FOR EACH STATEMENT EXECUTE FUNCTION orgmaster_core.advance_session_admission_generation_v1()',relation);
  END LOOP;
END;
$sources$;

-- Draft versions and ordinary document edits do not change login identity.
-- Only the active publication, current-document selection and current employee
-- source are inputs of the canonical session projection. Keep artifact kind
-- and digest validity in the comparison so a damaged source cannot stay cached.
CREATE FUNCTION orgmaster_core.invalidate_session_admission_artifact_v1() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $artifact$
DECLARE active_batch uuid; current_version text; prior_payload jsonb; next_payload jsonb;
  prior_key text; next_key text; prior_kind text; next_kind text; prior_digest boolean; next_digest boolean;
  changed boolean:=false;
BEGIN
  SELECT active_batch_id INTO active_batch FROM orgmaster_core.persistence_authority WHERE singleton;
  IF TG_OP<>'INSERT' AND OLD.batch_id=active_batch THEN
    prior_payload:=OLD.payload; prior_key:=OLD.artifact_key; prior_kind:=OLD.artifact_kind;
    prior_digest:=trim(OLD.canonical_sha256)~'^[a-f0-9]{64}$';
  END IF;
  IF TG_OP<>'DELETE' AND NEW.batch_id=active_batch THEN
    next_payload:=NEW.payload; next_key:=NEW.artifact_key; next_kind:=NEW.artifact_kind;
    next_digest:=trim(NEW.canonical_sha256)~'^[a-f0-9]{64}$';
  END IF;
  IF prior_key='orgmaster-governance.v3.json' OR next_key='orgmaster-governance.v3.json' THEN
    changed:=ROW(prior_key,prior_payload->'schemaVersion',prior_payload->'activePolicyVersionId',prior_payload->'publishedVersions',prior_kind)
      IS DISTINCT FROM ROW(next_key,next_payload->'schemaVersion',next_payload->'activePolicyVersionId',next_payload->'publishedVersions',next_kind);
  ELSIF prior_key='orgmaster-workspace.v1.json' OR next_key='orgmaster-workspace.v1.json' THEN
    changed:=ROW(prior_key,prior_payload->'currentVersionId',prior_kind) IS DISTINCT FROM ROW(next_key,next_payload->'currentVersionId',next_kind);
  ELSE
    SELECT payload->>'currentVersionId' INTO current_version FROM orgmaster_core.persistence_artifacts
      WHERE batch_id=active_batch AND artifact_key='orgmaster-workspace.v1.json' AND artifact_kind='workspace-manifest';
    IF prior_key='orgmaster-versions/'||current_version||'.json' OR next_key='orgmaster-versions/'||current_version||'.json' THEN
      changed:=ROW(prior_key,prior_payload->'kind',prior_payload#>'{state,employees}',prior_kind,prior_digest)
        IS DISTINCT FROM ROW(next_key,next_payload->'kind',next_payload#>'{state,employees}',next_kind,next_digest);
    END IF;
  END IF;
  IF changed THEN UPDATE orgmaster_core.session_admission_generation_v1 SET generation=generation+1 WHERE singleton; END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$artifact$;
REVOKE ALL ON FUNCTION orgmaster_core.invalidate_session_admission_artifact_v1() FROM PUBLIC;
CREATE TRIGGER invalidate_session_admission_snapshot_v1 BEFORE INSERT OR UPDATE OR DELETE ON orgmaster_core.persistence_artifacts
  FOR EACH ROW EXECUTE FUNCTION orgmaster_core.invalidate_session_admission_artifact_v1();
CREATE TRIGGER invalidate_session_admission_snapshot_truncate_v1 BEFORE TRUNCATE ON orgmaster_core.persistence_artifacts
  FOR EACH STATEMENT EXECUTE FUNCTION orgmaster_core.advance_session_admission_generation_v1();

-- The normal persistence writer copies a whole batch, including on a draft
-- save. Compare only canonical admission inputs when its active pointer moves,
-- so a byte-identical identity source does not force all sessions to reparse.
CREATE FUNCTION orgmaster_core.session_admission_batch_source_v1(p_batch uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $source$
  SELECT jsonb_build_object('governanceKind',governance.artifact_kind,'schema',governance.payload->'schemaVersion',
    'activePolicy',governance.payload->'activePolicyVersionId','publications',governance.payload->'publishedVersions',
    'manifestKind',manifest.artifact_kind,'documentKind',document.artifact_kind,'kind',document.payload->'kind',
    'digestValid',trim(document.canonical_sha256)~'^[a-f0-9]{64}$','employees',document.payload#>'{state,employees}')
  FROM (VALUES(p_batch)) target(batch_id)
  LEFT JOIN orgmaster_core.persistence_artifacts governance ON governance.batch_id=target.batch_id AND governance.artifact_key='orgmaster-governance.v3.json'
  LEFT JOIN orgmaster_core.persistence_artifacts manifest ON manifest.batch_id=target.batch_id AND manifest.artifact_key='orgmaster-workspace.v1.json'
  LEFT JOIN orgmaster_core.persistence_artifacts document ON document.batch_id=target.batch_id
    AND document.artifact_key='orgmaster-versions/'||(manifest.payload->>'currentVersionId')||'.json';
$source$;
REVOKE ALL ON FUNCTION orgmaster_core.session_admission_batch_source_v1(uuid) FROM PUBLIC;
CREATE FUNCTION orgmaster_core.invalidate_session_admission_authority_v1() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $authority$
DECLARE changed boolean:=true;
BEGIN
  IF TG_OP='UPDATE' THEN
    changed:=orgmaster_core.session_admission_batch_source_v1(OLD.active_batch_id)
      IS DISTINCT FROM orgmaster_core.session_admission_batch_source_v1(NEW.active_batch_id)
      OR NOT EXISTS(SELECT FROM orgmaster_core.persistence_batches batch WHERE batch.id=NEW.active_batch_id AND batch.status='active');
  END IF;
  IF changed THEN UPDATE orgmaster_core.session_admission_generation_v1 SET generation=generation+1 WHERE singleton; END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF; RETURN NEW;
END;
$authority$;
REVOKE ALL ON FUNCTION orgmaster_core.invalidate_session_admission_authority_v1() FROM PUBLIC;
CREATE TRIGGER invalidate_session_admission_snapshot_v1 BEFORE INSERT OR UPDATE OR DELETE ON orgmaster_core.persistence_authority
  FOR EACH ROW EXECUTE FUNCTION orgmaster_core.invalidate_session_admission_authority_v1();
CREATE TRIGGER invalidate_session_admission_snapshot_truncate_v1 BEFORE TRUNCATE ON orgmaster_core.persistence_authority
  FOR EACH STATEMENT EXECUTE FUNCTION orgmaster_core.advance_session_admission_generation_v1();

-- Delay this narrow batch-status check until the normal atomic pointer switch
-- is complete. Retiring the previous batch must not invalidate equivalent new
-- sources. A current batch removed/disabled without a valid switch still does.
CREATE FUNCTION orgmaster_core.invalidate_session_admission_batch_v1() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $batch$
BEGIN
  IF EXISTS(SELECT FROM orgmaster_core.persistence_authority authority WHERE authority.singleton AND authority.active_batch_id=OLD.id)
    AND NOT EXISTS(SELECT FROM orgmaster_core.persistence_batches batch WHERE batch.id=OLD.id AND batch.status='active') THEN
    UPDATE orgmaster_core.session_admission_generation_v1 SET generation=generation+1 WHERE singleton;
  END IF;
  RETURN NULL;
END;
$batch$;
REVOKE ALL ON FUNCTION orgmaster_core.invalidate_session_admission_batch_v1() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER invalidate_session_admission_snapshot_v1 AFTER UPDATE OR DELETE ON orgmaster_core.persistence_batches
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION orgmaster_core.invalidate_session_admission_batch_v1();
CREATE TRIGGER invalidate_session_admission_snapshot_truncate_v1 BEFORE TRUNCATE ON orgmaster_core.persistence_batches
  FOR EACH STATEMENT EXECUTE FUNCTION orgmaster_core.advance_session_admission_generation_v1();

-- A sufficient LOCAL admission path is required before caching. An identity
-- admitted only through a live AI-PDM catalog keeps its canonical read each
-- request, because a sibling catalog is not an OrgMaster-owned trigger source.
CREATE FUNCTION orgmaster_core.session_admission_has_local_proof_v1(p_principal text,p_employee text)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $local$
DECLARE publication jsonb;
BEGIN
  publication:=orgmaster_core.read_administration_publication_v1();
  IF EXISTS(SELECT FROM jsonb_array_elements(COALESCE(publication#>'{policy,roleAssignments}','[]')) assignment(value)
    WHERE assignment.value->>'employeeId'=p_employee AND assignment.value->>'applicationId' IN('orgmaster','ai-pdm')
      AND assignment.value->>'status'='active'
      AND (assignment.value->>'validFrom' IS NULL OR (assignment.value->>'validFrom')::timestamptz<=CURRENT_TIMESTAMP)
      AND (assignment.value->>'validTo' IS NULL OR (assignment.value->>'validTo')::timestamptz>CURRENT_TIMESTAMP)
      AND EXISTS(SELECT FROM jsonb_array_elements(COALESCE(publication#>'{policy,applicationRoles}','[]')) role(value)
        WHERE role.value->>'id'=assignment.value->>'roleId' AND role.value->>'applicationId'=assignment.value->>'applicationId' AND role.value->>'status'='active')
      AND EXISTS(SELECT FROM jsonb_array_elements(COALESCE(publication#>'{policy,applications}','[]')) app(value)
        WHERE app.value->>'id'=assignment.value->>'applicationId' AND app.value->>'status'='active')) THEN RETURN true; END IF;
  IF EXISTS(SELECT FROM orgmaster_contract.v_platform_administrator_grants_v1 root
    WHERE root.principal_id=p_principal AND root.employee_id=p_employee) THEN RETURN true; END IF;
  RETURN EXISTS(SELECT FROM orgmaster_contract.v_application_administrator_grants_v1 admin
    WHERE admin.principal_id=p_principal AND admin.employee_id=p_employee AND admin.application_id='orgmaster');
END;
$local$;
REVOKE ALL ON FUNCTION orgmaster_core.session_admission_has_local_proof_v1(text,text) FROM PUBLIC;

CREATE FUNCTION orgmaster_core.read_session_admission_snapshot_v1(p_session uuid)
RETURNS TABLE(admission_valid boolean,principal_id text,auth_epoch bigint,revoked_before timestamptz)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $snapshot$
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
      INTO candidates,matching FROM orgmaster_contract.v_orgmaster_session_principals_v2 account
      WHERE account.principal_issuer=session_row.identity_issuer AND account.principal_subject=session_row.identity_subject;
    valid:=candidates=1 AND matching=1;
    IF valid AND orgmaster_core.session_admission_has_local_proof_v1(session_row.principal_id,session_row.employee_id) THEN
      -- Include all future starts and ends of the active local policy. An
      -- unrelated earlier boundary may cause one conservative revalidation;
      -- no expired relationship/role/admin grant can remain admitted.
      SELECT LEAST(session_row.expires_at,min((boundary.value#>>'{}')::timestamptz)) INTO cache_until
      FROM orgmaster_core.persistence_authority authority
      JOIN orgmaster_core.persistence_artifacts artifact ON artifact.batch_id=authority.active_batch_id
        AND artifact.artifact_key='orgmaster-governance.v3.json'
      CROSS JOIN LATERAL orgmaster_core.governance_versions_for_id_v1(
        artifact.payload->'publishedVersions',artifact.payload->>'activePolicyVersionId') version(value)
      CROSS JOIN LATERAL (SELECT value FROM jsonb_path_query(version.value,'$.policy.**.validFrom')
        UNION ALL SELECT value FROM jsonb_path_query(version.value,'$.policy.**.validTo')) boundary(value)
      WHERE authority.singleton AND jsonb_typeof(boundary.value)='string'
        AND (boundary.value#>>'{}')::timestamptz>CURRENT_TIMESTAMP;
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
$snapshot$;
REVOKE ALL ON FUNCTION orgmaster_core.read_session_admission_snapshot_v1(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION orgmaster_core.read_session_admission_snapshot_v1(uuid) TO jenfu_orgmaster_runtime;
COMMIT;
