-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core
-- contract-impact: additive
-- compatibility: backward-compatible staging-only first-admin employee bootstrap
-- governance-review: DEV-070
-- This staging-only migration is intentionally excluded from the production release manifest.

CREATE TABLE orgmaster_core.staging_schema_migrations (
  version text PRIMARY KEY CHECK (version = 'dev024-staging-orgmaster-001'),
  name text NOT NULL CHECK (name = '001_dev024_first_admin_employee.sql'),
  source_sha256 char(64) NOT NULL CHECK (source_sha256 ~ '^[a-f0-9]{64}$'),
  source_revision char(40) NOT NULL CHECK (source_revision ~ '^[a-f0-9]{40}$'),
  applied_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE orgmaster_core.staging_schema_migrations OWNER TO jenfu_orgmaster_migrator;
REVOKE ALL ON orgmaster_core.staging_schema_migrations FROM PUBLIC, jenfu_orgmaster_runtime, jenfu_platform_runtime, jenfu_ai_pdm_runtime;
GRANT SELECT, INSERT ON orgmaster_core.staging_schema_migrations TO jenfu_orgmaster_migrator;

CREATE TABLE orgmaster_core.staging_test_employee_bootstrap_receipts (
  command_id uuid PRIMARY KEY,
  request_hash_sha256 char(64) NOT NULL CHECK (request_hash_sha256 ~ '^[a-f0-9]{64}$'),
  employee_id text NOT NULL UNIQUE,
  workspace_source_revision char(64) NOT NULL CHECK (workspace_source_revision ~ '^[a-f0-9]{64}$'),
  employee_payload_hash char(64) NOT NULL CHECK (employee_payload_hash ~ '^[a-f0-9]{64}$'),
  result jsonb NOT NULL CHECK (jsonb_typeof(result) = 'object'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

ALTER TABLE orgmaster_core.staging_test_employee_bootstrap_receipts OWNER TO jenfu_orgmaster_migrator;
REVOKE ALL ON orgmaster_core.staging_test_employee_bootstrap_receipts FROM PUBLIC, jenfu_orgmaster_runtime, jenfu_platform_runtime, jenfu_ai_pdm_runtime;

CREATE FUNCTION orgmaster_core.stage_approved_staging_test_employee_v1(p_request jsonb)
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog
AS $fn$
DECLARE
  v_command uuid;
  v_employee_id constant text := '01a25e0a-061b-7a5f-abe0-56a5b4be3576';
  v_name constant text := '[鉦富]張仕杰 Jed';
  v_email constant text := 'jedchang0308@jenfu.com.tw';
  v_customer constant text := 'C015t4buc';
  v_google_user constant text := '104834514587057685806';
  v_firebase_uid constant text := '3KzBnuTeg0YMncpKMNZOeI5QJTw2';
  v_now timestamptz := clock_timestamp();
  v_observed_at timestamptz;
  v_identity jsonb;
  v_directory jsonb;
  v_request_hash text;
  v_prior orgmaster_core.staging_test_employee_bootstrap_receipts%ROWTYPE;
  v_authority record;
  v_current record;
  v_employees jsonb;
  v_employee jsonb;
  v_next jsonb;
  v_next_hash text;
  v_source_revision text;
  v_source_bytes text;
  v_changes jsonb;
  v_result jsonb;
BEGIN
  IF current_database() <> 'jenfu_stg'
     OR SESSION_USER::text <> 'dev010-stg-orgmaster-migrator@jenfu-platform-nonprod.iam'
     OR NOT pg_has_role(SESSION_USER, 'jenfu_orgmaster_migrator', 'MEMBER')
     OR pg_catalog.current_setting('server_version_num')::integer <> 170010
     OR pg_catalog.shobj_description((SELECT oid FROM pg_catalog.pg_database WHERE datname = current_database()), 'pg_database')
       IS DISTINCT FROM 'JENFU_ENVIRONMENT=staging;DEV=DEV-010;SLICE=N1C' THEN
    RAISE EXCEPTION 'STAGING_TEST_EMPLOYEE_TARGET_INVALID';
  END IF;
  IF jsonb_typeof(p_request) IS DISTINCT FROM 'object'
     OR p_request - 'contractVersion' - 'commandId' - 'expectedWorkspaceRevision' - 'observedAt' - 'identity' - 'directory' <> '{}'::jsonb
     OR NOT (p_request ?& ARRAY['contractVersion','commandId','expectedWorkspaceRevision','observedAt','identity','directory'])
     OR p_request->>'contractVersion' IS DISTINCT FROM 'orgmaster.staging-test-employee-bootstrap.v1'
     OR COALESCE(p_request->>'expectedWorkspaceRevision','') !~ '^[a-f0-9]{64}$' THEN
    RAISE EXCEPTION 'STAGING_TEST_EMPLOYEE_REQUEST_INVALID';
  END IF;
  v_command := (p_request->>'commandId')::uuid;
  v_observed_at := (p_request->>'observedAt')::timestamptz;
  v_identity := p_request->'identity';
  v_directory := p_request->'directory';
  IF v_observed_at IS NULL
     OR extract(epoch FROM v_now - v_observed_at) NOT BETWEEN 0 AND 300
     OR v_identity - 'issuer' - 'subject' - 'signInProvider' - 'email' - 'emailVerified' - 'googleUserId' - 'disabled' <> '{}'::jsonb
     OR v_identity->>'subject' IS DISTINCT FROM v_firebase_uid
     OR v_identity->>'signInProvider' IS DISTINCT FROM 'google.com'
     OR v_identity->>'email' IS DISTINCT FROM v_email
     OR v_identity->>'emailVerified' IS DISTINCT FROM 'true'
     OR v_identity->>'googleUserId' IS DISTINCT FROM v_google_user
     OR v_identity->>'disabled' IS DISTINCT FROM 'false'
     OR v_identity->>'issuer' IS DISTINCT FROM 'https://securetoken.google.com/jenfu-platform-nonprod'
     OR v_directory - 'customerId' - 'userId' - 'primaryEmail' - 'directoryState' - 'sourceEtag' <> '{}'::jsonb
     OR v_directory->>'customerId' IS DISTINCT FROM v_customer
     OR v_directory->>'userId' IS DISTINCT FROM v_google_user
     OR v_directory->>'primaryEmail' IS DISTINCT FROM v_email
     OR v_directory->>'directoryState' IS DISTINCT FROM 'present'
     OR (v_directory ? 'sourceEtag' AND jsonb_typeof(v_directory->'sourceEtag') NOT IN ('string','null')) THEN
    RAISE EXCEPTION 'STAGING_TEST_EMPLOYEE_IDENTITY_INVALID';
  END IF;
  v_request_hash := orgmaster_core.administration_sha256_v1(p_request - 'observedAt');
  SELECT * INTO v_prior FROM orgmaster_core.staging_test_employee_bootstrap_receipts WHERE command_id = v_command;
  IF FOUND THEN
    IF v_prior.request_hash_sha256 IS DISTINCT FROM v_request_hash THEN RAISE EXCEPTION 'STAGING_TEST_EMPLOYEE_COMMAND_CONFLICT'; END IF;
    RETURN v_prior.result || jsonb_build_object('replayed', true);
  END IF;
  IF EXISTS (SELECT 1 FROM orgmaster_core.staging_test_employee_bootstrap_receipts) THEN
    RAISE EXCEPTION 'STAGING_TEST_EMPLOYEE_ALREADY_CREATED';
  END IF;
  IF EXISTS (SELECT 1 FROM orgmaster_core.administrative_command_receipts_v1 WHERE operation = 'initialize_platform_administrator') THEN
    RAISE EXCEPTION 'ADMINISTRATION_ALREADY_INITIALIZED';
  END IF;
  SELECT artifact.payload, trim(artifact.canonical_sha256) AS canonical_sha256,
         batch.source_revision, manifest.payload->>'currentVersionId' AS version_id
    INTO STRICT v_current
    FROM orgmaster_core.persistence_authority authority
    JOIN orgmaster_core.persistence_batches batch ON batch.id = authority.active_batch_id AND batch.status = 'active'
    JOIN orgmaster_core.persistence_artifacts manifest ON manifest.batch_id = batch.id
      AND manifest.artifact_key = 'orgmaster-workspace.v1.json' AND manifest.artifact_kind = 'workspace-manifest'
    JOIN orgmaster_core.persistence_artifacts artifact ON artifact.batch_id = batch.id
      AND artifact.artifact_key = 'orgmaster-versions/' || (manifest.payload->>'currentVersionId') || '.json'
      AND artifact.artifact_kind = 'workspace-version'
   WHERE authority.singleton = true
   FOR UPDATE OF authority;
  IF v_current.canonical_sha256 IS DISTINCT FROM p_request->>'expectedWorkspaceRevision'
     OR jsonb_typeof(v_current.payload#>'{state,employees}') IS DISTINCT FROM 'array'
     OR jsonb_array_length(v_current.payload#>'{state,employees}') <> 1
     OR EXISTS (SELECT 1 FROM jsonb_array_elements(v_current.payload#>'{state,employees}') employee
       WHERE employee->>'id' = v_employee_id) THEN
    RAISE EXCEPTION 'ORGANIZATION_REVISION_CONFLICT';
  END IF;
  v_employee := jsonb_build_object(
    'id', v_employee_id, 'name', v_name, 'status', 'active', 'departmentIds', '[]'::jsonb,
    'primaryAssignmentId', NULL, 'administrativeApproverOverrideEmployeeId', NULL
  );
  v_next := jsonb_set(v_current.payload, '{state,employees}', (v_current.payload#>'{state,employees}') || jsonb_build_array(v_employee), false);
  v_next_hash := orgmaster_core.administration_sha256_v1(v_next);
  v_source_bytes := orgmaster_core.administration_canonical_json_v1(v_next);
  v_changes := jsonb_build_array(jsonb_build_object(
    'artifactKey', 'orgmaster-versions/' || v_current.version_id || '.json',
    'artifactKind', 'workspace-version', 'payload', v_next,
    'expectedCanonicalSha256', v_current.canonical_sha256,
    'nextCanonicalSha256', v_next_hash, 'sourceSha256', v_next_hash,
    'sourceBytes', octet_length(v_source_bytes)
  ));
  v_source_revision := orgmaster_core.administration_sha256_v1(jsonb_build_object(
    'contractVersion', 'orgmaster.staging-test-employee-bootstrap.v1',
    'previousSourceRevision', trim(v_current.source_revision), 'commandId', v_command,
    'artifactKey', 'orgmaster-versions/' || v_current.version_id || '.json',
    'expectedCanonicalSha256', v_current.canonical_sha256, 'nextCanonicalSha256', v_next_hash
  ));
  PERFORM * FROM orgmaster_core.write_active_persistence_artifacts_v1(
    v_changes, v_source_revision, SESSION_USER::text, 'staging_test_admin_employee'
  );
  v_result := jsonb_build_object(
    'contractVersion', 'orgmaster.staging-test-employee-bootstrap.v1',
    'commandId', v_command, 'employeeId', v_employee_id,
    'employeeName', v_name, 'status', 'active',
    'workspaceRevision', v_source_revision, 'employeePayloadSha256', v_next_hash,
    'verifiedPrincipalSubject', v_firebase_uid, 'directoryUserId', v_google_user,
    'identityBasis', 'firebase_admin_metadata_and_google_directory', 'humanLoginProven', false,
    'testOnly', true, 'replayed', false
  );
  INSERT INTO orgmaster_core.staging_test_employee_bootstrap_receipts
    (command_id, request_hash_sha256, employee_id, workspace_source_revision, employee_payload_hash, result)
  VALUES (v_command, v_request_hash, v_employee_id, v_source_revision, v_next_hash, v_result);
  RETURN v_result;
END;
$fn$;

ALTER FUNCTION orgmaster_core.stage_approved_staging_test_employee_v1(jsonb) OWNER TO jenfu_orgmaster_migrator;
REVOKE ALL ON FUNCTION orgmaster_core.stage_approved_staging_test_employee_v1(jsonb) FROM PUBLIC, jenfu_orgmaster_runtime, jenfu_platform_runtime, jenfu_ai_pdm_runtime;
GRANT EXECUTE ON FUNCTION orgmaster_core.stage_approved_staging_test_employee_v1(jsonb) TO jenfu_orgmaster_migrator;

CREATE FUNCTION orgmaster_core.read_staging_test_employee_bootstrap_receipt_v1(p_command_id uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog
AS $fn$
BEGIN
  IF current_database() <> 'jenfu_stg'
     OR SESSION_USER::text <> 'dev010-stg-orgmaster-migrator@jenfu-platform-nonprod.iam'
     OR NOT pg_has_role(SESSION_USER, 'jenfu_orgmaster_migrator', 'MEMBER')
     OR pg_catalog.current_setting('server_version_num')::integer <> 170010
     OR pg_catalog.shobj_description((SELECT oid FROM pg_catalog.pg_database WHERE datname = current_database()), 'pg_database')
       IS DISTINCT FROM 'JENFU_ENVIRONMENT=staging;DEV=DEV-010;SLICE=N1C' THEN
    RAISE EXCEPTION 'STAGING_TEST_EMPLOYEE_TARGET_INVALID';
  END IF;
  RETURN (SELECT result FROM orgmaster_core.staging_test_employee_bootstrap_receipts WHERE command_id = p_command_id);
END;
$fn$;

ALTER FUNCTION orgmaster_core.read_staging_test_employee_bootstrap_receipt_v1(uuid) OWNER TO jenfu_orgmaster_migrator;
REVOKE ALL ON FUNCTION orgmaster_core.read_staging_test_employee_bootstrap_receipt_v1(uuid) FROM PUBLIC, jenfu_orgmaster_runtime, jenfu_platform_runtime, jenfu_ai_pdm_runtime;
GRANT EXECUTE ON FUNCTION orgmaster_core.read_staging_test_employee_bootstrap_receipt_v1(uuid) TO jenfu_orgmaster_migrator;
