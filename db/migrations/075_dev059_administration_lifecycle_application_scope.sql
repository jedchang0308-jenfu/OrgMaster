-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core, orgmaster_contract
-- contract-impact: optional per-Principal application scope on newly frozen administrative lifecycle events
-- compatibility: backward-compatible
-- governance-review: DEV-059
BEGIN;
SET LOCAL ROLE jenfu_orgmaster_migrator;
SET LOCAL lock_timeout = '5s';

-- A batch receipt can also list grants that already covered the request. Only
-- grants changed by this transaction belong to the invalidation event.
DO $writer$
DECLARE
  definition text := pg_get_functiondef('orgmaster_core.submit_administration_command_private_v1(jsonb,text,text,jsonb)'::regprocedure);
  predecessor text := 'next_hash,p_actor_id,p_actor_kind,grants,grant_ids,intrinsic_facts);';
BEGIN
  IF strpos(definition,predecessor)=0 THEN RAISE EXCEPTION 'ADMINISTRATION_SCOPE_PREDECESSOR_DRIFT'; END IF;
  EXECUTE replace(definition,predecessor,$scope$
    next_hash,p_actor_id,p_actor_kind,grants,(
      SELECT jsonb_agg(changed->'id') FROM jsonb_array_elements(grants) changed
      WHERE NOT EXISTS (
        SELECT 1 FROM jsonb_array_elements(publication#>'{policy,administration,grants}') prior
        WHERE prior=changed
      )
    ),intrinsic_facts);$scope$);
END;
$writer$;

CREATE OR REPLACE FUNCTION orgmaster_core.enqueue_administration_invalidation_v1(
  p_event_id uuid,p_command_id uuid,p_source_revision text,p_actor_id text,p_actor_kind text,
  p_grants jsonb,p_grant_ids jsonb,p_intrinsic_facts jsonb
) RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $enqueue$
DECLARE targets jsonb; payload text;
BEGIN
  WITH changes AS (
    SELECT grant_row->>'principalId' AS principal_id,grant_row->>'employeeId' AS employee_id,
      grant_row->>'roleCode' AS role_code,grant_row->>'applicationId' AS application_id
    FROM jsonb_array_elements(p_grants) grant_row
    WHERE p_grant_ids ? (grant_row->>'id')
  ), scopes AS (
    SELECT principal_id,employee_id,
      CASE WHEN bool_and((role_code='application_system_admin' AND CASE application_id
        WHEN 'ai-pdm' THEN orgmaster_core.pdm_session_publication_enabled_v1()
        WHEN 'financial-management-system' THEN orgmaster_core.fms_session_publication_enabled_v1()
        WHEN 'orgmaster' THEN true ELSE false END) IS TRUE)
        THEN jsonb_build_object('affectedApplicationIds',jsonb_agg(DISTINCT application_id ORDER BY application_id))
        ELSE '{}'::jsonb END AS scope
    FROM changes GROUP BY principal_id,employee_id
  )
  SELECT jsonb_agg(jsonb_build_object('principalId',s.principal_id,'employeeId',s.employee_id,
      'accountType',fact->>'accountType','pairs',fact->'pairs') || s.scope ORDER BY s.principal_id)
    INTO targets FROM scopes s LEFT JOIN jsonb_array_elements(p_intrinsic_facts) fact
      ON fact->>'principalId'=s.principal_id AND fact->>'employeeId'=s.employee_id;
  IF targets IS NULL OR EXISTS (SELECT 1 FROM jsonb_array_elements(targets) target
    WHERE (target->>'accountType' IN ('human_personal','human_privileged')) IS NOT TRUE
      OR jsonb_typeof(target->'pairs') IS DISTINCT FROM 'array' OR jsonb_array_length(target->'pairs')=0)
    THEN RAISE EXCEPTION 'ADMIN_TARGET_INVALID'; END IF;
  payload:=jsonb_build_object('contractVersion','orgmaster.principal-lifecycle.v2','eventId',p_event_id::text,
    'operationId',p_command_id::text||':administration','sourceRevision',p_source_revision,'reasonCode','administration_changed',
    'originatingPrincipalId',p_actor_id,'initiatingPrincipalId',CASE WHEN p_actor_kind='principal' THEN p_actor_id END,
    'principals',targets)::text;
  INSERT INTO orgmaster_core.principal_lifecycle_events_v2(event_id,operation_id,source_revision,
    originating_principal_id,initiating_principal_id,reason_code,snapshot_text,snapshot_hash)
  VALUES(p_event_id,p_command_id::text||':administration',p_source_revision,p_actor_id,
    CASE WHEN p_actor_kind='principal' THEN p_actor_id END,'administration_changed',payload,encode(public.digest(payload,'sha256'),'hex'));
  INSERT INTO orgmaster_core.principal_lifecycle_delivery_v2(event_id) VALUES(p_event_id);
END;
$enqueue$;

-- The FMS admission reader uses this projection while delivery is pending.
-- Preserve its prior behavior for identity, platform-wide, and historical events.
CREATE OR REPLACE FUNCTION orgmaster_core.project_fms_lifecycle_targets_v1(p_event_id uuid,p_snapshot text)
RETURNS void LANGUAGE sql SET search_path=pg_catalog AS $project$
  INSERT INTO orgmaster_core.fms_lifecycle_targets(principal_id,event_id)
  SELECT DISTINCT principal->>'principalId',p_event_id
  FROM jsonb_array_elements(p_snapshot::jsonb->'principals') principal
  WHERE principal->>'principalId' IS NOT NULL AND jsonb_array_length(principal->'pairs')>0
    AND (p_snapshot::jsonb->>'reasonCode'='administration_changed'
      AND principal->'affectedApplicationIds' IN ('["ai-pdm"]'::jsonb,'["orgmaster"]'::jsonb,'["ai-pdm","orgmaster"]'::jsonb)) IS NOT TRUE
  ON CONFLICT DO NOTHING
$project$;
COMMIT;
