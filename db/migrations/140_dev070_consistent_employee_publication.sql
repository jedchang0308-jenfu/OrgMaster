-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core
-- contract-impact: keep the active employment snapshot available across a publication
-- compatibility: backward-compatible
-- governance-review: DEV-057 / DEV-070 / Platform DEV-022
BEGIN;
SET LOCAL ROLE jenfu_orgmaster_migrator;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';

-- Replace only the owner wrapper. The DEV-006 writer is reproduced with
-- DEV-010 owner schema names, validation, CAS, locks and receipts intact.
-- Keep the existing batch active until the authority pointer names the new
-- active batch. Otherwise statement triggers observe ACTIVE -> NONE -> ACTIVE
-- even when only an unrelated administrative appointment changed.
CREATE OR REPLACE FUNCTION orgmaster_core.write_active_persistence_artifacts_v1(
  p_changes jsonb,
  p_source_revision text,
  p_updated_by text,
  p_reason_code text
)
RETURNS TABLE (
  authority_version bigint,
  source_revision text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $function$
DECLARE
  v_authority orgmaster_core.persistence_authority%ROWTYPE;
  v_active_batch orgmaster_core.persistence_batches%ROWTYPE;
  v_next_batch_id uuid := gen_random_uuid();
  v_now timestamptz := clock_timestamp();
  v_change jsonb;
  v_key text;
  v_kind text;
  v_expected text;
  v_next_canonical text;
  v_source_sha text;
  v_source_bytes bigint;
  v_actual text;
  v_artifact_count integer;
  v_media_count integer;
  v_total_bytes bigint;
BEGIN
  IF jsonb_typeof(p_changes) <> 'array'
     OR jsonb_array_length(p_changes) < 1
     OR jsonb_array_length(p_changes) > 32 THEN
    RAISE EXCEPTION 'PERSISTENCE_CHANGES_INVALID';
  END IF;
  IF p_source_revision !~ '^[0-9a-f]{64}$'
     OR char_length(p_updated_by) NOT BETWEEN 1 AND 128
     OR char_length(p_reason_code) NOT BETWEEN 1 AND 128 THEN
    RAISE EXCEPTION 'PERSISTENCE_WRITE_METADATA_INVALID';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_changes) AS item
    GROUP BY item->>'artifactKey'
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'PERSISTENCE_CHANGE_KEY_DUPLICATE';
  END IF;

  SELECT * INTO v_authority
  FROM orgmaster_core.persistence_authority
  WHERE singleton = true
  FOR UPDATE;
  IF NOT FOUND OR v_authority.active_batch_id IS NULL THEN
    RAISE EXCEPTION 'PERSISTENCE_AUTHORITY_NOT_ACTIVE';
  END IF;

  SELECT * INTO v_active_batch
  FROM orgmaster_core.persistence_batches
  WHERE id = v_authority.active_batch_id AND status = 'active'
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'PERSISTENCE_AUTHORITY_NOT_ACTIVE';
  END IF;

  FOR v_change IN SELECT value FROM jsonb_array_elements(p_changes)
  LOOP
    v_key := v_change->>'artifactKey';
    v_kind := v_change->>'artifactKind';
    v_expected := v_change->>'expectedCanonicalSha256';
    v_next_canonical := v_change->>'nextCanonicalSha256';
    v_source_sha := v_change->>'sourceSha256';
    v_source_bytes := (v_change->>'sourceBytes')::bigint;
    IF v_key !~ '^[A-Za-z0-9._/-]{1,240}$' OR v_key ~ '(^|/)\.\.(/|$)'
       OR v_kind NOT IN ('workspace-manifest', 'workspace-version', 'governance', 'management-methods')
       OR jsonb_typeof(v_change->'payload') <> 'object'
       OR v_next_canonical !~ '^[0-9a-f]{64}$'
       OR v_source_sha !~ '^[0-9a-f]{64}$'
       OR v_source_bytes < 0 THEN
      RAISE EXCEPTION 'PERSISTENCE_CHANGE_INVALID';
    END IF;
    SELECT trim(artifact.canonical_sha256) INTO v_actual
    FROM orgmaster_core.persistence_artifacts AS artifact
    WHERE artifact.batch_id = v_active_batch.id AND artifact.artifact_key = v_key;
    IF v_expected IS NULL THEN
      IF FOUND THEN RAISE EXCEPTION 'PERSISTENCE_ARTIFACT_EXISTS'; END IF;
    ELSIF NOT FOUND OR v_actual <> v_expected THEN
      RAISE EXCEPTION 'PERSISTENCE_REVISION_CONFLICT';
    END IF;
  END LOOP;

  INSERT INTO orgmaster_core.persistence_batches (
    id, source_revision, contract_version, source_manifest,
    artifact_count, media_count, source_bytes, status,
    imported_at, verified_at, activated_at
  ) VALUES (
    v_next_batch_id, p_source_revision, 'jenfu.orgmaster-persistence.v1',
    jsonb_build_object(
      'contractVersion', 'jenfu.orgmaster-persistence.v1',
      'origin', 'orgmaster-runtime',
      'previousSourceRevision', trim(v_active_batch.source_revision),
      'changedArtifactKeys', (
        SELECT jsonb_agg(item->>'artifactKey' ORDER BY item->>'artifactKey')
        FROM jsonb_array_elements(p_changes) AS item
      )
    ),
    0, v_active_batch.media_count, 0, 'shadow', v_now, v_now, v_now
  );

  INSERT INTO orgmaster_core.persistence_artifacts (
    batch_id, artifact_key, artifact_kind, payload,
    source_sha256, canonical_sha256, source_bytes, imported_at
  )
  SELECT
    v_next_batch_id, artifact.artifact_key, artifact.artifact_kind, artifact.payload,
    artifact.source_sha256, artifact.canonical_sha256, artifact.source_bytes, v_now
  FROM orgmaster_core.persistence_artifacts AS artifact
  WHERE artifact.batch_id = v_active_batch.id
    AND NOT EXISTS (
      SELECT 1 FROM jsonb_array_elements(p_changes) AS item
      WHERE item->>'artifactKey' = artifact.artifact_key
    );

  INSERT INTO orgmaster_core.persistence_artifacts (
    batch_id, artifact_key, artifact_kind, payload,
    source_sha256, canonical_sha256, source_bytes, imported_at
  )
  SELECT
    v_next_batch_id,
    item->>'artifactKey',
    item->>'artifactKind',
    item->'payload',
    item->>'sourceSha256',
    item->>'nextCanonicalSha256',
    (item->>'sourceBytes')::bigint,
    v_now
  FROM jsonb_array_elements(p_changes) AS item;

  INSERT INTO orgmaster_core.persistence_media_inventory (batch_id, media_key, source_sha256, source_bytes)
  SELECT v_next_batch_id, media_key, content_sha256, byte_size
  FROM orgmaster_core.persistence_media_blobs;

  SELECT count(*), COALESCE(sum(source_bytes), 0)
  INTO v_artifact_count, v_total_bytes
  FROM orgmaster_core.persistence_artifacts
  WHERE batch_id = v_next_batch_id;
  SELECT count(*), v_total_bytes + COALESCE(sum(source_bytes), 0)
  INTO v_media_count, v_total_bytes
  FROM orgmaster_core.persistence_media_inventory
  WHERE batch_id = v_next_batch_id;

  UPDATE orgmaster_core.persistence_batches
  SET artifact_count = v_artifact_count,
      media_count = v_media_count,
      source_bytes = v_total_bytes,
      status = 'active'
  WHERE id = v_next_batch_id;
  UPDATE orgmaster_core.persistence_authority
  SET active_batch_id = v_next_batch_id,
      authority_version = v_authority.authority_version + 1,
      updated_at = v_now,
      updated_by = p_updated_by,
      reason_code = p_reason_code
  WHERE singleton = true;

  UPDATE orgmaster_core.persistence_batches
  SET status = 'retired', retired_at = v_now
  WHERE id = v_active_batch.id;

  RETURN QUERY SELECT v_authority.authority_version + 1, p_source_revision;
END;
$function$;

-- Statement triggers run by name. Compare only after both current governance
-- and employee status inputs reflect the new pointer. The original BEFORE
-- snapshot, pair comparison, transactional lock and invalidation remain intact.
ALTER TRIGGER projed_employee_relationship_after_v1 ON orgmaster_core.persistence_authority
 RENAME TO verify_projed_employee_relationship_after_v1;
ALTER TRIGGER projed_employee_relationship_after_v1 ON orgmaster_core.persistence_batches
 RENAME TO verify_projed_employee_relationship_after_v1;
REVOKE ALL ON FUNCTION orgmaster_core.write_active_persistence_artifacts_v1(jsonb,text,text,text)
 FROM PUBLIC,jenfu_orgmaster_runtime;
COMMIT;
