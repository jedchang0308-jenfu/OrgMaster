-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core
-- contract-impact: private revision-aware workspace snapshot reader
-- compatibility: backward-compatible
-- governance-review: DEV-020
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';
SET LOCAL ROLE jenfu_orgmaster_migrator;

-- Revision metadata already changes atomically with payload in the fenced writer.
-- This reader adds no second persisted summary and no read-side writes. A process
-- validates cold/changed bodies once with the existing document parser, retaining
-- both valid and invalid results by immutable content hash. The manifest is small
-- and always returned; every row comes from the same active-batch snapshot.
CREATE FUNCTION orgmaster_core.read_workspace_summary_v1(p_known_revisions text[])
RETURNS TABLE (artifact_key text, artifact_kind text, revision text, payload jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog
AS $function$
  WITH active_batch AS MATERIALIZED (
    SELECT batch.id
      FROM orgmaster_core.persistence_authority authority
      JOIN orgmaster_core.persistence_batches batch
        ON batch.id = authority.active_batch_id AND batch.status = 'active'
     WHERE authority.singleton = true
  ), manifest AS MATERIALIZED (
    SELECT artifact.*
      FROM active_batch batch
      JOIN orgmaster_core.persistence_artifacts artifact ON artifact.batch_id = batch.id
     WHERE artifact.artifact_key = 'orgmaster-workspace.v1.json'
       AND artifact.artifact_kind = 'workspace-manifest'
  ), requested_keys AS MATERIALIZED (
    SELECT DISTINCT 'orgmaster-versions/' || (entry->>'id') || '.json' AS artifact_key
      FROM manifest
      CROSS JOIN LATERAL jsonb_array_elements(
        CASE WHEN jsonb_typeof(manifest.payload->'entries') = 'array'
          THEN manifest.payload->'entries' ELSE '[]'::jsonb END
      ) entry
     WHERE entry->>'id' ~ '^[A-Za-z0-9-]{1,80}$'
  )
  SELECT manifest.artifact_key, manifest.artifact_kind,
         trim(manifest.canonical_sha256), manifest.payload FROM manifest
  UNION ALL
  SELECT artifact.artifact_key, artifact.artifact_kind,
         trim(artifact.canonical_sha256),
         CASE WHEN trim(artifact.canonical_sha256) = ANY(coalesce(p_known_revisions, ARRAY[]::text[]))
           THEN NULL::jsonb ELSE artifact.payload END
    FROM active_batch batch
    JOIN requested_keys requested ON true
    JOIN orgmaster_core.persistence_artifacts artifact
      ON artifact.batch_id = batch.id AND artifact.artifact_key = requested.artifact_key;
$function$;
ALTER FUNCTION orgmaster_core.read_workspace_summary_v1(text[]) OWNER TO jenfu_orgmaster_migrator;
REVOKE ALL ON FUNCTION orgmaster_core.read_workspace_summary_v1(text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION orgmaster_core.read_workspace_summary_v1(text[]) TO jenfu_orgmaster_runtime;
COMMIT;
