-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core
-- contract-impact: private governance write and administration guards
-- compatibility: backward-compatible
-- governance-review: JENFU/DEV-025, ORGMASTER/DEV-057, ORGMASTER/DEV-070
BEGIN;
SET LOCAL ROLE jenfu_orgmaster_migrator;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';

-- An unchanged draft is opaque when publishing an independent command.
-- Keep all actor, session, revision, receipt and effective-policy checks.
-- Apply exact substitutions to the installed functions, retaining additions
-- from the intervening PDM, FMS and scoped-administration migrations.
DO $patch$
DECLARE
  edit record;
  definition text;
BEGIN
  FOR edit IN SELECT * FROM (VALUES
    ('orgmaster_core.guard_administration_artifact_v1()'::regprocedure,
      $from$IF NEW.payload#>'{draft,administration}' IS DISTINCT FROM next_admin THEN$from$,
      $to$SELECT artifact.payload INTO current_document FROM orgmaster_core.persistence_authority authority
       JOIN orgmaster_core.persistence_artifacts artifact ON artifact.batch_id=authority.active_batch_id
       AND artifact.artifact_key='orgmaster-governance.v3.json' WHERE authority.singleton;
      IF NEW.payload->'draft' IS DISTINCT FROM current_document->'draft'
        AND NEW.payload#>'{draft,administration}' IS DISTINCT FROM next_admin THEN$to$),
    ('orgmaster_core.guard_administration_artifact_v1()'::regprocedure,
      $from$OR orgmaster_core.administrative_protected_definition_v1(NEW.payload->'draft') IS DISTINCT FROM orgmaster_core.administrative_protected_definition_v1(old_publication->'policy')$from$,
      $to$OR (CASE WHEN NEW.payload->'draft' IS DISTINCT FROM current_document->'draft'
        THEN orgmaster_core.administrative_protected_definition_v1(NEW.payload->'draft') IS DISTINCT FROM orgmaster_core.administrative_protected_definition_v1(old_publication->'policy')
        ELSE false END)$to$),
    ('orgmaster_core.guard_administration_artifact_v1()'::regprocedure,
      $from$SELECT NEW.payload->'draft' UNION ALL SELECT next_publication->'policy'$from$,
      $to$SELECT NEW.payload->'draft' WHERE NEW.payload->'draft' IS DISTINCT FROM current_document->'draft'
        UNION ALL SELECT next_publication->'policy'$to$),
    ('orgmaster_core.guard_administration_artifact_v1()'::regprocedure,
      $from$COALESCE(current_document#>'{draft,rolePermissionGrants}','[]'::jsonb)||COALESCE(old_publication#>'{policy,rolePermissionGrants}','[]'::jsonb)$from$,
      $to$COALESCE(old_publication#>'{policy,rolePermissionGrants}','[]'::jsonb)$to$),
    ('orgmaster_core.write_active_persistence_artifacts_with_identity_fence_v3(jsonb,text,text,text,text,jsonb,jsonb)'::regprocedure,
      $from$OR change#>'{payload,draft,administration}' IS DISTINCT FROM publication#>'{policy,administration}'$from$,
      $to$OR (change#>'{payload,draft}' IS DISTINCT FROM current_document->'draft'
       AND change#>'{payload,draft,administration}' IS DISTINCT FROM publication#>'{policy,administration}')$to$),
    ('orgmaster_core.write_active_persistence_artifacts_with_identity_fence_v3(jsonb,text,text,text,text,jsonb,jsonb)'::regprocedure,
      $from$management_changed:=orgmaster_core.administrative_legacy_management_v1(change#>'{payload,draft}') IS DISTINCT FROM orgmaster_core.administrative_legacy_management_v1(current_document->'draft') OR$from$,
      $to$management_changed:=CASE WHEN change#>'{payload,draft}' IS DISTINCT FROM current_document->'draft'
        THEN orgmaster_core.administrative_legacy_management_v1(change#>'{payload,draft}') IS DISTINCT FROM orgmaster_core.administrative_legacy_management_v1(current_document->'draft')
        ELSE false END OR$to$),
    ('orgmaster_core.submit_administration_command_private_v1(jsonb,text,text,jsonb)'::regprocedure,
      $from$'draft',(document->'draft')||jsonb_build_object('administration',administration,'basePolicyVersionId',version_id,'updatedAt',now_value)$from$,
      $to$'draft',CASE WHEN initializing OR
        CASE WHEN jsonb_typeof(document->'draft')='object' THEN
          document#>>'{draft,basePolicyVersionId}'=publication->>'id' AND
          (document->'draft')-'basePolicyVersionId'-'updatedAt'=publication->'policy'
          ELSE false END
        THEN (document->'draft')||jsonb_build_object('administration',administration,'basePolicyVersionId',version_id,'updatedAt',now_value)
        ELSE document->'draft' END$to$),
    ('orgmaster_core.submit_administration_command_private_v1(jsonb,text,text,jsonb)'::regprocedure,
      $from$'beforeHash',orgmaster_core.administration_sha256_v1(document#>'{draft,administration}')$from$,
      $to$'beforeHash',orgmaster_core.administration_sha256_v1(publication#>'{policy,administration}')$to$)
  ) AS patches(signature,anchor,replacement)
  LOOP
    definition:=pg_get_functiondef(edit.signature);
    IF length(definition)-length(replace(definition,edit.anchor,''))<>length(edit.anchor) THEN
      RAISE EXCEPTION 'DEV025_GOVERNANCE_DEFINITION_DRIFT %',edit.signature;
    END IF;
    EXECUTE replace(definition,edit.anchor,edit.replacement);
  END LOOP;
END
$patch$;
COMMIT;
